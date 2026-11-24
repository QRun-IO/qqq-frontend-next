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

// A field the table's metadata marks not editable: never sent by a create, an update, a copy or
// a child row, whatever put its value in the form; shown as text with its value, never as an
// input; and the server's refusal that names a field is shown by that field. A value that would
// have to be stored for such a field is never dropped in silence: a create that has to carry one
// is refused, a save that the form itself changed one for is refused, and any other is named.

import React from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { QFieldMetaData, QRecord, QTableMetaData, QWidgetMetaData } from '@/types'
import apiClient from '@/lib/api/client'
import { queryKeys } from '@/lib/query-client'
import { lockedPresetValues } from '@/lib/utils/material-links'
import { EntityForm } from './EntityForm'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))
vi.mock('@/lib/api/form-adjuster', () => ({ runFormAdjuster: vi.fn() }))
vi.mock('@/lib/api/widgets', () => ({ fetchWidgetData: vi.fn() }))

import { runFormAdjuster } from '@/lib/api/form-adjuster'
import { fetchWidgetData } from '@/lib/api/widgets'

const adjuster = vi.mocked(runFormAdjuster)
const widgetData = vi.mocked(fetchWidgetData)
const MD = 'materialDashboard'

function field(name: string, extra: Partial<QFieldMetaData> = {}): QFieldMetaData {
  return { name, label: name[0].toUpperCase() + name.slice(1), type: 'STRING', isRequired: false, isEditable: true, isHeavy: false, isHidden: false, adornments: [], ...extra }
}

function order(extra: Partial<QTableMetaData> = {}, fields: Record<string, QFieldMetaData> = {}): QTableMetaData {
  return {
    name: 'order', label: 'Order', isHidden: false, primaryKeyField: 'id',
    fields: {
      id: field('id', { type: 'INTEGER', isEditable: false }),
      name: field('name', { isRequired: true }),
      status: field('status', { isEditable: false, defaultValue: 'OPEN' }),
      customerId: field('customerId', { label: 'Customer', type: 'INTEGER', isEditable: false }),
      ownerId: field('ownerId', { label: 'Owner', type: 'INTEGER' }),
      note: field('note'),
      hiddenCode: field('hiddenCode', { label: 'Hidden Code', isEditable: false, isHidden: true }),
      createDate: field('createDate', { label: 'Create Date', type: 'DATE_TIME', isEditable: false }),
      modifyDate: field('modifyDate', { label: 'Modify Date', type: 'DATE_TIME', isEditable: false }),
      ...fields,
    },
    sections: [
      { name: 'main', label: 'Main', isHidden: false, fieldNames: ['id', 'name', 'status', 'customerId', 'ownerId', 'note'] },
      { name: 'dates', label: 'Dates', isHidden: false, fieldNames: ['createDate', 'modifyDate'] },
    ],
    capabilities: ['TABLE_INSERT', 'TABLE_UPDATE'], exposedJoins: [], readPermission: true, insertPermission: true, editPermission: true, deletePermission: true,
    usesVariants: false, variantTableLabel: '',
    ...extra,
  }
}

const stored: QRecord = {
  tableName: 'order',
  values: { id: 7, name: 'Old', status: 'SHIPPED', customerId: 17, ownerId: 4, note: 'n', hiddenCode: 'H', createDate: '2024-01-01T00:00:00Z', modifyDate: '2024-02-02T00:00:00Z' },
  displayValues: { customerId: 'Acme' },
}

const NOT_EDITABLE = ['id', 'status', 'customerId', 'hiddenCode', 'createDate', 'modifyDate']

function renderForm(table: QTableMetaData, props: Partial<React.ComponentProps<typeof EntityForm>> = {}, client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })) {
  return render(<QueryClientProvider client={client}><EntityForm tableMetaData={table} {...props} /></QueryClientProvider>)
}

function refusal(status: number, data: unknown): AxiosError {
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', undefined, undefined,
    { status, statusText: '', headers: {}, config: { headers: new AxiosHeaders() }, data })
}

const saved = { record: { tableName: 'order', values: { id: 7 } } }

function sentNames(call: unknown[]): string[] {
  return [...(call[1] as FormData).keys()].sort()
}

function expectNoneNotEditable(call: unknown[]) {
  const body = call[1] as FormData
  for (const name of NOT_EDITABLE) expect(body.has(name), `${name} was sent`).toBe(false)
}

/** The read-only text of a field: its `dd`, which is never an input. */
function readOnlyValue(name: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`dd[data-qqq-id="${name}"]`)
}

beforeEach(() => { vi.restoreAllMocks(); adjuster.mockReset(); widgetData.mockReset() })

describe('nothing not editable is ever sent', () => {
  // One outcome, however the create was opened: a link that only presets the value
  // (`create#/defaultValues=`), the same link with the field locked (what "Add new" on a child
  // list builds), and a declared relationship ("+ Add" on an association panel).
  it.each([
    ['a link with defaultValues only', { defaultValues: { customerId: 17 }, disabledFields: [] as string[] }, undefined],
    ['a link with defaultValues and disabledFields', { defaultValues: { customerId: 17 }, disabledFields: ['customerId'] }, undefined],
    ['a declared link to a parent', undefined, { customerId: 17 }],
  ] as const)('create: opened with a value for a field that is not editable (%s), the form refuses with the reason and sends nothing', async (_way, presets, fixed) => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(saved)
    renderForm(order(), presets
      ? { defaultValues: presets.defaultValues, disabledFieldNames: [...presets.disabledFields], fixedValues: lockedPresetValues(order(), { defaultValues: presets.defaultValues, disabledFields: [...presets.disabledFields] }) }
      : { fixedValues: fixed })
    expect(screen.getByRole('alert')).toHaveTextContent('Order cannot be created from here: Customer is not editable.')
    // nothing says the record will be saved without the value: it will not be saved at all
    expect(screen.queryByRole('status')).toBeNull()
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    fireEvent.submit(save.closest('form')!)
    await act(async () => { await Promise.resolve() })
    expect(post).not.toHaveBeenCalled()
  })

  it('create: every such value is named, a hidden field\'s too; the value is shown as text where the field is shown', () => {
    renderForm(order(), { defaultValues: { customerId: 17, status: 'FORGED', hiddenCode: 'H-1', note: 'from the link' }, disabledFieldNames: ['customerId', 'note'] })
    expect(screen.getByRole('alert')).toHaveTextContent('Order cannot be created from here: Customer, Status and Hidden Code are not editable.')
    expect(readOnlyValue('customerId')).toHaveTextContent('17')
    expect(readOnlyValue('status')).toHaveTextContent('FORGED')
    expect(readOnlyValue('hiddenCode')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('create: a preset that is blank or the field\'s own default is no reason to refuse, and an editable preset is sent', async () => {
    const user = userEvent.setup()
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(saved)
    renderForm(order(), { defaultValues: { status: 'OPEN', customerId: '', hiddenCode: null, note: 'from the link' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    await user.type(screen.getByLabelText(/^Name/), 'New')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expectNoneNotEditable(post.mock.calls[0])
    expect((post.mock.calls[0][1] as FormData).get('note')).toBe('from the link')
  })

  it('create: a declared link through an editable field is sent as before', async () => {
    const user = userEvent.setup()
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(saved)
    renderForm(order(), { fixedValues: { ownerId: 4 } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.type(screen.getByLabelText(/^Name/), 'New')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect((post.mock.calls[0][1] as FormData).get('ownerId')).toBe('4')
  })

  it.each([
    ['the declared link to a parent', { fixedValues: { id: 7 } }],
    ['a link\'s preset', { defaultValues: { id: 7 } }],
  ] as const)('create: the key the form was opened with (%s) is sent, as the server allows', async (_way, props) => {
    const user = userEvent.setup()
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(saved)
    renderForm(order(), props)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    await user.type(screen.getByLabelText(/^Name/), 'New')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(sentNames(post.mock.calls[0])).toEqual(['id', 'name', 'note', 'ownerId'])
    expect((post.mock.calls[0][1] as FormData).get('id')).toBe('7')
  })

  it.each([false, true])('a table on-load adjuster that sets one: the save is refused with the field named, and nothing is sent (edit=%s)', async (edit) => {
    const user = userEvent.setup()
    adjuster.mockResolvedValue({ updatedFieldValues: { status: 'FORGED', customerId: 99, note: 'adjusted' }, fieldsToClear: ['createDate'] })
    const write = vi.spyOn(apiClient, edit ? 'patch' : 'post').mockResolvedValue(saved)
    renderForm(order({ supplementalMetaData: { [MD]: { onLoadFormAdjuster: { name: 'OnLoad' } } } }), { record: edit ? stored : undefined })
    const name = await screen.findByLabelText(/^Name/)
    // a stored create date that the adjuster cleared would be lost on an edit; a new record has none
    expect(screen.getByRole('alert')).toHaveTextContent(edit
      ? 'Order cannot be saved: Status, Customer and Create Date are not editable, and this form changed them.'
      : 'Order cannot be saved: Status and Customer are not editable, and this form changed them.')
    // what a person may edit stays open: the adjuster's own value for an editable field is there
    expect(screen.getByLabelText(/^Note/)).toHaveValue('adjusted')
    await user.clear(name)
    await user.type(name, 'Changed')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    fireEvent.submit(save.closest('form')!)
    await act(async () => { await Promise.resolve() })
    expect(write).not.toHaveBeenCalled()
  })

  it.each([false, true])('a table on-load adjuster that hands back what is stored, or the field\'s default, is no reason to refuse (edit=%s)', async (edit) => {
    const user = userEvent.setup()
    adjuster.mockResolvedValue({ updatedFieldValues: edit ? { status: 'SHIPPED', customerId: 17, createDate: '2024-01-01T00:00:00Z', note: 'adjusted' } : { status: 'OPEN', note: 'adjusted' }, fieldsToClear: edit ? [] : ['customerId'] })
    const write = vi.spyOn(apiClient, edit ? 'patch' : 'post').mockResolvedValue(saved)
    renderForm(order({ supplementalMetaData: { [MD]: { onLoadFormAdjuster: { name: 'OnLoad' } } } }), { record: edit ? stored : undefined })
    const name = await screen.findByLabelText(/^Name/)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    await user.clear(name)
    await user.type(name, 'Changed')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
    expectNoneNotEditable(write.mock.calls[0])
    expect((write.mock.calls[0][1] as FormData).get('note')).toBe('adjusted')
  })

  it('a field adjuster that sets one on an edit: the adjuster runs, the save is refused with the field named, and the text keeps the stored value', async () => {
    const user = userEvent.setup()
    adjuster.mockResolvedValue({ updatedFieldValues: { status: 'FORGED' } })
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    const table = order({}, { note: field('note', { supplementalFieldMetaData: { [MD]: { formAdjusterIdentifier: 'order.note', onChangeFormAdjuster: { name: 'OnChange' } } } } as Partial<QFieldMetaData>) })
    renderForm(table, { record: stored })
    await user.type(screen.getByLabelText(/^Note/), '!')
    await user.tab()
    await waitFor(() => expect(adjuster).toHaveBeenCalledWith('order', 'order.note', 'onChange', expect.objectContaining({ fieldName: 'note', newValue: 'n!' })))
    expect(await screen.findByRole('alert')).toHaveTextContent('Order cannot be saved: Status is not editable, and this form changed it.')
    expect(readOnlyValue('status')).toHaveTextContent('SHIPPED')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    fireEvent.submit(save.closest('form')!)
    await act(async () => { await Promise.resolve() })
    expect(patch).not.toHaveBeenCalled()
    // the inputs stay open, and an adjuster that puts the stored value back lifts the refusal
    adjuster.mockResolvedValue({ updatedFieldValues: { status: 'SHIPPED' } })
    await user.type(screen.getByLabelText(/^Note/), '?')
    await user.tab()
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expectNoneNotEditable(patch.mock.calls[0])
    expect((patch.mock.calls[0][1] as FormData).get('note')).toBe('n!?')
  })

  it('a field rule that clears one on an edit: the save is refused with the field named; on a create there is nothing to lose and the save goes on', async () => {
    const user = userEvent.setup()
    const table = order({ supplementalMetaData: { [MD]: { fieldRules: [
      { trigger: 'ON_CHANGE', sourceField: 'name', action: 'CLEAR_TARGET_FIELD', targetField: 'customerId' },
    ] } } })
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    const edit = renderForm(table, { record: stored })
    await user.type(screen.getByLabelText(/^Name/), '!')
    expect(await screen.findByRole('alert')).toHaveTextContent('Order cannot be saved: Customer is not editable, and this form changed it.')
    expect(readOnlyValue('customerId')).toHaveTextContent('Acme')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(patch).not.toHaveBeenCalled()
    edit.unmount()

    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(saved)
    renderForm(table)
    await user.type(screen.getByLabelText(/^Name/), 'New')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expectNoneNotEditable(post.mock.calls[0])
  })

  it('a widget that writes one: the save is refused with the field named, and nothing is sent', async () => {
    // a row builder whose payload carries hidden values for the form (Material buildInitialValues)
    widgetData.mockResolvedValue({ type: 'rowBuilder', records: [], hiddenValues: { status: 'FORGED', note: 'from the widget' } })
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    const widgets = { rows: { name: 'rows', label: 'Rows', type: 'rowBuilder', hasPermission: true, defaultValues: { includeOnRecordEditScreen: true, isEditable: true, outputFieldName: 'note', frontendFields: [field('sku')] } } } as unknown as Record<string, QWidgetMetaData>
    renderForm(order({ sections: [
      { name: 'main', label: 'Main', isHidden: false, fieldNames: ['name', 'status', 'note'] },
      { name: 'rowsSection', label: 'Rows', isHidden: false, fieldNames: [], widgetName: 'rows' },
    ] }), { record: stored, widgets })
    expect(await screen.findByRole('alert')).toHaveTextContent('Order cannot be saved: Status is not editable, and this form changed it.')
    expect(screen.getByLabelText(/^Note/)).toHaveValue('from the widget')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    fireEvent.submit(save.closest('form')!)
    await act(async () => { await Promise.resolve() })
    expect(patch).not.toHaveBeenCalled()
  })

  it('edit: a value the form was handed for one, by nothing that meant it to be stored, is named above the fields and the rest is saved', async () => {
    const user = userEvent.setup()
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    renderForm(order(), { record: stored, defaultValues: { status: 'FORGED', hiddenCode: 'H-2', customerId: 17 } })
    // Customer was handed its stored value: nothing to say about it
    expect(screen.getByRole('status')).toHaveTextContent('Status and Hidden Code are not editable: the value this form holds for them is not saved with the record.')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(readOnlyValue('status')).toHaveTextContent('SHIPPED')
    await user.type(screen.getByLabelText(/^Name/), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expectNoneNotEditable(patch.mock.calls[0])
    expect((patch.mock.calls[0][1] as FormData).get('name')).toBe('Old!')
  })

  it('a form that hands its values back (a child row): an adjuster that sets one refuses the hand-over, and a value the row came with is not a change', async () => {
    const user = userEvent.setup()
    adjuster.mockResolvedValue({ updatedFieldValues: { status: 'FORGED' } })
    const onSubmitValues = vi.fn()
    const table = order({}, { note: field('note', { supplementalFieldMetaData: { [MD]: { formAdjusterIdentifier: 'order.note', onChangeFormAdjuster: { name: 'OnChange' } } } } as Partial<QFieldMetaData>) })
    const row = { id: 7, name: 'Old', status: 'SHIPPED', customerId: 17, note: 'n' }
    renderForm(table, { defaultValues: row, serverHeldFieldNames: Object.keys(row), onSubmitValues, saveButtonLabel: 'OK' })
    // the stored row's values are the server's to keep: shown, and nothing is said or refused
    expect(readOnlyValue('status')).toHaveTextContent('SHIPPED')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    await user.type(screen.getByLabelText(/^Note/), '!')
    await user.tab()
    expect(await screen.findByRole('alert')).toHaveTextContent('Order cannot be saved: Status is not editable, and this form changed it.')
    const ok = screen.getByRole('button', { name: 'OK' })
    expect(ok).toBeDisabled()
    fireEvent.submit(ok.closest('form')!)
    await act(async () => { await Promise.resolve() })
    expect(onSubmitValues).not.toHaveBeenCalled()
  })

  it('an adjuster cannot turn a field the table marks not editable into an input', async () => {
    adjuster.mockResolvedValue({ updatedFieldMetaData: { status: { ...field('status'), isEditable: true }, note: { ...field('note'), label: 'Remarks' } } })
    renderForm(order({ supplementalMetaData: { [MD]: { onLoadFormAdjuster: { name: 'OnLoad' } } } }), { record: stored })
    expect(await screen.findByLabelText(/^Remarks/)).toBeVisible()
    expect(screen.queryByLabelText(/^Status/)).toBeNull()
    expect(readOnlyValue('status')).toHaveTextContent('SHIPPED')
  })

  it('edit: sends only what a person may change, with the stored values of the rest left out', async () => {
    const user = userEvent.setup()
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    renderForm(order(), { record: stored })
    await user.type(screen.getByLabelText(/^Name/), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expect(sentNames(patch.mock.calls[0])).toEqual(['name', 'note', 'ownerId'])
  })

  it('copy: the source\'s values of such fields are neither shown nor sent', async () => {
    const user = userEvent.setup()
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(saved)
    renderForm(order(), { record: stored, isCopy: true })
    expect(readOnlyValue('status')).toHaveTextContent('OPEN')
    expect(readOnlyValue('customerId')).toBeNull()
    expect(readOnlyValue('createDate')).toBeNull()
    expect(screen.queryByText('SHIPPED')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expectNoneNotEditable(post.mock.calls[0])
    expect(sentNames(post.mock.calls[0])).toEqual(['name', 'note', 'ownerId'])
  })

  it('a retried create sends no blank part for such a field', async () => {
    const user = userEvent.setup()
    const post = vi.spyOn(apiClient, 'post').mockRejectedValueOnce(refusal(500, { error: 'Try again' })).mockResolvedValue(saved)
    renderForm(order())
    // an attempt that fails in the form, one the server fails, and the one that goes through
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Name is required')).toBeVisible()
    await user.type(screen.getByLabelText(/^Name/), 'New')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    // the inputs a person may fill in are sent, blank or not; nothing else is
    for (const call of post.mock.calls) {
      expectNoneNotEditable(call)
      expect(sentNames(call)).toEqual(['name', 'note', 'ownerId'])
    }
  })

  it('a retried edit sends no blank part for such a field', async () => {
    const user = userEvent.setup()
    const patch = vi.spyOn(apiClient, 'patch').mockRejectedValueOnce(refusal(400, { error: 'Not yet' })).mockResolvedValue(saved)
    renderForm(order(), { record: stored })
    await user.type(screen.getByLabelText(/^Name/), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2))
    for (const call of patch.mock.calls) {
      expectNoneNotEditable(call)
      expect(sentNames(call)).toEqual(['name', 'note', 'ownerId'])
    }
  })
})

describe('child rows saved with their parent', () => {
  const line: QTableMetaData = {
    name: 'orderLine', label: 'Order Line', isHidden: false, primaryKeyField: 'id',
    fields: {
      id: field('id', { type: 'INTEGER', isEditable: false }),
      orderId: field('orderId', { label: 'Order', type: 'INTEGER', isEditable: false }),
      sku: field('sku', { label: 'SKU', isRequired: true }),
      qty: field('qty', { label: 'Qty', type: 'INTEGER' }),
      state: field('state', { isEditable: false }),
      createDate: field('createDate', { label: 'Create Date', type: 'DATE_TIME', isEditable: false }),
    },
    sections: [{ name: 'main', label: 'Main', isHidden: false, fieldNames: ['id', 'orderId', 'sku', 'qty', 'state', 'createDate'] }],
    capabilities: [], exposedJoins: [], readPermission: true, insertPermission: true, editPermission: true, deletePermission: true,
    usesVariants: false, variantTableLabel: '',
  }
  const widgets = { lines: { name: 'lines', label: 'Lines', type: 'childRecordList', hasPermission: true, defaultValues: { manageAssociationName: 'orderLines' } } } as unknown as Record<string, QWidgetMetaData>
  const sections = [
    { name: 'main', label: 'Main', isHidden: false, fieldNames: ['name'] },
    { name: 'linesSection', label: 'Lines', isHidden: false, fieldNames: [], widgetName: 'lines' },
  ]
  const rows = [
    { tableName: 'orderLine', values: { id: 11, orderId: 7, sku: 'A-1', qty: 1, state: 'PICKED', createDate: '2024-01-01T00:00:00Z' }, displayValues: {} },
    { tableName: 'orderLine', values: { id: 12, orderId: 7, sku: 'B-2', qty: 2, state: 'NEW', createDate: '2024-01-02T00:00:00Z' }, displayValues: {} },
  ]

  async function editAddAndSave(parent: QTableMetaData, client: QueryClient) {
    const user = userEvent.setup()
    widgetData.mockResolvedValue({ type: 'childRecordList', canAddChildRecord: true, childTableMetaData: { name: 'orderLine', label: 'Order Line', primaryKeyField: 'id', fields: line.fields },
      defaultValuesForNewChildRecords: { orderId: 7 }, queryOutput: { records: rows } })
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    renderForm(parent, { record: stored, widgets }, client)
    await user.click(await screen.findByRole('button', { name: 'Edit Order Line row 1' }))
    const editDialog = await screen.findByRole('dialog', { name: 'Editing Order Line' })
    // the row's fields that are not editable are text in the child dialog, with their values
    expect(within(editDialog).queryByLabelText(/^State/)).toBeNull()
    expect(editDialog.querySelector('dd[data-qqq-id="state"]')).toHaveTextContent('PICKED')
    expect(editDialog.querySelector('dd[data-qqq-id="id"]')).toHaveTextContent('11')
    expect(within(editDialog).queryByRole('status')).toBeNull()
    const qty = within(editDialog).getByLabelText(/^Qty/)
    await user.clear(qty)
    await user.type(qty, '5')
    await user.click(within(editDialog).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(screen.getByRole('button', { name: 'Add new' }))
    const addDialog = await screen.findByRole('dialog', { name: 'Creating New Order Line' })
    // the parent's key, preset on a join field that is not editable, is text; the server joins the row to its parent
    expect(addDialog.querySelector('dd[data-qqq-id="orderId"]')).toHaveTextContent('7')
    expect(addDialog.querySelector('input[name="orderId"]')).toBeNull()
    await user.type(within(addDialog).getByLabelText(/^SKU/), 'C-3')
    await user.click(within(addDialog).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    return JSON.parse(String((patch.mock.calls[0][1] as FormData).get('associations')))
  }

  it('sends of each row its key and its editable values only, touched or not (child table from the server\'s metadata)', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    client.setQueryData(queryKeys.tableMetadata('orderLine'), line)
    const parent = order({ sections, associations: [{ name: 'orderLines', associatedTableName: 'orderLine', join: { name: 'orderJoinLine', type: 'ONE_TO_MANY', leftTable: 'order', rightTable: 'orderLine', joinOns: [{ leftField: 'id', rightField: 'orderId' }] } }] } as Partial<QTableMetaData>)
    expect(await editAddAndSave(parent, client)).toEqual({ orderLines: [
      { values: { id: 11, sku: 'A-1', qty: 5 } },
      { values: { id: 12, sku: 'B-2', qty: 2 } },
      { values: { sku: 'C-3' } },
    ] })
  })

  it('does the same from what the widget says of the child table when the parent does not declare the association', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    client.setQueryData(queryKeys.tableMetadata('orderLine'), line)
    expect(await editAddAndSave(order({ sections }), client)).toEqual({ orderLines: [
      { values: { id: 11, sku: 'A-1', qty: 5 } },
      { values: { id: 12, sku: 'B-2', qty: 2 } },
      { values: { sku: 'C-3' } },
    ] })
  })

  it('"Add new" is not offered where a value copied from the parent would go into a field that is not editable, and says why', async () => {
    const user = userEvent.setup()
    const lineOfClient: QTableMetaData = { ...line, fields: { ...line.fields, clientId: field('clientId', { label: 'Client', type: 'INTEGER', isEditable: false }) } }
    widgetData.mockResolvedValue({ type: 'childRecordList', canAddChildRecord: true, childTableMetaData: { name: 'orderLine', label: 'Order Line', primaryKeyField: 'id', fields: lineOfClient.fields },
      defaultValuesForNewChildRecords: { orderId: 7 }, defaultValuesForNewChildRecordsFromParentFields: { clientId: 'ownerId' }, queryOutput: { records: rows } })
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    client.setQueryData(queryKeys.tableMetadata('orderLine'), lineOfClient)
    const parent = order({ sections: [{ name: 'main', label: 'Main', isHidden: false, fieldNames: ['name', 'ownerId'] }, sections[1]] })
    renderForm(parent, { record: stored, widgets }, client)
    // the order's owner (4) would be copied into the line's Client, which a person may not set
    const add = await screen.findByRole('button', { name: 'Add new' })
    await waitFor(() => expect(add).toBeDisabled())
    expect(add).toHaveAccessibleDescription('Order Line cannot be created from here: Client is not editable.')
    expect(document.querySelector('[data-qqq-id="child-record-add-refused-lines"]')).toBeVisible()
    await user.click(add)
    expect(screen.queryByRole('dialog')).toBeNull()
    // a stored row is still edited: its values are the server's to keep
    await user.click(screen.getByRole('button', { name: 'Edit Order Line row 1' }))
    const editDialog = await screen.findByRole('dialog', { name: 'Editing Order Line' })
    expect(within(editDialog).queryByRole('alert')).toBeNull()
    await user.click(within(editDialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // with nothing to copy (the owner is cleared) the row needs only its parent's key, which the server sets
    await user.clear(screen.getByLabelText(/^Owner/))
    await waitFor(() => expect(add).toBeEnabled())
    expect(document.querySelector('[data-qqq-id="child-record-add-refused-lines"]')).toBeNull()
    await user.click(add)
    const addDialog = await screen.findByRole('dialog', { name: 'Creating New Order Line' })
    expect(within(addDialog).queryByRole('alert')).toBeNull()
    expect(addDialog.querySelector('dd[data-qqq-id="orderId"]')).toHaveTextContent('7')
    await user.type(within(addDialog).getByLabelText(/^SKU/), 'C-3')
    await user.click(within(addDialog).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String((patch.mock.calls[0][1] as FormData).get('associations'))).orderLines.at(-1)).toEqual({ values: { sku: 'C-3' } })
  })
})

// The server's handling of the records sent with a parent (QQQ core, UpdateAction and the UI
// API's associated record request): a record sent with its key is an update of that stored row;
// one without a key is an insert; a stored row that is not sent is deleted; and a value for a
// name the child table does not have is refused. So a stored row has to go with its key, or it
// is deleted and created anew without the values a person may not set.
describe('a row builder bound to an association', () => {
  const line: QTableMetaData = {
    name: 'orderLine', label: 'Order Line', isHidden: false, primaryKeyField: 'id',
    fields: {
      id: field('id', { type: 'INTEGER', isEditable: false }),
      orderId: field('orderId', { label: 'Order', type: 'INTEGER', isEditable: false }),
      sku: field('sku', { label: 'SKU', isRequired: true }),
      qty: field('qty', { label: 'Qty', type: 'INTEGER' }),
      state: field('state', { isEditable: false }),
      createDate: field('createDate', { label: 'Create Date', type: 'DATE_TIME', isEditable: false }),
    },
    sections: [{ name: 'main', label: 'Main', isHidden: false, fieldNames: ['id', 'orderId', 'sku', 'qty', 'state', 'createDate'] }],
    capabilities: [], exposedJoins: [], readPermission: true, insertPermission: true, editPermission: true, deletePermission: true,
    usesVariants: false, variantTableLabel: '',
  }
  // the widget as RowBuilderWidgetRenderer.Builder declares it for a record screen, and its data
  // as the renderer answers it: the association's stored records, whole, and the defaults of a new row
  const widget = (frontendFields: QFieldMetaData[]) => ({ lines: { name: 'lines', label: 'Lines', type: 'rowBuilder', hasPermission: true, defaultValues: {
    includeOnRecordEditScreen: true, isForRecordViewAndEditScreen: true, isEditable: false, mayReorderRows: false, useModalEditor: false,
    associationName: 'orderLines', parentTableName: 'order', frontendFields,
  } } }) as unknown as Record<string, QWidgetMetaData>
  const payload = (defaultValuesForNewRecords: Record<string, unknown> = {}) => ({ type: 'rowBuilder', defaultValuesForNewRecords, records: [
    { tableName: 'orderLine', recordLabel: 'A-1', values: { id: 11, orderId: 7, sku: 'A-1', qty: 1, state: 'PICKED', createDate: '2024-01-01T00:00:00Z' }, displayValues: { id: '11', orderId: 'Order 7', sku: 'A-1', qty: '1', state: 'Picked', createDate: '2024-01-01 12:00:00 AM UTC' } },
    { tableName: 'orderLine', recordLabel: 'B-2', values: { id: 12, orderId: 7, sku: 'B-2', qty: 2, state: 'SHIPPED', createDate: '2024-01-02T00:00:00Z' }, displayValues: { id: '12', orderId: 'Order 7', sku: 'B-2', qty: '2', state: 'Shipped', createDate: '2024-01-02 12:00:00 AM UTC' } },
  ] })
  const parent = order({
    sections: [{ name: 'main', label: 'Main', isHidden: false, fieldNames: ['name'] }, { name: 'linesSection', label: 'Lines', isHidden: false, fieldNames: [], widgetName: 'lines' }],
    associations: [{ name: 'orderLines', associatedTableName: 'orderLine', join: { name: 'orderJoinLine', type: 'ONE_TO_MANY', leftTable: 'order', rightTable: 'orderLine', joinOns: [{ leftField: 'id', rightField: 'orderId' }] } }],
  } as Partial<QTableMetaData>)
  const clientWithLine = () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    client.setQueryData(queryKeys.tableMetadata('orderLine'), line)
    return client
  }

  it('sends every stored row as that row, by its key, with what a person may edit; a new row without a key; nothing the child table does not have', async () => {
    const user = userEvent.setup()
    widgetData.mockResolvedValue(payload())
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    renderForm(parent, { record: stored, widgets: widget([line.fields.sku, line.fields.qty, line.fields.state]) }, clientWithLine())
    const skus = await screen.findAllByLabelText(/^SKU/)
    expect(skus).toHaveLength(2)
    await user.type(skus[0], '!')
    await user.click(document.querySelector('[data-qqq-id="row-builder-add-lines"]')!)
    await waitFor(() => expect(screen.getAllByLabelText(/^SKU/)).toHaveLength(3))
    await user.type(screen.getAllByLabelText(/^SKU/)[2], 'C-3')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    const sent = JSON.parse(String((patch.mock.calls[0][1] as FormData).get('associations')))
    expect(sent).toEqual({ orderLines: [
      // rows 11 and 12 are updated where they are: their state and their create date stay the server's
      { values: { id: 11, sku: 'A-1!', qty: 1 } },
      { values: { id: 12, sku: 'B-2', qty: 2 } },
      { values: { sku: 'C-3' } },
    ] })
    for (const row of sent.orderLines) expect(Object.keys(row.values).filter((name) => !(name in line.fields))).toEqual([])
  })

  it('refuses the save of a new row that would have to carry a value for a field that is not editable, whatever the widget knows of the field', async () => {
    const user = userEvent.setup()
    // the widget does not list State among its row fields, and starts a new row with a value for it
    widgetData.mockResolvedValue(payload({ state: 'NEW' }))
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(saved)
    renderForm(parent, { record: stored, widgets: widget([line.fields.sku, line.fields.qty]) }, clientWithLine())
    await screen.findAllByLabelText(/^SKU/)
    await user.click(document.querySelector('[data-qqq-id="row-builder-add-lines"]')!)
    await waitFor(() => expect(screen.getAllByLabelText(/^SKU/)).toHaveLength(3))
    await user.type(screen.getAllByLabelText(/^SKU/)[2], 'C-3')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Order Line cannot be created from here: State is not editable.')
    expect(patch).not.toHaveBeenCalled()
  })
})

describe('shown read-only, with its value', () => {
  it('edit: text with its label in its place, not an input, not disabled, not in the tab order', () => {
    renderForm(order(), { record: stored })
    for (const [name, text] of [['id', '7'], ['status', 'SHIPPED'], ['customerId', 'Acme']] as const) {
      const value = readOnlyValue(name)!
      expect(value).toHaveTextContent(text)
      expect(value.tagName).toBe('DD')
      expect(value).not.toHaveAttribute('tabindex')
      expect(value).not.toHaveAttribute('aria-labelledby')
      expect(value.closest('dl')!.querySelector('dt')).toHaveTextContent(order().fields[name].label)
      expect(document.querySelector(`input[name="${name}"], select[name="${name}"], textarea[name="${name}"]`)).toBeNull()
    }
    expect(document.querySelectorAll('input:disabled, select:disabled, textarea:disabled')).toHaveLength(0)
    // in the order the table's sections list it: after Name, before Owner
    const main = document.querySelector('[data-qqq-id="form-section-main"]')!
    expect([...main.querySelectorAll('[data-qqq-id^="field-wrapper-"], .field-wrapper')].map((wrapper) => wrapper.querySelector('dt, label')?.textContent?.replace(/\s*\*$/, '')))
      .toEqual(['Id', 'Name', 'Status', 'Customer', 'Owner', 'Note'])
    expect(readOnlyValue('hiddenCode')).toBeNull()
  })

  it('create: its default is shown as text; a field with nothing to show stays out; none is an input', () => {
    renderForm(order())
    expect(readOnlyValue('status')).toHaveTextContent('OPEN')
    expect(screen.queryByLabelText(/^Status/)).toBeNull()
    for (const name of ['id', 'customerId', 'createDate', 'modifyDate']) expect(readOnlyValue(name)).toBeNull()
    // a default is the server's to apply: nothing is said to be unsaved
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Dates' })).toBeNull()
  })

  it('locking the form while it saves reveals no input for such a field', async () => {
    const user = userEvent.setup()
    let finish: (value: unknown) => void = () => {}
    vi.spyOn(apiClient, 'post').mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderForm(order())
    await user.type(screen.getByLabelText(/^Name/), 'New')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('button', { name: 'Saving...' })).toBeDisabled()
    expect(screen.getByLabelText(/^Name/)).toBeDisabled()
    for (const name of NOT_EDITABLE) expect(document.querySelector(`input[name="${name}"]`), name).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Dates' })).toBeNull()
    await act(async () => { finish(saved) })
  })
})

describe('the server\'s refusal is shown by the field', () => {
  it('puts each fieldErrors message by its field, editable or not, and keeps what the person typed', async () => {
    const user = userEvent.setup()
    const patch = vi.spyOn(apiClient, 'patch').mockRejectedValue(refusal(400, {
      code: 'BAD_REQUEST', error: 'Error updating Order: Status cannot be changed. and Name is already taken.',
      fieldErrors: [{ field: 'status', message: 'Status cannot be changed.' }, { field: 'name', message: 'Name is already taken.' }],
    }))
    renderForm(order(), { record: stored })
    const name = screen.getByLabelText(/^Name/)
    await user.clear(name)
    await user.type(name, 'Typed by a person')
    await user.type(screen.getByLabelText(/^Note/), ' and kept')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))

    const status = readOnlyValue('status')!
    await waitFor(() => expect(document.getElementById('field-status-error')).toHaveTextContent('Status cannot be changed.'))
    expect(status).toHaveAttribute('aria-describedby', 'field-status-error')
    expect(status).toHaveTextContent('SHIPPED')
    // it can take focus now, and says which field it is: its label and value, then the message
    expect(status).toHaveAttribute('tabindex', '-1')
    expect(status).toHaveAccessibleName('Status SHIPPED')
    expect(status).toHaveAccessibleDescription('Status cannot be changed.')
    expect(document.getElementById('field-name-error')).toHaveTextContent('Name is already taken.')
    expect(screen.getByLabelText(/^Name/)).toHaveAttribute('aria-invalid', 'true')
    // every message found its field: nothing is repeated above the fields
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Typed by a person')
    expect(screen.getByLabelText(/^Note/)).toHaveValue('n and kept')
  })

  it('shows a field error for a field the form does not show above the fields, with the field\'s label', async () => {
    const user = userEvent.setup()
    vi.spyOn(apiClient, 'post').mockRejectedValue(refusal(400, {
      error: 'Error inserting Order: Hidden Code cannot be set. and must be a known account',
      fieldErrors: [{ field: 'hiddenCode', message: 'Hidden Code cannot be set.' }, { field: 'customerId', message: 'must be a known account' }],
    }))
    renderForm(order())
    await user.type(screen.getByLabelText(/^Name/), 'New')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Hidden Code cannot be set.')
    expect(alert).toHaveTextContent('Customer: must be a known account')
    expect(alert).not.toHaveTextContent('Error inserting Order')
    expect(screen.getByLabelText(/^Name/)).toHaveValue('New')
  })

  it('still shows a reason the refusal gives that no field error carries', async () => {
    const user = userEvent.setup()
    vi.spyOn(apiClient, 'patch').mockRejectedValue(refusal(400, {
      error: 'Error updating Order: Status cannot be changed. and A record of orderLine that was sent with it was refused.',
      fieldErrors: [{ field: 'status', message: 'Status cannot be changed.' }],
    }))
    renderForm(order(), { record: stored })
    await user.type(screen.getByLabelText(/^Name/), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A record of orderLine that was sent with it was refused.')
    expect(document.getElementById('field-status-error')).toHaveTextContent('Status cannot be changed.')
  })

  it('reads a refusal that only names fields as what it says about them, never as the HTTP library\'s words', async () => {
    const user = userEvent.setup()
    vi.spyOn(apiClient, 'patch').mockRejectedValue(refusal(400, { fieldErrors: [{ field: 'status', message: 'Status cannot be changed.' }, { field: 'hiddenCode', message: 'Hidden Code cannot be changed' }] }))
    renderForm(order(), { record: stored })
    await user.type(screen.getByLabelText(/^Name/), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(document.getElementById('field-status-error')).toHaveTextContent('Status cannot be changed.'))
    // the message for the field the form does not show stands above the fields; the other is by its field
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Hidden Code cannot be changed')
    expect(alert).not.toHaveTextContent('Status cannot be changed.')
    expect(document.body).not.toHaveTextContent('Request failed with status code 400')
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Old!')
  })

  it('shows a 400 without fieldErrors as before, from a server that does not send them', async () => {
    const user = userEvent.setup()
    vi.spyOn(apiClient, 'patch').mockRejectedValue(refusal(400, { error: 'Error updating Order: something is wrong' }))
    renderForm(order(), { record: stored })
    await user.type(screen.getByLabelText(/^Name/), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Error updating Order: something is wrong')
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Old!')
  })
})

describe('a table that does not take the write', () => {
  it.each([
    ['post', undefined, 'Records of Order cannot be created.'],
    ['patch', stored, 'Records of Order cannot be changed.'],
  ] as const)('shows the server\'s message of a 403 from %s', async (method, record, message) => {
    const user = userEvent.setup()
    vi.spyOn(apiClient, method).mockRejectedValue(refusal(403, { code: 'FORBIDDEN', error: message }))
    renderForm(order(), { record })
    await user.type(screen.getByLabelText(/^Name/), 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByLabelText(/^Name/)).toHaveValue(record ? 'Oldx' : 'x')
  })
})
