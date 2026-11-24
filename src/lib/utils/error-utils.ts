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
 * @file error-utils — shared utilities for inspecting and extracting information from error objects.
 */

import { AxiosError } from 'axios'

/**
 * Extracts an HTTP status code from an error, if available.
 *
 * Handles two common error shapes:
 * - `AxiosError` — reads `error.response.status`
 * - Plain objects with a numeric `status` property (e.g. fetch Response wrappers)
 *
 * Returns `undefined` for any other error shape, including non-object errors and null.
 *
 * @param error - The unknown error value thrown or caught.
 * @returns The HTTP status code, or `undefined` if none can be determined.
 */
export function getErrorStatusCode(error: unknown): number | undefined {
  if (!error) return undefined

  if (error instanceof AxiosError) {
    return error.response?.status
  }

  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as Record<string, unknown>).status
    if (typeof status === 'number') return status
  }

  return undefined
}

/**
 * Returns the user-facing message for an error, preferring the QQQ backend's
 * `userFacingError` or `error` response body over the generic transport message
 * (for example "Request failed with status code 400"). A bad request that carries no such text
 * but names fields (`fieldErrors`) reads as what it says about them.
 *
 * @param error - The unknown error thrown by an API call.
 * @param fallback - Message used when no text can be extracted.
 * @returns The most specific message available.
 */
export function getErrorMessage(error: unknown, fallback = 'An unexpected error occurred.'): string {
  const body: unknown = error instanceof AxiosError ? error.response?.data : error
  if (body && typeof body === 'object') {
    // userFacingError and error first: they are the messages users have always seen; message
    // (UI API 1.6.0) repeats error, so it only matters when a body carries nothing else.
    for (const key of ['userFacingError', 'error', 'message'] as const) {
      const text = (body as Record<string, unknown>)[key]
      if (typeof text === 'string' && text.trim()) return text
    }
  }
  const named = serverFieldErrors(error)
  if (named.length > 0) return fieldErrorSentence(named)
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return fallback
}

/**
 * Explains why a single record could not be loaded, worded like the Material dashboard.
 *
 * @param tableLabel - The table's label.
 * @param recordId - The requested primary key.
 * @param error - The load error.
 * @returns A sentence for the page.
 */
export function recordLoadFailure(tableLabel: string, recordId: string | number, error: unknown): string {
  const status = getErrorStatusCode(error)
  if (status === 404) return `${tableLabel} ${recordId} could not be found.`
  if (status === 403) return `You do not have permission to view ${tableLabel} records`
  return getErrorMessage(error, `Failed to load ${tableLabel} ${recordId}`)
}

/**
 * The backend's own messages when a record write was refused (see `RecordWriteError`), so a form can
 * place each beside the field it names.
 *
 * @param error - The unknown error thrown by an insert or update.
 * @returns The record's messages, or `undefined` for any other error.
 */
export function recordWriteMessages(error: unknown): string[] | undefined {
  if (!(error instanceof Error) || error.name !== 'RecordWriteError') return undefined
  const { errors, forRecord } = error as Error & { errors?: unknown; forRecord?: unknown }
  return forRecord === true && Array.isArray(errors) ? errors.filter((item): item is string => typeof item === 'string') : undefined
}

/** One entry of a bad request's `fieldErrors` (UI API 1.6.0): a field of the request and what is wrong with it. */
export interface ServerFieldError {
  /** The field's name. */
  field: string
  /** The server's message about it. */
  message: string
}

/**
 * The fields a refused request names, from the `fieldErrors` of a 400 answer, so a form can show
 * each message by its field. A server that does not send them, and any other failure, gives none.
 *
 * @param error - The unknown error thrown by an API call.
 * @returns The named fields and their messages, in the server's order.
 */
export function serverFieldErrors(error: unknown): ServerFieldError[] {
  if (!(error instanceof AxiosError) || error.response?.status !== 400) return []
  const body: unknown = error.response.data
  const listed = body && typeof body === 'object' ? (body as { fieldErrors?: unknown }).fieldErrors : undefined
  if (!Array.isArray(listed)) return []
  return listed.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return []
    const { field, message } = entry as { field?: unknown; message?: unknown }
    return typeof field === 'string' && field !== '' && typeof message === 'string' && message.trim() !== '' ? [{ field, message }] : []
  })
}

/**
 * What a refusal's field errors say, as text: each message once, in the server's order, each
 * ending as a sentence.
 *
 * @param named - The field errors of a refused request.
 * @returns The messages joined, for example `Status cannot be changed. SKU is already taken.`
 */
export function fieldErrorSentence(named: readonly ServerFieldError[]): string {
  const messages = [...new Set(named.map(({ message }) => message.trim()))]
  return messages.map((message) => (/[.!?]$/u.test(message) ? message : `${message}.`)).join(' ')
}

/**
 * Whether a refusal says more than its `fieldErrors` do. The message of a refused record write
 * joins every reason (`Error updating Order: Status cannot be changed. and Missing value in
 * required field: Name`), while `fieldErrors` holds only the reasons tied to one field; a reason
 * left over must still be shown.
 *
 * @param whole - The refusal's whole message.
 * @param named - Its field errors.
 * @returns `true` when text remains once the field messages, the "Error ...ing <table>:" lead-in
 *   and the words that join the reasons are taken away.
 */
export function uncoveredByFieldErrors(whole: string, named: readonly ServerFieldError[]): boolean {
  let rest = whole
  for (const { message } of named) rest = rest.split(message.trim()).join(' ')
  rest = rest.replace(/^\s*Error \w+ing [^:]*:/u, ' ').replace(/\band\b/giu, ' ')
  return /[\p{L}\p{N}]/u.test(rest)
}

/** Read the server's correlation identifier for quiet error details.
 * @param error - An HTTP error or BasicErrorResponseV1.
 * @returns A trace identifier, when supplied.
 */
export function getErrorTraceId(error: unknown): string | undefined {
  const body: unknown = error instanceof AxiosError ? error.response?.data : error
  if (!body || typeof body !== 'object') return undefined
  const traceId = (body as { traceId?: unknown }).traceId
  return typeof traceId === 'string' && traceId.trim() ? traceId : undefined
}
