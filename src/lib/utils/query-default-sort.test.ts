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

import { describe, expect, it } from 'vitest'

import type { QTableMetaData } from '@/types'
import { qInstance } from '@/mocks/fixtures/q-instance'
import { declaredDefaultSort, tableDefaultSort } from './query-default-sort'

const PRIMARY_KEY_DESCENDING = [{ fieldName: 'id', isAscending: false }]

/**
 * The people table with a Next UI hint.
 *
 * @param nextUi - The hint object.
 * @param legacy - Put it under the legacy `supplementalTableMetaData` key.
 * @returns Table metadata.
 */
function person(nextUi?: unknown, legacy = false): QTableMetaData {
  const table = structuredClone(qInstance.tables.person)
  if (nextUi !== undefined) table[legacy ? 'supplementalTableMetaData' : 'supplementalMetaData'] = { nextUi } as Record<string, unknown>
  return table
}

describe('tableDefaultSort', () => {
  it('is primary key descending for a table that declares nothing', () => {
    expect(tableDefaultSort(person())).toEqual(PRIMARY_KEY_DESCENDING)
    expect(tableDefaultSort(person({ defaultColumns: ['id', 'firstName'] }))).toEqual(PRIMARY_KEY_DESCENDING)
    expect(declaredDefaultSort(person())).toEqual([])
  })

  it('is empty before metadata loads and for a table without a primary key', () => {
    expect(tableDefaultSort(undefined)).toEqual([])
    expect(tableDefaultSort({ ...person(), primaryKeyField: '' })).toEqual([])
  })

  it('honours a declared sort, in order, with ascending as the direction when none is given', () => {
    expect(tableDefaultSort(person({ defaultSort: [{ fieldName: 'modifyDate', isAscending: false }] }))).toEqual([{ fieldName: 'modifyDate', isAscending: false }])
    expect(tableDefaultSort(person({ defaultSort: [{ fieldName: 'lastName' }, { fieldName: 'firstName', isAscending: true }, { fieldName: 'id', isAscending: false }] }))).toEqual([
      { fieldName: 'lastName', isAscending: true },
      { fieldName: 'firstName', isAscending: true },
      { fieldName: 'id', isAscending: false },
    ])
  })

  it('reads the legacy supplemental key, and prefers the current one', () => {
    expect(tableDefaultSort(person({ defaultSort: [{ fieldName: 'lastName', isAscending: true }] }, true))).toEqual([{ fieldName: 'lastName', isAscending: true }])
    const both = person({ defaultSort: [{ fieldName: 'firstName', isAscending: true }] })
    both.supplementalTableMetaData = { nextUi: { defaultSort: [{ fieldName: 'lastName', isAscending: true }] } }
    expect(tableDefaultSort(both)).toEqual([{ fieldName: 'firstName', isAscending: true }])
  })

  it('accepts a field of an exposed join', () => {
    const table = person()
    const join = table.exposedJoins?.find((candidate) => Object.keys(candidate.joinTable?.fields ?? {}).length > 0)
    const fieldName = `${join?.joinTable?.name}.${Object.keys(join?.joinTable?.fields ?? {})[0]}`
    expect(join).toBeTruthy()
    table.supplementalMetaData = { nextUi: { defaultSort: [{ fieldName, isAscending: false }] } }
    expect(tableDefaultSort(table)).toEqual([{ fieldName, isAscending: false }])
  })

  it('drops entries it cannot use and keeps the rest', () => {
    const table = person({
      defaultSort: [
        { fieldName: 'noSuchField', isAscending: false },
        { fieldName: 'lastName', isAscending: 'yes' },
        { isAscending: false },
        'modifyDate',
        null,
        ['modifyDate', false],
        { fieldName: 'modifyDate', isAscending: false },
        { fieldName: 'modifyDate', isAscending: true },
        { fieldName: 'noSuchJoin.name', isAscending: true },
      ],
    })
    expect(tableDefaultSort(table)).toEqual([{ fieldName: 'modifyDate', isAscending: false }])
  })

  it('does not sort by a field the user may not sort by', () => {
    const table = person({ defaultSort: [{ fieldName: 'email', isAscending: true }, { fieldName: 'lastName', isAscending: true }] })
    table.fields.email = { ...table.fields.email, isSortable: false }
    expect(tableDefaultSort(table)).toEqual([{ fieldName: 'lastName', isAscending: true }])
  })

  it.each([
    ['an empty list', []],
    ['a single object', { fieldName: 'modifyDate', isAscending: false }],
    ['a string', 'modifyDate'],
    ['null', null],
    ['only unusable entries', [{ fieldName: 'noSuchField' }, { fieldName: 'lastName', isAscending: 1 }]],
  ])('falls back to primary key descending for %s', (_what, defaultSort) => {
    expect(tableDefaultSort(person({ defaultSort }))).toEqual(PRIMARY_KEY_DESCENDING)
  })

  it('falls back when the hint itself is not an object', () => {
    expect(tableDefaultSort(person('newest'))).toEqual(PRIMARY_KEY_DESCENDING)
    expect(tableDefaultSort(person(null))).toEqual(PRIMARY_KEY_DESCENDING)
  })
})
