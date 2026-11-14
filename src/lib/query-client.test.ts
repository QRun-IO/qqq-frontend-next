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

// Tests for the query key factory and the global error banner

import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { AxiosError, AxiosHeaders, CanceledError, type InternalAxiosRequestConfig } from 'axios'
import { Toaster, toast } from 'sonner'

import { BACKGROUND_REQUEST, HANDLES_OWN_ERRORS, queryClient, queryKeys } from './query-client'

describe('queryKeys factory', () => {
  it('all() returns root key', () => {
    expect(queryKeys.all()).toEqual(['qqq'])
  })

  it('auth() is scoped under all', () => {
    expect(queryKeys.auth()).toEqual(['qqq', 'auth'])
  })

  it('authMeta() extends auth', () => {
    expect(queryKeys.authMeta()).toEqual(['qqq', 'auth', 'metadata'])
  })

  it('metadata() is scoped under all', () => {
    expect(queryKeys.metadata()).toEqual(['qqq', 'metadata'])
  })

  it('metadataAll() extends metadata', () => {
    expect(queryKeys.metadataAll()).toEqual(['qqq', 'metadata', 'all'])
  })

  it('tableMetadata(name) includes table name', () => {
    expect(queryKeys.tableMetadata('person')).toEqual(['qqq', 'metadata', 'table', 'person'])
  })

  it('processMetadata(name) includes process name', () => {
    expect(queryKeys.processMetadata('bulkImport')).toEqual(['qqq', 'metadata', 'process', 'bulkImport'])
  })

  it('records() is scoped under all', () => {
    expect(queryKeys.records()).toEqual(['qqq', 'records'])
  })

  it('tableRecords(name) includes table name', () => {
    expect(queryKeys.tableRecords('order')).toEqual(['qqq', 'records', 'order'])
  })

  it('tableRecord(name, id) includes id', () => {
    expect(queryKeys.tableRecord('order', 42)).toEqual(['qqq', 'records', 'order', '42'])
  })

  it('tableRecord uses one key for numeric and route (string) primary keys', () => {
    // a save invalidates with the saved numeric key; the record view keys by the route string
    expect(queryKeys.tableRecord('order', 42)).toEqual(queryKeys.tableRecord('order', '42'))
  })

  it('tableCount includes filter hash', () => {
    expect(queryKeys.tableCount('person', 'abc123')).toEqual(['qqq', 'records', 'person', 'count', 'abc123'])
  })

  it('processes() is scoped under all', () => {
    expect(queryKeys.processes()).toEqual(['qqq', 'processes'])
  })

  it('processStatus includes all identifiers', () => {
    expect(queryKeys.processStatus('myProc', 'uuid-1', 'job-1')).toEqual([
      'qqq', 'processes', 'myProc', 'uuid-1', 'status', 'job-1',
    ])
  })

  it('widgetData includes widget name and params', () => {
    const params = { date: '2025-01' }
    expect(queryKeys.widgetData('statsWidget', params)).toEqual(['qqq', 'widgets', 'statsWidget', params])
  })

  it('widgetData without params', () => {
    expect(queryKeys.widgetData('simpleWidget')).toEqual(['qqq', 'widgets', 'simpleWidget', undefined])
  })

  it('tablePossibleValues includes all parts', () => {
    expect(queryKeys.tablePossibleValues('order', 'status', 'act')).toEqual([
      'qqq', 'possibleValues', 'table', 'order', 'status', 'act',
    ])
  })

  it('audits extends tableRecord', () => {
    expect(queryKeys.audits('person', 1)).toEqual(['qqq', 'records', 'person', '1', 'audits'])
  })

  it('recordSearch includes the term, tables, limit, offset and order', () => {
    expect(queryKeys.recordSearch('Alice', ['person'], 5)).toEqual(['qqq', 'search', 'records', 'Alice', ['person'], 5, 0, 'relevance'])
    expect(queryKeys.recordSearch('Alice', ['person'], 25, 50, 'recent')).toEqual(['qqq', 'search', 'records', 'Alice', ['person'], 25, 50, 'recent'])
  })

  it('keys are distinct across different entities', () => {
    const k1 = JSON.stringify(queryKeys.tableMetadata('person'))
    const k2 = JSON.stringify(queryKeys.tableMetadata('order'))
    expect(k1).not.toBe(k2)
  })
})

/**
 * An axios error as the API client rejects with it. Its request carries a token, a body and a
 * query string, none of which may reach a banner or the console.
 *
 * @param request - The request's method and URL (relative to the `/qqq/v1` base).
 * @param response - The response's status and body; omit for a request that got no response.
 * @param code - The axios error code.
 * @returns The error.
 */
function axiosError(request: { method: string; url: string }, response?: { status: number; data?: unknown }, code = response ? 'ERR_BAD_REQUEST' : 'ERR_NETWORK'): AxiosError {
  const config = { ...request, baseURL: '/qqq/v1', headers: new AxiosHeaders({ Authorization: 'Bearer secret-token' }), data: '{"name":"Private Person"}' } as InternalAxiosRequestConfig
  const message = code === 'ECONNABORTED' ? 'timeout of 30000ms exceeded' : response ? `Request failed with status code ${response.status}` : 'Network Error'
  return new AxiosError(message, code, config, {}, response ? { ...response, data: response.data, statusText: '', headers: {}, config } : undefined)
}

/**
 * Fails a query through the shared client, as a component's `useQuery` would.
 *
 * @param error - What the query function rejects with.
 * @param queryKey - The query's key.
 * @param meta - The query's meta.
 */
async function failQuery(error: unknown, queryKey: readonly unknown[] = queryKeys.tableRecords('order'), meta?: Record<string, unknown>): Promise<void> {
  await queryClient.fetchQuery({ queryKey, queryFn: () => Promise.reject(error), retry: false, staleTime: 0, meta }).catch(() => undefined)
}

/**
 * Fails a mutation through the shared client, as a component's `useMutation` would.
 *
 * @param error - What the mutation function rejects with.
 * @param meta - The mutation's meta.
 */
async function failMutation(error: unknown, meta?: Record<string, unknown>): Promise<void> {
  await queryClient.getMutationCache().build(queryClient, { mutationFn: () => Promise.reject(error), meta }).execute(undefined).catch(() => undefined)
}

describe('global error banner', () => {
  const QUERY = { method: 'post', url: '/table/order/query?filter=%7B%22name%22%3A%22Private%20Person%22%7D' }
  const banner = vi.spyOn(toast, 'error')
  const warn = vi.spyOn(console, 'warn')

  /**
   * The banners requested so far.
   *
   * @returns Each banner's text and description.
   */
  const banners = () => banner.mock.calls.map(([message, options]) => [message, options?.description])

  /**
   * The banners on screen.
   *
   * @returns Each banner's text.
   */
  const shown = () => Array.from(document.querySelectorAll('[data-sonner-toast]')).map((element) => element.textContent)

  beforeEach(() => {
    banner.mockClear()
    warn.mockClear().mockImplementation(() => undefined)
  })

  afterEach(() => {
    cleanup()
    toast.dismiss()
    queryClient.clear()
  })

  it('says the server did not respond, and which request it was, without the query string', async () => {
    await failQuery(axiosError(QUERY))
    expect(banners()).toEqual([['No response from the server', 'POST /qqq/v1/table/order/query']])
  })

  it('says the server took too long when the request timed out', async () => {
    await failQuery(axiosError({ method: 'get', url: '/jobs' }, undefined, 'ECONNABORTED'))
    expect(banners()).toEqual([['The server took too long to respond', 'GET /qqq/v1/jobs']])
  })

  it('says the server did not respond when a fetch fails', async () => {
    await failQuery(new TypeError('Failed to fetch'), ['qqq', 'realtime', 'subscription-7'])
    await failQuery(new TypeError('Load failed'), queryKeys.tablePossibleValues('order', 'customerId', 'Private Person'))
    expect(banners()).toEqual([
      ['No response from the server', 'While loading realtime'],
      ['No response from the server', 'While loading possible values'],
    ])
  })

  it("shows the server's own message for an unexpected status", async () => {
    await failMutation(axiosError({ method: 'post', url: '/table/order' }, { status: 409, data: { error: 'This order was changed by someone else.' } }))
    expect(banners()).toEqual([['This order was changed by someone else.', 'POST /qqq/v1/table/order (HTTP 409)']])
  })

  it('names the status when the server sent no message, never a non-JSON body', async () => {
    await failMutation(axiosError({ method: 'put', url: '/table/order/42' }, { status: 413, data: '<html>Request Entity Too Large</html>' }))
    await failQuery(axiosError(QUERY, { status: 400 }))
    expect(banners()).toEqual([
      ['Request failed (HTTP 413)', 'PUT /qqq/v1/table/order/{id}'],
      ['Request failed (HTTP 400)', 'POST /qqq/v1/table/order/query'],
    ])
  })

  it('keeps the 403, 404 and 5xx wording and adds the request', async () => {
    await failQuery(axiosError({ method: 'get', url: '/table/order/42' }, { status: 403, data: { error: 'Permission denied.' } }))
    await failQuery(axiosError({ method: 'get', url: '/table/order/43' }, { status: 403, data: '<html>Forbidden</html>' }))
    await failQuery(axiosError({ method: 'get', url: '/table/order/42' }, { status: 404 }))
    await failQuery(axiosError({ method: 'get', url: '/metaData' }, { status: 502 }))
    await failMutation(axiosError({ method: 'post', url: '/table/order' }, { status: 500 }))
    expect(banners()).toEqual([
      ['Permission denied.', 'GET /qqq/v1/table/order/{id} (HTTP 403)'],
      ['Permission denied', 'GET /qqq/v1/table/order/{id} (HTTP 403)'],
      ['Resource not found', 'GET /qqq/v1/table/order/{id} (HTTP 404)'],
      ['Server error — retrying…', 'GET /qqq/v1/metaData (HTTP 502)'],
      ['Server error — please try again', 'POST /qqq/v1/table/order (HTTP 500)'],
    ])
  })

  it('masks every path segment that is not a plain word, and reads an absolute URL by its path', async () => {
    await failQuery(axiosError({ method: 'get', url: '/jobs/3f2b8c1e-9d4a-4c6b-8e21-5a7d9c0b1f33/progress' }, { status: 409 }))
    await failQuery(axiosError({ method: 'get', url: '/table/person/private.person%40example.com' }, { status: 409 }))
    await failQuery(axiosError({ method: 'get', url: 'https://files.example.com/download/abc123def456?signature=secret-token#part' }, { status: 409 }))
    expect(banners().map(([, description]) => description)).toEqual([
      'GET /qqq/v1/jobs/{id}/progress',
      'GET /qqq/v1/table/person/{id}',
      'GET /download/{id}',
    ])
  })

  it("shows an application error's own sentence, and only the type of a runtime error", async () => {
    await failQuery(new Error('Invalid audit response'))
    await failQuery(new TypeError("Cannot read properties of undefined (reading 'Private Person')"), ['qqq', 'search', 'records', 'Private Person'])
    await failMutation('not an error object')
    await failMutation(undefined)
    expect(banners()).toEqual([
      ['Invalid audit response', 'While loading records'],
      ['The page hit an unexpected error (TypeError)', 'While loading search'],
      ['not an error object', undefined],
      ['The page hit an unexpected error', undefined],
    ])
  })

  it('shows one banner for a failure that repeats, and another for a different failure', async () => {
    render(React.createElement(Toaster))

    // a polling query failing on every attempt
    for (let attempt = 0; attempt < 3; attempt++) await act(() => failQuery(axiosError(QUERY, { status: 400 })))
    await waitFor(() => expect(shown()).toHaveLength(1))
    expect(shown()[0]).toContain('Request failed (HTTP 400)')

    // the same status from another endpoint is a different failure; sonner shows banners in
    // the order they were requested, so by now all three repeats have been applied
    await act(() => failQuery(axiosError({ method: 'get', url: '/jobs' }, { status: 400 }), queryKeys.jobs()))
    await waitFor(() => expect(shown()).toHaveLength(2))

    expect(banner).toHaveBeenCalledTimes(4)
    expect(new Set(banner.mock.calls.map(([, options]) => options?.id)).size).toBe(2)
  })

  it('shows one banner for a lost connection, whichever requests met it', async () => {
    render(React.createElement(Toaster))
    await act(() => failQuery(axiosError(QUERY)))
    await act(() => failQuery(axiosError({ method: 'get', url: '/jobs' }), queryKeys.jobs()))
    await act(() => failQuery(axiosError({ method: 'get', url: '/alerts/inbox/summary' }), queryKeys.alertsInbox()))

    // the banner names the request that failed most recently
    await waitFor(() => expect(shown()[0]).toContain('GET /qqq/v1/alerts/inbox/summary'))
    expect(shown()).toHaveLength(1)
    expect(shown()[0]).toContain('No response from the server')
  })

  it('stays silent for a cancelled request, a 401 and a query that shows its own error', async () => {
    await failQuery(new CanceledError('canceled'))
    await failQuery(new DOMException('The operation was aborted.', 'AbortError'))
    await failQuery(axiosError({ method: 'get', url: '/metaData' }, { status: 401, data: { error: 'Session expired' } }))
    await failMutation(axiosError({ method: 'post', url: '/table/order' }, { status: 401 }))
    await failQuery(axiosError(QUERY), queryKeys.tableRecords('order'), HANDLES_OWN_ERRORS)
    expect(banner).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('shows no banner for a background request, whatever failed, and still logs it', async () => {
    const PRESENCE = { method: 'get', url: '/qbit/collaboration/presence?table=order' }
    const recovering = { status: 503, data: { error: 'Presence is recovering; active viewers are rejoining. Please retry.' } }
    await failQuery(axiosError(PRESENCE, recovering), queryKeys.collaborationResource('order', '', 'presence'), BACKGROUND_REQUEST)
    await failQuery(axiosError(PRESENCE), queryKeys.collaborationResource('order', '', 'presence'), BACKGROUND_REQUEST)
    await failQuery(axiosError(PRESENCE, { status: 403, data: { error: 'Not yours' } }), queryKeys.collaborationResource('order', '', 'presence'), BACKGROUND_REQUEST)
    await failMutation(axiosError({ method: 'post', url: '/qbit/collaboration/recents' }, recovering), BACKGROUND_REQUEST)
    render(React.createElement(Toaster))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

    expect(banner).not.toHaveBeenCalled()
    expect(shown()).toEqual([])
    expect(warn.mock.calls).toEqual([
      ['[API] Request failed:', { context: 'query', status: 503, code: 'ERR_BAD_REQUEST', name: 'AxiosError', request: 'GET /qqq/v1/qbit/collaboration/presence', area: 'collaboration', background: true }],
      ['[API] Request failed:', { context: 'query', status: undefined, code: 'ERR_NETWORK', name: 'AxiosError', request: 'GET /qqq/v1/qbit/collaboration/presence', area: 'collaboration', background: true }],
      ['[API] Request failed:', { context: 'query', status: 403, code: 'ERR_BAD_REQUEST', name: 'AxiosError', request: 'GET /qqq/v1/qbit/collaboration/presence', area: 'collaboration', background: true }],
      ['[API] Request failed:', { context: 'mutation', status: 503, code: 'ERR_BAD_REQUEST', name: 'AxiosError', request: 'POST /qqq/v1/qbit/collaboration/recents', area: undefined, background: true }],
    ])
  })

  it('still shows the banner for the same failure of a request the person started', async () => {
    const recovering = { status: 503, data: { error: 'Presence is recovering; active viewers are rejoining. Please retry.' } }
    await failQuery(axiosError({ method: 'get', url: '/qbit/collaboration/presence?table=order' }, recovering), queryKeys.collaborationResource('order', '', 'presence'))
    expect(banners()).toEqual([['Server error — retrying…', 'GET /qqq/v1/qbit/collaboration/presence (HTTP 503)']])
  })

  it('logs the technical detail once per failure, without message, body, headers or query string', async () => {
    await failQuery(axiosError(QUERY, { status: 409, data: { error: 'Private Person is locked', record: { name: 'Private Person' } } }))
    await failQuery(axiosError(QUERY))

    expect(warn.mock.calls).toEqual([
      ['[API] Request failed:', { context: 'query', status: 409, code: 'ERR_BAD_REQUEST', name: 'AxiosError', request: 'POST /qqq/v1/table/order/query', area: 'records' }],
      ['[API] Request failed:', { context: 'query', status: undefined, code: 'ERR_NETWORK', name: 'AxiosError', request: 'POST /qqq/v1/table/order/query', area: 'records' }],
    ])
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Private|secret-token|filter/)
    expect(JSON.stringify(banners()[1])).not.toMatch(/Private|secret-token|filter/)
  })
})
