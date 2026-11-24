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
 * field the table's metadata marks not editable. The type system refuses any other value; this
 * test closes the ways around the type system, in the manner of `ui-api-contract.test.ts`:
 *
 * - no other file posts or patches a table's record route;
 * - no file but the rule's own module marks values as sendable by a cast;
 * - the one deliberate way to send a fixed list of fields written in code (`codeOwnedValues`)
 *   is used only at the listed sites, and the list may only shrink.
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

  it('has every caller of a write function take its values from the rule', () => {
    const callers = filesMatching(WRITE_FUNCTION_CALL).filter((file) => file !== WRITE_MODULE)
    const withoutRule = callers.filter((file) => !/\b(?:sendableValues|codeOwnedValues)\s*\(/.test(files.find((entry) => entry.file === file)!.source))
    expect(withoutRule).toEqual([])
    expect(callers).toEqual(expect.arrayContaining(['components/forms/EntityForm.tsx', 'components/forms/RelatedRecordPickerDialog.tsx', 'components/collaboration/RecordCollaborationHeader.tsx']))
  })
})
