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
import type { PresenceViewer } from '@/types/collaboration'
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

describe('presence while reconnecting', () => {
  beforeEach(() => vi.mocked(useCollaborationPresence).mockReset())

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
})
