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

/**
 * @file Ephemeral presence leases with focus changes, polling fallback and realtime refresh.
 *
 * Presence is not essential to the page it sits on. Its requests are background requests (no
 * global error banner), and while the server cannot answer (it answers 503 for a while after its
 * shared store restarts) the hook reports `reconnecting` and tries again with backoff and jitter
 * until an attempt succeeds.
 */
'use client'
import { useContext, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import type { PresenceSnapshot, PresenceViewer } from '@/types/collaboration'
import {
  openPresenceLease,
  renewPresence,
  leavePresence,
  getPresence,
  beaconPresence,
} from '@/lib/api/collaboration'
import { BACKGROUND_REQUEST, queryKeys } from '@/lib/query-client'
import { QContext } from '@/lib/context/q-context'
import { backoffDelay } from '@/lib/utils/backoff'
import { useRealtimeChannel } from './use-realtime-channel'

/** A healthy presence poll, and a healthy lease renewal, repeat at this interval. */
export const PRESENCE_INTERVAL_MS = 20_000
/** After a failure the next attempt waits 2.5 to 5 s, then twice as long per failure, up to a minute. */
export const PRESENCE_BACKOFF = { baseMs: 5_000, maxMs: 60_000 } as const

/** Deduplicates tabs, excludes the current user, and prefers editing leases.
 * @param viewers - Snapshot entries.
 * @param userId - Current identity.
 * @returns Other people.
 */
export function otherViewers(viewers: PresenceViewer[], userId?: string) {
  const merged = new Map<string, PresenceViewer>()
  for (const viewer of viewers)
    if (viewer.userId !== userId && (!merged.has(viewer.userId) || viewer.mode === 'EDITING'))
      merged.set(viewer.userId, viewer)
  return [...merged.values()]
}
/** Owns a per-mounted-surface lease, distinct from the shared SSE connection.
 * @param table - Parent table.
 * @param pk - Optional record.
 * @param editing - Form open.
 * @param fieldName - Focused form field.
 * @param enabled - PRESENCE is installed and enabled.
 * @returns Other viewers and query state; `reconnecting` while the server cannot answer, and
 *   `hadViewers` when other people were shown at the moment the connection was lost.
 */
export function useCollaborationPresence(
  table: string,
  pk?: string,
  editing = false,
  fieldName?: string,
  enabled = true
) {
  const focus = useRef({ editing, fieldName })
  focus.current = { editing, fieldName }
  const refresh = useRef<() => void>(() => undefined)
  const [ended, setEnded] = useState(false)
  const [renewalFailed, setRenewalFailed] = useState(false)
  const userId = useContext(QContext)?.userId
  const cache = useQueryClient()
  const key = queryKeys.collaborationResource(table, pk ?? '', 'presence')
  // The wait before the next poll is decided once per attempt (the jitter must not change on a
  // re-render): the usual interval after a success, a longer and longer one after failures.
  const poll = useRef({ failures: 0, delay: PRESENCE_INTERVAL_MS as number })
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      try {
        const snapshot = await getPresence({ table, pk })
        poll.current = { failures: 0, delay: PRESENCE_INTERVAL_MS }
        return snapshot
      } catch (error) {
        const failures = poll.current.failures + 1
        poll.current = { failures, delay: backoffDelay(failures, PRESENCE_BACKOFF) }
        throw error
      }
    },
    enabled: enabled && !ended,
    // One attempt per poll: the next poll is the retry, and it backs off.
    retry: false,
    refetchInterval: () => poll.current.delay,
    meta: BACKGROUND_REQUEST,
  })
  useRealtimeChannel(
    pk ? `record:${table}:${pk}` : `table:${table}`,
    ({ event, data }) => {
      if (
        event === 'session-ended' ||
        (event === 'channel-revoked' &&
          data.channel === (pk ? `record:${table}:${pk}` : `table:${table}`))
      ) {
        setEnded(true)
        cache.setQueryData(key, { table, pk, viewers: [] })
      }
      if (
        event === 'presence.changed' &&
        data.table === table &&
        String(data.pk ?? '') === (pk ?? '') &&
        Array.isArray(data.viewers)
      )
        cache.setQueryData(key, data as unknown as PresenceSnapshot)
    },
    enabled && !ended
  )
  useEffect(() => {
    if (!enabled || ended) return
    let active = true
    let visible = document.visibilityState !== 'hidden'
    let connectionId: string | undefined
    let sequence = 0
    let generation = 0
    let opening = false
    let failures = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    // Every beat schedules the next one: the usual interval after a success, backoff with jitter
    // after a failure (a fixed short interval would keep knocking on a server that is recovering).
    const schedule = (delay: number) => {
      clearTimeout(timer)
      if (active && visible) timer = setTimeout(() => void heartbeat(), delay)
    }
    const heartbeat = async (rejoining = false) => {
      if (!active || !visible || opening) return
      clearTimeout(timer)
      const requestGeneration = generation
      let requestSequence = sequence
      let next: number = PRESENCE_INTERVAL_MS
      try {
        if (!connectionId) {
          opening = true
          const lease = await openPresenceLease({ table, pk })
          if (!active || !visible || generation !== requestGeneration) {
            void leavePresence({ table, pk, connectionId: lease.connectionId, sequence: 1 }).catch(
              () => undefined
            )
            return
          }
          opening = false
          connectionId = lease.connectionId
          sequence = 0
        }
        requestSequence = ++sequence
        const snapshot = await renewPresence({
          table,
          pk,
          connectionId,
          sequence: requestSequence,
          mode: focus.current.editing ? 'EDITING' : 'VIEWING',
          fieldName: focus.current.fieldName,
        })
        if (active && visible && generation === requestGeneration && sequence === requestSequence) {
          failures = 0
          // a renewal carries the snapshot too, so the poll is healthy again as well
          poll.current = { failures: 0, delay: PRESENCE_INTERVAL_MS }
          setRenewalFailed(false)
          cache.setQueryData(queryKeys.collaborationResource(table, pk ?? '', 'presence'), snapshot)
        }
      } catch (error) {
        if (!active || !visible || generation !== requestGeneration || sequence !== requestSequence)
          return
        opening = false
        setRenewalFailed(true)
        if (
          isAxiosError(error) &&
          error.response?.status === 409 &&
          error.response.data?.code === 'PRESENCE_LEASE_EXPIRED'
        ) {
          connectionId = undefined
          generation++
          // An expired lease is rejoined at once; only a rejoin that fails too backs off.
          if (!rejoining) {
            void heartbeat(true)
            return
          }
        }
        next = backoffDelay(++failures, PRESENCE_BACKOFF)
      } finally {
        schedule(next)
      }
    }
    refresh.current = () => {
      void heartbeat()
    }
    void heartbeat()
    const release = (beacon: boolean) => {
      generation++
      opening = false
      const previous = connectionId
      connectionId = undefined
      if (!previous) return
      const input = { table, pk, connectionId: previous, sequence: ++sequence }
      if (beacon)
        beaconPresence({
          ...input,
          mode: focus.current.editing ? 'EDITING' : 'VIEWING',
          fieldName: focus.current.fieldName,
        })
      else void leavePresence(input).catch(() => undefined)
    }
    const hide = () => {
      visible = false
      clearTimeout(timer)
      release(true)
    }
    const show = () => {
      visible = document.visibilityState !== 'hidden'
      void heartbeat()
    }
    const visibility = () => (document.visibilityState === 'hidden' ? hide() : show())
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      active = false
      release(false)
      refresh.current = () => undefined
      clearTimeout(timer)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [table, pk, enabled, ended, cache])
  useEffect(() => {
    refresh.current()
  }, [editing, fieldName])
  const reconnecting = enabled && !ended && (query.isError || renewalFailed)
  // the last snapshot the server gave; while reconnecting it may no longer be true, so it is not shown
  const known = enabled && !ended ? otherViewers(query.data?.viewers ?? [], userId) : []
  return {
    ...query,
    reconnecting,
    hadViewers: reconnecting && known.length > 0,
    viewers: reconnecting ? [] : known,
  }
}
