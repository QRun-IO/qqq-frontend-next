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

// Every sub-view of the record list (the explore views and the saved analysis viewer) must leave
// a way back to the list it was opened from: its own back control, the table's breadcrumb and the
// browser's Back button. The tests walk the registry, so a view added to it without a way back,
// or one that loses the list's filter or page, fails here.

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { qInstance } from '@/mocks/fixtures/q-instance'
import { server } from '@/mocks/node'
import { QContextProvider } from '@/lib/context/q-context'
import { EXPLORE_LABELS, EXPLORE_VIEWS } from '@/lib/utils/data-analysis-explore'
import { serializeFilter } from '@/lib/utils/filter-utils'
import { listSearch, TABLE_SUB_VIEWS, type TableSubView } from '@/lib/utils/table-sub-views'
import Breadcrumbs from '@/components/layout/Breadcrumbs'
import { relationshipCapabilities } from '../../../tests/fixtures/data-analysis-compare'
import { RecordQuery } from './RecordQuery'

vi.mock('next/navigation', async () => (await import('../../../tests/helpers/history-navigation')).historyNavigation)
vi.mock('@/lib/api/data-analysis', async (original) => ({
  ...(await original<typeof import('@/lib/api/data-analysis')>()),
  getCapabilities: vi.fn(async () => relationshipCapabilities),
  listSavedAnalyses: vi.fn(async () => ({ analyses: [] })),
  runSavedAnalysis: vi.fn(() => new Promise(() => undefined)),
}))

const LIST = '[data-qqq-id="record-query-person"]'
const criteria = [{ fieldName: 'firstName', operator: 'EQUALS' as const, values: ['Alice'] }]
const orderBys = [{ fieldName: 'firstName', isAscending: true }]
const filter = serializeFilter({ criteria, booleanOperator: 'AND', orderBys })
/** The list as the person left it: page 2 of a filtered, sorted, searched query. */
const listAddress = `/app/person?${new URLSearchParams({ page: '2', pageSize: '25', filter, q: 'ali' })}`

/**
 * The page: the header's breadcrumb and the record list, on one address.
 *
 * @returns Both.
 */
function Page() {
  const tables = structuredClone(qInstance.tables)
  return (
    <>
      <Breadcrumbs pathToLabelMap={{ '/app/person': tables.person.label }} />
      <RecordQuery tableName="person" tableMetaData={tables.person} allTables={tables} />
    </>
  )
}

function renderAt(address: string) {
  // a new entry, so no test starts with another test's Forward entries
  window.history.pushState(null, '', address)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><QContextProvider><Page /></QContextProvider></QueryClientProvider>)
}

/**
 * What the address says about the list.
 *
 * @returns Its page, page size, search, and the filter with its sort.
 */
function listState() {
  const params = new URLSearchParams(window.location.search)
  const encoded = params.get('filter')
  const decoded = encoded ? JSON.parse(atob(encoded)) as { criteria?: unknown; orderBys?: unknown } : {}
  return { path: window.location.pathname, page: params.get('page'), pageSize: params.get('pageSize'), q: params.get('q'), criteria: decoded.criteria, orderBys: decoded.orderBys, view: params.get('view') }
}
const asLeft = { path: '/app/person', page: '2', pageSize: '25', q: 'ali', view: null, criteria, orderBys }

const viewAddress = (view: TableSubView) => `${listAddress}&view=${view.name}${view.name === 'saved' ? '&saved=7' : ''}`
const backControl = (view: TableSubView) => document.querySelector<HTMLElement>(`[data-qqq-id="${view.backId}"]`)
const listShown = () => waitFor(() => expect(document.querySelector(LIST)).toBeInTheDocument())
const viewShown = (view: TableSubView) => waitFor(() => expect(backControl(view)).toBeInTheDocument(), { timeout: 5000 })

describe('RecordQuery sub-views leave a way back', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    server.use(
      http.post('/qqq/v1/table/person/:action', ({ params }) =>
        HttpResponse.json(params.action === 'query' ? { records: [{ tableName: 'person', recordLabel: 'Alice', values: { id: 1, firstName: 'Alice' } }] } : { count: 30 })),
      http.get('/qqq/v1/table/data_analysis_saved/:id', () => HttpResponse.json({ error: 'not found' }, { status: 404 })),
    )
  })

  it.each(Object.values(TABLE_SUB_VIEWS))('a link to $name opens it; its back control and the breadcrumb return to the list as it was', async (view) => {
    const user = userEvent.setup()
    renderAt(viewAddress(view))
    await viewShown(view)
    expect(document.querySelector(LIST)).not.toBeInTheDocument()

    // The breadcrumb names the view, and the table is a link to the list behind it
    expect(screen.getByText(view.label, { selector: '[aria-current="page"]' })).toBeInTheDocument()
    const crumb = screen.getByRole('link', { name: 'People' })
    expect(crumb).toHaveAttribute('href', `/app/person${listSearch(window.location.search)}`)
    expect(new URLSearchParams(crumb.getAttribute('href')!.split('?')[1]).get('page')).toBe('2')

    // Its own control
    expect(backControl(view)).toHaveAccessibleName('Back to records')
    await user.click(backControl(view)!)
    await listShown()
    expect(backControl(view)).not.toBeInTheDocument()
    expect(screen.getByText('People', { selector: '[aria-current="page"]' })).toBeInTheDocument()
    await waitFor(() => expect(listState()).toEqual(asLeft))

    // Following the breadcrumb link from the view gives the same list
    act(() => window.history.pushState(null, '', viewAddress(view)))
    await viewShown(view)
    const href = screen.getByRole('link', { name: 'People' }).getAttribute('href')!
    act(() => window.history.pushState(null, '', href))
    await listShown()
    await waitFor(() => expect(listState()).toEqual(asLeft))
  })

  it.each(EXPLORE_VIEWS.map((name) => TABLE_SUB_VIEWS[name]))('$name opened from the list: browser Back, then its back control, return to the list as it was', async (view) => {
    const user = userEvent.setup()
    renderAt(listAddress)
    await listShown()
    await waitFor(() => expect(listState()).toEqual(asLeft))
    const entries = window.history.length

    const open = async () => {
      await user.click(await screen.findByRole('button', { name: 'Explore' }))
      await user.click(await screen.findByRole('menuitem', { name: EXPLORE_LABELS[view.name as keyof typeof EXPLORE_LABELS] }))
      await viewShown(view)
    }

    // Browser Back
    await open()
    expect(window.history.length).toBe(entries + 1)
    expect(listState().view).toBe(view.name)
    act(() => window.history.back())
    await listShown()
    await waitFor(() => expect(listState()).toEqual(asLeft))
    // the list does not rewrite the address after the step back (that would drop the page)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(listState()).toEqual(asLeft)

    // The view's own control is one step back too: the view stays one Forward away
    await open()
    await user.click(backControl(view)!)
    await listShown()
    await waitFor(() => expect(listState()).toEqual(asLeft))
    expect(window.history.length).toBe(entries + 1)
    act(() => window.history.forward())
    await viewShown(view)
    expect(listState().view).toBe(view.name)
  })
})
