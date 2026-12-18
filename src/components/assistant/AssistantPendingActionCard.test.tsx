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
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { queryKeys } from '@/lib/query-client'
import { usePublishedMetadata } from '@/lib/hooks/use-published-metadata'
import { buildRouteMap } from '@/lib/hooks/use-routes'
import type { QInstance } from '@/types'
import { describe, expect, it } from 'vitest'
import { axe } from 'jest-axe'

import type { AssistantPendingAction, AssistantPendingActionRender } from '@/types/assistant'
import { server } from '@/mocks/node'
import AssistantPendingActionCard from './AssistantPendingActionCard'

const RENDER: AssistantPendingActionRender = {
  type: 'pending_action',
  actionId: 7,
  toolName: 'create_record',
  tableName: 'blog_post',
  tableLabel: 'Blog Post',
  summary: 'Create a Blog Post: Title = Hello',
  changes: [{ field: 'title', label: 'Title', value: 'Hello' }],
}

/**
 * Serves the action endpoints with the given state transitions.
 *
 * @param confirmStatus - The status the confirm endpoint answers.
 * @returns The calls made, by kind.
 */
function serve(confirmStatus: 'EXECUTED' | 'FAILED' = 'EXECUTED') {
  const calls: string[] = []
  server.use(
    http.get('*/assistant/actions/7', () => {
      calls.push('get')
      return HttpResponse.json({ id: 7, status: 'PENDING', toolName: 'create_record', tableName: 'blog_post', summary: RENDER.summary })
    }),
    http.post('*/assistant/actions/7/confirm', () => {
      calls.push('confirm')
      return HttpResponse.json({ id: 7, status: confirmStatus, toolName: 'create_record', tableName: 'blog_post', summary: RENDER.summary, resultSummary: 'Created Blog Post 9', outcome: 'OK', href: '/app/blog_post/9' })
    }),
    http.post('*/assistant/actions/7/reject', () => {
      calls.push('reject')
      return HttpResponse.json({ id: 7, status: 'REJECTED', toolName: 'create_record', tableName: 'blog_post', summary: RENDER.summary, resultSummary: 'Cancelled by the user; nothing changed.' })
    })
  )
  return calls
}

describe('AssistantPendingActionCard', () => {
  const draft = { ...RENDER, actionKind: 'save_dashboard', tableName: 'myDashboard', tableLabel: 'My Dashboards',
    summary: 'Create a private dashboard draft', changes: [{ field: 'name', label: 'Dashboard', value: 'Old title' }] }

  it('reads the live dashboard proposal before saving through the versioned Assistant API', async () => {
    const calls: string[] = []
    const detail = { id: 7, status: 'PENDING', toolName: 'save_dashboard', tableName: draft.tableName, summary: draft.summary }
    server.use(
      http.get('*/qqq/v1/assistant/actions/7', () => {
        calls.push('review')
        return HttpResponse.json({ ...detail, changes: [
          { field: 'name', label: 'Dashboard', value: 'Weekly orders' },
          { field: 'widget0', label: 'Add widget', value: 'Source = report:dispatch:byStatus' },
          { field: 'widget1', label: 'Add widget', value: 'Source = api:exceptions' },
        ] })
      }),
      http.post('*/qqq/v1/assistant/actions/7/confirm', () => {
        calls.push('confirm')
        return HttpResponse.json({ ...detail, status: 'EXECUTED', href: '/app/myDashboard/abc' })
      }),
    )
    render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={draft} /></QueryClientProvider>)
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(await screen.findByText('Weekly orders')).toBeVisible()
    expect(screen.queryByText('Old title')).toBeNull()
    expect(screen.getAllByText('Add widget')).toHaveLength(2)
    expect(calls).toEqual(['review'])
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('link', { name: /Open My Dashboards/ })).toHaveAttribute('href', '/app/myDashboard/abc')
    expect(calls).toEqual(['review', 'confirm'])
  })

  it('allows cancellation without disclosing old dashboard values after access changes', async () => {
    server.use(http.get('*/qqq/v1/assistant/actions/7', () => HttpResponse.json({
      id: 7, status: 'PENDING', toolName: 'save_dashboard', tableName: draft.tableName, summary: draft.summary, changes: [],
    })))
    render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={draft} /></QueryClientProvider>)
    expect(await screen.findByText(/Details unavailable/)).toBeVisible()
    expect(screen.queryByText('Old title')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  })

  it.each(['EXECUTED', 'RUNNING', 'lost response'])('refreshes metadata in place on a publication with %s', async (response) => {
    let confirmed = false
    let submits = 0
    const card = { ...RENDER, actionKind: 'studio_save_publish', toolName: 'update_record' as const }
    const receipt = { id: 7, toolName: card.actionKind, summary: card.summary }
    server.use(
      http.get('*/assistant/actions/7', () => HttpResponse.json({ ...receipt, status: confirmed ? 'EXECUTED' : 'PENDING',
        changes: confirmed ? undefined : [{ field: 'Review', label: 'Review', value: 'Music' }] })),
      http.post('*/assistant/actions/7/confirm', () => {
        submits++
        confirmed = true
        return response === 'lost response' ? HttpResponse.error() : HttpResponse.json({ ...receipt, status: response })
      })
    )
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    const leaf = { type: 'TABLE', name: 'artist', label: 'Artists' }
    const folder = { type: 'APP', name: 'catalogue', label: 'Catalogue', children: [leaf] }
    function Workspace() {
      usePublishedMetadata(true)
      const { data } = useQuery({
        queryKey: queryKeys.metadataAll(),
        queryFn: async () => ({ appTree: [{ type: 'APP', name: 'music', label: 'Music', children: [confirmed ? folder : leaf] }] } as QInstance),
      })
      const paths = buildRouteMap(data).ancestorAppMap['/app/artist']
      return <><span>{paths?.map(p => p.label).join(' / ')}</span><input aria-label="Unsaved note" /><AssistantPendingActionCard render={card} /></>
    }
    render(<QueryClientProvider client={cache}><Workspace /></QueryClientProvider>)
    const note = screen.getByLabelText('Unsaved note')
    await userEvent.type(note, 'Keep my place')
    expect(await screen.findByText('Music')).toBeVisible()
    await userEvent.click(await screen.findByRole('button', { name: 'Save and publish' }))
    expect(await screen.findByText('Music / Catalogue')).toBeVisible()
    expect(note).toHaveValue('Keep my place')
    expect(note).toBeInTheDocument()
    expect(submits).toBe(1)
  })

  it.each(['PENDING', 'REJECTED'] as const)('refreshes PREPARING until %s without deciding', async (status) => {
    let reads = 0
    server.use(http.get('*/assistant/actions/7', () => HttpResponse.json({
      id: 7, status: ++reads === 1 ? 'PREPARING' : status, toolName: RENDER.toolName, summary: RENDER.summary,
    })))
    render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={RENDER} /></QueryClientProvider>)
    expect(screen.getByText('Preparing proposal…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    if (status === 'PENDING') {
      expect(await screen.findByRole('button', { name: 'Cancel' })).toBeEnabled()
    } else {
      expect(await screen.findByText('Cancelled, nothing changed')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    }
    expect(reads).toBe(2)
  })

  it('keeps decisions unavailable on load failure and allows a manual status check', async () => {
    server.use(http.get('*/assistant/actions/7', () => new HttpResponse(null, { status: 403 })))
    render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={RENDER} /></QueryClientProvider>)
    const retry = await screen.findByRole('button', { name: 'Check proposal status' })
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    const calls = serve()
    await userEvent.click(retry)
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(calls).toEqual(['get'])
  })

  it.each([
    ['studio_save_draft', 'Save draft'],
    ['studio_publish', 'Publish'],
  ])('requires a current review for %s, even when old conversation details exist', async (kind, verb) => {
    const proposal = { ...RENDER, toolName: 'update_record' as const, actionKind: kind, summary: 'Review abc12345',
      changes: [{ field: 'Grant', label: 'Grant', value: 'Old recipients' }] }
    const current = { id: 7, status: 'PENDING', toolName: kind, summary: proposal.summary }
    const details = [{ field: 'Review', label: 'Review', value: 'Current grants' }]
    let reads = 0
    let writes = 0
    server.use(
      http.get('*/assistant/actions/7', () => {
        reads++
        if (reads === 1) return HttpResponse.json(current)
        if (reads === 2) return HttpResponse.json({ ...current, summary: 'Another proposal', changes: details })
        return HttpResponse.json({ ...current, changes: reads === 3 ? details : [] })
      }),
      http.post('*/assistant/actions/7/confirm', () => { writes++; return HttpResponse.error() }),
    )
    render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={proposal} /></QueryClientProvider>)
    const approve = await screen.findByRole('button', { name: verb })
    const show = async () => userEvent.click(screen.getByRole('button', { name: 'Review details' }))
    const hide = async () => userEvent.click(screen.getByRole('button', { name: 'Hide details' }))
    expect(approve).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(screen.queryByText('Old recipients')).toBeNull()
    await show()
    expect(await screen.findByText(/Details unavailable/)).toBeVisible()
    expect(approve).toBeDisabled()
    expect(screen.queryByText('Current grants')).toBeNull()
    await hide()
    await show()
    expect(await screen.findByText('Current grants')).toBeVisible()
    expect(approve).toBeEnabled()
    await hide()
    expect(screen.queryByText('Current grants')).toBeNull()
    await show()
    expect(await screen.findByText(/Details unavailable/)).toBeVisible()
    expect(approve).toBeDisabled()
    await userEvent.click(approve)
    expect(writes).toBe(0)
    expect(reads).toBe(4)
  })

  it('requests fresh Studio details on each opening and never replays a saved script', async () => {
    const proposal = { ...RENDER, toolName: 'update_record' as const, actionKind: 'studio_script', summary: 'Save revision',
      changes: [{ field: 'main.ts', label: 'main.ts', value: 'Old private script' }] }
    const source = 'main.ts\n  const text = "<b>Source</b>"'
    let calls = 0
    server.use(http.get('*/assistant/actions/7', () => {
      calls++
      return HttpResponse.json({ id: 7, status: 'PENDING', toolName: proposal.actionKind, summary: proposal.summary,
        changes: calls <= 2 ? [{ field: 'Review', label: 'Review', value: source }] : [] })
    }))
    render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={proposal} /></QueryClientProvider>)
    await waitFor(() => expect(calls).toBe(1))
    expect(screen.queryByText(/Old private script|const text/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Review details' }))
    expect((await screen.findByRole('region', { name: 'Proposal details' })).textContent).toBe(source)
    await userEvent.click(screen.getByRole('button', { name: 'Hide details' }))
    expect(screen.queryByText(/const text/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Review details' }))
    expect(await screen.findByText(/Details unavailable/)).toBeInTheDocument()
    expect(screen.queryByText(/Old private script|const text/)).toBeNull()
    expect(calls).toBe(3)
  })

  it('shows the proposed change and runs it only when confirmed', async () => {
    const calls = serve()
    const { container } = render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={RENDER} /></QueryClientProvider>)
    expect(screen.getByText('Create a Blog Post: Title = Hello')).toBeInTheDocument()
    expect(screen.getByText('Hello')).toBeInTheDocument()
    await waitFor(() => expect(calls).toContain('get'))
    expect(calls).not.toContain('confirm')

    await userEvent.click(screen.getByRole('button', { name: /create/i }))
    await waitFor(() => expect(screen.getByText(/Created · Created Blog Post 9/)).toBeInTheDocument())
    expect(calls.filter((c) => c === 'confirm')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /create/i })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /open blog post/i })).toHaveAttribute('href', '/app/blog_post/9')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('cancels without running anything', async () => {
    const calls = serve()
    render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={RENDER} /></QueryClientProvider>)
    await waitFor(() => expect(calls).toContain('get'))
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.getByText(/Cancelled, nothing changed/)).toBeInTheDocument())
    expect(calls).not.toContain('confirm')
  })
})

/** The lines a card for a run over a set carries, as the server writes them. */
const SET_LINES = [
  { field: 'process', label: 'Process', value: 'Printer Bulk Delete' },
  { field: 'records', label: 'Records', value: '27 Printer records: Dock 1, Dock 2, Dock 3, Dock 4, Dock 5 and 22 more' },
  { field: 'runs', label: 'Runs', value: 'When you confirm, to its end.' },
]

/**
 * A card for one run over a set of records, as the server sends it: an update by tool name, a
 * process run by kind, the count, and every record with its name and link.
 *
 * @param count - How many records the set has.
 * @param overrides - Fields to replace.
 * @returns The render.
 */
function setRender(count: number, overrides: Partial<AssistantPendingActionRender> = {}): AssistantPendingActionRender {
  return {
    type: 'pending_action',
    actionId: 7,
    toolName: 'update_record',
    actionKind: 'process_run',
    processName: 'printer.bulkDelete',
    processLabel: 'Printer Bulk Delete',
    tableName: 'printer',
    tableLabel: 'Printer',
    summary: `Run Printer Bulk Delete on ${count} Printer records`,
    changes: SET_LINES,
    recordCount: count,
    records: Array.from({ length: count }, (_, index) => ({ id: String(index + 1), label: `Dock ${index + 1}`, href: `/app/printer/${index + 1}` })),
    ...overrides,
  }
}

/**
 * Serves the action of a card for a set.
 *
 * @param loaded - The status the card loads with.
 * @returns The calls made, by kind.
 */
function serveSet(loaded: 'PENDING' | 'EXPIRED' = 'PENDING') {
  const calls: string[] = []
  const action = { id: 7, toolName: 'update_record', tableName: 'printer', summary: 'Run Printer Bulk Delete' }
  server.use(
    http.get('*/assistant/actions/7', () => {
      calls.push('get')
      return HttpResponse.json({ ...action, status: loaded })
    }),
    http.post('*/assistant/actions/7/confirm', () => {
      calls.push('confirm')
      return HttpResponse.json({ ...action, status: 'EXECUTED', resultSummary: 'Printer Bulk Delete ran to its end', outcome: 'OK' })
    }),
    http.post('*/assistant/actions/7/reject', () => {
      calls.push('reject')
      return HttpResponse.json({ ...action, status: 'REJECTED', resultSummary: 'Cancelled by the user; nothing changed.' })
    })
  )
  return calls
}

/**
 * Draws a card and waits for it to load its action.
 *
 * @param card - The render to draw.
 * @param loaded - The status the card loads with.
 * @returns The container and the calls made.
 */
async function draw(card: AssistantPendingActionRender, loaded: 'PENDING' | 'EXPIRED' = 'PENDING') {
  const calls = serveSet(loaded)
  const { container } = render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={card} /></QueryClientProvider>)
  await waitFor(() => expect(calls).toContain('get'))
  return { container, calls }
}

/** The names the card draws now, in order, links and plain text alike. */
function drawnNames(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-qqq-id="assistant-pending-action-record"]')).map((name) => name.textContent ?? '')
}

/** What the card says of its set, before its buttons. */
function countText(container: HTMLElement): string {
  return container.querySelector('[data-qqq-id="assistant-pending-action-record-count"]')?.textContent ?? ''
}

/**
 * The card's markup as it was before cards for a set existed, for a pending update with the
 * given summary and lines. Icons are reduced to their classes.
 *
 * @param summary - The card's summary.
 * @param lines - The markup of its lines, inside the list.
 * @returns The markup.
 */
function markupBeforeSets(summary: string, lines: string): string {
  return `<div class="rounded-lg border border-border bg-card" data-qqq-id="assistant-pending-action" role="group" aria-label="Proposed change: ${summary}">`
    + '<div class="flex items-start gap-2 border-b border-border px-3 py-2"><svg class="lucide lucide-pencil-line mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"/>'
    + `<div class="min-w-0 flex-1"><p class="text-sm font-medium text-foreground break-words">${summary}</p>`
    + '<p class="text-xs text-muted-foreground" aria-live="polite" data-qqq-id="assistant-pending-action-status">Waiting for your confirmation</p></div></div>'
    + `<dl class="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 px-3 py-2 text-xs">${lines}</dl>`
    + '<div class="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">'
    + '<button type="button" class="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 bg-primary text-primary-foreground hover:bg-primary/90" data-qqq-id="assistant-pending-action-confirm"><svg class="lucide lucide-check h-3.5 w-3.5"/>Save</button>'
    + '<button type="button" class="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" data-qqq-id="assistant-pending-action-cancel"><svg class="lucide lucide-x h-3.5 w-3.5"/>Cancel</button>'
    + '</div></div>'
}

/** A card's markup with each icon reduced to its classes (an icon's drawing is not the card's). */
function markupOf(container: HTMLElement): string {
  return container.innerHTML.replace(/<svg[^>]*class="([^"]*)"[^>]*>.*?<\/svg>/g, '<svg class="$1"/>')
}

describe('AssistantPendingActionCard for a set of records', () => {
  it('says how many records it acts on and how many it names, before its buttons', async () => {
    const { container } = await draw(setRender(27))
    expect(countText(container)).toBe('27 Printer records · showing 5')
    expect(drawnNames(container)).toEqual(['Dock 1', 'Dock 2', 'Dock 3', 'Dock 4', 'Dock 5'])
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/app/printer/1', '/app/printer/2', '/app/printer/3', '/app/printer/4', '/app/printer/5'])

    const count = container.querySelector('[data-qqq-id="assistant-pending-action-record-count"]') as HTMLElement
    const confirm = container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]') as HTMLElement
    expect(count.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-record-mismatch"]')).toBeNull()
    expect(await axe(container)).toHaveNoViolations()
  })

  it.each([
    ['a bulk delete', {}, 'Delete 27', 'Delete 27 Printer records', true],
    ['a bulk edit', { processName: 'printer.bulkEdit' }, 'Save 27', 'Save 27 Printer records', false],
    ['another process', { processName: 'reprintLabels' }, 'Run on 27', 'Run on 27 Printer records', false],
    ['a set of one', { recordCount: 1, records: [{ id: '1', label: 'Dock 1', href: '/app/printer/1' }] }, 'Delete 1', 'Delete 1 Printer record', true],
    ['a set of a table with no label', { tableLabel: '' }, 'Delete 27', 'Delete 27 records', true],
  ])('carries the count on the confirm button of %s', async (_name, overrides, text, name, destructive) => {
    const { container } = await draw(setRender(27, overrides))
    const confirm = container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]') as HTMLElement
    expect(confirm).toHaveTextContent(text)
    expect(confirm).toHaveAccessibleName(name)
    expect(confirm.className.includes('bg-destructive')).toBe(destructive)
  })

  it('lists every record with a link into the application on request, and goes back', async () => {
    const { container } = await draw(setRender(27))
    const toggle = screen.getByRole('button', { name: 'See all 27' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(toggle)
    expect(countText(container)).toBe('27 Printer records · showing all 27')
    expect(drawnNames(container)).toEqual(Array.from({ length: 27 }, (_, index) => `Dock ${index + 1}`))
    const list = screen.getByRole('group', { name: 'All 27 names' })
    expect(within(list).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(Array.from({ length: 27 }, (_, index) => `/app/printer/${index + 1}`))
    // a scroll area of bounded height that the keyboard reaches
    expect(list).toHaveAttribute('tabindex', '0')
    expect(list).toHaveClass('max-h-48', 'overflow-y-auto')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveAttribute('aria-controls', list.id)
    expect(toggle).toHaveTextContent('Show fewer')
    expect(await axe(container)).toHaveNoViolations()

    await userEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(countText(container)).toBe('27 Printer records · showing 5')
    expect(drawnNames(container)).toHaveLength(5)
    expect(screen.queryByRole('group', { name: 'All 27 names' })).not.toBeInTheDocument()
  })

  it('opens and closes the list from the keyboard', async () => {
    const { container } = await draw(setRender(27))
    const toggle = screen.getByRole('button', { name: 'See all 27' })
    toggle.focus()
    await userEvent.keyboard('{Enter}')
    expect(drawnNames(container)).toHaveLength(27)
    await userEvent.tab()
    expect(screen.getByRole('group', { name: 'All 27 names' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('link', { name: 'Dock 1' })).toHaveFocus()
    toggle.focus()
    await userEvent.keyboard(' ')
    expect(drawnNames(container)).toHaveLength(5)
    expect(toggle).toHaveFocus()
  })

  it('never makes a link of an address outside the application or a malformed one', async () => {
    const records = [
      { id: '1', label: 'Inside', href: '/app/printer/1' },
      { id: '2', label: 'Other site', href: 'https://example.com/app/printer/2' },
      { id: '3', label: 'Protocol relative', href: '//example.com/app/printer/3' },
      { id: '4', label: 'Script', href: 'javascript:alert(1)' },
      { id: '5', label: 'Outside the app', href: '/elsewhere/printer/5' },
      { id: '6', label: 'Backslashes', href: '/app\\printer\\6' },
      { id: '7', label: 'No link' },
      { id: '8', label: '', href: '/app/printer/8' },
    ]
    const { container } = await draw(setRender(8, { records }))
    await userEvent.click(screen.getByRole('button', { name: 'See all 8' }))
    // every record is named, also the ones without a link; a record with no name goes by its id
    expect(drawnNames(container)).toEqual(['Inside', 'Other site', 'Protocol relative', 'Script', 'Outside the app', 'Backslashes', 'No link', '8'])
    expect(screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([['Inside', '/app/printer/1'], ['8', '/app/printer/8']])
    expect(container.querySelector('a[href*="example.com"], a[href^="javascript"]')).toBeNull()
  })

  it('holds 500 records without drawing the list until it is asked for', async () => {
    const { container } = await draw(setRender(500))
    expect(countText(container)).toBe('500 Printer records · showing 5')
    expect(drawnNames(container)).toHaveLength(5)
    expect(container.querySelectorAll('a')).toHaveLength(5)
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]')).toHaveTextContent('Delete 500')

    await userEvent.click(screen.getByRole('button', { name: 'See all 500' }))
    expect(countText(container)).toBe('500 Printer records · showing all 500')
    const list = screen.getByRole('group', { name: 'All 500 names' })
    expect(within(list).getAllByRole('link')).toHaveLength(500)
    expect(within(list).getByRole('link', { name: 'Dock 500' })).toHaveAttribute('href', '/app/printer/500')
    // the list scrolls inside the card: its height is bounded however many records it holds
    expect(list).toHaveClass('max-h-48', 'overflow-y-auto')
  })

  it('offers no "See all" when every name is already in view', async () => {
    const { container } = await draw(setRender(3))
    expect(countText(container)).toBe('3 Printer records · showing all 3')
    expect(drawnNames(container)).toEqual(['Dock 1', 'Dock 2', 'Dock 3'])
    expect(screen.queryByRole('button', { name: /see all/i })).not.toBeInTheDocument()
  })

  it('keeps the count and the list readable after it is confirmed; only the buttons go', async () => {
    const { container, calls } = await draw(setRender(27))
    await userEvent.click(screen.getByRole('button', { name: 'Delete 27 Printer records' }))
    await waitFor(() => expect(screen.getByText(/Deleted · Printer Bulk Delete ran to its end/)).toBeInTheDocument())
    expect(calls.filter((call) => call === 'confirm')).toHaveLength(1)
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]')).toBeNull()
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-cancel"]')).toBeNull()
    expect(countText(container)).toBe('27 Printer records · showing 5')
    await userEvent.click(screen.getByRole('button', { name: 'See all 27' }))
    expect(drawnNames(container)).toHaveLength(27)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('keeps the count and the list readable after it is rejected', async () => {
    const { container, calls } = await draw(setRender(27))
    await userEvent.click(screen.getByRole('button', { name: 'See all 27' }))
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.getByText(/Cancelled, nothing changed/)).toBeInTheDocument())
    expect(calls).not.toContain('confirm')
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]')).toBeNull()
    // the list the person had open stays open
    expect(countText(container)).toBe('27 Printer records · showing all 27')
    expect(drawnNames(container)).toHaveLength(27)
  })

  it('keeps the count and the list readable on a card that has expired', async () => {
    const { container } = await draw(setRender(27), 'EXPIRED')
    await waitFor(() => expect(screen.getByText(/Expired, nothing changed/)).toBeInTheDocument())
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]')).toBeNull()
    expect(countText(container)).toBe('27 Printer records · showing 5')
    await userEvent.click(screen.getByRole('button', { name: 'See all 27' }))
    expect(drawnNames(container)).toHaveLength(27)
  })

  it('shows the count the server sent and says so when the list holds fewer names', async () => {
    const { container } = await draw(setRender(20, { recordCount: 27 }))
    expect(countText(container)).toBe('27 Printer records · showing 5 of 27 names')
    expect(screen.getByText('The list holds 20 names, not 27.')).toBeInTheDocument()
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]')).toHaveTextContent('Delete 27')

    await userEvent.click(screen.getByRole('button', { name: 'See all 20' }))
    expect(countText(container)).toBe('27 Printer records · showing 20 of 27 names')
    expect(drawnNames(container)).toHaveLength(20)
    expect(screen.getByText('The list holds 20 names, not 27.')).toBeInTheDocument()
    expect(countText(container)).not.toContain('all')
  })

  it.each([
    ['more names than the count', setRender(6, { recordCount: 3 }), '3 Printer records · showing 5 names', 'The list holds 6 names, not 3.', 'Delete 3'],
    ['one name for many records', setRender(1, { recordCount: 27 }), '27 Printer records · showing 1 of 27 names', 'The list holds 1 name, not 27.', 'Delete 27'],
    ['names and a count of none', setRender(2, { recordCount: 0 }), '0 Printer records · showing 2 names', 'The list holds 2 names, not 0.', 'Delete 0'],
  ])('says so when the list holds %s', async (_name, card, count, note, button) => {
    const { container } = await draw(card)
    expect(countText(container)).toBe(count)
    expect(screen.getByText(note)).toBeInTheDocument()
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]')).toHaveTextContent(button)
  })

  it('says that no names are listed when the server sent a count and no list', async () => {
    const { container } = await draw(setRender(0, { recordCount: 27 }))
    expect(countText(container)).toBe('27 Printer records · no names listed')
    expect(drawnNames(container)).toEqual([])
    expect(screen.queryByRole('button', { name: /see all/i })).not.toBeInTheDocument()
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]')).toHaveTextContent('Delete 27')
  })

  it('counts its list when the server sent the records and no count', async () => {
    const { container } = await draw(setRender(8, { recordCount: undefined }))
    expect(countText(container)).toBe('8 Printer records · showing 5')
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]')).toHaveTextContent('Delete 8')
  })
})

describe('AssistantPendingActionCard without a set', () => {
  it('draws a card for one record exactly as before', async () => {
    const { container } = await draw({
      type: 'pending_action', actionId: 7, toolName: 'update_record', tableName: 'printer', tableLabel: 'Printer', recordId: '4',
      summary: 'Update Printer 4: Location = Dock 2',
      changes: [{ field: 'location', label: 'Location', value: 'Dock 2' }, { field: 'note', label: 'Note', value: null }],
      records: [],
    })
    expect(markupOf(container)).toBe(markupBeforeSets(
      'Update Printer 4: Location = Dock 2',
      '<dt class="truncate text-muted-foreground">Location</dt><dd class="break-words text-foreground">Dock 2</dd>'
        + '<dt class="truncate text-muted-foreground">Note</dt><dd class="break-words text-foreground"><span class="text-muted-foreground">(empty)</span></dd>'
    ))
  })

  it('draws a run over a set from an older server, which sends no records, exactly as before', async () => {
    const { container } = await draw(setRender(27, { recordCount: undefined, records: undefined }))
    expect(markupOf(container)).toBe(markupBeforeSets(
      'Run Printer Bulk Delete on 27 Printer records',
      '<dt class="truncate text-muted-foreground">Process</dt><dd class="break-words text-foreground">Printer Bulk Delete</dd>'
        + '<dt class="truncate text-muted-foreground">Records</dt><dd class="break-words text-foreground">27 Printer records: Dock 1, Dock 2, Dock 3, Dock 4, Dock 5 and 22 more</dd>'
        + '<dt class="truncate text-muted-foreground">Runs</dt><dd class="break-words text-foreground">When you confirm, to its end.</dd>'
    ))
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-records"]')).toBeNull()
  })
})

/**
 * A card for a change to one record.
 *
 * @param toolName - The proposing tool.
 * @param overrides - Fields to replace.
 * @returns The render.
 */
function oneRecord(toolName: AssistantPendingActionRender['toolName'], overrides: Partial<AssistantPendingActionRender> = {}): AssistantPendingActionRender {
  return {
    type: 'pending_action', actionId: 7, toolName, tableName: 'printer', tableLabel: 'Printer', recordId: '4',
    summary: 'Printer 4', changes: [{ field: 'location', label: 'Location', value: 'Dock 2' }], ...overrides,
  }
}

/**
 * Draws a card whose action loads with one status and is confirmed into another.
 *
 * @param card - The render to draw.
 * @param states - The status the card loads with, what a confirm answers, and a result link.
 * @returns The container.
 */
async function drawWith(card: AssistantPendingActionRender, states: { loaded?: AssistantPendingAction['status']; confirmed?: AssistantPendingAction['status']; href?: string } = {}) {
  const studio = card.actionKind?.startsWith('studio_')
  const action = { id: 7, toolName: studio ? card.actionKind : card.toolName, tableName: card.tableName, summary: card.summary }
  let loaded = false
  server.use(
    http.get('*/assistant/actions/7', () => {
      loaded = true
      return HttpResponse.json({ ...action, status: states.loaded ?? 'PENDING',
        changes: studio && !states.loaded ? [{ field: 'Review', label: 'Review', value: 'Current review' }] : undefined })
    }),
    http.post('*/assistant/actions/7/confirm', () => HttpResponse.json({ ...action, status: states.confirmed ?? 'EXECUTED', ...(states.href ? { href: states.href } : {}) })),
    http.post('*/assistant/actions/7/reject', () => HttpResponse.json({ ...action, status: 'REJECTED' }))
  )
  const { container } = render(<QueryClientProvider client={new QueryClient()}><AssistantPendingActionCard render={card} /></QueryClientProvider>)
  await waitFor(() => expect(loaded).toBe(true))
  return container
}

/** What the card says of its action. */
function statusOf(container: HTMLElement): string {
  return container.querySelector('[data-qqq-id="assistant-pending-action-status"]')?.textContent ?? ''
}

/** The card's confirm button. */
function confirmButton(container: HTMLElement): HTMLElement {
  return container.querySelector('[data-qqq-id="assistant-pending-action-confirm"]') as HTMLElement
}

describe('AssistantPendingActionCard status texts', () => {
  // the card, its button, and what it says while it runs, once it is done and when it failed
  const CARDS: Array<[string, AssistantPendingActionRender, string, string, string, string]> = [
    ['a delete of one record', oneRecord('delete_record'), 'Delete', 'Deleting…', 'Deleted', 'Not deleted'],
    ['a bulk delete', setRender(27), 'Delete 27', 'Deleting…', 'Deleted', 'Delete failed'],
    ['a save of one record', oneRecord('update_record'), 'Save', 'Saving…', 'Saved', 'Not saved'],
    ['a Studio draft', { ...oneRecord('update_record'), actionKind: 'studio_save_draft' }, 'Save draft', 'Saving draft…', 'Draft saved', 'Draft not saved'],
    ['a complete Studio design', { ...oneRecord('update_record'), actionKind: 'studio_save_publish' }, 'Save and publish', 'Saving and publishing…', 'Saved and published', 'Not published'],
    ['a Studio batch', { ...oneRecord('update_record'), actionKind: 'studio_create_records' }, 'Create all records', 'Creating records…', 'Records created', 'Records not created'],
    ['an app archive', { ...oneRecord('update_record'), actionKind: 'studio_archive' }, 'Archive app', 'Archiving…', 'App archived', 'App not archived'],
    ['a Studio release', { ...oneRecord('update_record'), actionKind: 'studio_publish' }, 'Publish', 'Publishing…', 'Published', 'Not published'],
    ['an isolated script action', { ...oneRecord('update_record'), actionKind: 'studio_script' }, 'Confirm script action', 'Applying script action…', 'Script action completed', 'Script action failed'],
    ['a bulk edit', setRender(27, { processName: 'printer.bulkEdit' }), 'Save 27', 'Saving…', 'Saved', 'Save failed'],
    ['a create', oneRecord('create_record', { recordId: null }), 'Create', 'Creating…', 'Created', 'Not created'],
    ['a run of another process', setRender(27, { processName: 'reprintLabels' }), 'Run on 27', 'Running…', 'Run finished', 'Run failed'],
    // an older server sends no set, so the button says Save, and the texts go with the button
    ['a bulk delete from an older server', setRender(27, { recordCount: undefined, records: undefined }), 'Save', 'Saving…', 'Saved', 'Not saved'],
  ]

  it.each(CARDS)('%s says what its button says while it runs', async (_name, card, button, running) => {
    const waiting = await drawWith(card)
    expect(confirmButton(waiting)).toHaveTextContent(button)
    expect(statusOf(waiting)).toBe('Waiting for your confirmation')
    cleanup()

    // a conversation reloaded while the write runs
    const reloaded = await drawWith(card, { loaded: 'RUNNING' })
    await waitFor(() => expect(statusOf(reloaded)).toBe(running))
    expect(confirmButton(reloaded)).toBeNull()
    expect(reloaded.querySelector('[data-qqq-id="assistant-pending-action-status"]')).toHaveClass('text-muted-foreground')
  })

  it.each(CARDS)('%s says what its button says once it is done', async (_name, card, _button, _running, done) => {
    const container = await drawWith(card, { confirmed: 'EXECUTED' })
    await userEvent.click(confirmButton(container))
    await waitFor(() => expect(statusOf(container)).toBe(done))
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-status"]')).toHaveClass('text-emerald-700')
  })

  it.each(CARDS)('%s says what its button says when it failed', async (_name, card, _button, _running, _done, failed) => {
    const container = await drawWith(card, { confirmed: 'FAILED' })
    await userEvent.click(confirmButton(container))
    await waitFor(() => expect(statusOf(container)).toBe(failed))
    expect(container.querySelector('[data-qqq-id="assistant-pending-action-status"]')).toHaveClass('text-destructive')
  })

  it.each([
    ['one record', oneRecord('delete_record')],
    ['a set', setRender(27)],
  ])('a delete of %s never reads as a save, in any state', async (_name, card) => {
    for (const loaded of ['PENDING', 'RUNNING', 'EXECUTED', 'FAILED', 'REJECTED', 'EXPIRED'] as const) {
      const container = await drawWith(card, { loaded })
      if (loaded !== 'PENDING') await waitFor(() => expect(statusOf(container)).not.toBe('Waiting for your confirmation'))
      expect(statusOf(container)).not.toMatch(/sav/i)
      cleanup()
    }
  })

  it('follows the status with what the server says of the result', async () => {
    const { container } = await draw(setRender(27))
    await userEvent.click(confirmButton(container))
    await waitFor(() => expect(statusOf(container)).toBe('Deleted · Printer Bulk Delete ran to its end'))
  })

  it('keeps the words of a card that was cancelled or has expired', async () => {
    const cancelled = await drawWith(oneRecord('delete_record'), { loaded: 'REJECTED' })
    await waitFor(() => expect(statusOf(cancelled)).toBe('Cancelled, nothing changed'))
    cleanup()
    const expired = await drawWith(setRender(27), { loaded: 'EXPIRED' })
    await waitFor(() => expect(statusOf(expired)).toBe('Expired, nothing changed'))
  })
})

describe('AssistantPendingActionCard footer', () => {
  /** The card. */
  const cardOf = (container: HTMLElement) => container.querySelector('[data-qqq-id="assistant-pending-action"]') as HTMLElement
  /** The strip under the card's lines: the buttons while it waits, the result link after. */
  const footerOf = (container: HTMLElement) => container.querySelector('[data-qqq-id="assistant-pending-action"] > div.flex.border-t') as HTMLElement | null
  /** Blocks of the card that draw a rule or padding around nothing. */
  const emptyBlocks = (container: HTMLElement) => Array.from(cardOf(container).children).filter((block) => block.childElementCount === 0 && !block.textContent)

  it('holds the buttons while the card waits for a decision', async () => {
    const container = await drawWith(oneRecord('update_record'))
    const footer = footerOf(container) as HTMLElement
    expect(within(footer).getByRole('button', { name: 'Save' })).toBeInTheDocument()
    expect(within(footer).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(cardOf(container).lastElementChild).toBe(footer)
  })

  it.each([
    ['confirmed', { confirmed: 'EXECUTED' as const }, 'Saved', true],
    ['failed', { confirmed: 'FAILED' as const }, 'Not saved', true],
    ['rejected', {}, 'Cancelled, nothing changed', false],
  ])('is gone once the card is %s and there is no result link', async (_name, states, text, confirm) => {
    const container = await drawWith(oneRecord('update_record'), states)
    await userEvent.click(confirm ? confirmButton(container) : screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(statusOf(container)).toBe(text))
    expect(footerOf(container)).toBeNull()
    expect(emptyBlocks(container)).toEqual([])
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    // the card ends with its lines, which are still there
    expect(cardOf(container).lastElementChild?.tagName).toBe('DL')
    expect(screen.getByText('Dock 2')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })

  it.each(['EXPIRED', 'REJECTED', 'RUNNING'] as const)('is gone on a card for a set that loads %s with no result link', async (loaded) => {
    const container = await drawWith(setRender(27), { loaded })
    await waitFor(() => expect(statusOf(container)).not.toBe('Waiting for your confirmation'))
    expect(footerOf(container)).toBeNull()
    expect(emptyBlocks(container)).toEqual([])
    // the card ends with its set, which keeps its count and its list
    expect(cardOf(container).lastElementChild).toHaveAttribute('data-qqq-id', 'assistant-pending-action-records')
    expect(countText(container)).toBe('27 Printer records · showing 5')
  })

  it('stays, with the result link alone, once the card is confirmed and has one', async () => {
    const container = await drawWith(oneRecord('update_record'), { confirmed: 'EXECUTED', href: '/app/printer/4' })
    await userEvent.click(confirmButton(container))
    await waitFor(() => expect(statusOf(container)).toBe('Saved'))
    const footer = footerOf(container) as HTMLElement
    expect(footer).toHaveClass('border-t', 'px-3', 'py-2')
    expect(footer.children).toHaveLength(1)
    expect(within(footer).getByRole('link', { name: 'Open Printer' })).toHaveAttribute('href', '/app/printer/4')
    expect(cardOf(container).lastElementChild).toBe(footer)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('never offers the result link of a card that was cancelled or has expired, and leaves no strip for it', async () => {
    for (const loaded of ['REJECTED', 'EXPIRED'] as const) {
      const container = await drawWith(oneRecord('update_record', { href: '/app/printer/4' }), { loaded })
      await waitFor(() => expect(statusOf(container)).not.toBe('Waiting for your confirmation'))
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
      expect(footerOf(container)).toBeNull()
      expect(emptyBlocks(container)).toEqual([])
      cleanup()
    }
  })

  it('a decided card with no lines, no set and no link is its heading alone, with no rule under it', async () => {
    const decided = await drawWith(oneRecord('delete_record', { changes: [] }), { loaded: 'EXPIRED' })
    await waitFor(() => expect(statusOf(decided)).toBe('Expired, nothing changed'))
    expect(cardOf(decided).children).toHaveLength(1)
    expect(cardOf(decided).firstElementChild?.className).not.toMatch(/border/)
    cleanup()

    // while it waits, the heading keeps its rule above the buttons
    const waiting = await drawWith(oneRecord('delete_record', { changes: [] }))
    expect(cardOf(waiting).firstElementChild).toHaveClass('border-b')
    expect(footerOf(waiting)).not.toBeNull()
  })
})
