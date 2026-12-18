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

import React from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { queryKeys } from '@/lib/query-client'
import { publishedMetadataChanged, usePublishedMetadata } from './use-published-metadata'

afterEach(() => vi.unstubAllGlobals())

function Nav({ load }: { load: () => Promise<string> }) {
  usePublishedMetadata(true)
  const { data } = useQuery({ queryKey: queryKeys.metadataAll(), queryFn: load, staleTime: Infinity })
  return <span>{data}</span>
}

it('refreshes every signed-in tab through its own metadata read and sends no app data', async () => {
  const hints: unknown[] = []
  const peers = new Set<Channel>()
  class Channel {
    onmessage?: (event: { data: unknown }) => void
    constructor() { peers.add(this) }
    postMessage(data: unknown) {
      hints.push(data)
      for (const peer of peers) if (peer !== this) peer.onmessage?.({ data })
    }
    close() { peers.delete(this) }
  }
  vi.stubGlobal('BroadcastChannel', Channel)
  let published = false
  const first = new QueryClient()
  const second = new QueryClient()
  const { unmount } = render(<>
    <QueryClientProvider client={first}><Nav load={async () => published ? 'Full menu' : 'Before'} /></QueryClientProvider>
    <QueryClientProvider client={second}><Nav load={async () => published ? 'Limited menu' : 'Other tab'} /></QueryClientProvider>
  </>)
  await screen.findByText('Before')
  await screen.findByText('Other tab')
  published = true
  await act(() => publishedMetadataChanged(first))
  expect(await screen.findByText('Full menu')).toBeVisible()
  expect(await screen.findByText('Limited menu')).toBeVisible()
  expect(hints).toEqual(['metadata.changed'])
  unmount()
  expect(peers.size).toBe(0)
})

it('prevents an earlier response from replacing the new menu and expires inactive detail screens', async () => {
  vi.stubGlobal('BroadcastChannel', undefined)
  const client = new QueryClient()
  const detail = queryKeys.tableMetadata('artist')
  client.setQueryData(detail, { label: 'Before' })
  let finishOld!: (value: string) => void
  const old = new Promise<string>((resolve) => { finishOld = resolve })
  const load = vi.fn().mockReturnValueOnce(old).mockResolvedValue('Current')
  render(<QueryClientProvider client={client}><Nav load={load} /></QueryClientProvider>)
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
  await act(() => publishedMetadataChanged(client))
  expect(await screen.findByText('Current')).toBeVisible()
  await act(async () => { finishOld('Obsolete'); await old })
  expect(client.getQueryData(queryKeys.metadataAll())).toBe('Current')
  expect(client.getQueryState(detail)?.isInvalidated).toBe(true)
  expect(load).toHaveBeenCalledTimes(2)
})
