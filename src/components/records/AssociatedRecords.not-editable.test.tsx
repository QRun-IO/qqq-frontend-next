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

// "+ Add" on a record's association panel opens a record of its own that has to carry its
// parent's key. Where the field that takes the key is not editable the create form would refuse:
// the button is not offered, and the reason stands in its place.

import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import type { QAssociation, QFieldMetaData, QRecord, QTableMetaData } from '@/types'
import { AssociatedRecords } from './AssociatedRecords'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))

function field(name: string, label: string, extra: Partial<QFieldMetaData> = {}): QFieldMetaData {
  return { name, label, type: 'STRING', isRequired: false, isEditable: true, isHeavy: false, isHidden: false, adornments: [], ...extra }
}

function table(name: string, label: string, fields: QFieldMetaData[]): QTableMetaData {
  return {
    name, label, isHidden: false, primaryKeyField: 'id',
    fields: Object.fromEntries(fields.map((item) => [item.name, item])),
    sections: [{ name: 'main', label: 'Main', isHidden: false, fieldNames: fields.map((item) => item.name) }],
    capabilities: ['TABLE_INSERT', 'TABLE_UPDATE'], exposedJoins: [], readPermission: true, insertPermission: true, editPermission: true, deletePermission: true,
    usesVariants: false, variantTableLabel: '',
  }
}

const order = table('order', 'Order', [field('id', 'Id', { type: 'INTEGER', isEditable: false }), field('name', 'Name')])
const association: QAssociation = { name: 'orderLines', associatedTableName: 'orderLine', join: { name: 'orderJoinLine', type: 'ONE_TO_MANY', leftTable: 'order', rightTable: 'orderLine', joinOns: [{ leftField: 'id', rightField: 'orderId' }] } }
const parentRecord: QRecord = { tableName: 'order', values: { id: 7, name: 'Seven' }, displayValues: {} }

function line(orderIdEditable: boolean): QTableMetaData {
  return table('orderLine', 'Order Line', [
    field('id', 'Id', { type: 'INTEGER', isEditable: false }),
    field('orderId', 'Order', { type: 'INTEGER', isEditable: orderIdEditable }),
    field('sku', 'SKU'),
  ])
}

function renderPanel(child: QTableMetaData) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AssociatedRecords association={association} metadata={{ table: child, isLoading: false, isError: false }} label="Lines" records={[]} parentTableMetaData={order} parentRecord={parentRecord} />
    </QueryClientProvider>
  )
}

describe('"+ Add" on an association panel', () => {
  it('is offered, and opens the create form, where the field that takes the parent\'s key is editable', async () => {
    const user = userEvent.setup()
    renderPanel(line(true))
    expect(document.querySelector('[data-qqq-id="create-association-refused-orderLines"]')).toBeNull()
    await user.click(screen.getByRole('button', { name: '+ Add Order Line' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Add Order Line')
    expect(dialog.querySelector('[role="alert"]')).toBeNull()
  })

  it('is not offered where that field is not editable, and the reason stands in its place', () => {
    renderPanel(line(false))
    expect(screen.queryByRole('button', { name: '+ Add Order Line' })).toBeNull()
    expect(document.querySelector('[data-qqq-id="create-association-refused-orderLines"]')).toHaveTextContent('Order Line cannot be created from here: Order is not editable.')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
