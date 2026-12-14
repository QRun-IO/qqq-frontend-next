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

// Tests for useAuditRecords and the audit API (GetAuditsForRecord process, audit table fallback)

import { beforeEach, describe, it, expect, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'

import type { QInstance, QRecord } from '@/types'
import apiClient from '@/lib/api/client'
import { AUDIT_LIMIT, AUDIT_STEP_TIMEOUT_MILLIS, getAuditRecords, auditSource, groupAuditRows } from '@/lib/api/audits'
import { useAuditRecords } from './use-audit-records'

vi.mock('@/lib/api/client', () => ({ default: { post: vi.fn(), get: vi.fn() } }))

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

function auditRow(id: number, message: string, detail?: { id: number; fieldName: string; message: string; oldValue?: string | null; newValue?: string | null }): QRecord {
  return {
    tableName: 'audit',
    values: {
      id, recordId: 7, message, timestamp: `2026-01-0${id}T10:00:00Z`, auditUserId: 3,
      ...(detail ? { 'auditDetail.id': detail.id, 'auditDetail.fieldName': detail.fieldName, 'auditDetail.message': detail.message,
        'auditDetail.oldValue': detail.oldValue ?? null, 'auditDetail.newValue': detail.newValue ?? null } : {}),
    },
    displayValues: { auditUserId: 'Alice (sample)', auditTableId: 'Record Lab' },
  }
}

const rows = [
  auditRow(2, 'Record was Edited', { id: 5, fieldName: 'title', message: 'Changed Title from "A" to "B"', oldValue: 'A', newValue: 'B' }),
  auditRow(2, 'Record was Edited', { id: 6, fieldName: 'hint', message: 'Removed "x" from Hint', oldValue: 'x' }),
  auditRow(1, 'Record was Inserted'),
]

// a block body: a function returned from beforeEach is run as a cleanup hook, and mockReset returns the mock
beforeEach(() => {
  vi.mocked(apiClient.post).mockReset()
})

describe('groupAuditRows', () => {
  it('groups detail rows into one entry per audit, keeping order and backend sentences', () => {
    const entries = groupAuditRows(rows)
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({ id: 2, user: 'Alice (sample)', action: 'UPDATE', message: 'Record was Edited', auditTableName: 'Record Lab' })
    expect(entries[0].fieldChanges.map((change) => change.message)).toEqual(['Changed Title from "A" to "B"', 'Removed "x" from Hint'])
    expect(entries[1]).toMatchObject({ id: 1, action: 'INSERT', fieldChanges: [] })
  })
})

describe('auditSource', () => {
  const base = { tables: {}, processes: {} } as unknown as QInstance
  it('prefers the process, falls back to the audit table, and reports none otherwise', () => {
    expect(auditSource({ ...base, processes: { GetAuditsForRecord: { hasPermission: true } } } as unknown as QInstance)).toBe('process')
    expect(auditSource({ ...base, processes: { GetAuditsForRecord: { hasPermission: false } }, tables: { audit: { readPermission: true } } } as unknown as QInstance)).toBe('table')
    expect(auditSource({ ...base, tables: { audit: { readPermission: false } } } as unknown as QInstance)).toBeNull()
    expect(auditSource(base)).toBeNull()
  })
})

describe('useAuditRecords', () => {
  it('runs GetAuditsForRecord for the record and groups its rows', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ type: 'COMPLETE', values: { audits: rows, distinctCount: 5 } })
    const { result } = renderHook(
      () => useAuditRecords({ source: 'process', tableName: 'recordLab', primaryKey: 7 }),
      { wrapper: createWrapper() }
    )
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.isError).toBe(false)
    expect(result.current.auditRecords).toHaveLength(2)
    expect(result.current.total).toBe(5)
    const [url, body] = vi.mocked(apiClient.post).mock.calls[0]
    expect(url).toBe('/processes/GetAuditsForRecord/init')
    expect(JSON.parse((body as FormData).get('values') as string)).toEqual({ tableName: 'recordLab', recordId: '7', isSortAscending: false, limit: 1000 })
  })

  it('gives the server longer than its 3 second default to answer in the same request', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ type: 'COMPLETE', values: { audits: rows } })
    await getAuditRecords('process', 'recordLab', 7)
    const body = vi.mocked(apiClient.post).mock.calls[0][1] as FormData
    expect(body.get('stepTimeoutMillis')).toBe(String(AUDIT_STEP_TIMEOUT_MILLIS))
    expect(AUDIT_STEP_TIMEOUT_MILLIS).toBeGreaterThan(3_000)
    expect(AUDIT_STEP_TIMEOUT_MILLIS).toBeLessThan(30_000)
  })

  it('reports a run that continues as a job as too slow, not as an empty history', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ type: 'JOB_STARTED', processUUID: 'p-1', jobUUID: 'j-1' })
    await expect(getAuditRecords('process', 'recordLab', 7)).rejects.toThrow('The audit history is taking too long to load.')
  })

  it('opens with one request, and re-sorts a complete history without asking the server again', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ type: 'COMPLETE', values: { audits: rows } })
    const wrapper = createWrapper()
    const { result, rerender } = renderHook(
      ({ ascending }) => useAuditRecords({ source: 'process', tableName: 'recordLab', primaryKey: 7, isSortAscending: ascending }),
      { wrapper, initialProps: { ascending: false } }
    )
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(apiClient.post).toHaveBeenCalledTimes(1)
    expect(result.current.auditRecords.map((entry) => entry.id)).toEqual([2, 1])
    // each audit keeps its details in their own order
    expect(result.current.auditRecords[0].fieldChanges.map((change) => change.fieldName)).toEqual(['title', 'hint'])

    rerender({ ascending: true })
    expect(result.current.isLoading).toBe(false)
    expect(result.current.auditRecords.map((entry) => entry.id)).toEqual([1, 2])
    expect(result.current.auditRecords[1].fieldChanges.map((change) => change.fieldName)).toEqual(['title', 'hint'])
    rerender({ ascending: false })
    expect(result.current.auditRecords.map((entry) => entry.id)).toEqual([2, 1])
    rerender({ ascending: true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(apiClient.post).toHaveBeenCalledTimes(1)
  })

  it('asks the server for the other order when the history was capped, because its first rows differ', async () => {
    vi.mocked(apiClient.post).mockImplementation(async (_url, body) => {
      const ascending = JSON.parse((body as FormData).get('values') as string).isSortAscending
      return { type: 'COMPLETE', values: { audits: ascending ? [auditRow(1, 'Record was Inserted')] : [auditRow(9, 'Record was Edited')], distinctCount: 5000 } }
    })
    const wrapper = createWrapper()
    const { result, rerender } = renderHook(
      ({ ascending }) => useAuditRecords({ source: 'process', tableName: 'recordLab', primaryKey: 7, isSortAscending: ascending }),
      { wrapper, initialProps: { ascending: false } }
    )
    await waitFor(() => expect(result.current.auditRecords.map((entry) => entry.id)).toEqual([9]))
    expect(result.current.total).toBe(5000)
    rerender({ ascending: true })
    await waitFor(() => expect(result.current.auditRecords.map((entry) => entry.id)).toEqual([1]))
    expect(apiClient.post).toHaveBeenCalledTimes(2)
    const body = vi.mocked(apiClient.post).mock.calls[1][1] as FormData
    expect(JSON.parse(body.get('values') as string).isSortAscending).toBe(true)
  })

  it('asks for the chosen order when it changes before anything has loaded', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ type: 'COMPLETE', values: { audits: rows } })
    const wrapper = createWrapper()
    const { result, rerender } = renderHook(
      ({ ascending, enabled }) => useAuditRecords({ source: 'process', tableName: 'recordLab', primaryKey: 7, isSortAscending: ascending, enabled }),
      { wrapper, initialProps: { ascending: false, enabled: false } }
    )
    rerender({ ascending: true, enabled: false })
    expect(apiClient.post).not.toHaveBeenCalled()
    rerender({ ascending: true, enabled: true })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(apiClient.post).toHaveBeenCalledTimes(1)
    const body = vi.mocked(apiClient.post).mock.calls[0][1] as FormData
    expect(JSON.parse(body.get('values') as string).isSortAscending).toBe(true)
  })

  it('queries the audit table joined to its details without process permission', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ records: rows })
    const { result } = renderHook(
      () => useAuditRecords({ source: 'table', tableName: 'recordLab', primaryKey: 7 }),
      { wrapper: createWrapper() }
    )
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.auditRecords[0].fieldChanges).toHaveLength(2)
    const [url, body] = vi.mocked(apiClient.post).mock.calls[0]
    expect(url).toBe('/table/audit/query')
    expect(body).toMatchObject({
      filter: { criteria: [{ fieldName: 'auditTable.name', values: ['recordLab'] }, { fieldName: 'recordId', values: ['7'] }], limit: 1000 },
      joins: [{ joinTable: 'auditTable' }, { joinTable: 'auditDetail', type: 'LEFT', select: true }],
    })
  })

  it('counts distinct audits when the fallback query reaches its row cap', async () => {
    const capped = Array.from({ length: AUDIT_LIMIT }, (_, index) => auditRow(index + 1, 'Record was Edited'))
    vi.mocked(apiClient.post).mockResolvedValueOnce({ records: capped }).mockResolvedValueOnce({ count: 1200, distinctCount: 1150 })
    const { result } = renderHook(
      () => useAuditRecords({ source: 'table', tableName: 'recordLab', primaryKey: 7, isSortAscending: true }),
      { wrapper: createWrapper() }
    )
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.total).toBe(1150)
    const query = vi.mocked(apiClient.post).mock.calls[0][1] as { filter: { orderBys: { isAscending: boolean }[] } }
    expect(query.filter.orderBys.slice(0, 2)).toMatchObject([{ isAscending: true }, { isAscending: true }])
    expect(vi.mocked(apiClient.post).mock.calls[1]).toEqual([
      '/table/audit/count',
      { filter: { criteria: [{ fieldName: 'auditTable.name', operator: 'EQUALS', values: ['recordLab'] }, { fieldName: 'recordId', operator: 'EQUALS', values: ['7'] }] } },
      { params: { includeDistinct: true } },
    ])
  })

  it('reports a process error instead of an empty history', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ type: 'ERROR', error: 'boom' })
    const { result } = renderHook(
      () => useAuditRecords({ source: 'process', tableName: 'recordLab', primaryKey: 7 }),
      { wrapper: createWrapper() }
    )
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as Error).message).toBe('boom')
  })

  it('does not load when disabled or when no audit source is available', () => {
    const disabled = renderHook(
      () => useAuditRecords({ source: 'process', tableName: 'person', primaryKey: 1, enabled: false }),
      { wrapper: createWrapper() }
    )
    const unavailable = renderHook(
      () => useAuditRecords({ source: null, tableName: 'person', primaryKey: 1 }),
      { wrapper: createWrapper() }
    )
    expect(disabled.result.current.auditRecords).toEqual([])
    expect(unavailable.result.current.auditRecords).toEqual([])
    expect(apiClient.post).not.toHaveBeenCalled()
  })
})

it('uses an available table audit capability, else the permission-filtered instance metadata', () => {
  const instance = { processes: { GetAuditsForRecord: { hasPermission: true } }, tables: { audit: { readPermission: true } } } as unknown as QInstance
  // RC.15 reports unaudited tables as unavailable, though explicit audits can exist: fall back
  expect(auditSource(instance, {})).toBe('process')
  expect(auditSource(instance, { audits: { available: false, processName: 'custom' } })).toBe('process')
  expect(auditSource({ processes: {}, tables: {} } as unknown as QInstance, { audits: { available: false } })).toBeNull()
  // fail closed: metadata without the permission flags never grants the fallback
  expect(auditSource({ processes: { GetAuditsForRecord: {} }, tables: { audit: {} } } as unknown as QInstance, {})).toBeNull()
  expect(auditSource(instance, { audits: { available: true, processName: 'custom', tableName: 'history' } })).toBe('process')
  expect(auditSource(instance, { audits: { available: true, tableName: 'history' } })).toBe('table')
})
it('routes audits to declared process and table/detail names', async () => {
  vi.mocked(apiClient.post).mockResolvedValueOnce({ type: 'COMPLETE', values: { audits: [] } })
  await getAuditRecords('process', 'person', 1, false, { audits: { available: true, processName: 'historyForRecord' } })
  expect(apiClient.post).toHaveBeenLastCalledWith('/processes/historyForRecord/init', expect.any(FormData), expect.any(Object))
  vi.mocked(apiClient.post).mockResolvedValueOnce({ records: [{ values: { id: 1, 'changes.id': 2, 'changes.fieldName': 'name' } }] })
  const history = await getAuditRecords('table', 'person', 1, false, { audits: { available: true, tableName: 'history', detailTableName: 'changes' } })
  expect(apiClient.post).toHaveBeenLastCalledWith('/table/history/query', expect.objectContaining({ joins: expect.arrayContaining([{ joinTable: 'changes', select: true, type: 'LEFT' }]) }))
  expect(history.records[0].fieldChanges[0].fieldName).toBe('name')
  vi.mocked(apiClient.post).mockResolvedValueOnce({ type: 'COMPLETE', values: { audits: [] } })
  await getAuditRecords('process', 'person', 1, false, { audits: { available: false } })
  expect(apiClient.post).toHaveBeenLastCalledWith('/processes/GetAuditsForRecord/init', expect.any(FormData), expect.any(Object))
})
