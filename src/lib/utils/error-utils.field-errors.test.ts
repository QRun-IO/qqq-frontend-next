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

// Reading the fields a refused request names (UI API `fieldErrors`), and what else it said.

import { AxiosError } from 'axios'
import { describe, expect, it } from 'vitest'

import { fieldErrorSentence, getErrorMessage, serverFieldErrors, uncoveredByFieldErrors } from './error-utils'

function refusal(status: number, data: unknown): AxiosError {
  return new AxiosError('Transport', undefined, undefined, undefined, { data, status, statusText: '', headers: {}, config: {} as never })
}

describe('serverFieldErrors', () => {
  it('reads the named fields of a 400 in the server\'s order', () => {
    expect(serverFieldErrors(refusal(400, { error: 'x', fieldErrors: [
      { field: 'status', message: 'Status cannot be changed.' }, { field: 'name', message: 'Name is required', code: 'REQUIRED' },
    ] }))).toEqual([{ field: 'status', message: 'Status cannot be changed.' }, { field: 'name', message: 'Name is required' }])
  })

  it('gives none for a server that does not send them, for another status and for another kind of error', () => {
    expect(serverFieldErrors(refusal(400, { error: 'Bad' }))).toEqual([])
    expect(serverFieldErrors(refusal(400, 'Bad'))).toEqual([])
    expect(serverFieldErrors(refusal(403, { fieldErrors: [{ field: 'a', message: 'b' }] }))).toEqual([])
    expect(serverFieldErrors(new Error('offline'))).toEqual([])
    expect(serverFieldErrors(undefined)).toEqual([])
  })

  it('ignores entries that are not a field and a message', () => {
    expect(serverFieldErrors(refusal(400, { fieldErrors: [null, 'x', { field: 'a' }, { message: 'b' }, { field: '', message: 'b' }, { field: 'a', message: ' ' }, { field: 1, message: 2 }, { field: 'ok', message: 'Kept' }] })))
      .toEqual([{ field: 'ok', message: 'Kept' }])
    expect(serverFieldErrors(refusal(400, { fieldErrors: { field: 'a', message: 'b' } }))).toEqual([])
  })
})

describe('uncoveredByFieldErrors', () => {
  const status = { field: 'status', message: 'Status cannot be changed.' }

  it('finds nothing left when the message is the lead-in and the field messages', () => {
    expect(uncoveredByFieldErrors('Error updating Order: Status cannot be changed.', [status])).toBe(false)
    expect(uncoveredByFieldErrors('Status cannot be changed.', [status])).toBe(false)
    expect(uncoveredByFieldErrors('Error inserting Order: Status cannot be changed., Name is required and Status cannot be changed.',
      [status, { field: 'name', message: 'Name is required' }])).toBe(false)
  })

  it('finds what no field error carries', () => {
    expect(uncoveredByFieldErrors('Error updating Order: Status cannot be changed. and A record of orderLine that was sent with it was refused.', [status])).toBe(true)
    expect(uncoveredByFieldErrors('Something else entirely', [status])).toBe(true)
  })
})

describe('a refusal that names fields and says nothing else', () => {
  const named = [{ field: 'state', message: 'State cannot be changed.' }, { field: 'sku', message: 'SKU is taken' }, { field: 'other', message: 'State cannot be changed.' }]

  it('reads as what it says about its fields, each message once, each a sentence', () => {
    expect(fieldErrorSentence(named)).toBe('State cannot be changed. SKU is taken.')
    expect(getErrorMessage(refusal(400, { fieldErrors: named }))).toBe('State cannot be changed. SKU is taken.')
    expect(getErrorMessage(refusal(400, { code: 'BAD_REQUEST', error: ' ', fieldErrors: named }))).toBe('State cannot be changed. SKU is taken.')
    // nothing is left to show above the fields once each message is by its field
    expect(uncoveredByFieldErrors(getErrorMessage(refusal(400, { fieldErrors: named })), named)).toBe(false)
  })

  it('keeps the server\'s own text when it sends one, and the transport\'s when there is nothing else', () => {
    expect(getErrorMessage(refusal(400, { error: 'Error updating Order: State cannot be changed.', fieldErrors: named }))).toBe('Error updating Order: State cannot be changed.')
    expect(getErrorMessage(refusal(400, {}))).toBe('Transport')
    expect(getErrorMessage(refusal(500, { fieldErrors: named }))).toBe('Transport')
  })
})
