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

/** @file Refresh the signed-in app tree after publication, including in other open tabs. */
'use client'

import { useEffect } from 'react'
import { matchQuery, type QueryClient, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/lib/query-client'

const channels = new WeakMap<QueryClient, BroadcastChannel>()

/**
 * Discard any metadata read that began before commit. Start the app tree first so a slow record
 * list cannot hold up navigation. Inactive tables and processes reload when opened.
 * @param client - This tab's authenticated query cache.
 */
async function refreshMetadata(client: QueryClient) {
  await client.cancelQueries({ queryKey: queryKeys.metadata() })
  await client.invalidateQueries({ queryKey: queryKeys.metadataAll() })
  void client.invalidateQueries({
    queryKey: queryKeys.metadata(),
    predicate: query => !matchQuery({ queryKey: queryKeys.metadataAll() }, query),
  })
}

/**
 * A successful publish or archive affects both the menu and open record screens.
 * Other tabs receive only a hint and request their own authorized metadata.
 * @param client - Query cache that observed the commit.
 */
export async function publishedMetadataChanged(client: QueryClient) {
  channels.get(client)?.postMessage('metadata.changed')
  await refreshMetadata(client)
  void client.invalidateQueries({ predicate: query => !matchQuery({ queryKey: queryKeys.metadata() }, query) })
}

/**
 * Listen while the authenticated shell is mounted. The sender already refreshes its own cache.
 * @param enabled - Whether a signed-in session is available.
 */
export function usePublishedMetadata(enabled: boolean) {
  const client = useQueryClient()
  useEffect(() => {
    if (!enabled || typeof BroadcastChannel === 'undefined') return
    let channel: BroadcastChannel
    try {
      channel = new BroadcastChannel('qqq:published-metadata')
    } catch {
      // Some private browsing policies disable tab messaging.
      return
    }
    channels.set(client, channel)
    channel.onmessage = ({ data }) => {
      if (data === 'metadata.changed') void refreshMetadata(client)
    }
    return () => {
      channels.delete(client)
      channel.close()
    }
  }, [client, enabled])
}
