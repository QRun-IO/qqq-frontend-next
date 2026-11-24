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
 * @file Record write contract — a record is created or changed only through `insertRecord` and
 * `updateRecord`, and they take only values that passed `sendableValues`, which leaves out every
 * field the table's metadata marks not editable. The type system refuses any other value. This
 * test reads the shipped source as text and fails on the ways around the type system that it
 * knows, in the manner of `ui-api-contract.test.ts`.
 *
 * What it polices, outside the tables API module:
 *
 * - a record route (`/table/{name}` or `/table/{name}/{key}`, with or without a prefix) written
 *   as a literal anywhere, whatever it is handed to: a client method, a variable, a request
 *   object, the browser's `fetch` (one listed file writes such routes as examples for a person
 *   to read, and sends nothing);
 * - the API client used as anything but `apiClient.get|post|patch|put|delete(...)`: cast, given
 *   another name, or reached through its request function or its axios instance;
 * - values marked sendable by a cast, in any file but the rule's own module, and a cast to
 *   `never`, `any` or `unknown`, or a suppressed type error, in a call of a write function;
 * - a table that describes no field (`{ fields: {} }`) in a file that calls the rule: the rule
 *   lets through every value of a field its table does not describe;
 * - `codeOwnedValues`, the one deliberate way to send a fixed list of fields written in code,
 *   used anywhere but at the listed sites, a list that may only shrink.
 *
 * What it does not police, because text cannot show it: a route put together from pieces at run
 * time, a table object built in a variable that describes less than the server's metadata does,
 * a write made by code outside `src` (a dynamic component, a script the server sends), and a
 * request made through an API this test has not been told of. Those are for review. The check
 * on the route below is by its shape, so a new record route with another shape has to be added
 * here with the function that writes it.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve(__dirname, '../..')

/** The module that holds the rule, and the only file that may make sendable values. */
const RULE_MODULE = 'lib/utils/record-write-values.ts'
/** The only file that may call the record write routes. */
const WRITE_MODULE = 'lib/api/tables.ts'

/**
 * Writes whose list of fields is written in this client's own code, not taken from a form.
 * Do not add to this list: give a new write the table's metadata and call `sendableValues`.
 */
const CODE_OWNED_SITES = [
  'components/data-analysis/AnalysisActions.tsx',
  'components/data-analysis/WatchDialog.tsx',
  'components/edi-mapper/EdiMapperPage.tsx',
]
const CODE_OWNED_CEILING = 3

/** Files that write a record route as text for a person to read (example requests) and send nothing. */
const ROUTE_AS_TEXT = ['lib/utils/api-examples.ts']

/**
 * Lists the source files the app ships (no tests, mocks, stories or declarations).
 *
 * @param dir - Directory to walk.
 * @returns Paths relative to `src`, with forward slashes.
 */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return name === 'mocks' ? [] : sourceFiles(full)
    return /\.(ts|tsx)$/.test(name) && !/\.(test|stories)\.tsx?$|\.d\.ts$/.test(name)
      ? [path.relative(SRC, full).split(path.sep).join('/')] : []
  })
}

const files = sourceFiles(SRC).map((file) => ({ file, source: readFileSync(path.join(SRC, file), 'utf-8') }))

/**
 * The files whose source matches a pattern.
 *
 * @param pattern - What to look for.
 * @returns Relative paths.
 */
function filesMatching(pattern: RegExp): string[] {
  return files.filter(({ source }) => pattern.test(source)).map(({ file }) => file).sort()
}

// POST /table/{name} and PATCH or PUT /table/{name}/{key}: the record itself, not /query, /count and the like
const RECORD_WRITE_CALL = /\bapiClient\.(?:post|patch|put)\s*(?:<[^()]*>)?\(\s*`\/table\/\$\{[^}]*\}(?:\/\$\{[^}]*\})?`/
const LEGACY_WRITE_CALL = /\bapiClient\.(?:post|patch|put)\s*(?:<[^()]*>)?\(\s*[`'"]\/data\//
const SENDABLE_CAST = /\bas\s+(?:unknown\s+as\s+)?Sendable(?:Values|RecordInput)\b|<Sendable(?:Values|RecordInput)>\s*[({[\w]/
const WRITE_FUNCTION_CALL = /\b(?:insertRecord|updateRecord)\s*\(/
// a record route as a literal, wherever it is and whatever follows the call: `.../table/${name}` or
// `.../table/${name}/${key}` and then the end of the literal or a query string; or '/table/' joined by +
// (`/metaData/table/${name}` and `/esb/table/${name}` are a table's metadata and its integration summary, not a record)
const RECORD_ROUTE_LITERAL = /[`'"][^`'"\n]*(?<!\/metaData|\/esb)\/table\/\$\{[^}]*\}(?:\/\$\{[^}]*\})?(?:\?[^`]*)?`|['"][^'"\n]*(?<!\/metaData|\/esb)\/table\/['"]\s*\+/
// the API client as a value: cast, renamed, destructured, or asked for a request by an object
const CLIENT_AS_VALUE = /\bapiClient\s+as\b|[=(,:]\s*apiClient\b(?!\s*\.)|\bapiClient\s*(?:\.\s*request\s*\(|\[|\()|\bgetInstance\(\)\s*(?:\.\s*(?:request|post|patch|put)\s*\(|\()/
// a table that describes no field, in a file that calls the rule
const RULE_CALL = /\b(?:sendableValues|createRefusal|unsavableFields)\s*\(/
const TABLE_WITHOUT_FIELDS = /\bfields\s*:\s*\{\s*\}/
// what turns the type check off inside a call of a write function
const UNCHECKED_ARGUMENT = /\bas\s+(?:never|any|unknown)\b|<(?:never|any)>|@ts-(?:ignore|expect-error|nocheck)/

/**
 * The text of every call of a write function in a source: from the name to its closing bracket,
 * with the line before it (where a suppressed type error would be).
 *
 * @param source - A file's text.
 * @returns One string per call.
 */
function writeCalls(source: string): string[] {
  const calls: string[] = []
  for (const match of source.matchAll(new RegExp(WRITE_FUNCTION_CALL.source, 'g'))) {
    let depth = 0
    let end = match.index + match[0].length - 1
    for (; end < source.length; end++) {
      if (source[end] === '(') depth++
      else if (source[end] === ')' && --depth === 0) break
    }
    const lineStart = source.lastIndexOf('\n', source.lastIndexOf('\n', match.index) - 1) + 1
    calls.push(source.slice(lineStart, end + 1))
  }
  return calls
}

describe('record write contract', () => {
  it('reads the shipped source', () => {
    expect(files.length).toBeGreaterThan(300)
    expect(filesMatching(WRITE_FUNCTION_CALL).length).toBeGreaterThan(3)
  })

  it('writes a record only through the write functions of the tables API', () => {
    expect(filesMatching(RECORD_WRITE_CALL), 'call insertRecord or updateRecord, which take only sendableValues(...)').toEqual([WRITE_MODULE])
    expect(filesMatching(LEGACY_WRITE_CALL)).toEqual([])
  })

  it('finds the write calls it polices', () => {
    const tables = files.find(({ file }) => file === WRITE_MODULE)!.source
    expect(tables.match(new RegExp(RECORD_WRITE_CALL.source, 'g'))).toHaveLength(2)
    expect(RECORD_WRITE_CALL.test('apiClient.post(`/table/${encodeURIComponent(name)}`, body)')).toBe(true)
    expect(RECORD_WRITE_CALL.test('apiClient.patch<Saved>(`/table/${name}/${key}`, body)')).toBe(true)
    expect(RECORD_WRITE_CALL.test('apiClient.post(`/table/${name}/query`, body)')).toBe(false)
    expect(SENDABLE_CAST.test('const values = form as unknown as SendableValues')).toBe(true)
    expect(SENDABLE_CAST.test('const values = row as SendableValues')).toBe(true)
    expect(SENDABLE_CAST.test('import type { SendableValues } from "x"')).toBe(false)
  })

  it('takes the values of a write only from the rule: nothing else marks values as sendable', () => {
    expect(filesMatching(SENDABLE_CAST), 'pass the values through sendableValues(table, values) instead of a cast').toEqual([RULE_MODULE])
  })

  it('declares the write functions with sendable values only', () => {
    const tables = files.find(({ file }) => file === WRITE_MODULE)!.source
    for (const name of ['insertRecord', 'updateRecord']) {
      const signature = new RegExp(`export async function ${name}\\(([^)]*)\\)`).exec(tables)?.[1] ?? ''
      expect(signature, name).toMatch(/\bvalues: SendableValues\b/)
      expect(signature, name).toMatch(/\bassociations\?: Record<string, SendableRecordInput\[\]>/)
    }
  })

  it('sends a fixed list of fields written in code only at the listed sites (the list only shrinks)', () => {
    expect(filesMatching(/\bcodeOwnedValues\s*\(/).filter((file) => file !== RULE_MODULE)).toEqual(CODE_OWNED_SITES)
    expect(CODE_OWNED_SITES.length).toBeLessThanOrEqual(CODE_OWNED_CEILING)
  })

  it('names a record route nowhere else, whatever it is handed to', () => {
    expect(filesMatching(RECORD_ROUTE_LITERAL).filter((file) => !ROUTE_AS_TEXT.includes(file)), 'a record is written by insertRecord or updateRecord, and read by getRecord').toEqual([WRITE_MODULE])
    // such a file has no client to send with (the word fetch is in the examples it writes)
    for (const file of ROUTE_AS_TEXT) expect(files.find((entry) => entry.file === file)!.source, file).not.toMatch(/\bapiClient\b|\bfrom\s+['"](?:axios|[^'"]*\/api\/[^'"]*)['"]/)
  })

  it('uses the API client only by its methods, so a route is always in the call that sends it', () => {
    expect(filesMatching(CLIENT_AS_VALUE).filter((file) => file !== 'lib/api/client.ts')).toEqual([])
  })

  it('gives the rule a table that describes its fields', () => {
    expect(filesMatching(RULE_CALL).filter((file) => file !== RULE_MODULE && TABLE_WITHOUT_FIELDS.test(files.find((entry) => entry.file === file)!.source))).toEqual([])
  })

  it('turns the type check off in no call of a write function', () => {
    const unchecked = files.filter(({ file, source }) => file !== WRITE_MODULE && writeCalls(source).some((call) => UNCHECKED_ARGUMENT.test(call))).map(({ file }) => file)
    expect(unchecked, 'pass sendableValues(table, values) to the write function').toEqual([])
  })

  it('catches the ways around it that a review found', () => {
    // 1. the route in a variable, not in the call
    expect(RECORD_ROUTE_LITERAL.test('const url = `/table/${encodeURIComponent(table)}`; return client.post(url, values)')).toBe(true)
    // 2. a request object, through a client that was cast
    expect(RECORD_ROUTE_LITERAL.test("client.request({ method: 'PATCH', url: `/table/${table}/${key}`, data: values })")).toBe(true)
    expect(CLIENT_AS_VALUE.test('const client = apiClient as unknown as { request: (config: unknown) => Promise<unknown> }')).toBe(true)
    expect(CLIENT_AS_VALUE.test('const client = apiClient')).toBe(true)
    expect(CLIENT_AS_VALUE.test("apiClient.request({ method: 'PATCH' })")).toBe(true)
    expect(CLIENT_AS_VALUE.test("apiClient.getInstance().request({ method: 'PATCH' })")).toBe(true)
    expect(CLIENT_AS_VALUE.test("apiClient.getInstance().patch('/x', values)")).toBe(true)
    // 3. a cast to never (or any, or unknown) where the values are handed over
    expect(writeCalls('return insertRecord(table, values as never)').some((call) => UNCHECKED_ARGUMENT.test(call))).toBe(true)
    expect(writeCalls('// @ts-expect-error\nreturn updateRecord(table, key, values)').some((call) => UNCHECKED_ARGUMENT.test(call))).toBe(true)
    expect(writeCalls('return updateRecord(table, key, (values as unknown) as Sent, undefined)').some((call) => UNCHECKED_ARGUMENT.test(call))).toBe(true)
    // 4. the rule, given a table that describes no field
    expect(RULE_CALL.test('return updateRecord(table, key, sendableValues({ fields: {} }, values))')).toBe(true)
    expect(TABLE_WITHOUT_FIELDS.test('return updateRecord(table, key, sendableValues({ fields: {} }, values))')).toBe(true)
    expect(TABLE_WITHOUT_FIELDS.test('const rule: WriteTable = { fields: { }, primaryKeyField }')).toBe(true)
    // 5. the browser's own fetch
    expect(RECORD_ROUTE_LITERAL.test("return fetch(`/qqq/v1/table/${table}`, { method: 'POST', body: JSON.stringify(values) })")).toBe(true)
    expect(RECORD_ROUTE_LITERAL.test("fetch('/qqq/v1/table/' + table, { method: 'POST' })")).toBe(true)

    // and lets through what is not a record write
    expect(RECORD_ROUTE_LITERAL.test('apiClient.post(`/table/${name}/query`, body)')).toBe(false)
    expect(RECORD_ROUTE_LITERAL.test('return `/table/${a}/${b}/developer`')).toBe(false)
    expect(RECORD_ROUTE_LITERAL.test('apiClient.get(`/metaData/table/${encodeURIComponent(name)}`)')).toBe(false)
    expect(RECORD_ROUTE_LITERAL.test('getOrNull(`/esb/table/${encodeURIComponent(name)}`)')).toBe(false)
    expect(RECORD_ROUTE_LITERAL.test('apiClient.post(`${apiVersionPrefix(api)}/table/${encodeURIComponent(name)}`, values)')).toBe(true)
    expect(RECORD_ROUTE_LITERAL.test("item.url.startsWith(apiUrl('/table/'))")).toBe(false)
    expect(CLIENT_AS_VALUE.test('apiClient.post<Saved>(`/x`, body)')).toBe(false)
    expect(CLIENT_AS_VALUE.test("import apiClient from './client'")).toBe(false)
    expect(CLIENT_AS_VALUE.test('apiClient.getInstance().defaults.baseURL')).toBe(false)
    expect(CLIENT_AS_VALUE.test('installRequestIdInterceptor(apiClient.getInstance())')).toBe(false)
    expect(TABLE_WITHOUT_FIELDS.test('sendableValues({ fields: { ...fieldsByName, ...tableMetaData?.fields } }, submitted)')).toBe(false)
    expect(TABLE_WITHOUT_FIELDS.test('{ fields: payloadTable?.fields ?? {}, primaryKeyField }')).toBe(false)
    expect(writeCalls('insertRecord(table.name, sendableValues(table, cleaned))').some((call) => UNCHECKED_ARGUMENT.test(call))).toBe(false)
  })

  it('has every caller of a write function take its values from the rule', () => {
    const callers = filesMatching(WRITE_FUNCTION_CALL).filter((file) => file !== WRITE_MODULE)
    const withoutRule = callers.filter((file) => !/\b(?:sendableValues|codeOwnedValues)\s*\(/.test(files.find((entry) => entry.file === file)!.source))
    expect(withoutRule).toEqual([])
    expect(callers).toEqual(expect.arrayContaining(['components/forms/EntityForm.tsx', 'components/forms/RelatedRecordPickerDialog.tsx', 'components/collaboration/RecordCollaborationHeader.tsx']))
  })
})
