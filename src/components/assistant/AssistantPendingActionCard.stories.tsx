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

/**
 * AssistantPendingActionCard stories — the confirmation card of a proposed write: a change to
 * one record, and one run over a set of records (its count, the names in view, the whole list
 * on request, and a count the list does not match). The action's state is served by the story.
 */
import React from 'react'
import type { Meta, StoryObj } from '@storybook/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import type { AssistantPendingAction, AssistantPendingActionRender } from '@/types/assistant'
import apiClient from '@/lib/api/client'
import AssistantPendingActionCard from './AssistantPendingActionCard'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })

/** The action as the card loads it, and as it is after a decision. */
const ACTION: AssistantPendingAction = { id: 7, status: 'PENDING', toolName: 'update_record', tableName: 'printer', summary: 'Proposed change' }

const meta = {
  title: 'Assistant/AssistantPendingActionCard',
  component: AssistantPendingActionCard,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider client={queryClient}>
        <div className="@container w-full max-w-[390px] space-y-4 bg-card p-3">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  // no server behind a story: the card's own requests are answered here
  beforeEach: () => {
    const { get, post } = apiClient
    apiClient.get = (async () => ACTION) as typeof apiClient.get
    apiClient.post = (async (url: string) => (
      url.endsWith('/confirm') ? { ...ACTION, status: 'EXECUTED', resultSummary: 'Ran to its end' } : { ...ACTION, status: 'REJECTED' }
    )) as typeof apiClient.post
    return () => {
      apiClient.get = get
      apiClient.post = post
    }
  },
} satisfies Meta<typeof AssistantPendingActionCard>

export default meta
type Story = StoryObj<typeof meta>

/**
 * A card for one run over a set of records, as the server sends it.
 *
 * @param count - How many records the set has.
 * @param listed - How many of them the list holds.
 * @returns The render.
 */
function setOf(count: number, listed = count): AssistantPendingActionRender {
  const names = ['Dock 1', 'Dock 2', 'Dock 3', 'Dock 4', 'Dock 5'].slice(0, count).join(', ')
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
    changes: [
      { field: 'process', label: 'Process', value: 'Printer Bulk Delete' },
      { field: 'records', label: 'Records', value: `${count} Printer records: ${names}${count > 5 ? ` and ${count - 5} more` : ''} (Status equals Retired)` },
      { field: 'runs', label: 'Runs', value: 'When you confirm, to its end.' },
    ],
    recordCount: count,
    records: Array.from({ length: listed }, (_, index) => ({ id: String(index + 1), label: `Dock ${index + 1}`, href: `/app/printer/${index + 1}` })),
  }
}

/** A change to one record: no count and no list. */
export const OneRecord: Story = {
  args: {
    render: {
      type: 'pending_action', actionId: 7, toolName: 'update_record', tableName: 'printer', tableLabel: 'Printer', recordId: '4',
      summary: 'Update Printer Dock 4: Location = Bay 2',
      changes: [{ field: 'location', label: 'Location', value: 'Bay 2' }],
    },
  },
}

/** One run over 27 records: the count, five names in view, "See all 27", and "Delete 27". */
export const SetOfRecords: Story = { args: { render: setOf(27) } }

/** The largest set a server sends: the list is drawn only when asked for, and scrolls inside the card. */
export const FiveHundredRecords: Story = { args: { render: setOf(500) } }

/** The list holds fewer names than the count: the card shows the count and says so. */
export const CountAndListDisagree: Story = { args: { render: setOf(27, 20) } }
