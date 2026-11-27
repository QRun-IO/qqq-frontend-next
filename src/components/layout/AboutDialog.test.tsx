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

// The About dialog: which build is running, with whatever the server reports and never an error

import React from 'react'
import { render as renderWithoutProviders, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { axe } from 'jest-axe'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { server } from '@/mocks/node'
import { readBuildInfo } from '@/lib/about/build-info'
import { ABOUT_NO_BUILD_FACTS, AboutDialog } from './AboutDialog'

const COMMIT = '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d'

const FULL = readBuildInfo({
  APP_ENVIRONMENT: 'dev',
  APP_VERSION: '0.2.0-SNAPSHOT.1a2b3c4',
  APP_COMMIT: COMMIT,
  APP_BUILT_AT: '2026-11-10T22:50:31Z',
  APP_STARTED_AT: '2026-11-10T23:04:09Z',
  QQQ_VERSION: '4.1.0-RC.29',
})

/**
 * Renders inside a query client (the dialog reads the shared UI API version query).
 * @param ui - Element under test.
 * @returns Testing Library render result.
 */
function render(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderWithoutProviders(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

/**
 * The dialog's rows as [label, value] pairs, in order.
 * @returns The pairs.
 */
function facts(): Array<[string, string]> {
  const terms = screen.getAllByRole('term')
  const definitions = screen.getAllByRole('definition')
  return terms.map((term, index) => [term.textContent ?? '', (definitions[index].querySelector('time, span')?.textContent) ?? ''])
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_APP_VERSION', '1.0.0-RC.39')
  server.use(http.get('/qqq/v1/version', () => HttpResponse.json({ apiVersion: '1.8.0', features: [], extensions: [] })))
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('AboutDialog', () => {
  it('names the application and lists the environment, release, build, dates and versions', async () => {
    render(<AboutDialog open onClose={() => undefined} appName="Acme Orders" build={FULL} />)
    const dialog = screen.getByRole('dialog', { name: 'About Acme Orders' })
    expect(await within(dialog).findByText('UI API')).toBeInTheDocument()
    expect(facts()).toEqual([
      ['Environment', 'dev'],
      ['Release', '0.2.0-SNAPSHOT.1a2b3c4'],
      ['Build', '1a2b3c4'],
      ['Built', '2026-11-10 22:50 UTC'],
      ['Server started', '2026-11-10 23:04 UTC'],
      ['Next UI', '1.0.0-RC.39'],
      ['QQQ', '4.1.0-RC.29'],
      ['UI API', '1.8.0'],
    ])
    // machine-readable instants, and the full commit id behind the short one
    expect(within(dialog).getByText('2026-11-10 22:50 UTC')).toHaveAttribute('datetime', '2026-11-10T22:50:31.000Z')
    expect(within(dialog).getByText('1a2b3c4')).toHaveAttribute('title', COMMIT)
    expect(within(dialog).queryByText(ABOUT_NO_BUILD_FACTS)).toBeNull()
    expect(await axe(dialog)).toHaveNoViolations()
  })

  it('shows what is known when the server reports only its release', async () => {
    render(<AboutDialog open onClose={() => undefined} appName="Acme Orders" build={{ release: '0.1.3' }} />)
    expect(await screen.findByText('UI API')).toBeInTheDocument()
    expect(facts()).toEqual([['Release', '0.1.3'], ['Next UI', '1.0.0-RC.39'], ['UI API', '1.8.0']])
    expect(screen.queryByRole('button', { name: 'Copy build id' })).toBeNull()
    expect(screen.queryByText(ABOUT_NO_BUILD_FACTS)).toBeNull()
  })

  it('shows the frontend and UI API versions, and says so, when the server reports no build facts', async () => {
    render(<AboutDialog open onClose={() => undefined} build={{}} />)
    const dialog = screen.getByRole('dialog', { name: 'About this application' })
    expect(await within(dialog).findByText('UI API')).toBeInTheDocument()
    expect(within(dialog).getByText('This server does not report its release.')).toBeInTheDocument()
    expect(facts()).toEqual([['Next UI', '1.0.0-RC.39'], ['UI API', '1.8.0']])
    expect(within(dialog).queryByRole('alert')).toBeNull()
    expect(await axe(dialog)).toHaveNoViolations()
  })

  it.each([404, 500])('shows no UI API version and no error when the version endpoint answers %i', async (status) => {
    const requested = vi.fn()
    server.use(http.get('/qqq/v1/version', () => { requested(); return new HttpResponse(null, { status }) }))
    render(<AboutDialog open onClose={() => undefined} appName="Acme Orders" build={{ release: '0.1.3' }} />)
    await vi.waitFor(() => expect(requested).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(facts()).toEqual([['Release', '0.1.3'], ['Next UI', '1.0.0-RC.39']])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('copies the full commit id, and the whole list for a support ticket', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<AboutDialog open onClose={() => undefined} appName="Acme Orders" build={FULL} />)
    expect(await screen.findByText('UI API')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy build id' }))
    expect(clipboard).toHaveBeenLastCalledWith(COMMIT)
    expect(await screen.findByRole('button', { name: 'Copy build id: copied' })).toHaveTextContent('Copied')
    await user.click(screen.getByRole('button', { name: 'Copy details' }))
    expect(clipboard).toHaveBeenLastCalledWith([
      'Acme Orders',
      'Environment: dev',
      'Release: 0.2.0-SNAPSHOT.1a2b3c4',
      `Build: ${COMMIT}`,
      'Built: 2026-11-10 22:50 UTC',
      'Server started: 2026-11-10 23:04 UTC',
      'Next UI: 1.0.0-RC.39',
      'QQQ: 4.1.0-RC.29',
      'UI API: 1.8.0',
    ].join('\n'))
  })

  it('closes with Escape and with its close button', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<AboutDialog open onClose={onClose} appName="Acme Orders" build={FULL} />)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Close about' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('renders nothing while closed and asks the server nothing', async () => {
    const requested = vi.fn()
    server.use(http.get('/qqq/v1/version', () => { requested(); return HttpResponse.json({ apiVersion: '1.8.0' }) }))
    render(<AboutDialog open={false} onClose={() => undefined} appName="Acme Orders" build={FULL} />)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(requested).not.toHaveBeenCalled()
  })
})
