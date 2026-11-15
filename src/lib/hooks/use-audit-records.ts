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
 * @file useAuditRecords — fetches audit change history for a record.
 */

import type { TableCapabilitiesV1 } from '@/types'

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { getAuditRecords, type AuditSource } from '@/lib/api/audits'
import { HANDLES_OWN_ERRORS, queryKeys } from '@/lib/query-client'

/**
 * Options for {@link useAuditRecords}.
 */
interface UseAuditRecordsOptions {
  /** How the current user can read audits (see `auditSource`); `null` disables the query. */
  capabilities?: TableCapabilitiesV1
  source: AuditSource
  /** The audited table. */
  tableName: string
  /** The record's primary key. */
  primaryKey: string | number
  /** When false the query does not run (e.g. until the history dialog opens). */
  enabled?: boolean
  /** True for oldest first. */
  isSortAscending?: boolean
}

/**
 * Loads a record's audit history in the requested order.
 *
 * One request loads the history. Changing the order asks the server again only when it has to:
 * a history under the row cap is complete, so the other order is the same entries reversed (the
 * server sorts audits by time and id in one direction, and each audit's details always ascending)
 * and is shown at once without a request. A capped history (`total` is set) is a different first
 * 1,000 rows in each direction, so only then does the order go back to the server.
 *
 * @param options - See {@link UseAuditRecordsOptions}.
 * @returns The entries plus loading and error state (the caller renders errors).
 */
export function useAuditRecords({ source, capabilities, tableName, primaryKey, enabled = true, isSortAscending = false }: UseAuditRecordsOptions) {
  // the order the server is asked for; it follows the requested order only while that is needed
  const [serverAscending, setServerAscending] = useState(isSortAscending)
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: [...queryKeys.audits(tableName, primaryKey), serverAscending, capabilities],
    queryFn: () => getAuditRecords(source!, tableName, primaryKey, serverAscending, capabilities),
    enabled: enabled && source !== null,
    staleTime: 0,
    meta: HANDLES_OWN_ERRORS,
  })
  const complete = data !== undefined && data.total === null
  // Nothing loaded yet, or a capped history: the server sorts. (Adjusting state while rendering
  // restarts this render with the new order, before anything is shown or fetched for the old one.)
  if (serverAscending !== isSortAscending && !complete) setServerAscending(isSortAscending)
  const auditRecords = useMemo(
    () => (data ? (serverAscending === isSortAscending ? data.records : [...data.records].reverse()) : []),
    [data, serverAscending, isSortAscending]
  )

  return {
    auditRecords,
    total: data?.total ?? null,
    isLoading,
    isError,
    error,
    refetch,
  }
}
