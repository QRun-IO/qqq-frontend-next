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

// A row builder bound to an association: a row field that is not editable is text in the row, and
// the rows go to the host form whole (each with its key and every value it was loaded with) and
// with what the widget knows of their fields, so that the form sends a stored row as that row
// and leaves out of it what is not editable.

import React from 'react'
import { fireEvent, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import type { QFieldMetaData, QWidgetMetaData } from '@/types'
import { sendableValues } from '@/lib/utils/record-write-values'
import type { WriteTable } from '@/lib/utils/record-write-values'
import { RowBuilderEditor } from './RowBuilderEditor'
import { readRowBuilderConfig } from './row-builder-model'
import type { WidgetFormContext } from './widget-types'

vi.mock('@/lib/context/q-context', () => ({ useHelpHelpActive: () => false }))

const field = (name: string, label: string, extra: Partial<QFieldMetaData> = {}): QFieldMetaData =>
  ({ name, label, type: 'STRING', isRequired: false, isEditable: true, isHeavy: false, isHidden: false, adornments: [], ...extra })

const fields = [
  field('sku', 'SKU'),
  field('state', 'State', { isEditable: false }),
  field('kind', 'Kind', { isEditable: false, inlinePossibleValueSource: { enumValues: [{ id: 'A', label: 'Alpha' }] } } as Partial<QFieldMetaData>),
]
const widgetMetaData = { name: 'lines', label: 'Lines', type: 'rowBuilder', hasPermission: true } as QWidgetMetaData

it('shows a row field that is not editable as text, and hands the form the rows with their field rules', () => {
  const setAssociation = vi.fn<WidgetFormContext['setAssociation']>()
  const formContext: WidgetFormContext = { screen: 'recordEdit', values: {}, setValues: vi.fn(), setAssociation, registerValidator: vi.fn() }
  const { container } = render(<RowBuilderEditor
    widgetMetaData={widgetMetaData}
    config={readRowBuilderConfig({ associationName: 'orderLines', isEditable: true })}
    fields={fields}
    initialRecords={[{ values: { id: 11, orderId: 7, sku: 'A-1', state: 'PICKED', kind: 'A', _qRowIndex: 0 } }]}
    modalTitle="Lines"
    formContext={formContext}
  />)
  // neither an input nor a disabled select stands for a field a person cannot change
  for (const name of ['state', 'kind']) expect(container.querySelector(`input[name="${name}"], select[name="${name}"]`), name).toBeNull()
  expect(container.querySelector('select:disabled, input:disabled')).toBeNull()
  expect(container.querySelector('dd[data-qqq-id="state"]')).toHaveTextContent('PICKED')
  expect(container.querySelector('input[name="sku"]')).toHaveValue('A-1')

  fireEvent.click(container.querySelector('[data-qqq-id="row-builder-add-lines"]')!)
  expect(setAssociation).toHaveBeenCalled()
  const [name, rows, table] = setAssociation.mock.calls.at(-1)!
  expect(name).toBe('orderLines')
  // the stored row whole, with its key, and without the row index the widget keeps for itself
  expect(rows[0]).toEqual({ id: 11, orderId: 7, sku: 'A-1', state: 'PICKED', kind: 'A' })
  // what the form does with it, told the child table's key: the row goes by its key, without what is not editable
  expect(sendableValues({ ...(table as WriteTable), primaryKeyField: 'id', fields: { ...(table as WriteTable).fields, id: { isEditable: false }, orderId: { isEditable: false } } }, rows[0], { keepPrimaryKey: true }))
    .toEqual({ id: 11, sku: 'A-1' })
  // and from the widget's knowledge alone: a name the widget does not describe passes, so the key is kept
  expect(sendableValues(table as WriteTable, rows[0], { keepPrimaryKey: true })).toEqual({ id: 11, orderId: 7, sku: 'A-1' })
})

it('keeps every stored row\'s key when the list changes, and writes each row\'s position when rows may be reordered', () => {
  const setAssociation = vi.fn<WidgetFormContext['setAssociation']>()
  const formContext: WidgetFormContext = { screen: 'recordEdit', values: {}, setValues: vi.fn(), setAssociation, registerValidator: vi.fn() }
  const { container } = render(<RowBuilderEditor
    widgetMetaData={widgetMetaData}
    config={readRowBuilderConfig({ associationName: 'orderLines', isEditable: true, mayReorderRows: true, orderByFieldName: 'position' })}
    fields={[...fields, field('position', 'Position', { type: 'INTEGER', isHidden: true })]}
    initialRecords={[{ values: { id: 11, sku: 'A-1', state: 'PICKED', position: 5 } }, { values: { id: 12, sku: 'B-2', state: 'SHIPPED', position: 9 } }]}
    modalTitle="Lines"
    formContext={formContext}
  />)
  fireEvent.click(container.querySelector('[data-qqq-id="row-builder-add-lines"]')!)
  const [, rows] = setAssociation.mock.calls.at(-1)!
  expect(rows).toEqual([
    { id: 11, sku: 'A-1', state: 'PICKED', position: 0 },
    { id: 12, sku: 'B-2', state: 'SHIPPED', position: 1 },
    { position: 2 },
  ])
})
