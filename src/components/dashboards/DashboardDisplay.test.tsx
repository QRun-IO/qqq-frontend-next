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
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { deserializeFilter } from '@/lib/utils/filter-utils'
import { WidgetRenderer } from '@/components/widgets/WidgetRenderer'
import { AnalyticalResult } from '@/components/widgets/AnalyticalResult'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/my-dashboards',
  useSearchParams: () => new URLSearchParams(),
}))

it('renders the same result from ordinary QQQ widget metadata without a workspace', async () => {
  render(
    <WidgetRenderer
      widgetMetaData={{
        name: 'orders',
        label: 'Orders',
        type: 'analyticalResult',
        hasPermission: true,
      }}
      data={{ kind: 'table', columns: ['Region', 'Total'], rows: [['West', '2002']] }}
    />
  )
  expect(await screen.findByText('2002')).toBeVisible()
})

it('opens the authorized record from the link or another cell, preserving the dashboard', async () => {
  const from = '/my-dashboards?id=board&scope=East&scope2=Hold'
  const card = {
    title: 'Exceptions', kind: 'table', columns: ['Reference', 'Status'],
    rows: [['10001', 'On hold'], ['10002', 'Unavailable']],
    recordLinks: { tableName: 'orders', primaryKeys: ['A & 1', ''] },
  }
  const { rerender } = render(
    <AnalyticalResult card={card} from={'&' + new URLSearchParams({ from, fromLabel: 'My orders' })} />
  )
  const link = await screen.findByRole('link', { name: '10001' })
  const target = new URL(link.getAttribute('href')!, 'http://localhost')
  expect(target.pathname.replace(/\/$/, '')).toBe('/app/orders/A%20%26%201')
  expect(target.searchParams.get('from')).toBe(from)
  expect(target.searchParams.get('fromLabel')).toBe('My orders')
  expect(screen.queryByRole('link', { name: '10002' })).toBeNull()
  const navigate = vi.fn((event: Event) => event.preventDefault())
  link.addEventListener('click', navigate)
  const cell = screen.getByText('On hold')
  fireEvent.mouseDown(cell, { clientX: 10 })
  fireEvent.click(cell, { clientX: 40 })
  await new Promise((resolve) => setTimeout(resolve, 150))
  expect(navigate).not.toHaveBeenCalled()
  fireEvent.mouseDown(cell)
  fireEvent.click(cell)
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
  rerender(<AnalyticalResult card={{ ...card, recordLinks: undefined }} />)
  expect(screen.queryByRole('link')).toBeNull()
})

it('links metrics, pivot cells and totals to the original scoped QQQ query', async () => {
  const drill = {
    tableName: 'shipment',
    filter: { criteria: [{ fieldName: 'week', operator: 'EQUALS' as const, values: ['W01'] }] },
  }
  const from = '&' + new URLSearchParams({ from: '/my-dashboards?id=board&scope=East' })
  const { rerender } = render(
    <AnalyticalResult from={from} card={{ title: 'Count', kind: 'kpi', rows: [['2338']], drill }} />
  )
  const target = (name: string) => {
    const url = new URL(
      screen.getByRole('link', { name }).getAttribute('href')!,
      'http://localhost'
    )
    expect(url.pathname.replace(/\/$/, '')).toBe('/app/shipment')
    expect(url.searchParams.get('from')).toBe('/my-dashboards?id=board&scope=East')
    return deserializeFilter(url.searchParams.get('filter')!).criteria.map((c) => [
      c.fieldName,
      ...c.values,
    ])
  }
  const base = [['week', 'W01']]
  await screen.findByRole('link', { name: '2,338' })
  expect(target('2,338')).toEqual(base)
  rerender(
    <AnalyticalResult
      from={from}
      card={{
        title: 'Volume',
        kind: 'pivot',
        columns: ['Service', 'East', 'West', 'Total'],
        rows: [
          ['Express', '1031', '863', '1894'],
          ['Standard', '1307', '1583', '2890'],
          ['Total', '2338', '2446', '4784'],
        ],
        drill: { ...drill, rowField: 'service', columnField: 'region' },
      }}
    />
  )
  await screen.findByRole('link', { name: '1031' })
  expect(target('1031')).toEqual([...base, ['service', 'Express'], ['region', 'East']])
  expect(target('1894')).toEqual([...base, ['service', 'Express']])
  expect(target('2338')).toEqual([...base, ['region', 'East']])
  expect(target('4784')).toEqual(base)
})

it('uses the Next UI chart renderer and keeps exact decimal strings', async () => {
  render(
    <AnalyticalResult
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
    expect(document.querySelector('[data-qqq-id="chart-bar-analysis"]')).toBeInTheDocument()
  )
})

it('uses plain QQQ table cells even for strings that look like html', () => {
  const view = render(
    <AnalyticalResult
      card={{ title: 'Locations', kind: 'table', columns: ['Location'], rows: [['<b>East</b>']] }}
    />
  )
  expect(screen.getByText('<b>East</b>')).toBeInTheDocument()
  expect(view.container.querySelector('td b')).toBeNull()
})

it('names both ends of each relationship and exposes the exact weights', () => {
  render(
    <AnalyticalResult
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
  const view = render(<AnalyticalResult card={{ ...data, kind: 'summary' }} />)
  expect(screen.getByText('West')).toBeInTheDocument()
  view.rerender(<AnalyticalResult card={{ ...data, kind: 'future' }} />)
  expect(screen.getByRole('table', { name: 'Orders' })).toBeInTheDocument()
  expect(screen.getByText('31')).toBeInTheDocument()
})

it('does not coerce suppressed measures to zero', () => {
  render(
    <AnalyticalResult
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
      <AnalyticalResult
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
      <AnalyticalResult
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
    <AnalyticalResult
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
