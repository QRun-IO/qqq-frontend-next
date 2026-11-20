/*
 * Copyright 2026 QRun.IO, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// A record whose features summary says that presence is unavailable, with the real presence hook
// on the application's own query client: the presence endpoints answer 503 while the summary
// answers in full. The header says "reconnecting" where the avatars would be, raises no banner,
// and stops saying it on the first presence answer, on the hook's own backoff and nothing else.

import React from 'react'
import { act, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { QRecord, QTableMetaData } from '@/types'
import * as api from '@/lib/api/collaboration'
import { queryClient } from '@/lib/query-client'
import { qInstance } from '@/mocks/fixtures/q-instance'
import { RecordCollaborationHeader } from './RecordCollaborationHeader'

vi.mock('@/lib/context/q-context', async () => {
  const { createContext } = await import('react')
  return { useQContext: () => ({ userId: 'me' }), QContext: createContext({ userId: 'me' }) }
})
vi.mock('@/lib/hooks/use-realtime-channel', () => ({ useRealtimeChannel: vi.fn() }))
vi.mock('@/lib/api/collaboration', () => ({
  openPresenceLease: vi.fn(),
  renewPresence: vi.fn(),
  leavePresence: vi.fn(),
  getPresence: vi.fn(),
  beaconPresence: vi.fn(),
  getRecordFeatures: vi.fn(),
  putAssignment: vi.fn(),
}))

/**
 * The answer of a presence endpoint while its store recovers.
 *
 * @param method - The request's method.
 * @param url - The request's path under the API base.
 * @returns The axios error a 503 becomes.
 */
function recovering(method: string, url: string): AxiosError {
  const config = { method, url, baseURL: '/qqq/v1', headers: new AxiosHeaders() } as InternalAxiosRequestConfig
  const data = { error: 'Presence is recovering; active viewers are rejoining. Please retry.' }
  return new AxiosError('Request failed with status code 503', 'ERR_BAD_RESPONSE', config, {}, { status: 503, data, statusText: '', headers: {}, config })
}

const table: QTableMetaData = { ...structuredClone(qInstance.tables.person), recordFeatures: { features: ['PRESENCE'] } } as QTableMetaData
const record = { tableName: 'person', recordLabel: 'Alice', values: { id: 1 } } as QRecord
const banner = vi.spyOn(toast, 'error')
const warn = vi.spyOn(console, 'warn')
/** Calls of a mocked API function so far. */
const calls = (fn: unknown) => vi.mocked(fn as () => unknown).mock.calls.length

let down = true

beforeEach(() => {
  vi.useFakeTimers()
  // the middle of the jitter range: waits of 3.75 s, 7.5 s, then 15 s
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  banner.mockClear()
  warn.mockClear().mockImplementation(() => undefined)
  down = true
  vi.mocked(api.getPresence).mockImplementation(async () => {
    if (down) throw recovering('get', '/qbit/collaboration/presence')
    return { table: 'person', pk: '1', viewers: [] }
  })
  vi.mocked(api.openPresenceLease).mockImplementation(async () => {
    if (down) throw recovering('post', '/qbit/collaboration/presence/leases')
    return { connectionId: 'lease:1' }
  })
  vi.mocked(api.renewPresence).mockResolvedValue({ table: 'person', pk: '1', viewers: [] })
  vi.mocked(api.leavePresence).mockResolvedValue({})
  // the summary answers in full while presence cannot, and says so
  vi.mocked(api.getRecordFeatures).mockImplementation(async () => (
    down ? { counts: { comments: 2 }, extensions: { presence: { status: 'unavailable' } } } : { counts: { comments: 2 } }
  ))
})
afterEach(() => {
  queryClient.clear()
  vi.useRealTimers()
  vi.mocked(Math.random).mockRestore()
  vi.clearAllMocks()
})

it('says "reconnecting" for a summary that reports presence unavailable, and stops on the first presence answer', async () => {
  const { container, unmount } = render(<QueryClientProvider client={queryClient}><RecordCollaborationHeader table={table} record={record} available /></QueryClientProvider>)
  await act(() => vi.advanceTimersByTimeAsync(10))

  const line = screen.getByRole('status')
  expect(line).toHaveTextContent('Presence is reconnecting…')
  expect(line).toHaveClass('text-xs', 'text-muted-foreground')
  expect(container.querySelector('[data-qqq-id="record-collaboration-header"]')?.firstElementChild).toBe(line)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect([calls(api.getPresence), calls(api.openPresenceLease), calls(api.getRecordFeatures)]).toEqual([1, 1, 1])

  // The outage lasts: the line stays, and the only requests are the presence hook's own, on its
  // backoff (3.75 s, then 7.5 s more). The summary is not polled.
  await act(() => vi.advanceTimersByTimeAsync(3800))
  expect([calls(api.getPresence), calls(api.openPresenceLease)]).toEqual([2, 2])
  await act(() => vi.advanceTimersByTimeAsync(7500))
  expect([calls(api.getPresence), calls(api.openPresenceLease)]).toEqual([3, 3])
  expect(screen.getByRole('status')).toHaveTextContent('Presence is reconnecting…')
  expect(calls(api.getRecordFeatures)).toBe(1)
  expect(banner).not.toHaveBeenCalled()

  // Presence is back: the next attempt of the same backoff succeeds and the line goes away by
  // itself, although the summary on hand still says "unavailable".
  down = false
  await act(() => vi.advanceTimersByTimeAsync(15_000))
  expect(calls(api.renewPresence)).toBe(1)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByText(/reconnecting/i)).not.toBeInTheDocument()
  expect(calls(api.getRecordFeatures)).toBe(1)
  expect(banner).not.toHaveBeenCalled()
  unmount()
})

it('says nothing when the summary does not report it, as before', async () => {
  vi.mocked(api.getRecordFeatures).mockResolvedValue({ counts: { comments: 2 } })
  const { unmount } = render(<QueryClientProvider client={queryClient}><RecordCollaborationHeader table={table} record={record} available /></QueryClientProvider>)
  await act(() => vi.advanceTimersByTimeAsync(4000))
  expect([calls(api.getPresence), calls(api.getRecordFeatures)]).toEqual([2, 1])
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(banner).not.toHaveBeenCalled()
  unmount()
})
