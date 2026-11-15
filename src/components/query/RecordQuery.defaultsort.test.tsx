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

// The sort a record list opens with: the one its table declares
// (`supplementalMetaData.nextUi.defaultSort`), unless the person has a sort of their own (in the
// address, in a saved view, or remembered by the browser), and primary key descending otherwise.

import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { QFilterOrderBy, QTableMetaData } from '@/types'
import type { QueryRecordsRequest } from '@/lib/api/tables'
import { QContextProvider } from '@/lib/context/q-context'
import { useRecordQuery } from '@/lib/hooks/use-record-query'
import { emptyFilter, serializeFilter } from '@/lib/utils/filter-utils'
import { defaultColumnVisibility } from '@/lib/utils/query-columns'
import { qInstance } from '@/mocks/fixtures/q-instance'
import { server } from '@/mocks/node'
import { RecordQuery } from './RecordQuery'

let search = ''
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/app/person',
  useSearchParams: () => new URLSearchParams(search),
}))

const NEWEST_FIRST: QFilterOrderBy[] = [{ fieldName: 'modifyDate', isAscending: false }]
const PRIMARY_KEY_DESCENDING: QFilterOrderBy[] = [{ fieldName: 'id', isAscending: false }]

/**
 * The people table, declaring a default sort unless told otherwise.
 *
 * @param defaultSort - The declared sort; `null` for a table that declares none.
 * @returns Table metadata and the table registry.
 */
function tables(defaultSort: unknown = NEWEST_FIRST) {
  const allTables = structuredClone(qInstance.tables)
  if (defaultSort !== null) allTables.person.supplementalMetaData = { nextUi: { defaultSort } }
  return { tableName: 'person', tableMetaData: allTables.person as QTableMetaData, allTables }
}

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}><QContextProvider>{children}</QContextProvider></QueryClientProvider>
}

/**
 * Records what the list asks the server for.
 *
 * @returns The sort of the latest query request.
 */
function captureSort() {
  const sorts: (QFilterOrderBy[] | undefined)[] = []
  server.use(http.post('/qqq/v1/table/person/:action', async ({ request, params }) => {
    const body = await request.json() as QueryRecordsRequest
    if (params.action === 'query') sorts.push(body.filter.orderBys)
    return HttpResponse.json(params.action === 'query' ? { records: [{ tableName: 'person', recordLabel: 'Alice', values: { id: 1, firstName: 'Alice' } }] } : { count: 1 })
  }))
  return () => sorts.at(-1)
}

/** The sort the address carries, if any. */
const addressSort = () => {
  const encoded = new URLSearchParams(window.location.search).get('filter')
  return encoded ? (JSON.parse(atob(encoded)) as { orderBys?: QFilterOrderBy[] }).orderBys : undefined
}

describe('record list default sort', () => {
  beforeEach(() => {
    search = ''
    localStorage.clear()
    window.history.replaceState(null, '', '/app/person')
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('opens with the sort the table declares, without putting it in the address', async () => {
    const lastSort = captureSort()
    render(<RecordQuery {...tables()} />, { wrapper })
    expect((await screen.findAllByText('Alice'))[0]).toBeVisible()
    expect(lastSort()).toEqual(NEWEST_FIRST)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Toggle advanced filter panel' }))
    expect(screen.getByRole('combobox', { name: 'Sort field' })).toHaveValue('modifyDate')
    // a default is not a choice: nothing to share in the address, nothing to save or reset
    expect(addressSort()).toBeUndefined()
    expect(screen.queryByRole('button', { name: 'Reset All Changes' })).not.toBeInTheDocument()
  })

  it('opens by primary key descending when the table declares nothing, or nothing usable', async () => {
    for (const declared of [null, [], [{ fieldName: 'noSuchField', isAscending: false }], 'modifyDate']) {
      const lastSort = captureSort()
      const view = render(<RecordQuery {...tables(declared)} />, { wrapper })
      expect((await screen.findAllByText('Alice'))[0]).toBeVisible()
      expect(lastSort()).toEqual(PRIMARY_KEY_DESCENDING)
      expect(addressSort()).toBeUndefined()
      view.unmount()
      localStorage.clear()
    }
  })

  it('a sort in the address wins over the declared one', async () => {
    const mine = [{ fieldName: 'lastName', isAscending: true }]
    search = new URLSearchParams({ filter: serializeFilter({ criteria: [], booleanOperator: 'AND', orderBys: mine }) }).toString()
    const lastSort = captureSort()
    render(<RecordQuery {...tables()} />, { wrapper })
    expect((await screen.findAllByText('Alice'))[0]).toBeVisible()
    expect(lastSort()).toEqual(mine)
  })

  it("a person's own sort is kept, remembered for the next visit, and Reset returns to the declared one", async () => {
    const user = userEvent.setup()
    const lastSort = captureSort()
    const first = render(<RecordQuery {...tables()} />, { wrapper })
    expect((await screen.findAllByText('Alice'))[0]).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Toggle advanced filter panel' }))
    const mode = within(screen.getByRole('group', { name: 'Filter mode' }))
    await user.selectOptions(mode.getByRole('combobox', { name: 'Sort field' }), 'lastName')
    await waitFor(() => expect(lastSort()).toEqual([{ fieldName: 'lastName', isAscending: false }]))
    // now it is a choice: it is in the address, and it can be reset
    await waitFor(() => expect(addressSort()).toEqual([{ fieldName: 'lastName', isAscending: false }]))
    expect(screen.getByRole('button', { name: 'Reset All Changes' })).toBeInTheDocument()

    // the next visit (no sort in the address) opens with the remembered sort, not the declared one
    first.unmount()
    window.history.replaceState(null, '', '/app/person')
    render(<RecordQuery {...tables()} />, { wrapper })
    expect((await screen.findAllByText('Alice'))[0]).toBeVisible()
    await waitFor(() => expect(lastSort()).toEqual([{ fieldName: 'lastName', isAscending: false }]))

    await user.click(await screen.findByRole('button', { name: 'Reset All Changes' }))
    await waitFor(() => expect(lastSort()).toEqual(NEWEST_FIRST))
    await waitFor(() => expect(addressSort()).toBeUndefined())
    expect(screen.queryByRole('button', { name: 'Reset All Changes' })).not.toBeInTheDocument()
  })

  it("a saved view's sort wins, when the view is opened and when it is applied later", () => {
    const { tableMetaData, allTables } = tables()
    const viewSort = [{ fieldName: 'firstName', isAscending: true }]
    const view = {
      userFilter: emptyFilter(50), sortOrder: viewSort, columnVisibility: defaultColumnVisibility(tableMetaData),
      columnOrder: [], columnWidths: {}, pageSize: 50, filterMode: 'basic' as const,
    }
    const opened = renderHook(() => useRecordQuery({ tableName: 'person', tableMetaData, allTables, initialView: view, paused: true }), { wrapper })
    expect(opened.result.current.filter.sortOrder).toEqual(viewSort)
    expect(opened.result.current.filter.defaultSort).toEqual(NEWEST_FIRST)

    const applied = renderHook(() => useRecordQuery({ tableName: 'person', tableMetaData, allTables, paused: true }), { wrapper })
    expect(applied.result.current.filter.sortOrder).toEqual(NEWEST_FIRST)
    act(() => applied.result.current.applyView(view))
    expect(applied.result.current.filter.sortOrder).toEqual(viewSort)
    // clearing a sort returns to the declared default, not to the primary key
    act(() => applied.result.current.filter.setSort([]))
    expect(applied.result.current.filter.sortOrder).toEqual(NEWEST_FIRST)
  })

  it('keeps the same default sort when metadata is loaded again with the same declaration', () => {
    const { tableMetaData, allTables } = tables()
    const hook = renderHook(({ table }) => useRecordQuery({ tableName: 'person', tableMetaData: table, allTables, paused: true }), { wrapper, initialProps: { table: tableMetaData } })
    const before = hook.result.current.filter.defaultSort
    hook.rerender({ table: structuredClone(tableMetaData) })
    expect(hook.result.current.filter.defaultSort).toBe(before)
  })
})
