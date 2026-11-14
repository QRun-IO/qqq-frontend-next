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

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { axe } from 'jest-axe'

import type { QAuditRecord, QTableMetaData } from '@/types'
import { useAuditRecords } from '@/lib/hooks/use-audit-records'
import { AuditHistoryDialog } from './AuditHistoryDialog'

vi.mock('@/lib/hooks/use-audit-records', () => ({ useAuditRecords: vi.fn() }))

const tableMetaData = { name: 'recordLab', label: 'Record Lab', fields: {} } as QTableMetaData
const records: QAuditRecord[] = [
  { id: 1, auditTableName: 'audit', recordId: 7, timestamp: '2026-01-05T18:00:00Z', user: 'Alice', action: 'UPDATE', message: 'First', fieldChanges: [] },
  { id: 2, auditTableName: 'audit', recordId: 7, timestamp: '2026-01-05T17:00:00Z', user: 'Bob', action: 'UPDATE', message: 'Second', fieldChanges: [] },
  { id: 3, auditTableName: 'audit', recordId: 7, timestamp: '2026-01-03T18:00:00Z', user: 'Alice', action: 'INSERT', message: 'Third', fieldChanges: [] },
]

beforeEach(() => {
  localStorage.clear()
  vi.mocked(useAuditRecords).mockReset()
  vi.mocked(useAuditRecords).mockReturnValue({
    auditRecords: records, total: 12, isLoading: false, isError: false, error: null, refetch: vi.fn(),
  } as unknown as ReturnType<typeof useAuditRecords>)
})

describe('AuditHistoryDialog', () => {
  it('groups audits by local date and reports a capped result', () => {
    render(<AuditHistoryDialog open onOpenChange={vi.fn()} source="process" tableMetaData={tableMetaData} primaryKey={7} recordLabel="Record 7" />)
    expect(screen.getByText('Showing first 3 of 12 audit details for this record')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2)
  })

  it('restores and persists the selected audit sort direction', () => {
    localStorage.setItem('audit.sortDirection', 'true')
    render(<AuditHistoryDialog open onOpenChange={vi.fn()} source="process" tableMetaData={tableMetaData} primaryKey={7} recordLabel="Record 7" />)
    expect(vi.mocked(useAuditRecords)).toHaveBeenLastCalledWith(expect.objectContaining({ isSortAscending: true }))
    const descending = screen.getByRole('button', { name: 'Sort by time descending (newest to oldest)' })
    fireEvent.click(descending)
    expect(localStorage.getItem('audit.sortDirection')).toBe('false')
    expect(vi.mocked(useAuditRecords)).toHaveBeenLastCalledWith(expect.objectContaining({ isSortAscending: false }))
  })
})
describe('AuditHistoryDialog layout', () => {
  const LONG_ID = 'a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086'
  const history = (state: Partial<ReturnType<typeof useAuditRecords>>) =>
    vi.mocked(useAuditRecords).mockReturnValue({ auditRecords: [], total: null, isLoading: false, isError: false, error: null, refetch: vi.fn(), ...state } as unknown as ReturnType<typeof useAuditRecords>)
  const open = (recordLabel = LONG_ID, primaryKey: string | number = LONG_ID) =>
    render(<AuditHistoryDialog open onOpenChange={vi.fn()} source="process" tableMetaData={tableMetaData} primaryKey={primaryKey} recordLabel={recordLabel} />)

  it('keeps a 64 character identifier inside the header: it may shrink and wrap, the controls may not', () => {
    open()
    const dialog = screen.getByRole('dialog', { name: `Audit for Record Lab: ${LONG_ID}` })
    const header = dialog.querySelector('[data-qqq-id="audit-history-header"]')!
    const title = screen.getByRole('heading', { level: 2 })
    const controls = header.querySelector('[data-qqq-id="audit-history-controls"]')!

    // the heading's column is allowed to be narrower than its text, and the text breaks anywhere
    expect(header).toHaveClass('grid', 'grid-cols-[minmax(0,1fr)_auto]')
    expect(title).toHaveClass('min-w-0', '[overflow-wrap:anywhere]', 'line-clamp-3')
    // cut text stays available: in the title attribute and in the dialog's name
    expect(title).toHaveAttribute('title', `Audit for Record Lab: ${LONG_ID}`)
    expect(title).toHaveTextContent(LONG_ID)
    // every control is in the header, in the column that keeps its size
    expect(controls).toHaveClass('shrink-0')
    expect(controls.parentElement).toBe(header)
    for (const name of ['Copy record ID', 'Sort by time ascending (oldest to newest)', 'Sort by time descending (newest to oldest)', 'Close audit history']) {
      expect(within(controls as HTMLElement).getByRole('button', { name })).toBeInTheDocument()
    }
  })

  it('copies the full identifier, and names what it copies', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    open()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy record ID' })) })
    expect(writeText).toHaveBeenCalledWith(LONG_ID)
    expect(screen.getByRole('button', { name: 'Copy record ID: copied' })).toBeInTheDocument()
  })

  it('names the copy button for a label that is not the record ID', () => {
    open('Alice Johnson', 7)
    expect(screen.getByRole('button', { name: 'Copy record label' })).toBeInTheDocument()
  })

  it('shows an empty history as one block: icon and sentence together, no list and no band below', async () => {
    history({ auditRecords: [] })
    open()
    const dialog = screen.getByRole('dialog')
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('No audits were found for this record.')
    expect(status).toHaveAttribute('data-empty', 'true')
    expect(status).toHaveClass('flex', 'flex-col', 'items-center', 'text-center')
    // the icon belongs to the sentence, and is the only one outside the header
    expect(status.querySelectorAll('svg')).toHaveLength(1)
    expect(status.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(status).not.toHaveClass('border-b')
    // header and status are the whole dialog
    expect(dialog.children).toHaveLength(2)
    expect(dialog.lastElementChild).toBe(status)
    expect(screen.queryByRole('list', { name: 'Audits' })).not.toBeInTheDocument()
    expect(await axe(dialog)).toHaveNoViolations()
  })

  it('shows loading and an error as a line, without the empty-state icon or an empty body', () => {
    history({ isLoading: true })
    const { unmount } = open()
    expect(screen.getByRole('status')).toHaveTextContent('Loading audits...')
    expect(screen.getByRole('status').querySelector('svg')).toBeNull()
    expect(screen.getByRole('dialog').children).toHaveLength(2)
    unmount()

    history({ isError: true, error: new Error('boom') })
    open()
    expect(screen.getByRole('alert')).toHaveTextContent('Error loading audits')
    expect(screen.getByRole('alert').querySelector('svg')).toBeNull()
    expect(screen.getByRole('dialog').children).toHaveLength(2)
  })

  it('keeps the count line above the list when there are audits', () => {
    history({ auditRecords: records, total: null })
    open('Record 7', 7)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Showing all 3 audits for this record')
    expect(status).toHaveClass('border-b')
    expect(status.querySelector('svg')).toBeNull()
    expect(screen.getByRole('list', { name: 'Audits' })).toBeInTheDocument()
  })
})
