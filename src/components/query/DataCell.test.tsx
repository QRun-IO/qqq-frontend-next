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


import React from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { FieldAdornment, QFieldMetaData, QRecord } from '@/types'
import { DataCell } from './DataCell'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

function field(name: string, adornments: FieldAdornment[]): QFieldMetaData {
  return { name, label: name, type: 'STRING', isRequired: false, isEditable: true, isHeavy: false, isHidden: false, adornments }
}

describe('DataCell adornments', () => {
  it('draws the CHIP icon.<raw value> glyph in a grid cell (QRun-IO/qqq#677)', () => {
    const status = field('status', [{ type: 'CHIP', values: { 'color.ACTIVE': 'success', 'icon.ACTIVE': 'check' } }])
    const record: QRecord = { tableName: 'lab', values: { status: 'ACTIVE' }, displayValues: { status: 'Active' } }
    const { container } = render(<DataCell field={status} value="ACTIVE" displayValue="Active" record={record} />)
    const chip = container.querySelector('[data-qqq-id="grid-cell-status"]') as HTMLElement
    expect(chip).toHaveTextContent('Active')
    expect(chip).toHaveAttribute('data-chip-color', 'success')
    expect(chip).toHaveAttribute('data-chip-icon', 'check')
    expect(chip.querySelector('svg[data-qqq-icon="check"]')).not.toBeNull()
  })

  it('draws no icon for a chip value without one', () => {
    const status = field('status', [{ type: 'CHIP', values: { 'color.DRAFT': 'info', 'icon.ACTIVE': 'check' } }])
    const record: QRecord = { tableName: 'lab', values: { status: 'DRAFT' }, displayValues: { status: 'Draft' } }
    const { container } = render(<DataCell field={status} value="DRAFT" displayValue="Draft" record={record} />)
    expect(container.querySelector('svg')).toBeNull()
  })

  it('links a possible-value cell of an exposed join by its joinTable.field key (QRun-IO/qqq#691)', () => {
    // the join table's field is named like a base field, which holds a different record's id
    const owner = field('ownerId', [{ type: 'LINK', values: { toRecordFromTable: 'person' } }])
    const record: QRecord = {
      tableName: 'pet',
      values: { ownerId: 1, 'dog.ownerId': 7 },
      displayValues: { ownerId: 'Base Owner', 'dog.ownerId': 'Joined Owner' },
    }
    const { container } = render(<DataCell field={owner} value={7} displayValue="Joined Owner" record={record} joinTableName="dog" />)
    const link = container.querySelector('a') as HTMLAnchorElement
    expect(link).toHaveTextContent('Joined Owner')
    expect(link.getAttribute('href')).toBe('/app/person/7')
  })

  it('links a base-table possible-value cell by its own field name', () => {
    const owner = field('ownerId', [{ type: 'LINK', values: { toRecordFromTable: 'person' } }])
    const record: QRecord = { tableName: 'pet', values: { ownerId: 1 }, displayValues: { ownerId: 'Base Owner' } }
    const { container } = render(<DataCell field={owner} value={1} displayValue="Base Owner" record={record} />)
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/app/person/1')
  })
})
