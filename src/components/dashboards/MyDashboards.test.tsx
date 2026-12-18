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

/** @file Exercise the workspace protocol at the user boundary. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import apiClient from '@/lib/api/client'
import { MyDashboards } from './MyDashboards'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

vi.mock('@/lib/api/client', () => ({ default: { post: vi.fn() } }))
vi.mock('@/lib/api/ui-api-extensions', () => ({
  isUiApiExtensionAtLeast: async () => true,
  UI_API_EXTENSION: { dashboards: 'dashboards' },
}))

describe('My Dashboards', () => {
  beforeEach(() => {
    vi.mocked(apiClient.post).mockReset()
  })

  it('returns from a linked detail record through the authorized group and page', async () => {
    const path = '/my-dashboards?id=x&scope=East&detail=w&rowGroup=abc&recordPage=12'
    window.history.replaceState(null, '', path)
    try {
      const post = vi.mocked(apiClient.post)
      const detail = { view: 'detail', title: 'Matching records', state: 'B',
        actions: [{ id: 'drill', label: 'Apply' }, { id: 'jump', label: 'Go to page' }] }
      post.mockResolvedValueOnce({
        view: 'board', title: 'Dispatch', dashboardId: 'x', state: 'A', actions: [],
        fields: [{ key: 'scope', label: 'Region', value: 'East', type: 'text' }],
        cards: [{ title: 'Exceptions', kind: 'table', actions: [{ id: 'detail:w', label: 'View rows' }] }],
      }).mockResolvedValueOnce(detail).mockResolvedValueOnce({ ...detail, state: 'C' })
        .mockResolvedValueOnce({
          ...detail, state: 'D',
          fields: [{ key: 'rowGroup', value: 'abc', type: 'text', label: 'Group' },
            { key: 'recordPage', value: '12', type: 'text', label: 'Page' }],
          cards: [{ title: 'Exceptions', kind: 'table', columns: ['Note', 'Reference'], rows: [['', 'Hold']],
            recordLinks: { tableName: 'orders', primaryKeys: ['10001'] } }],
        })
      render(<MyDashboards />)
      const link = await screen.findByRole('link', { name: 'Hold' })
      const target = new URL(link.getAttribute('href')!, window.location.origin)
      expect(target.searchParams.get('from')).toBe(path)
      expect(target.searchParams.get('fromLabel')).toBe('Matching records')
      expect(post.mock.calls.map((call) => call[1])).toEqual([
        { action: 'open:x', state: '', values: { scope: 'East' } },
        { action: 'detail:w', state: 'A', values: {} },
        { action: 'drill', state: 'B', values: { rowGroup: 'abc' } },
        { action: 'jump', state: 'C', values: { recordPage: '12' } },
      ])
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('keeps a stable choice ID, exposes filter coverage and separates editing from reading', async () => {
    const board = {
      view: 'board',
      state: 'board-1',
      title: 'Shipping',
      asOf: '2026-12-11T13:00:00Z',
      actions: [
        { id: 'add', label: 'Add widget' },
        { id: 'filter', label: 'Apply' },
        { id: 'refresh', label: 'Reload' },
      ],
      cards: [
        { kind: 'kpi', title: 'Orders', controlApplied: true, rows: [['2002']] },
        { kind: 'text', title: 'Capacity', controlApplied: false },
      ],
      fields: [
        {
          key: 'scope',
          label: 'Region',
          type: 'choice',
          value: '',
          fieldType: 'STRING',
          options: [
            { value: '', label: 'All' },
            { value: 'B', label: 'West' },
          ],
        },
      ],
    }
    const post = vi.mocked(apiClient.post)
    post
      .mockResolvedValueOnce(board)
      .mockResolvedValueOnce({ ...board, fields: [{ ...board.fields[0], value: 'B' }] })
    render(<MyDashboards />)
    fireEvent.change(await screen.findByRole('combobox', { name: 'Region' }), {
      target: { value: 'B' },
    })
    fireEvent.click(screen.getByText('Apply'))
    expect(await screen.findByText('Region filter does not apply')).toBeVisible()
    expect(post.mock.calls[1][1]).toEqual({
      action: 'filter',
      state: 'board-1',
      values: { scope: 'B' },
    })
    expect(screen.queryByText('Add widget')).toBeNull()
    fireEvent.click(screen.getByText('Edit dashboard'))
    expect(screen.getByText('Add widget')).toBeVisible()
    fireEvent.click(screen.getByText('Preview'))
    expect(screen.queryByText('Add widget')).toBeNull()
  })

  it('rejects malformed cells before displaying a new screen', async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      title: 'Invalid data',
      state: 'A',
      actions: [],
      cards: [{ title: 'Sales', kind: 'kpi', rows: [[{ invalid: true }]] }],
    })
    render(<MyDashboards />)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByText('Invalid data')).toBeNull()
  })

  it('uses the advertised actions, preserves the opaque revision and confirms before publication', async () => {
    const post = vi.mocked(apiClient.post)
    post
      .mockResolvedValueOnce({
        title: 'My Dashboards',
        state: 'A',
        actions: [],
        cards: [{ title: 'Orders', kind: 'text', actions: [{ label: 'Open', id: 'open:x' }] }],
      })
      .mockResolvedValueOnce({
        title: 'Orders',
        state: 'B',
        fields: [
          { key: 'title', type: 'text', label: 'Title', value: '' },
          {
            key: 'kind',
            type: 'choice',
            label: 'Display',
            value: 'kpi',
            options: [{ label: 'KPI', value: 'kpi' }],
          },
        ],
        actions: [{ label: 'Save draft', id: 'save' }],
      })
      .mockResolvedValueOnce({
        title: 'Orders',
        state: 'C',
        cards: [{ title: 'Count', kind: 'kpi', columns: ['COUNT'], rows: [['34']] }],
        actions: [{ id: 'publish', label: 'Publish', confirm: 'Publish this revision?' }],
      })
    render(<MyDashboards />)
    fireEvent.click(await screen.findByText('Open'))
    await screen.findByLabelText('Title')
    expect(post.mock.calls[1]?.[1]).toEqual({ action: 'open:x', state: 'A', values: {} })
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Count' } })
    fireEvent.click(screen.getByText('Save draft'))
    expect(await screen.findByText('34')).toBeInTheDocument()
    expect(post.mock.calls[2]?.[1]).toEqual({
      action: 'save',
      state: 'B',
      values: { title: 'Count', kind: 'kpi' },
    })
    fireEvent.click(screen.getByText('Publish'))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(post).toHaveBeenCalledTimes(3)
    post.mockRejectedValueOnce(new Error('Revision changed'))
    fireEvent.click(screen.getByText('Publish'))
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(post.mock.calls[3]?.[1]).toEqual({ action: 'publish', state: 'C', values: {} })
  })

  it('discards stale card data when the server withdraws access', async () => {
    vi.mocked(apiClient.post)
      .mockResolvedValueOnce({
        title: 'Restricted totals',
        state: 'private',
        actions: [{ id: 'refresh', label: 'Refresh' }],
        cards: [{ title: 'Revenue', kind: 'kpi', rows: [['45']] }],
      })
      .mockRejectedValueOnce({ status: 404, message: 'Dashboard unavailable.' })
    render(<MyDashboards />)
    fireEvent.click(await screen.findByText('Refresh'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Dashboard unavailable.')
    expect(screen.queryByText('Revenue')).not.toBeInTheDocument()
    expect(screen.queryByText('45')).not.toBeInTheDocument()
  })
})
