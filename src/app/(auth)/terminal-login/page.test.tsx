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

// Tests for the terminal login page (/terminal-login): lookup, approve through the identity
// provider or with the browser session, deny, invalid codes, manual entry and the outcomes.

import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { axe } from 'jest-axe'
import { AxiosError, type AxiosResponse } from 'axios'

import type { AuthContextType } from '@/lib/auth/auth-provider'
import type { QAuthenticationMetaData } from '@/types'

const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
}))
vi.mock('next/navigation', () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => '/terminal-login',
}))

const authState: { value: AuthContextType } = { value: {} as AuthContextType }
vi.mock('@/lib/auth/use-auth', () => ({ useAuth: () => authState.value }))

vi.mock('@/lib/api/terminal-login', () => ({
  lookupTerminalLogin: vi.fn(),
  approveTerminalLogin: vi.fn(),
  denyTerminalLogin: vi.fn(),
}))
vi.mock('@/lib/auth/oidc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/oidc')>()),
  startAuthorizationRedirect: vi.fn(async () => {}),
}))

import { approveTerminalLogin, denyTerminalLogin, lookupTerminalLogin } from '@/lib/api/terminal-login'
import { startAuthorizationRedirect } from '@/lib/auth/oidc'
import TerminalLoginPage from './page'

const PENDING = { status: 'PENDING' as const, userCode: 'K7M2-9P4Q', clientName: 'qqq-cli', clientHost: 'james-laptop', clientChannel: 'cli', expiresIn: 540 }
const oauth2: QAuthenticationMetaData = { name: 'oauth2', type: 'OAUTH2', values: { baseUrl: 'https://idp.example', clientId: 'qqq' }, branding: { appName: 'QQQ Sample' } }
const auth0: QAuthenticationMetaData = { name: 'auth0', type: 'AUTH_0', values: { baseUrl: 'https://t.auth0.example', clientId: 'spa' } }
const mock: QAuthenticationMetaData = { name: 'mock', type: 'MOCK' }
const tableBased: QAuthenticationMetaData = { name: 'table', type: 'TABLE_BASED' }

/**
 * Sets the URL query and the auth context the page sees.
 *
 * @param query - The query string.
 * @param metadata - Authentication metadata.
 * @param overrides - Other context values.
 */
function setup(query: string, metadata: QAuthenticationMetaData | null, overrides: Partial<AuthContextType> = {}) {
  nav.params = new URLSearchParams(query)
  authState.value = {
    isAuthenticated: false,
    isLoading: false,
    user: null,
    authMetadata: metadata,
    authError: null,
    isSignedOut: false,
    signIn: vi.fn(async () => {}),
    signInWithPassword: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    switchAccount: vi.fn(async () => {}),
    canSwitchAccount: false,
    logoutWarning: null,
    handleOAuthCallback: vi.fn(async () => {}),
    ...overrides,
  }
}

/**
 * An axios-like error with an HTTP status.
 *
 * @param status - The status code.
 * @returns The error.
 */
function httpError(status: number) {
  return new AxiosError(`Request failed with status code ${status}`, String(status), undefined, undefined, { status, data: {} } as AxiosResponse)
}

describe('TerminalLoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(lookupTerminalLogin).mockResolvedValue(PENDING)
    vi.mocked(approveTerminalLogin).mockResolvedValue({ status: 'APPROVED', user: {} })
    vi.mocked(denyTerminalLogin).mockResolvedValue({ status: 'DENIED' })
  })

  it('shows the pending login: code, client, host, the phishing warning, and Approve / Deny', async () => {
    setup('code=k7m29p4q', oauth2)
    const { container } = render(<TerminalLoginPage />)
    expect(await screen.findByRole('heading', { name: 'Sign in a terminal?' })).toBeInTheDocument()
    expect(lookupTerminalLogin).toHaveBeenCalledWith('K7M2-9P4Q')
    expect(screen.getByText('K7M2-9P4Q')).toHaveAttribute('data-qqq-id', 'terminal-login-code')
    expect(screen.getByText('qqq-cli')).toBeInTheDocument()
    expect(screen.getByText('james-laptop')).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(/Only approve if you started this sign-in yourself and the code matches/)
    expect(screen.getByText('QQQ Sample')).toBeInTheDocument()
    expect(screen.getByText('This code expires in 9 minutes.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Deny' })).toBeEnabled()
    expect(await axe(container)).toHaveNoViolations()
  })

  it.each([['OAUTH2', oauth2], ['AUTH_0', auth0]])('approves on %s through the existing identity-provider client', async (_type, metadata) => {
    setup('code=K7M2-9P4Q', metadata, { isAuthenticated: true })
    render(<TerminalLoginPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(startAuthorizationRedirect).toHaveBeenCalledWith(metadata, '/terminal-login', { terminalLoginCode: 'K7M2-9P4Q' }))
    expect(approveTerminalLogin).not.toHaveBeenCalled()
  })

  it('approves with the browser session when signed in (TABLE_BASED)', async () => {
    setup('code=K7M2-9P4Q', tableBased, { isAuthenticated: true })
    render(<TerminalLoginPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(approveTerminalLogin).toHaveBeenCalledWith('K7M2-9P4Q'))
    expect(nav.replace).toHaveBeenCalledWith('/terminal-login?done=approved')
    expect(startAuthorizationRedirect).not.toHaveBeenCalled()
  })

  it('sends a signed-out TABLE_BASED user to /login first, returning to this code', async () => {
    setup('code=K7M2-9P4Q', tableBased)
    render(<TerminalLoginPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(`/login?returnTo=${encodeURIComponent('/terminal-login?code=K7M2-9P4Q')}`))
    expect(approveTerminalLogin).not.toHaveBeenCalled()
  })

  it('creates the session first for a signed-out MOCK user, then approves', async () => {
    setup('code=K7M2-9P4Q', mock)
    render(<TerminalLoginPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(approveTerminalLogin).toHaveBeenCalledWith('K7M2-9P4Q'))
    expect(authState.value.signIn).toHaveBeenCalledWith('/terminal-login?code=K7M2-9P4Q')
    expect(nav.replace).toHaveBeenCalledWith('/terminal-login?done=approved')
  })

  it('shows why an approval failed and lets the user try again', async () => {
    setup('code=K7M2-9P4Q', mock, { isAuthenticated: true })
    vi.mocked(approveTerminalLogin).mockRejectedValueOnce(new Error('Permission denied.'))
    render(<TerminalLoginPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Permission denied.')
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
  })

  it('denies the login', async () => {
    setup('code=K7M2-9P4Q', oauth2)
    render(<TerminalLoginPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Deny' }))
    await waitFor(() => expect(denyTerminalLogin).toHaveBeenCalledWith('K7M2-9P4Q'))
    expect(nav.replace).toHaveBeenCalledWith('/terminal-login?done=denied')
    expect(startAuthorizationRedirect).not.toHaveBeenCalled()
  })

  it('explains an unknown, expired or used code', async () => {
    setup('code=K7M2-9P4Q', oauth2)
    vi.mocked(lookupTerminalLogin).mockRejectedValueOnce(httpError(404))
    render(<TerminalLoginPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/not valid\. It may have expired or already been used/)
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Enter a different code' }))
    expect(nav.push).toHaveBeenCalledWith('/terminal-login')
  })

  it('asks for the code when the URL has none, and opens what the user types', async () => {
    setup('', oauth2)
    const { container } = render(<TerminalLoginPage />)
    expect(screen.getByRole('heading', { name: 'Sign in a terminal' })).toBeInTheDocument()
    expect(lookupTerminalLogin).not.toHaveBeenCalled()
    const input = screen.getByLabelText('Code')
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/8-character code/)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    fireEvent.change(input, { target: { value: 'k7m2 9p4q' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(nav.push).toHaveBeenCalledWith('/terminal-login?code=K7M2-9P4Q')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('shows the form with an error for a malformed code in the URL', () => {
    setup('code=nope', oauth2)
    render(<TerminalLoginPage />)
    expect(screen.getByRole('alert')).toHaveTextContent(/expected format/)
    expect(lookupTerminalLogin).not.toHaveBeenCalled()
  })

  it('confirms an approved terminal', () => {
    setup('done=approved', oauth2)
    render(<TerminalLoginPage />)
    expect(screen.getByText('Terminal signed in — you can close this tab and return to your terminal.')).toBeInTheDocument()
    expect(lookupTerminalLogin).not.toHaveBeenCalled()
  })

  it('confirms a denied terminal', () => {
    setup('done=denied', oauth2)
    render(<TerminalLoginPage />)
    expect(screen.getByText('Terminal sign-in denied — you can close this tab.')).toBeInTheDocument()
  })

  it('shows a failed identity-provider handoff', () => {
    setup('error=The%20code%20expired', oauth2)
    render(<TerminalLoginPage />)
    expect(screen.getByRole('alert')).toHaveTextContent('The code expired')
  })
})
