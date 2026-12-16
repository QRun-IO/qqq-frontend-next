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

/** @file LiveClientsIT runs this component against a disposable QQQ application. */
import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { http, passthrough } from 'msw'
import { server as mockServer } from '@/mocks/node'
import { expect, it, vi } from 'vitest'
import apiClient from '@/lib/api/client'
import { dashboardStep, type DashboardCard } from '@/lib/api/dashboards'
import { AnalyticalResult } from '@/components/widgets/AnalyticalResult'
import { MyDashboards } from './MyDashboards'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/my-dashboards',
  useSearchParams: () => new URLSearchParams(),
}))

const server = process.env.QQQ_DASHBOARD_TEST_URL
it.runIf(server)(
  'shares and publishes the terminal draft on a live QQQ host',
  async () => {
    expect(server).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    mockServer.use(http.all(server + '/qqq/v1/*', () => passthrough()))
    const config = apiClient.getInstance().defaults
    const { baseURL, adapter } = config
    const authorization = config.headers.common.Authorization
    const click = async (name: string) => {
      const button = await screen.findByRole('button', { name })
      await waitFor(() => expect(button).toBeEnabled())
      fireEvent.click(button)
    }
    try {
      config.baseURL = server + '/qqq/v1'
      config.adapter = 'fetch'
      config.headers.common.Authorization = 'Bearer ' + process.env.QQQ_DASHBOARD_TEST_LOGIN
      const board = render(<MyDashboards />)
      await click('Open')
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Dispatch revised' })
      ).toBeInTheDocument()
      for (const name of [
        'Orders by site',
        'B orders',
        'Reported orders',
        'Regions',
        'Site pivot',
        'Available',
        'API version',
      ]) {
        expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
      }
      await click('Share')
      await click('Share with role')
      expect(await screen.findByRole('option', { name: 'Operations' })).toBeInTheDocument()
      expect(screen.queryByRole('option', { name: 'Other tenant role' })).toBeNull()
      expect(screen.getByRole('combobox', { name: /Access/ })).toHaveValue('READ_ONLY')
      const recipient = screen.getByRole('combobox', { name: /Recipient/ })
      expect(recipient).toHaveValue('')
      expect(screen.getByRole('button', { name: 'Save access' })).toBeDisabled()
      fireEvent.change(recipient, { target: { value: 'ops' } })
      await click('Save access')
      fireEvent.click(
        within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Save access' })
      )
      expect(await screen.findByRole('heading', { name: 'Operations' })).toBeInTheDocument()
      await click('Done')
      await click('Edit dashboard')
      await click('Review and publish')
      expect(await screen.findByText(/1 user grants and 1 role grants/)).toBeInTheDocument()
      await click('Publish')
      fireEvent.click(
        within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publish' })
      )
      expect(await screen.findByText(/^Published 9/)).toBeInTheDocument()
      const pivot = screen
        .getByRole('heading', { level: 2, name: 'Site pivot' })
        .closest('section')!
      const link = within(pivot).getByRole('link', { name: 'View rows' })
      const url = new URL(link.getAttribute('href')!, 'http://localhost')
      expect(url.pathname.replace(/\/$/, '')).toBe('/app/orders')
      expect(url.searchParams.get('fromLabel')).toBe('Dispatch revised')
      expect(url.searchParams.get('from')).toMatch(/^\/my-dashboards\?id=/)
      expect(url.searchParams.get('filter')).toBeTruthy()
      board.unmount()

      const { signal } = new AbortController()
      const library = await dashboardStep('list', '', {}, signal)
      const open = library.cards![0].actions![0].id
      const draft = await dashboardStep(open, library.state, {}, signal)
      const gallery = await dashboardStep('add', draft.state, {}, signal)
      const form = await dashboardStep('choose', gallery.state, { source: 'sample' }, signal)
      const cases: { values: Record<string, string>; expected: DashboardCard }[] = JSON.parse(
        readFileSync(process.env.QQQ_DASHBOARD_TEST_GALLERY!, 'utf8')
      )
      expect(cases).toHaveLength(37)
      for (const { values, expected } of cases) {
        const preview = await dashboardStep('preview', form.state, values, signal)
        expect(preview.cards).toEqual([expected])
        const display = render(<AnalyticalResult card={preview.cards![0]} />)
        for (const row of expected.rows!) {
          for (const cell of row)
            expect(display.container.textContent, expected.kind).toContain(cell)
        }
        display.unmount()
        await expect(
          dashboardStep('preview', form.state, { ...values, operation: 'SUM', measure: '' }, signal)
        ).rejects.toMatchObject({ response: { status: 400 } })
      }
    } finally {
      config.baseURL = baseURL
      config.adapter = adapter
      config.headers.common.Authorization = authorization
    }
  },
  45000
)
