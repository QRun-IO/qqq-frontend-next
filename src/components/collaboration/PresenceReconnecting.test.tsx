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

// What a presence indicator shows while presence is reconnecting: a quiet status where the
// indicator always shows something, and nothing where it shows nothing when nobody else is there.

import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { axe } from 'jest-axe'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { QRecord, QTableMetaData } from '@/types'
import type { PresenceViewer, RecordFeatureSummary } from '@/types/collaboration'
import { getRecordFeatures } from '@/lib/api/collaboration'
import { useCollaborationPresence } from '@/lib/hooks/use-collaboration-presence'
import { qInstance } from '@/mocks/fixtures/q-instance'
import { PresenceReconnecting } from './PresenceAvatars'
import { RecordCollaborationHeader, TablePresence } from './RecordCollaborationHeader'

vi.mock('@/lib/hooks/use-collaboration-presence', () => ({ useCollaborationPresence: vi.fn() }))
vi.mock('@/lib/hooks/use-realtime-channel', () => ({ useRealtimeChannel: vi.fn() }))
vi.mock('@/lib/api/collaboration', () => ({ getRecordFeatures: vi.fn(async () => ({})), putAssignment: vi.fn() }))

const sam: PresenceViewer = { userId: 'sam', displayName: 'Sam', mode: 'VIEWING' }
const table: QTableMetaData = { ...structuredClone(qInstance.tables.person), recordFeatures: { features: ['PRESENCE'] } } as QTableMetaData
const record = { tableName: 'person', recordLabel: 'Alice', values: { id: 1 } } as QRecord

type Presence = ReturnType<typeof useCollaborationPresence>
const presence = (state: { reconnecting: boolean; hadViewers?: boolean; viewers?: PresenceViewer[] }) =>
  vi.mocked(useCollaborationPresence).mockReturnValue({ hadViewers: false, viewers: [], ...state } as unknown as Presence)

function mount(node: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>)
}

/** The features summary of a record while the server's presence service recovers: everything else intact. */
const UNAVAILABLE: RecordFeatureSummary = { capabilities: { assign: true }, counts: { comments: 2 }, extensions: { presence: { status: 'unavailable' } } }
/** Sets what the features summary answers. */
const summary = (answer: RecordFeatureSummary) => vi.mocked(getRecordFeatures).mockResolvedValue(answer)

describe('presence while reconnecting', () => {
  beforeEach(() => {
    vi.mocked(useCollaborationPresence).mockReset()
    vi.mocked(getRecordFeatures).mockClear()
    summary({})
  })

  it('is one muted, polite status line: no alert, no error color, nothing to focus', async () => {
    const { container } = render(<PresenceReconnecting />)
    const line = screen.getByRole('status')
    expect(line).toHaveTextContent('Presence is reconnecting…')
    expect(line).toHaveAttribute('data-qqq-id', 'presence-reconnecting')
    expect(line).toHaveClass('text-muted-foreground')
    expect(line.className).not.toMatch(/destructive|red/)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(container.querySelector('button, a, [tabindex]')).toBeNull()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('a table shows it in place of the viewer count, and the count again once presence is back', () => {
    presence({ reconnecting: true })
    const { rerender } = mount(<TablePresence table={table} available />)
    expect(screen.getByRole('status')).toHaveTextContent('Presence is reconnecting…')
    expect(screen.queryByText(/viewing/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    presence({ reconnecting: false, viewers: [sam] })
    rerender(<QueryClientProvider client={new QueryClient()}><TablePresence table={table} available /></QueryClientProvider>)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('1 person viewing')).toBeInTheDocument()
  })

  it('a record shows nothing when nobody else was there, as when nobody else is there', () => {
    presence({ reconnecting: true, hadViewers: false })
    const { container } = mount(<RecordCollaborationHeader table={table} record={record} available />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByText(/presence/i)).not.toBeInTheDocument()
    expect(container.querySelector('[data-qqq-id="presence-avatars"]')).toBeNull()
  })

  it('a record says so when the people it showed had to be taken away', () => {
    presence({ reconnecting: true, hadViewers: true })
    mount(<RecordCollaborationHeader table={table} record={record} available />)
    expect(screen.getByRole('status')).toHaveTextContent('Presence is reconnecting…')
    expect(screen.queryByRole('button', { name: /Sam/ })).not.toBeInTheDocument()
  })

  it('a record says so where the avatars would be when the summary says presence is unavailable', async () => {
    summary(UNAVAILABLE)
    presence({ reconnecting: true, hadViewers: false })
    const { container } = mount(<RecordCollaborationHeader table={{ ...table, recordFeatures: { features: ['PRESENCE', 'SHARING'] } }} record={record} available />)
    const line = await screen.findByRole('status')
    expect(line).toHaveTextContent('Presence is reconnecting…')
    // the same quiet line as every other presence outage: small, muted, polite, nothing to focus
    expect(line).toHaveAttribute('data-qqq-id', 'presence-reconnecting')
    expect(line).toHaveClass('text-xs', 'text-muted-foreground')
    expect(line.className).not.toMatch(/destructive|red|amber/)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    // it stands where the avatars would be: first in the header, before the record's controls
    const header = container.querySelector('[data-qqq-id="record-collaboration-header"]') as HTMLElement
    expect(header.firstElementChild).toBe(line)
    expect(container.querySelector('[data-qqq-id="presence-avatars"]')).toBeNull()
    expect(line.compareDocumentPosition(screen.getByRole('button', { name: 'Share' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('that line goes away by itself when presence answers again, without asking for the summary again', async () => {
    summary(UNAVAILABLE)
    presence({ reconnecting: true })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const header = () => <QueryClientProvider client={client}><RecordCollaborationHeader table={table} record={record} available /></QueryClientProvider>
    const { container, rerender } = render(header())
    expect(await screen.findByRole('status')).toHaveTextContent('Presence is reconnecting…')

    // presence answers and nobody else is here: nothing is shown, as before the outage
    presence({ reconnecting: false })
    rerender(header())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(container.querySelector('[data-qqq-id="presence-avatars"]')).toBeNull()

    // a later outage is said again, from the same summary
    presence({ reconnecting: true })
    rerender(header())
    expect(screen.getByRole('status')).toHaveTextContent('Presence is reconnecting…')

    // presence answers and somebody is here: the avatars take the line's place
    presence({ reconnecting: false, viewers: [sam] })
    rerender(header())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sam (viewing)' })).toBeInTheDocument()
    expect(getRecordFeatures).toHaveBeenCalledTimes(1)
  })

  it('a record shows what presence answers when presence answers, whatever the summary said', async () => {
    summary(UNAVAILABLE)
    presence({ reconnecting: false, viewers: [sam] })
    mount(<RecordCollaborationHeader table={table} record={record} available />)
    expect(screen.getByRole('button', { name: 'Sam (viewing)' })).toBeInTheDocument()
    // the summary has arrived once the control it allows is drawn
    expect(await screen.findByRole('button', { name: 'Assign' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sam (viewing)' })).toBeInTheDocument()
  })

  it.each<[string, RecordFeatureSummary]>([
    ['says nothing of presence', {}],
    ['has no presence extension', { extensions: {} }],
    ['has a presence extension with no status', { extensions: { presence: {} } }],
    ['gives another status', { extensions: { presence: { status: 'available' } } }],
    ['gives the status of another extension', { extensions: { other: { status: 'unavailable' } } }],
  ])('a record still shows nothing for a lost connection when the summary %s', async (_name, answer) => {
    summary({ capabilities: { assign: true }, ...answer })
    presence({ reconnecting: true, hadViewers: false })
    const { container } = mount(<RecordCollaborationHeader table={table} record={record} available />)
    // the summary has arrived once the control it allows is drawn
    expect(await screen.findByRole('button', { name: 'Assign' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByText(/presence|reconnecting/i)).not.toBeInTheDocument()
    expect(container.querySelector('[data-qqq-id="presence-avatars"]')).toBeNull()
  })
})
