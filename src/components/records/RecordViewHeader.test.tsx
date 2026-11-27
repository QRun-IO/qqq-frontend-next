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
// Phone action sheet: focus management and routes (QRun-IO/qqq#694, #649)

import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { QProcessMetaData, QTableMetaData } from '@/types'
import type { AuditSource } from '@/lib/api/audits'
import type { RecordViewActionsPlacement } from '@/lib/utils/record-layout-utils'
import { RecordViewHeader } from './RecordViewHeader'

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace }) }))
vi.mock('@/lib/hooks/use-audit-records', () => ({
  useAuditRecords: () => ({ auditRecords: [], isLoading: false, isError: false, error: null }),
}))

const table = {
  name: 'person', label: 'Person', primaryKeyField: 'id', fields: { id: { name: 'id', label: 'Id', type: 'INTEGER' } },
  insertPermission: true, editPermission: true, deletePermission: true, readPermission: true,
  capabilities: ['TABLE_QUERY', 'TABLE_GET', 'TABLE_INSERT', 'TABLE_UPDATE', 'TABLE_DELETE'],
} as unknown as QTableMetaData

function renderHeader(processes?: QProcessMetaData[], actionsPlacement?: RecordViewActionsPlacement) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordViewHeader
        actionsPlacement={actionsPlacement}
        tableMetaData={table}
        record={{ tableName: 'person', values: { id: 5 }, recordLabel: 'Morgan Sample' }}
        t1Fields={[]}
        viewMode="tabs"
        setViewMode={vi.fn()}
        hideActions={false}
        navigateFrom={{ path: '/app/person', label: 'Person' }}
        processes={processes}
      />
    </QueryClientProvider>
  )
}

describe('RecordViewHeader phone action sheet', () => {
  beforeEach(() => vi.clearAllMocks())

  it('moves focus into the sheet, and Escape closes it back onto the trigger', async () => {
    const user = userEvent.setup()
    renderHeader()
    const trigger = screen.getByRole('button', { name: 'Record actions' })
    await user.click(trigger)
    expect(screen.getByRole('button', { name: 'Close actions menu' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Record actions' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('keeps Tab and Shift+Tab inside the open sheet', async () => {
    const user = userEvent.setup()
    renderHeader()
    await user.click(screen.getByRole('button', { name: 'Record actions' }))
    const close = screen.getByRole('button', { name: 'Close actions menu' })
    const remove = screen.getByRole('button', { name: 'Delete Person' })
    expect(close).toHaveFocus()
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    expect(remove).toHaveFocus()
    await user.tab()
    expect(close).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Edit Person' })).toHaveFocus()
  })

  it('scrolls a long action list inside the sheet', async () => {
    const user = userEvent.setup()
    renderHeader()
    await user.click(screen.getByRole('button', { name: 'Record actions' }))
    const sheet = screen.getByRole('dialog', { name: 'Record actions' })
    expect(sheet).toHaveClass('max-h-[85vh]', 'flex-col')
    expect(sheet.querySelector('[data-qqq-id="mobile-actions-list"]')).toHaveClass('overflow-y-auto', 'min-h-0')
  })

  it('returns focus to the trigger when the delete dialog opened from the sheet closes', async () => {
    const user = userEvent.setup()
    renderHeader()
    const trigger = screen.getByRole('button', { name: 'Record actions' })
    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: 'Delete Person' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
    expect(document.body).not.toHaveFocus()
  })

  it('runs a process named by a custom table menu on the phone', async () => {
    const user = userEvent.setup()
    const customTable = { ...table, menus: [{ slot: 'VIEW_SCREEN_ACTIONS', label: 'Actions', items: [
      { itemType: 'RUN_PROCESS', label: 'Tag Records', values: { processName: 'tagRecords' } },
    ] }] } as QTableMetaData
    const process = { name: 'tagRecords', label: 'Tag Records', hasPermission: true } as QProcessMetaData
    render(<QueryClientProvider client={new QueryClient()}>
      <RecordViewHeader tableMetaData={customTable}
        record={{ tableName: 'person', values: { id: 5 }, recordLabel: 'Morgan Sample' }}
        t1Fields={[]} viewMode="tabs" setViewMode={vi.fn()} hideActions={false}
        navigateFrom={{ path: '/app/person', label: 'Person' }} allProcesses={{ tagRecords: process }} />
    </QueryClientProvider>)
    await user.click(screen.getByRole('button', { name: 'Record actions' }))
    await user.click(screen.getByRole('button', { name: 'Tag Records' }))
    expect(push).toHaveBeenCalledWith('/app/tagRecords/?recordsParam=recordIds&recordIds=5&tableName=person&returnTo=%2Fapp%2Fperson%2F5')
  })
})

describe('RecordViewHeader #/launchProcess= links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState(null, '', '/app/person/5')
  })

  it('launches a table process missing from the screen list (hidden) without a tableName', async () => {
    window.location.hash = '#/launchProcess=person.bulkEdit'
    renderHeader([])
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/app/person.bulkEdit/?recordsParam=recordIds&recordIds=5&returnTo=%2Fapp%2Fperson%2F5'))
  })

  it('names this table for a process added to every screen', async () => {
    window.location.hash = '#/launchProcess=tagRecords'
    renderHeader([{ name: 'tagRecords', label: 'Tag Records', hasPermission: true } as QProcessMetaData])
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/app/tagRecords/?recordsParam=recordIds&recordIds=5&tableName=person&returnTo=%2Fapp%2Fperson%2F5'))
  })
})

const readOnly = { ...table, insertPermission: false, editPermission: false, deletePermission: false,
  capabilities: ['TABLE_QUERY', 'TABLE_GET'] } as unknown as QTableMetaData

function renderTable(tableMetaData: QTableMetaData, auditSource: AuditSource = null) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordViewHeader tableMetaData={tableMetaData} record={{ tableName: 'person', values: { id: 5 }, recordLabel: 'Morgan Sample' }}
        t1Fields={[]} viewMode="tabs" setViewMode={vi.fn()} hideActions={false} navigateFrom={{ path: '/app/person', label: 'Person' }}
        auditSource={auditSource} />
    </QueryClientProvider>
  )
}

/** Labels of the desktop Actions menu's items, after opening it. */
async function openDesktopActions(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Record actions menu' }))
  return screen.getAllByRole('menuitem').map((item) => item.textContent)
}

describe('RecordViewHeader for a read-only user', () => {
  beforeEach(() => vi.clearAllMocks())

  it('still offers Developer Mode from the desktop Actions menu, with no write actions (#45)', async () => {
    const user = userEvent.setup()
    renderTable(readOnly)
    for (const action of ['Edit', 'Copy', 'Delete']) {
      expect(screen.queryByRole('button', { name: `${action} Person record` })).not.toBeInTheDocument()
    }
    const items = await openDesktopActions(user)
    expect(items).toEqual(['Developer Mode'])
    await user.click(screen.getByRole('menuitem', { name: 'Developer Mode' }))
    expect(push).toHaveBeenCalledWith('/app/person/5/dev')
  })

  it('offers Developer Mode and Audit from the phone sheet', async () => {
    const user = userEvent.setup()
    renderTable(readOnly, 'table')
    await user.click(screen.getByRole('button', { name: 'Record actions' }))
    const sheet = screen.getByRole('dialog', { name: 'Record actions' })
    expect(within(sheet).getByRole('button', { name: 'Developer Mode' })).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Audit' })).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'Edit Person' })).not.toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'Delete Person' })).not.toBeInTheDocument()
  })

  it('offers no Actions controls when a custom menu resolves to nothing', () => {
    const empty = { ...readOnly, menus: [{ slot: 'VIEW_SCREEN_ACTIONS', label: 'Actions', items: [
      { itemType: 'BUILT_IN', values: { option: 'EDIT' } },
    ] }] } as unknown as QTableMetaData
    renderTable(empty)
    expect(screen.queryByRole('button', { name: 'Record actions menu' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record actions' })).not.toBeInTheDocument()
  })
})

describe('RecordViewHeader Actions menu for a table without processes or a custom menu (#45)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders the default menu with New, Copy, Delete and Developer Mode', async () => {
    const user = userEvent.setup()
    renderTable(table)
    expect(await openDesktopActions(user)).toEqual(['New', 'Copy', 'Edit', 'Delete', 'Developer Mode'])
    await user.click(screen.getByRole('menuitem', { name: 'Developer Mode' }))
    expect(push).toHaveBeenCalledWith('/app/person/5/dev')
  })

  it('adds Audit when the user can read audits', async () => {
    const user = userEvent.setup()
    renderTable(table, 'table')
    const items = await openDesktopActions(user)
    expect(items).toContain('Developer Mode')
    expect(items).toContain('Audit')
  })

  it('does not duplicate Copy or Delete as standalone buttons beside the menu', async () => {
    const user = userEvent.setup()
    renderTable(table)
    expect(screen.getByRole('button', { name: 'Edit Person record' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy Person record' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Person record' })).not.toBeInTheDocument()
    const items = await openDesktopActions(user)
    expect(items.filter((label) => label === 'Copy')).toHaveLength(1)
    expect(items.filter((label) => label === 'Delete')).toHaveLength(1)
  })
})

describe('RecordViewHeader layout', () => {
  it('keeps secondary actions in the process menu without duplicate desktop buttons', async () => {
    const user = userEvent.setup()
    renderHeader([{ name: 'tagRecords', label: 'Tag Records', hasPermission: true } as QProcessMetaData])
    expect(screen.queryByRole('button', { name: 'Copy Person record' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Person record' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Record actions menu' }))
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Copy' }))
    expect(push).toHaveBeenCalledWith('/app/person/5/copy')
  })

  it('keeps the table processes in the Actions menu alongside Developer Mode', async () => {
    const user = userEvent.setup()
    renderHeader([{ name: 'tagRecords', label: 'Tag Records', hasPermission: true } as QProcessMetaData])
    expect(await openDesktopActions(user)).toEqual(['New', 'Copy', 'Edit', 'Delete', 'Tag Records', 'Developer Mode'])
  })

  it('lets the controls wrap onto their own row instead of squeezing the title', () => {
    renderHeader()
    const header = document.querySelector('[data-qqq-id="record-view-header"]')
    expect(header).toHaveClass('flex-wrap')
    const title = screen.getByRole('heading', { level: 1, name: 'Morgan Sample' })
    expect(title.parentElement?.parentElement).toHaveClass('flex-1', 'basis-56', 'min-w-0')
    // A full-width row on phones, beside the title from md up when it fits
    expect(document.querySelector('[data-qqq-id="record-view-controls"]')).toHaveClass('w-full', 'flex-wrap', 'md:w-auto')
  })

  it('places desktop actions beside the title when metadata requests inline placement', () => {
    renderHeader(undefined, 'INLINE_WITH_PAGE_TITLE')
    const title = screen.getByRole('heading', { level: 1, name: 'Morgan Sample' })
    const actions = document.querySelector('[data-qqq-id="record-view-desktop-actions"]')
    expect(title.parentElement).toContainElement(actions as HTMLElement)
    expect(document.querySelector('[data-qqq-id="record-view-controls"]')).not.toContainElement(actions as HTMLElement)
  })
})

describe('RecordViewHeader audit history', () => {
  it('returns focus to the Audit button when the dialog closes, even if the click did not focus it', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordViewHeader tableMetaData={table} record={{ tableName: 'person', values: { id: 5 }, recordLabel: 'Morgan Sample' }}
          t1Fields={[]} viewMode="tabs" setViewMode={vi.fn()} hideActions={false} navigateFrom={{ path: '/app/person', label: 'Person' }}
          auditSource="table" />
      </QueryClientProvider>
    )
    const audit = screen.getByRole('button', { name: 'Audit history for Morgan Sample' })
    // Safari does not focus a clicked button
    audit.click()
    expect(await screen.findByRole('dialog')).toHaveTextContent('No audits were found for this record.')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(audit).toHaveFocus())
  })
})

describe('RecordViewHeader Material CSS hooks (QRun-IO/qqq#731)', () => {
  it('wraps the header in record-view-header-{table} and marks the avatar and title', () => {
    renderHeader()
    const wrapper = document.querySelector('[data-qqq-id="record-view-header-person"]')
    expect(wrapper).toContainElement(document.querySelector('[data-qqq-id="record-view-header"]') as HTMLElement)
    expect(wrapper?.querySelector('[data-qqq-id="record-view-avatar-person"]')).toHaveTextContent('MS')
    expect(screen.getByRole('heading', { level: 1, name: 'Morgan Sample' })).toHaveAttribute('data-qqq-id', 'record-view-title-person')
  })
})

describe('RecordViewHeader primary section help (QRun-IO/qqq#681)', () => {
  const sections = [
    { name: 'identity', label: 'Identity', tier: 'T1', fieldNames: ['id'], helpContents: [{ summary: 'Who this person is', content: 'Who this person is' }] },
    { name: 'plain', label: 'Plain', tier: 'T1', fieldNames: ['id'] },
    { name: 'summaryWidget', label: 'Summary', tier: 'T1', fieldNames: [], widgetName: 'w', helpContents: [{ summary: 'Shown by the widget section itself' }] },
  ] as unknown as import('@/types').QTableSection[]

  function renderWith(viewMode: 'tabs' | 'list') {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordViewHeader tableMetaData={table} record={{ tableName: 'person', values: { id: 5 }, recordLabel: 'Morgan Sample' }}
          t1Fields={[]} t1Sections={sections} viewMode={viewMode} setViewMode={vi.fn()} hideActions navigateFrom={{ path: '/app/person', label: 'Person' }} />
      </QueryClientProvider>
    )
  }

  it('shows the help of a T1 section that is flattened into the header', () => {
    renderWith('tabs')
    expect(document.querySelector('[data-qqq-id="record-header-section-identity"]')).toHaveTextContent('Identity')
    expect(document.querySelector('[data-qqq-id="section-help-identity"]')).not.toBeNull()
    expect(document.querySelector('[data-qqq-id="record-header-section-plain"]')).toBeNull()
    expect(document.querySelector('[data-qqq-id="record-header-section-summaryWidget"]')).toBeNull()
  })

  it('leaves the help to the section headings in the list view', () => {
    renderWith('list')
    expect(document.querySelector('[data-qqq-id="record-header-section-identity"]')).toBeNull()
  })
})
