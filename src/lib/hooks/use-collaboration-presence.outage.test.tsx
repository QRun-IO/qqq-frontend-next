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

// A presence outage: the server answers 503 on purpose for a while after its shared store
// restarts. These tests run the hook on the application's own query client, with its real global
// error handler, so they fail if a presence failure ever reaches the error banner again.

import React from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import * as api from '@/lib/api/collaboration'
import { queryClient } from '@/lib/query-client'
import { PRESENCE_INTERVAL_MS, useCollaborationPresence } from './use-collaboration-presence'

vi.mock('@/lib/context/q-context', async () => {
  const { createContext } = await import('react')
  return { useQContext: () => ({ userId: 'me' }), QContext: createContext({ userId: 'me' }) }
})
vi.mock('./use-realtime-channel', () => ({ useRealtimeChannel: vi.fn() }))
vi.mock('@/lib/api/collaboration', () => ({
  openPresenceLease: vi.fn(),
  renewPresence: vi.fn(),
  leavePresence: vi.fn(),
  getPresence: vi.fn(),
  beaconPresence: vi.fn(),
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

const sam = { userId: 'sam', displayName: 'Sam', mode: 'VIEWING' as const }
const banner = vi.spyOn(toast, 'error')
const warn = vi.spyOn(console, 'warn')
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
/** Calls of a mocked API function so far. */
const calls = (fn: unknown) => vi.mocked(fn as () => unknown).mock.calls.length

beforeEach(() => {
  vi.useFakeTimers()
  // the middle of the jitter range: waits of 3.75 s, 7.5 s, 15 s, 30 s, then 45 s
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  banner.mockClear()
  warn.mockClear().mockImplementation(() => undefined)
  let lease = 0
  vi.mocked(api.openPresenceLease).mockImplementation(async () => ({ connectionId: `lease:${++lease}` }))
  vi.mocked(api.getPresence).mockResolvedValue({ table: 'person', viewers: [sam] })
  vi.mocked(api.renewPresence).mockResolvedValue({ table: 'person', viewers: [sam] })
  vi.mocked(api.leavePresence).mockResolvedValue({})
})
afterEach(() => {
  queryClient.clear()
  vi.useRealTimers()
  vi.mocked(Math.random).mockRestore()
  vi.clearAllMocks()
})

it('an outage raises no error banner, shows as reconnecting, backs off with jitter and recovers on its own', async () => {
  let down = true
  vi.mocked(api.getPresence).mockImplementation(async () => {
    if (down) throw recovering('get', '/qbit/collaboration/presence')
    return { table: 'person', viewers: [sam] }
  })
  vi.mocked(api.openPresenceLease).mockImplementation(async () => {
    if (down) throw recovering('post', '/qbit/collaboration/presence/leases')
    return { connectionId: 'lease:1' }
  })
  const hook = renderHook(() => useCollaborationPresence('person'), { wrapper })

  // First attempts fail: one request each, no automatic retries on top
  await act(() => vi.advanceTimersByTimeAsync(10))
  expect(hook.result.current.reconnecting).toBe(true)
  expect(hook.result.current.viewers).toEqual([])
  expect(hook.result.current.hadViewers).toBe(false)
  expect([calls(api.getPresence), calls(api.openPresenceLease)]).toEqual([1, 1])

  // The next attempts come after 3.75 s, then 7.5 s more, then 15 s more: not every few seconds,
  // and not at the fixed interval of a healthy poll
  await act(() => vi.advanceTimersByTimeAsync(3700))
  expect([calls(api.getPresence), calls(api.openPresenceLease)]).toEqual([1, 1])
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect([calls(api.getPresence), calls(api.openPresenceLease)]).toEqual([2, 2])
  await act(() => vi.advanceTimersByTimeAsync(7400))
  expect([calls(api.getPresence), calls(api.openPresenceLease)]).toEqual([2, 2])
  await act(() => vi.advanceTimersByTimeAsync(200))
  expect([calls(api.getPresence), calls(api.openPresenceLease)]).toEqual([3, 3])
  await act(() => vi.advanceTimersByTimeAsync(14700))
  expect([calls(api.getPresence), calls(api.openPresenceLease)]).toEqual([3, 3])
  expect(hook.result.current.reconnecting).toBe(true)

  // 26 seconds of 503 answers put nothing over the page; each failure is in the console for a developer
  expect(banner).not.toHaveBeenCalled()
  expect(warn).toHaveBeenCalledWith('[API] Request failed:', expect.objectContaining({ status: 503, background: true, request: 'GET /qqq/v1/qbit/collaboration/presence' }))

  // The store is back: the next attempt succeeds without anyone doing anything
  down = false
  await act(() => vi.advanceTimersByTimeAsync(300))
  expect(calls(api.openPresenceLease)).toBe(4)
  expect(calls(api.renewPresence)).toBe(1)
  expect(hook.result.current.reconnecting).toBe(false)
  expect(hook.result.current.viewers).toEqual([sam])

  // and the healthy rhythm returns: one renewal per interval, which carries the snapshot
  const polls = calls(api.getPresence)
  await act(() => vi.advanceTimersByTimeAsync(PRESENCE_INTERVAL_MS - 1000))
  expect(calls(api.renewPresence)).toBe(1)
  await act(() => vi.advanceTimersByTimeAsync(1100))
  expect(calls(api.renewPresence)).toBe(2)
  expect(calls(api.getPresence) - polls).toBeLessThanOrEqual(1)
  expect(banner).not.toHaveBeenCalled()
  hook.unmount()
})

it('says that people were shown when the connection was lost, and does not show them while it is', async () => {
  const hook = renderHook(() => useCollaborationPresence('person', '1'), { wrapper })
  await act(() => vi.advanceTimersByTimeAsync(10))
  expect(hook.result.current).toMatchObject({ reconnecting: false, hadViewers: false, viewers: [sam] })

  vi.mocked(api.getPresence).mockRejectedValue(recovering('get', '/qbit/collaboration/presence'))
  vi.mocked(api.renewPresence).mockRejectedValue(recovering('post', '/qbit/collaboration/presence/leases/renew'))
  await act(() => vi.advanceTimersByTimeAsync(PRESENCE_INTERVAL_MS + 10))
  expect(hook.result.current).toMatchObject({ reconnecting: true, hadViewers: true, viewers: [] })
  expect(banner).not.toHaveBeenCalled()
  hook.unmount()
})

it('a renewal that keeps failing backs off instead of repeating every 20 seconds', async () => {
  vi.mocked(api.renewPresence).mockRejectedValue(recovering('post', '/qbit/collaboration/presence/leases/renew'))
  const hook = renderHook(() => useCollaborationPresence('person', '1'), { wrapper })
  await act(() => vi.advanceTimersByTimeAsync(10))
  expect(calls(api.renewPresence)).toBe(1)
  // 3.75 s, 7.5 s, 15 s, 30 s, then 45 s apart: five attempts in the first 100 seconds and ten in
  // five minutes, where a fixed 20 second interval made six and sixteen
  await act(() => vi.advanceTimersByTimeAsync(100_000))
  expect(calls(api.renewPresence)).toBe(5)
  await act(() => vi.advanceTimersByTimeAsync(200_000))
  expect(calls(api.renewPresence)).toBe(10)
  expect(calls(api.openPresenceLease)).toBe(1)
  expect(hook.result.current.reconnecting).toBe(true)
  hook.unmount()
})
