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

// The one rule for what a record write sends: nothing the table marks not editable.

import { describe, expect, it } from 'vitest'

import { codeOwnedValues, createRefusal, fieldsAre, isBlankValue, isNotEditable, sendableValues, unsavableFields } from './record-write-values'
import type { WriteTable } from './record-write-values'

const table: WriteTable = {
  primaryKeyField: 'id',
  fields: {
    id: { isEditable: false },
    name: { isEditable: true },
    status: { isEditable: false },
    createDate: { isEditable: false },
    modifyDate: { isEditable: false },
    secret: { isEditable: true, accessTier: 'MASKED' },
    revealable: { isEditable: true, accessTier: 'REVEALABLE' },
    undeclared: {},
  },
}

describe('sendableValues', () => {
  it('leaves out every field the table marks not editable, whatever its value', () => {
    expect(sendableValues(table, { id: 7, name: 'A', status: 'OPEN', createDate: '2024-01-01T00:00:00Z', modifyDate: null })).toEqual({ name: 'A' })
  })

  it('leaves out blank and null values of such fields too, so a retried save sends no empty part for them', () => {
    expect(sendableValues(table, { id: '', status: '', createDate: null, modifyDate: undefined, name: '' })).toEqual({ name: '' })
  })

  it('keeps the values of editable fields exactly as given, including clears, files and lists', () => {
    const file = new File(['x'], 'x.txt')
    const values = { name: null, other: undefined, file, tags: ['a', 'b'], zero: 0, off: false }
    const editable: WriteTable = { fields: { name: { isEditable: true }, other: { isEditable: true }, file: { isEditable: true }, tags: { isEditable: true }, zero: { isEditable: true }, off: { isEditable: true } } }
    const sent = sendableValues(editable, values)
    expect(sent).toEqual(values)
    expect(sent.file).toBe(file)
  })

  it('passes a name the table does not describe, and a field whose description does not say', () => {
    expect(sendableValues(table, { widgetOnly: 1, undeclared: 2 })).toEqual({ widgetOnly: 1, undeclared: 2 })
  })

  it('leaves out restricted fields, as before', () => {
    expect(sendableValues(table, { name: 'A', secret: 's', revealable: 'r' })).toEqual({ name: 'A' })
  })

  it('keeps the primary key only where asked: a child row names itself by it', () => {
    expect(sendableValues(table, { id: 7, name: 'A', status: 'OPEN' }, { keepPrimaryKey: true })).toEqual({ id: 7, name: 'A' })
    expect(sendableValues(table, { id: 7, name: 'A' })).toEqual({ name: 'A' })
    expect(sendableValues({ fields: table.fields }, { id: 7, name: 'A' }, { keepPrimaryKey: true })).toEqual({ name: 'A' })
  })

  it('keeps an editable primary key without being asked (a table whose key a person types)', () => {
    expect(sendableValues({ primaryKeyField: 'code', fields: { code: { isEditable: true } } }, { code: 'A-1' })).toEqual({ code: 'A-1' })
  })

  it('does not change what it was given', () => {
    const values = { id: 7, name: 'A' }
    sendableValues(table, values)
    expect(values).toEqual({ id: 7, name: 'A' })
  })
})

describe('isNotEditable', () => {
  it('is true only for a described field that says it is not editable', () => {
    expect(isNotEditable({ isEditable: false })).toBe(true)
    expect(isNotEditable({ isEditable: true })).toBe(false)
    expect(isNotEditable({})).toBe(false)
    expect(isNotEditable(undefined)).toBe(false)
  })
})

describe('codeOwnedValues', () => {
  it('returns a copy of a fixed list of fields unchanged', () => {
    const values = { name: 'A', table_name: 'order' }
    const sent = codeOwnedValues(values)
    expect(sent).toEqual(values)
    expect(sent).not.toBe(values)
  })
})

describe('createRefusal: the one decision every create asks', () => {
  const line: WriteTable = {
    label: 'Order Line', primaryKeyField: 'id',
    fields: {
      id: { isEditable: false, label: 'Id' },
      orderId: { isEditable: false, label: 'Order' },
      clientId: { isEditable: false, label: 'Client' },
      state: { isEditable: false, label: 'State', defaultValue: 'NEW' },
      active: { isEditable: false, label: 'Active', defaultValue: 'true' },
      sku: { isEditable: true, label: 'SKU' },
      bare: { isEditable: false },
    },
  }

  it('refuses a create that has to carry a value for a field that is not editable, and says which field and why', () => {
    expect(createRefusal(line, { orderId: 7, sku: 'A-1' })).toBe('Order Line cannot be created from here: Order is not editable.')
    expect(createRefusal(line, { orderId: 7, clientId: 3 })).toBe('Order Line cannot be created from here: Order and Client are not editable.')
    expect(createRefusal(line, { orderId: 7, clientId: 3, state: 'PICKED' })).toBe('Order Line cannot be created from here: Order, Client and State are not editable.')
    expect(createRefusal(line, { bare: 'x' })).toBe('Order Line cannot be created from here: bare is not editable.')
    expect(createRefusal({ fields: line.fields }, { orderId: 7 })).toBe('This record cannot be created from here: Order is not editable.')
  })

  it('lets through what the server takes for such a field: nothing, a blank, and the field\'s own default', () => {
    expect(createRefusal(line, {})).toBeNull()
    expect(createRefusal(line, { sku: 'A-1' })).toBeNull()
    expect(createRefusal(line, { orderId: null, clientId: '', state: undefined })).toBeNull()
    expect(createRefusal(line, { state: 'NEW', active: true })).toBeNull()
    expect(createRefusal(line, { active: false })).toBe('Order Line cannot be created from here: Active is not editable.')
  })

  it('does not hold the primary key, a field the server sets itself, or a name the table does not describe', () => {
    expect(createRefusal(line, { id: 31 })).toBeNull()
    expect(createRefusal(line, { orderId: 7, clientId: 3 }, { serverSets: ['orderId'] })).toBe('Order Line cannot be created from here: Client is not editable.')
    expect(createRefusal(line, { orderId: 7 }, { serverSets: ['orderId'] })).toBeNull()
    expect(createRefusal(line, { 'other.joined': 1, virtual: 2 })).toBeNull()
  })

  it('names the same fields as unsavableFields, in the order they were given', () => {
    expect(unsavableFields(line, { state: 'PICKED', sku: 'A', orderId: 7 })).toEqual(['state', 'orderId'])
    expect(fieldsAre(line, ['orderId'])).toBe('Order is')
    expect(fieldsAre(line, ['orderId', 'clientId'])).toBe('Order and Client are')
  })

  it('counts undefined, null and empty text as no value, and nothing else', () => {
    for (const blank of [undefined, null, '']) expect(isBlankValue(blank)).toBe(true)
    for (const value of [0, false, ' ', 'x', []]) expect(isBlankValue(value)).toBe(false)
  })
})
