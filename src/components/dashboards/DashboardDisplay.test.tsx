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

/** @file Data is available with and without a chart. */
import { render, screen, within, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { DashboardDisplay } from './DashboardDisplay'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/app/dashboards',
  useSearchParams: () => new URLSearchParams(),
}))

it('uses the Next UI chart renderer and keeps exact decimal strings', async () => {
  render(
    <DashboardDisplay
      card={{
        title: 'Volumes',
        kind: 'bar',
        columns: ['Site', 'Volume'],
        rows: [['East', '0.0100']],
      }}
    />
  )
  await screen.findByText('0.0100')
  expect(await screen.findByText('Chart data')).toBeInTheDocument()
  await waitFor(() =>
    expect(document.querySelector('[data-qqq-id="chart-bar-dashboards"]')).toBeInTheDocument()
  )
})

it('uses plain QQQ table cells even for strings that look like html', () => {
  const view = render(
    <DashboardDisplay
      card={{ title: 'Locations', kind: 'table', columns: ['Location'], rows: [['<b>East</b>']] }}
    />
  )
  expect(screen.getByText('<b>East</b>')).toBeInTheDocument()
  expect(view.container.querySelector('td b')).toBeNull()
})

it('names both ends of each relationship and exposes the exact weights', () => {
  render(
    <DashboardDisplay
      card={{
        kind: 'graph',
        title: 'Routes',
        columns: ['From', 'To', 'Parcels'],
        rows: [
          ['Austin', 'Boston', '24'],
          ['Boston', 'Austin', '7'],
        ],
      }}
    />
  )
  const table = screen.getByRole('table', { name: 'Routes' })
  expect(within(table).getByText('24')).toBeInTheDocument()
  expect(within(table).getAllByRole('row')).toHaveLength(3)
  expect(screen.getByText('Austin → Boston (24)')).toBeInTheDocument()
})

it('keeps all groups in summaries and renders unknown displays as tables', () => {
  const data = {
    title: 'Orders',
    columns: ['Site', 'Sum'],
    rows: [
      ['East', '12'],
      ['West', '31'],
    ],
  }
  const view = render(<DashboardDisplay card={{ ...data, kind: 'summary' }} />)
  expect(screen.getByText('West')).toBeInTheDocument()
  view.rerender(<DashboardDisplay card={{ ...data, kind: 'future' }} />)
  expect(screen.getByRole('table', { name: 'Orders' })).toBeInTheDocument()
  expect(screen.getByText('31')).toBeInTheDocument()
})

it('does not coerce suppressed measures to zero', () => {
  render(
    <DashboardDisplay
      card={{
        kind: 'bar',
        title: 'Counts',
        columns: ['Site', 'Count'],
        rows: [['A', 'Suppressed']],
      }}
    />
  )
  expect(screen.getByText('Suppressed')).toBeInTheDocument()
  expect(screen.queryByText('0')).not.toBeInTheDocument()
})

it.each(['progress', 'gauge', 'bullet', 'change'])(
  'keeps the exact %s comparison available',
  (kind) => {
    render(
      <DashboardDisplay
        card={{
          kind,
          title: 'Delivery',
          columns: ['Value', 'Target', 'Gap', 'Share'],
          rows: [['0.1', '0.2', '0.1', '50']],
        }}
      />
    )
    expect(screen.getByText(/50%/)).toBeInTheDocument()
    expect(
      within(screen.getByRole('table', { name: 'Delivery' })).getByText('0.2')
    ).toBeInTheDocument()
  }
)

it.each(['stacked', 'percent', 'grouped', 'stackedArea', 'combo', 'multiples', 'bar'])(
  'keeps missing values out of %s charts',
  (kind) => {
    render(
      <DashboardDisplay
        card={{
          kind,
          title: 'Coverage',
          columns: ['Site', 'Orders'],
          rows: [
            ['East', ' '],
            ['West', '9'],
          ],
        }}
      />
    )
    expect(screen.getByRole('table', { name: 'Coverage' })).toBeInTheDocument()
    expect(screen.queryByText('Chart data')).not.toBeInTheDocument()
  }
)

it('exposes quartiles and sample size for a constant distribution', () => {
  render(
    <DashboardDisplay
      card={{
        kind: 'box',
        title: 'Weight',
        columns: ['Site', 'N', 'Min', 'Q1', 'Median', 'Q3', 'Max'],
        rows: [['East', '31', '3', '3', '3', '3', '3']],
      }}
    />
  )
  const table = screen.getByRole('table', { name: 'Weight' })
  expect(within(table).getByText('31')).toBeInTheDocument()
  expect(within(table).getAllByText('3')).toHaveLength(5)
})
