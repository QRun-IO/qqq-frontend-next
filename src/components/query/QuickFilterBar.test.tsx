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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { QQueryFilter } from '@/types'
import { server } from '@/mocks/node'
import { emptyFilter } from '@/lib/utils/filter-utils'
import { QuickFilterBar } from './QuickFilterBar'
import type { FilterField } from './FilterBuilder'

// Radix tooltips measure with ResizeObserver, which jsdom lacks
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const owner: FilterField = {
  name: 'ownerId', label: 'Owner', type: 'INTEGER', possibleValueSourceName: 'person',
  tableName: 'pet', tableFieldName: 'ownerId', group: 'Pet Fields',
}

function bar(filter: QQueryFilter) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <QuickFilterBar fields={[owner]} allFields={[owner]} defaultFieldNames={['ownerId']} customFieldNames={[]}
          filter={filter} onChange={() => undefined} onCustomFieldsChange={() => undefined} onOpenAdvanced={() => undefined} />
    </QueryClientProvider>
  )
}

describe('QuickFilterBar possible-value chips (QRun-IO/qqq#684)', () => {
  it('shows the label of a possible value from a link, not its raw id', async () => {
    server.use(http.post('/qqq/v1/table/pet/possibleValues/ownerId', () => HttpResponse.json({ options: [{ id: 2, label: 'Casey Sample' }] })))
    bar({ ...emptyFilter(), criteria: [{ fieldName: 'ownerId', operator: 'IN', values: [2] }] })
    expect(await screen.findByRole('button', { name: /Owner:.*Casey Sample/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Owner: .*\b2\b/ })).not.toBeInTheDocument()
  })
})
