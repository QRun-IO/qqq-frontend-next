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
 * @file query-client — TanStack Query v5 client configuration and centralized query key factory.
 */

import { QueryClient, QueryCache, MutationCache, defaultShouldDehydrateQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AxiosError, isCancel } from 'axios'

import { getErrorStatusCode, getErrorMessage } from '@/lib/utils/error-utils'

/** JavaScript's own error types (and schema errors): their messages are written for developers. */
const RUNTIME_ERROR = /^(Type|Range|Reference|Syntax|Eval|URI|Aggregate|Internal|Zod)Error$/

/** How a browser words a `fetch` that got no response (Chrome, Firefox, Safari). */
const FETCH_NO_RESPONSE = /failed to fetch|networkerror|load failed/i

/**
 * The request an error came from, as `METHOD /path`, for a banner and the console. The query
 * string is dropped, and every path segment that is not a plain word (a record id, a UUID, an
 * encoded value) becomes `{id}`, so no record data or token is shown and one endpoint has one text.
 *
 * @param error - The unknown error thrown by the query or mutation.
 * @returns The request, or `undefined` when the error carries none.
 */
function requestLine(error: unknown): string | undefined {
  const config = error instanceof AxiosError ? error.config : undefined
  if (!config?.url) return undefined
  const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(config.url)
  try {
    const { pathname } = new URL(absolute ? config.url : `${config.baseURL ?? ''}${config.url.startsWith('/') ? '' : '/'}${config.url}`, 'http://localhost')
    const path = pathname.split('/').filter(Boolean).map((segment) => (/^[A-Za-z][A-Za-z_-]{0,39}\d{0,2}$/.test(segment) ? segment : '{id}')).join('/')
    return `${config.method ? `${config.method.toUpperCase()} ` : ''}/${path}`
  } catch {
    return undefined
  }
}

/**
 * The server's own explanation of a failed request, read from the response body only (never
 * axios' generic "Request failed with status code 400", and never a non-JSON body).
 *
 * @param error - The unknown error thrown by the query or mutation.
 * @returns The message, or an empty string when the server sent none.
 */
function serverMessage(error: unknown): string {
  const body: unknown = error instanceof AxiosError ? error.response?.data : error
  return body && typeof body === 'object' ? getErrorMessage(body, '') : ''
}

/**
 * Whether a request ended without any response (the connection failed, or the request timed out).
 *
 * @param error - The unknown error thrown by the query or mutation.
 * @returns True for an axios error with no response and for a failed `fetch`.
 */
function gotNoResponse(error: unknown): boolean {
  return error instanceof AxiosError ? !error.response : error instanceof TypeError && FETCH_NO_RESPONSE.test(error.message)
}

/**
 * What the banner says about a failed query or mutation.
 *
 * @param error - The unknown error thrown by the query or mutation.
 * @param status - Its HTTP status, when it has one.
 * @param context - `'query'` or `'mutation'` — selects message wording.
 * @returns The banner's text.
 */
function failureMessage(error: unknown, status: number | undefined, context: 'query' | 'mutation'): string {
  if (status === 403) return serverMessage(error) || 'Permission denied'
  if (status === 404) return 'Resource not found'
  if (status !== undefined && status >= 500) return context === 'mutation' ? 'Server error — please try again' : 'Server error — retrying…'
  // Any other status (400, 409, 422, …): the server's own words when it sent any.
  if (status !== undefined) return serverMessage(error) || `Request failed (HTTP ${status})`

  if (gotNoResponse(error)) {
    const code = error instanceof AxiosError ? error.code : undefined
    const timedOut = code === 'ETIMEDOUT' || (code === 'ECONNABORTED' && /timeout/i.test((error as Error).message))
    return timedOut ? 'The server took too long to respond' : 'No response from the server'
  }

  // The page failed before or after the request. An error the application raised carries a
  // sentence written for the user; a runtime error's message is written for developers.
  const name = error instanceof Error ? error.name : undefined
  const written = name && RUNTIME_ERROR.test(name) ? '' : getErrorMessage(error, '')
  return written || `The page hit an unexpected error${name ? ` (${name})` : ''}`
}

/**
 * Shows one error banner for a failed query or mutation, and logs its technical detail.
 *
 * Every banner says what failed: the request (`METHOD /path`, see {@link requestLine}) or, for a
 * query that failed outside a request, the area it was loading. The banner's id is that text, so
 * the same failure repeating (a polling query that keeps failing) updates the banner already on
 * screen instead of adding one. A lost connection is one cause whichever request met it, so it
 * has one banner, which names the request that failed most recently.
 *
 * 401 responses are silently ignored — the axios interceptor already redirects
 * to login, so surfacing a toast would be redundant and confusing.
 *
 * A background request (see {@link BACKGROUND_REQUEST}) is logged the same way and shows no banner.
 *
 * @param error - The unknown error thrown by the query or mutation.
 * @param context - `'query'` or `'mutation'` — selects message wording.
 * @param queryKey - The failed query's key; only its namespace (a word from the code) is read.
 * @param background - True for a request the page made on its own; it is logged, never shown.
 */
function handleQueryError(error: unknown, context: 'query' | 'mutation', queryKey?: readonly unknown[], background = false): void {
  // A cancelled request (an axios cancel, an aborted `fetch`, or a response discarded because
  // the session ended at logout) has no result to report.
  if (isCancel(error) || (error as { name?: unknown } | null)?.name === 'AbortError') return

  const status = getErrorStatusCode(error)

  if (status === 401) {
    // Already handled by the axios interceptor (→ redirect to login).
    return
  }

  const message = failureMessage(error, status, context)
  const request = requestLine(error)
  const namespace = queryKey?.[0] === 'qqq' ? queryKey[1] : queryKey?.[0]
  const area = typeof namespace === 'string' && /^[A-Za-z][A-Za-z-]*$/.test(namespace) ? namespace : undefined
  const http = status !== undefined && !message.includes(`HTTP ${status}`) ? `HTTP ${status}` : undefined
  // `possibleValues` and `release-notes` read as "possible values" and "release notes".
  const areaWords = area?.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ').toLowerCase()
  const where = request ?? (areaWords ? `While loading ${areaWords}` : undefined)
  const description = where && http ? `${where} (${http})` : (where ?? http)

  // For a developer: no message, body, header or query string, which can carry record data.
  const code = (error as { code?: unknown } | null)?.code
  console.warn('[API] Request failed:', {
    context,
    status,
    code: typeof code === 'string' ? code : undefined,
    name: error instanceof Error ? error.name : undefined,
    request,
    area,
    ...(background ? { background } : {}),
  })
  // Nothing the person did failed, and the page works without it: no banner.
  if (background) return

  const sameForEveryRequest = status === undefined && gotNoResponse(error)
  toast.error(message, { id: `request-failed:${message}:${sameForEveryRequest ? '' : (description ?? '')}`, description })
}

/**
 * Smart retry predicate for queries (mutations are never retried automatically).
 *
 * - Never retries 4xx client errors — these are deterministic failures.
 * - Retries server errors (5xx) and network failures up to 3 times with
 *   exponential back-off capped at 30 seconds.
 *
 * @param failureCount - Number of failed attempts so far (0-indexed for retryDelay, 1-indexed here).
 * @param error - The error from the most recent attempt.
 * @returns `true` when the request should be retried, `false` to stop retrying.
 */
function smartRetry(failureCount: number, error: unknown): boolean {
  const status = getErrorStatusCode(error)
  if (status !== undefined && status >= 400 && status < 500) return false
  return failureCount < 3
}

/**
 * Exponential back-off with a 30-second ceiling.
 *
 * Delays: 1 s → 2 s → 4 s → 8 s … capped at 30 s.
 *
 * @param attemptIndex - Zero-based attempt index (0 = first retry).
 * @returns Delay in milliseconds before the next retry attempt.
 */
function exponentialBackoff(attemptIndex: number): number {
  return Math.min(1000 * 2 ** attemptIndex, 30_000)
}

/**
 * Singleton TanStack Query client shared across the application.
 *
 * Configured with conservative defaults suitable for a metadata-driven admin UI:
 * - 5-minute stale time so metadata and record lists stay fresh without excessive refetching.
 * - 10-minute GC time keeps recently visited pages snappy when navigating back.
 * - Smart query retry: never retries 4xx errors; retries server errors up to 3 times. Mutations are not retried.
 * - Global `QueryCache.onError` and `MutationCache.onError` surface toast notifications
 *   for all unhandled API errors without requiring per-call error handling, except for
 *   background requests ({@link BACKGROUND_REQUEST}), which are only logged.
 * - Pending queries are included in dehydration so SSR can pass them to the client shell.
 */
/**
 * Meta flag for queries and mutations whose component renders its own error state
 * (for example a record-not-found panel, a form error alert, or a widget's inline
 * error with a retry button). The global toast is
 * skipped for them so the user sees one accurate message instead of a generic duplicate.
 */
export const HANDLES_OWN_ERRORS = { handlesOwnErrors: true } as const

/**
 * Whether a query or mutation opted out of the global error toast.
 *
 * @param meta - The query or mutation `meta` object.
 * @returns `true` when `meta.handlesOwnErrors` is set.
 */
function handlesOwnErrors(meta: Record<string, unknown> | undefined): boolean {
  return meta?.handlesOwnErrors === true
}

/**
 * Meta flag for a request the page makes on its own, for something the page works without: a
 * poll that keeps an indicator fresh (presence, the notification bell, the jobs tray, the
 * assistant's unread count) or a write nobody asked for (noting a recently viewed record).
 *
 * The rule: a background request never raises the global error banner. The person did nothing
 * that failed and can do nothing about it, and a poll would raise the banner again on every
 * attempt. The failure is still logged to the console, and the indicator it feeds shows its own
 * quiet state or nothing until a later attempt succeeds. A request the person started (opening a
 * page, saving, running something) is never a background request.
 */
export const BACKGROUND_REQUEST = { backgroundRequest: true } as const

/**
 * Whether a query or mutation is a background request.
 *
 * @param meta - The query or mutation `meta` object.
 * @returns `true` when `meta.backgroundRequest` is set.
 */
function isBackgroundRequest(meta: Record<string, unknown> | undefined): boolean {
  return meta?.backgroundRequest === true
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // Queries that render their own error state (records, widgets) opt out with HANDLES_OWN_ERRORS;
    // background requests (polls for an indicator) are logged without a banner (BACKGROUND_REQUEST).
    onError: (error, query) => {
      if (!handlesOwnErrors(query.meta)) handleQueryError(error, 'query', query.queryKey, isBackgroundRequest(query.meta))
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (!handlesOwnErrors(mutation.meta)) handleQueryError(error, 'mutation', undefined, isBackgroundRequest(mutation.meta))
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes default
      gcTime: 1000 * 60 * 10, // 10 minutes (formerly cacheTime)
      retry: smartRetry,
      retryDelay: exponentialBackoff,
      refetchOnWindowFocus: false,
    },
    mutations: {
      // Writes are not idempotent: a failed insert/process step is never re-sent
      // automatically (a retry after a lost response would duplicate the change).
      retry: false,
    },
    dehydrate: {
      shouldDehydrateQuery: (query) =>
        defaultShouldDehydrateQuery(query) || query.state.status === 'pending',
    },
  },
})

/**
 * Centralized query key factory for all TanStack Query cache entries.
 *
 * Using a factory ensures consistent, hierarchical keys across components so that:
 * - Broad invalidations (e.g. `queryKeys.records()`) cascade to all table-scoped queries.
 * - Narrow invalidations (e.g. `queryKeys.tableRecord('order', 42)`) only bust one entry.
 *
 * Key structure (from broadest to narrowest):
 * - `['qqq']` — root namespace
 * - `['qqq', 'auth', ...]` — authentication / session queries
 * - `['qqq', 'metadata', ...]` — metadata queries (tables, processes)
 * - `['qqq', 'records', tableName, ...]` — record list and count queries
 * - `['qqq', 'processes', processName, processUUID, ...]` — process status polling
 * - `['qqq', 'widgets', widgetName, ...]` — widget data queries
 * - `['qqq', 'possibleValues', ...]` — possible-value / enum queries
 * - `['qqq', 'search', ...]` — global search queries
 * - `['qqq', 'esb', ...]` — ESB publications, triggers and counters
 */
export const queryKeys = {
  jobs: () => ['qqq', 'jobs'] as const,
  jobList: (filter: import('@/types/jobs').JobListFilter) => [...queryKeys.jobs(), 'list', filter] as const,
  jobDetail: (id: number) => [...queryKeys.jobs(), 'detail', id] as const,
  jobProgress: (id: number) => [...queryKeys.jobs(), 'progress', id] as const,
  revealOptions: (table: string, field: string) => [...queryKeys.all(), 'secured-data', 'options', table, field] as const,
  securedDataStatus: (path: string) => [...queryKeys.all(), 'secured-data', 'status', path] as const,
  /** All current-user preference queries.
   * @returns The preferences namespace.
   */
  preferences: () => [...queryKeys.all(), 'preferences'] as const,
  /** Visible preference sections.
   * @returns The section index key.
   */
  preferencesIndex: () => [...queryKeys.preferences(), 'index'] as const,
  /** One preference section.
   * @param name - Section name.
   * @returns The section key.
   */
  preferenceSection: (name: string) => [...queryKeys.preferences(), 'section', name] as const,
  /** The qa-capture extension's capability for the signed-in user.
   * @returns The capability key.
   */
  qaCaptureCapability: () => [...queryKeys.all(), 'qa-capture', 'capability'] as const,
  ediAvailable: () => ['edi', 'available'] as const,
  ediMap: (id: number) => ['edi', 'map', id] as const,
  ediTarget: (id: number) => ['edi', 'target', id] as const,
  ediGuide: (id: number) => ['edi', 'guide', id] as const,
  ediSamples: (id: number) => ['edi', 'samples', id] as const,
  collaborationRecord: (table: string, pk: string) => ['qqq', 'collaboration', 'record', table, pk] as const,
  collaborationResource: (table: string, pk: string, resource: string) => [...queryKeys.collaborationRecord(table, pk), resource] as const,
  collaborationVocabularyRoot: (table: string) => ['qqq', 'collaboration', 'tags', table] as const,
  collaborationVocabulary: (table: string, q: string) => [...queryKeys.collaborationVocabularyRoot(table), q] as const,
  collaborationMentions: (table: string, pk: string, q: string) => [...queryKeys.collaborationRecord(table, pk), 'mentions', q] as const,
  collaborationHistory: (id: number) => ['qqq', 'collaboration', 'history', id] as const,

  collaborationAvailable: () => ['qqq', 'collaboration', 'available'] as const,
  collaborationFavorites: () => ['qqq', 'collaboration', 'favorites'] as const,
  collaborationToggle: () => ['qqq', 'collaboration', 'toggle'] as const,
  collaborationRecentsRoot: () => ['qqq', 'collaboration', 'recents'] as const,
  collaborationRecents: (limit: number) => ['qqq', 'collaboration', 'recents', limit] as const,
  uiApiVersion: () => ['qqq', 'uiApiVersion'] as const,
  helpSearch: (q: string) => ['qqq', 'helpSearch', q] as const,
  /**
   * Root namespace key shared by all QQQ queries.
   *
   * @returns The root query key tuple.
   */
  all: () => ['qqq'] as const,

  // Auth
  /**
   * Key for auth-scoped queries.
   *
   * @returns The auth namespace query key tuple.
   */
  auth: () => [...queryKeys.all(), 'auth'] as const,
  /**
   * Key for the current session metadata (e.g. user info, permissions).
   *
   * @returns The auth metadata query key tuple.
   */
  authMeta: () => [...queryKeys.auth(), 'metadata'] as const,

  // Metadata
  /**
   * Key for all metadata queries.
   *
   * @returns The metadata namespace query key tuple.
   */
  metadata: () => [...queryKeys.all(), 'metadata'] as const,
  /**
   * Key for the full application metadata payload (all tables + processes).
   *
   * @returns The full metadata query key tuple.
   */
  metadataAll: () => [...queryKeys.metadata(), 'all'] as const,
  /**
   * Key for a single table's metadata.
   *
   * @param tableName - Backend table name (e.g. `"order"`).
   * @returns The table metadata query key tuple.
   */
  tableMetadata: (tableName: string) =>
    [...queryKeys.metadata(), 'table', tableName] as const,
  /**
   * Key for a single process's metadata.
   *
   * @param processName - Backend process name (e.g. `"importOrders"`).
   * @returns The process metadata query key tuple.
   */
  processMetadata: (processName: string) =>
    [...queryKeys.metadata(), 'process', processName] as const,

  // Records
  /**
   * Key for all record queries (parent of all table record keys).
   *
   * @returns The records namespace query key tuple.
   */
  records: () => [...queryKeys.all(), 'records'] as const,
  /**
   * Key for all records belonging to a specific table.
   *
   * @param tableName - Backend table name.
   * @returns The table records query key tuple.
   */
  tableRecords: (tableName: string) => [...queryKeys.records(), tableName] as const,
  /**
   * Key for a single record identified by its primary key.
   *
   * @param tableName - Backend table name.
   * @param id - Primary key value (string or number).
   * @returns The single record query key tuple.
   */
  tableRecord: (tableName: string, id: string | number) =>
    [...queryKeys.tableRecords(tableName), String(id)] as const,
  /**
   * Key for a count query scoped to a specific filter.
   *
   * @param tableName - Backend table name.
   * @param filterHash - Stable serialized representation of the active filter.
   * @returns The count query key tuple.
   */
  tableCount: (tableName: string, filterHash: string) =>
    [...queryKeys.tableRecords(tableName), 'count', filterHash] as const,

  // Processes
  /**
   * Key for all process queries (parent of all process status keys).
   *
   * @returns The processes namespace query key tuple.
   */
  processes: () => [...queryKeys.all(), 'processes'] as const,
  /**
   * Key for a process job status poll.
   *
   * Includes both `processUUID` and `jobUUID` so each async job gets its own
   * cache slot and polling interval, preventing stale data from a prior job
   * bleeding into a new submission.
   *
   * @param processName - Backend process name.
   * @param processUUID - Server-assigned session UUID for the process instance.
   * @param jobUUID - Server-assigned UUID for the specific async job being polled.
   * @returns The process status query key tuple.
   */
  processStatus: (processName: string, processUUID: string, jobUUID: string) =>
    [...queryKeys.processes(), processName, processUUID, 'status', jobUUID] as const,

  // Widgets
  /**
   * Key for all widget data queries (parent of all widget keys).
   *
   * @returns The widgets namespace query key tuple.
   */
  widgets: () => [...queryKeys.all(), 'widgets'] as const,
  /**
   * Key for a widget's data payload.
   *
   * Parameter keys are sorted alphabetically before inclusion so that
   * `{ b: 2, a: 1 }` and `{ a: 1, b: 2 }` produce the same cache entry (LOW-2).
   *
   * @param widgetName - Backend widget name.
   * @param params - Optional arbitrary query parameters forwarded to the widget API.
   * @returns The widget data query key tuple.
   */
  widgetData: (widgetName: string, params?: Record<string, unknown>) =>
    [...queryKeys.widgets(), widgetName, params ? Object.fromEntries(Object.entries(params).sort()) : undefined] as const,

  // Possible Values
  /**
   * Key for all possible-value queries (parent of all PV keys).
   *
   * @returns The possible values namespace query key tuple.
   */
  possibleValues: () => [...queryKeys.all(), 'possibleValues'] as const,
  /**
   * Key for a field's possible-value list, optionally filtered by a search term.
   *
   * @param tableName - Backend table name.
   * @param fieldName - Field whose enum/possible values are being fetched.
   * @param searchTerm - Optional type-ahead search string.
   * @param formValues - Optional current form values a dependent filter reads.
   * @returns The possible values query key tuple.
   */
  tablePossibleValues: (tableName: string, fieldName: string, searchTerm?: string, formValues?: Record<string, unknown>) =>
    [...queryKeys.possibleValues(), 'table', tableName, fieldName, searchTerm, ...(formValues ? [formValues] : [])] as const,

  // Audits
  /**
   * Key for the audit log of a specific record.
   *
   * Scoped under the record key so invalidating the record also invalidates its audits.
   *
   * @param tableName - Backend table name.
   * @param primaryKey - Primary key of the record.
   * @returns The audits query key tuple.
   */
  audits: (tableName: string, primaryKey: string | number) =>
    [...queryKeys.tableRecord(tableName, primaryKey), 'audits'] as const,

  // Developer mode
  /**
   * Key for a record's developer data (record plus associated scripts).
   *
   * Scoped under the record key so invalidating the record also invalidates it.
   *
   * @param tableName - Backend table name.
   * @param primaryKey - Primary key of the record.
   * @returns The record developer query key tuple.
   */
  recordDeveloper: (tableName: string, primaryKey: string | number) =>
    [...queryKeys.tableRecord(tableName, primaryKey), 'developer'] as const,
  /**
   * Key for the run logs of one revision of a record's associated script.
   *
   * @param tableName - Backend table name.
   * @param primaryKey - Primary key of the record.
   * @param fieldName - Associated-script field.
   * @param scriptRevisionId - Revision whose logs are read.
   * @returns The associated script logs query key tuple.
   */
  associatedScriptLogs: (tableName: string, primaryKey: string | number, fieldName: string, scriptRevisionId: string | number) =>
    [...queryKeys.recordDeveloper(tableName, primaryKey), 'logs', fieldName, String(scriptRevisionId)] as const,
  /**
   * Key for the revisions of a script (scoped under the revision table's records).
   *
   * @param scriptId - Script id.
   * @returns The script revisions query key tuple.
   */
  scriptRevisions: (scriptId: string | number) =>
    [...queryKeys.tableRecords('scriptRevision'), 'script', String(scriptId)] as const,
  /**
   * Key for the files of one script revision.
   *
   * @param scriptRevisionId - Revision id.
   * @returns The script revision files query key tuple.
   */
  scriptRevisionFiles: (scriptRevisionId: string | number) =>
    [...queryKeys.tableRecords('scriptRevisionFile'), 'revision', String(scriptRevisionId)] as const,
  /**
   * Key for the pre-defined files of a script type.
   *
   * @param scriptTypeId - Script type id.
   * @returns The script type file schema query key tuple.
   */
  scriptTypeFileSchemas: (scriptTypeId: string | number) =>
    [...queryKeys.tableRecords('scriptTypeFileSchema'), 'scriptType', String(scriptTypeId)] as const,
  /**
   * Key for the run logs of one script revision, read from the script log table.
   *
   * @param scriptRevisionId - Revision id.
   * @returns The script logs query key tuple.
   */
  scriptLogs: (scriptRevisionId: string | number) =>
    [...queryKeys.tableRecords('scriptLog'), 'revision', String(scriptRevisionId)] as const,
  /**
   * Key for how a script type is tested (its tester's input and output fields).
   *
   * @param scriptTypeId - Script type id.
   * @returns The script test details query key tuple.
   */
  scriptTestDetails: (scriptTypeId: string | number) =>
    [...queryKeys.all(), 'scriptTestDetails', String(scriptTypeId)] as const,
  /**
   * Key for the choices of one field of a table, loaded once (small enum sources such as
   * the script revision's API name and version).
   *
   * @param tableName - Backend table name.
   * @param fieldName - Field name.
   * @returns The field choices query key tuple.
   */
  fieldChoices: (tableName: string, fieldName: string) =>
    [...queryKeys.all(), 'fieldChoices', tableName, fieldName] as const,
  /**
   * Key for the application APIs that expose a table.
   *
   * @param tableName - Backend table name.
   * @returns The table APIs query key tuple.
   */
  tableApis: (tableName: string) => [...queryKeys.all(), 'apis', 'table', tableName] as const,
  /**
   * Key for the versions of one application API.
   *
   * @param apiPath - The API's base path.
   * @returns The API versions query key tuple.
   */
  apiVersions: (apiPath: string) => [...queryKeys.all(), 'apis', 'versions', apiPath] as const,
  /**
   * Key for one table's OpenAPI spec in one application API version.
   *
   * @param apiPath - The API's base path.
   * @param version - The API version.
   * @param tableName - Backend table name.
   * @returns The table spec query key tuple.
   */
  apiTableSpec: (apiPath: string, version: string, tableName: string) => [...queryKeys.all(), 'apis', 'spec', apiPath, version, tableName] as const,
  /**
   * Key for a record's developer panels (contributed by developer panel providers).
   *
   * @param tableName - Backend table name.
   * @param primaryKey - Record identifier.
   * @returns The developer panels query key tuple.
   */
  recordDeveloperPanels: (tableName: string, primaryKey: string | number) => [...queryKeys.all(), 'developerPanels', tableName, String(primaryKey)] as const,

  /** Personal task and assignment summary.
   * @returns Work key.
   */
  collaborationMyWork: () => ['qqq', 'collaboration', 'my-work'] as const,

  // Alerts
  /**
   * Key for all Alerts queries (the Alerts qbit's bell and record panel).
   *
   * @returns The Alerts namespace query key tuple.
   */
  alerts: () => [...queryKeys.all(), 'alerts'] as const,
  /**
   * Key for the bell's inbox summary (also the Alerts feature probe).
   *
   * @returns The inbox summary query key tuple.
   */
  alertsInbox: () => [...queryKeys.alerts(), 'inbox'] as const,
  /**
   * Key for the pages of the notifications page (`/alerts/inbox`); with a filter, one page.
   *
   * @param filter - The page's filter (omit for every page).
   * @returns The inbox page query key tuple.
   */
  alertsInboxPage: (filter?: object) => (filter ? ([...queryKeys.alerts(), 'inboxPage', filter] as const) : ([...queryKeys.alerts(), 'inboxPage'] as const)),
  /**
   * Key for a record's "Open alerts" panel.
   *
   * @param tableName - Backend table name.
   * @param primaryKey - Record identifier.
   * @returns The record panel query key tuple.
   */
  alertsRecordPanel: (tableName: string, primaryKey: string | number) => [...queryKeys.alerts(), 'recordPanel', tableName, String(primaryKey)] as const,

  // ESB
  /**
   * Key for all ESB queries.
   *
   * @returns The ESB namespace query key tuple.
   */
  esb: () => [...queryKeys.all(), 'esb'] as const,
  /**
   * Key for a table's ESB publications and subscribers.
   *
   * @param tableName - Backend table name.
   * @returns The table ESB query key tuple.
   */
  esbTable: (tableName: string) => [...queryKeys.esb(), 'table', tableName] as const,
  /**
   * Key for a process's ESB publications and triggers.
   *
   * @param processName - Backend process name.
   * @returns The process ESB query key tuple.
   */
  esbProcess: (processName: string) => [...queryKeys.esb(), 'process', processName] as const,
  /**
   * Key for the ESB overview of every provider, destination and trigger.
   *
   * @returns The overview query key tuple.
   */
  esbOverview: () => [...queryKeys.esb(), 'overview'] as const,
  /**
   * Key for one page of messages browsed from a destination's queue or a trigger's dead letters.
   *
   * @param kind - `destination` or `deadLetters`.
   * @param name - The destination or trigger name.
   * @param offset - Messages skipped before the page.
   * @returns The message page query key tuple.
   */
  esbMessages: (kind: 'destination' | 'deadLetters', name: string, offset: number) =>
    [...queryKeys.esb(), 'messages', kind, name, offset] as const,

  /** Analysis namespace for a table.
   * @param table - Metadata table name.
   * @returns The query key.
   */
  dataAnalysis: (table: string) => [...queryKeys.all(), 'data-analysis', table] as const,

  // SQL Workbench
  /**
   * Key for all SQL Workbench queries.
   *
   * @returns The SQL Workbench namespace query key tuple.
   */
  sqlWorkbench: () => [...queryKeys.all(), 'sqlWorkbench'] as const,
  /**
   * Key for the caller's workbench capabilities (permissions, limits, backends).
   *
   * @returns The capabilities query key tuple.
   */
  sqlWorkbenchCapabilities: () => [...queryKeys.sqlWorkbench(), 'capabilities'] as const,
  /**
   * Key for a backend's schema (autocomplete).
   *
   * @param backendName - Target backend.
   * @returns The schema query key tuple.
   */
  sqlWorkbenchSchema: (backendName: string) => [...queryKeys.sqlWorkbench(), 'schema', backendName] as const,
  /**
   * Key for a notebook list.
   *
   * @param scope - The caller's own or the shared library.
   * @returns The notebook list query key tuple.
   */
  sqlNotebooks: (scope: 'mine' | 'shared') => [...queryKeys.sqlWorkbench(), 'notebooks', scope] as const,
  /**
   * Key for one notebook.
   *
   * @param id - Notebook id.
   * @returns The notebook query key tuple.
   */
  sqlNotebook: (id: number) => [...queryKeys.sqlWorkbench(), 'notebook', id] as const,
  /**
   * Key for a notebook's versions.
   *
   * @param id - Notebook id.
   * @returns The versions query key tuple.
   */
  sqlNotebookVersions: (id: number) => [...queryKeys.sqlNotebook(id), 'versions'] as const,
  /**
   * Key for a notebook's pinned results.
   *
   * @param id - Notebook id.
   * @returns The snapshots query key tuple.
   */
  sqlNotebookSnapshots: (id: number) => [...queryKeys.sqlNotebook(id), 'snapshots'] as const,
  /**
   * Key for the caller's execution history.
   *
   * @returns The history query key tuple.
   */
  sqlHistory: () => [...queryKeys.sqlWorkbench(), 'history'] as const,

  /** Release notes namespace.
   * @returns The namespace key.
   */
  releaseNotes: () => [...queryKeys.all(), 'release-notes'] as const,
  /** Release history pages.
   * @returns The history key.
   */
  releaseNotesPages: () => [...queryKeys.releaseNotes(), 'pages'] as const,
  /** Unread release summary.
   * @returns The summary key.
   */
  releaseNotesSummary: () => [...queryKeys.releaseNotes(), 'summary'] as const,

  // Search
  /**
   * Key for all global search queries.
   *
   * @returns The search namespace query key tuple.
   */
  search: () => [...queryKeys.all(), 'search'] as const,
  /**
   * Key for a record search result set (`POST /search`).
   *
   * @param searchTerm - The trimmed search term.
   * @param tableNames - The searched tables.
   * @param limitPerTable - Maximum records per table.
   * @param offset - Records skipped per table.
   * @param sort - Requested order.
   * @param suggest - Whether to use the optional typeahead provider.
   * @returns The record search query key tuple.
   */
  recordSearch: (searchTerm: string, tableNames: string[], limitPerTable: number, offset = 0, sort = 'relevance', suggest = false) =>
    [...queryKeys.search(), 'records', searchTerm, tableNames, limitPerTable, offset, sort, ...(suggest ? ['suggest'] : [])] as const,
}
