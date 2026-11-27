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

// Tests for the provider callback (/token, /callback, Auth0 /): an attempt started by the
// terminal login page completes the terminal's sign-in and leaves this browser's session alone.

import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'

import type { AuthContextType } from '@/lib/auth/auth-provider'
import type { QAuthenticationMetaData } from '@/types'

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
}))

const handleOAuthCallback = vi.fn(async () => {})
vi.mock('@/lib/auth/use-auth', () => ({ useAuth: () => ({ handleOAuthCallback } as unknown as AuthContextType) }))

const metadata = vi.hoisted(() => ({ value: null as QAuthenticationMetaData | null }))
vi.mock('@/lib/api/auth', () => ({ getAuthenticationMetaData: vi.fn(async () => metadata.value) }))
vi.mock('@/lib/api/terminal-login', () => ({ completeTerminalLogin: vi.fn() }))

import { completeTerminalLogin } from '@/lib/api/terminal-login'
import { getStoredUser, hasSessionHint, setSessionHint, storeUser } from '@/lib/auth/auth-storage'
import { PKCE_STORAGE, TERMINAL_LOGIN_STORAGE_KEY } from '@/lib/auth/oidc'
import CallbackContent from './CallbackContent'

const oauth2: QAuthenticationMetaData = { name: 'oauth2', type: 'OAUTH2', values: { baseUrl: 'https://idp.example', clientId: 'qqq' } }
const auth0: QAuthenticationMetaData = { name: 'auth0', type: 'AUTH_0', values: { baseUrl: 'https://t.auth0.example', clientId: 'spa' } }

/**
 * Stores an attempt started by the terminal login page.
 *
 * @param redirect - The attempt's redirect URI.
 */
function storeTerminalAttempt(redirect = 'https://app.example/token') {
  sessionStorage.setItem(PKCE_STORAGE.state, 'st')
  sessionStorage.setItem(PKCE_STORAGE.verifier, 'ver')
  sessionStorage.setItem(PKCE_STORAGE.redirectUri, redirect)
  sessionStorage.setItem(PKCE_STORAGE.returnTo, '/terminal-login')
  sessionStorage.setItem(TERMINAL_LOGIN_STORAGE_KEY, 'K7M2-9P4Q')
}

describe('CallbackContent terminal login handoff', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    localStorage.clear()
    metadata.value = oauth2
    // a browser already signed in as someone: that must survive the handoff
    setSessionHint(true)
    storeUser({ name: 'Browser User', email: 'browser@example.com' })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('completes an OAUTH2 terminal login instead of signing the browser in', async () => {
    storeTerminalAttempt()
    nav.params = new URLSearchParams('code=abc&state=st')
    vi.mocked(completeTerminalLogin).mockResolvedValue({ status: 'APPROVED', user: { id: 'u1' } })

    render(<CallbackContent />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/terminal-login?done=approved'))
    expect(completeTerminalLogin).toHaveBeenCalledWith({ userCode: 'K7M2-9P4Q', code: 'abc', codeVerifier: 'ver', redirectUri: 'https://app.example/token' })
    expect(handleOAuthCallback).not.toHaveBeenCalled()
    expect(hasSessionHint()).toBe(true)
    expect(getStoredUser()).toEqual({ name: 'Browser User', email: 'browser@example.com' })
    expect(sessionStorage.getItem(TERMINAL_LOGIN_STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(PKCE_STORAGE.verifier)).toBeNull()
  })

  it('exchanges an AUTH_0 code and completes with the access token', async () => {
    metadata.value = auth0
    storeTerminalAttempt('https://app.example/')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ access_token: 'jwt' }), { status: 200 })))
    nav.params = new URLSearchParams('code=abc&state=st')
    vi.mocked(completeTerminalLogin).mockResolvedValue({ status: 'APPROVED', user: {} })

    render(<CallbackContent />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/terminal-login?done=approved'))
    expect(completeTerminalLogin).toHaveBeenCalledWith({ userCode: 'K7M2-9P4Q', accessToken: 'jwt' })
    expect(handleOAuthCallback).not.toHaveBeenCalled()
    expect(hasSessionHint()).toBe(true)
  })

  it('reports a failed completion on the terminal login page', async () => {
    storeTerminalAttempt()
    nav.params = new URLSearchParams('code=abc&state=st')
    vi.mocked(completeTerminalLogin).mockRejectedValue(new Error('The code has expired.'))

    render(<CallbackContent />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/terminal-login?error=${encodeURIComponent('The code has expired.')}`))
    expect(hasSessionHint()).toBe(true)
    expect(sessionStorage.getItem(TERMINAL_LOGIN_STORAGE_KEY)).toBeNull()
  })

  it('reports a state mismatch on the terminal login page without calling the backend', async () => {
    storeTerminalAttempt()
    nav.params = new URLSearchParams('code=abc&state=forged')

    render(<CallbackContent />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/terminal-login\?error=.*state%20mismatch/)))
    expect(completeTerminalLogin).not.toHaveBeenCalled()
  })

  it('reports a provider error on the terminal login page', async () => {
    storeTerminalAttempt()
    nav.params = new URLSearchParams('error=access_denied&error_description=User%20cancelled&state=st')

    render(<CallbackContent />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/terminal-login?error=${encodeURIComponent('User cancelled')}`))
    expect(completeTerminalLogin).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(TERMINAL_LOGIN_STORAGE_KEY)).toBeNull()
  })

  it('signs the browser in as before when no terminal login is pending', async () => {
    sessionStorage.setItem(PKCE_STORAGE.state, 'st')
    sessionStorage.setItem(PKCE_STORAGE.verifier, 'ver')
    sessionStorage.setItem(PKCE_STORAGE.returnTo, '/app/orders')
    nav.params = new URLSearchParams('code=abc&state=st')

    render(<CallbackContent />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/app/orders'))
    expect(handleOAuthCallback).toHaveBeenCalledWith('abc', 'st', 'ver')
    expect(completeTerminalLogin).not.toHaveBeenCalled()
  })
})
