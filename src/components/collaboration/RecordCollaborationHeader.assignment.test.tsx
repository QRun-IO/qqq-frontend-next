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

// Assigning an owner or assignee kept in a field of the record updates that field, so the role is
// offered only when the table takes an update and does not mark the field not editable.

import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'

import type { QFieldMetaData, QRecord, QTableMetaData } from '@/types'
import { getRecordFeatures, putAssignment } from '@/lib/api/collaboration'
import { updateRecord } from '@/lib/api/tables'
import { qInstance } from '@/mocks/fixtures/q-instance'
import { RecordCollaborationHeader } from './RecordCollaborationHeader'

vi.mock('@/lib/hooks/use-collaboration-presence', () => ({ useCollaborationPresence: () => ({ viewers: [], hadViewers: false, reconnecting: false }) }))
vi.mock('@/lib/hooks/use-realtime-channel', () => ({ useRealtimeChannel: vi.fn() }))
vi.mock('@/lib/api/collaboration', () => ({ getRecordFeatures: vi.fn(), putAssignment: vi.fn() }))
vi.mock('@/lib/api/tables', () => ({ updateRecord: vi.fn() }))
vi.mock('./PeoplePicker', () => ({
  PeoplePicker: ({ onChange }: { onChange: (ids: string[]) => void }) => <button type="button" onClick={() => onChange(['u7'])}>Pick Alex</button>,
}))

const person = structuredClone(qInstance.tables.person) as QTableMetaData
const userField = (name: string, label: string, isEditable: boolean): QFieldMetaData =>
  ({ name, label, type: 'STRING', isRequired: false, isEditable, isHeavy: false, isHidden: false, adornments: [] })
const record = { tableName: 'person', recordLabel: 'Alice', values: { id: 1 } } as QRecord

function table(ownerEditable: boolean, assigneeEditable: boolean, extra: Partial<QTableMetaData> = {}): QTableMetaData {
  return {
    ...person,
    capabilities: ['TABLE_QUERY', 'TABLE_GET', 'TABLE_UPDATE'], editPermission: true,
    fields: { ...person.fields, ownerUserId: userField('ownerUserId', 'Owner', ownerEditable), assigneeUserId: userField('assigneeUserId', 'Assignee', assigneeEditable) },
    recordFeatures: { features: ['ASSIGNMENT'], capabilities: { assign: true }, ownership: { ownerFieldName: 'ownerUserId', assigneeFieldName: 'assigneeUserId' } },
    ...extra,
  } as QTableMetaData
}

function mount(tableMetaData: QTableMetaData) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <RecordCollaborationHeader table={tableMetaData} record={record} available />
  </QueryClientProvider>)
}

beforeEach(() => {
  vi.mocked(getRecordFeatures).mockReset().mockResolvedValue({ capabilities: { assign: true } })
  vi.mocked(updateRecord).mockReset().mockResolvedValue({ tableName: 'person', values: { id: 1 } })
  vi.mocked(putAssignment).mockReset()
})

it('offers only the role whose field a person may change, and writes that field', async () => {
  const user = userEvent.setup()
  mount(table(false, true))
  await user.click(await screen.findByRole('button', { name: 'Assign' }))
  const role = screen.getByRole('combobox', { name: 'Role' })
  expect([...role.querySelectorAll('option')].map((option) => option.textContent)).toEqual(['Assignee'])
  await user.click(screen.getByRole('button', { name: 'Pick Alex' }))
  await user.click(screen.getByRole('button', { name: 'Assign', hidden: false }))
  await waitFor(() => expect(updateRecord).toHaveBeenCalledTimes(1))
  expect(vi.mocked(updateRecord).mock.calls[0].slice(0, 3)).toEqual(['person', '1', { assigneeUserId: 'u7' }])
  expect(putAssignment).not.toHaveBeenCalled()
})

it('offers the other role when it is the assignee field that is not editable', async () => {
  const user = userEvent.setup()
  mount(table(true, false))
  await user.click(await screen.findByRole('button', { name: 'Assign' }))
  expect([...screen.getByRole('combobox', { name: 'Role' }).querySelectorAll('option')].map((option) => option.textContent)).toEqual(['Owner'])
  await user.click(screen.getByRole('button', { name: 'Pick Alex' }))
  await user.click(screen.getByRole('button', { name: 'Assign' }))
  await waitFor(() => expect(updateRecord).toHaveBeenCalledTimes(1))
  expect(vi.mocked(updateRecord).mock.calls[0][2]).toEqual({ ownerUserId: 'u7' })
})

it.each([
  ['neither field is editable', table(false, false)],
  ['the table takes no update', table(true, true, { capabilities: ['TABLE_QUERY', 'TABLE_GET'] })],
  ['this person may not edit the table', table(true, true, { editPermission: false })],
])('does not offer Assign when %s', async (_name, tableMetaData) => {
  mount(tableMetaData)
  await waitFor(() => expect(getRecordFeatures).toHaveBeenCalled())
  await Promise.resolve()
  expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument()
})

it('assigns through the collaboration service when the record keeps no field for the role, as before', async () => {
  const user = userEvent.setup()
  mount({ ...table(false, false), recordFeatures: { features: ['ASSIGNMENT'], capabilities: { assign: true } } } as QTableMetaData)
  await user.click(await screen.findByRole('button', { name: 'Assign' }))
  expect([...screen.getByRole('combobox', { name: 'Role' }).querySelectorAll('option')].map((option) => option.textContent)).toEqual(['Assignee', 'Owner'])
  await user.click(screen.getByRole('button', { name: 'Pick Alex' }))
  await user.click(screen.getByRole('button', { name: 'Assign' }))
  await waitFor(() => expect(putAssignment).toHaveBeenCalledWith({ table: 'person', pk: '1' }, { assigneeUserId: 'u7' }))
  expect(updateRecord).not.toHaveBeenCalled()
})
