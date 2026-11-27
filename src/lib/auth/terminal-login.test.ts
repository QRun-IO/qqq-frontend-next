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

// Tests for the terminal login helpers: code formatting, the redirect marker and the callback handoff

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { QAuthenticationMetaData } from '@/types'

vi.mock('@/lib/api/terminal-login', () => ({ completeTerminalLogin: vi.fn() }))

import { completeTerminalLogin } from '@/lib/api/terminal-login'
import { hasSessionHint, setSessionHint } from './auth-storage'
import { PKCE_STORAGE, startAuthorizationRedirect } from './oidc'
import {
  completeTerminalLoginCallback,
  formatUserCode,
  pendingTerminalLoginCode,
  TERMINAL_LOGIN_STORAGE_KEY,
  terminalLoginResultPath,
} from './terminal-login'

const oauth2: QAuthenticationMetaData = { name: 'OAuth2', type: 'OAUTH2', values: { baseUrl: 'https://idp.example/realm', clientId: 'qqq' } }
const auth0: QAuthenticationMetaData = { name: 'auth0', type: 'AUTH_0', values: { baseUrl: 'https://tenant.auth0.example', clientId: 'spa' } }

/**
 * Stores an authorization attempt the way startAuthorizationRedirect does.
 *
 * @param redirect - The redirect URI of the attempt.
 */
function storeAttempt(redirect = 'https://app.example/token') {
  sessionStorage.setItem(PKCE_STORAGE.state, 'st')
  sessionStorage.setItem(PKCE_STORAGE.verifier, 'ver')
  sessionStorage.setItem(PKCE_STORAGE.redirectUri, redirect)
  sessionStorage.setItem(PKCE_STORAGE.returnTo, '/terminal-login')
  sessionStorage.setItem(TERMINAL_LOGIN_STORAGE_KEY, 'K7M2-9P4Q')
}

/** Asserts that nothing of the attempt is left in sessionStorage. */
function expectAttemptCleared() {
  for (const key of [...Object.values(PKCE_STORAGE), TERMINAL_LOGIN_STORAGE_KEY]) {
    expect(sessionStorage.getItem(key)).toBeNull()
  }
}

describe('terminal login helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    localStorage.clear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('formats typed and pasted user codes', () => {
    expect(formatUserCode('k7m29p4q')).toBe('K7M2-9P4Q')
    expect(formatUserCode(' K7M2-9P4Q ')).toBe('K7M2-9P4Q')
    expect(formatUserCode('k7m2 9p4q')).toBe('K7M2-9P4Q')
    expect(formatUserCode('K7M2-9P4')).toBeNull()
    expect(formatUserCode('K7M2-9P4Q1')).toBeNull()
    expect(formatUserCode('K7M2_9P4Q')).toBeNull()
    expect(formatUserCode(null)).toBeNull()
  })

  it('builds the result URLs', () => {
    expect(terminalLoginResultPath({ done: 'approved' })).toBe('/terminal-login?done=approved')
    expect(terminalLoginResultPath({ done: 'denied' })).toBe('/terminal-login?done=denied')
    expect(terminalLoginResultPath({ error: 'a & b' })).toBe('/terminal-login?error=a%20%26%20b')
  })

  it('marks an authorization attempt as a terminal approval, and clears the mark on an ordinary sign-in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ issuer: 'x', authorization_endpoint: 'https://idp.example/auth' }), { status: 200 })))
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, origin: window.location.origin, assign })

    await startAuthorizationRedirect(oauth2, '/terminal-login', { terminalLoginCode: 'K7M2-9P4Q' })
    expect(pendingTerminalLoginCode()).toBe('K7M2-9P4Q')
    const url = new URL(assign.mock.calls[0][0] as string)
    // the instance's own client id and registered redirect URI: nothing extra at the provider
    expect(url.searchParams.get('client_id')).toBe('qqq')
    expect(url.searchParams.get('redirect_uri')).toBe(`${window.location.origin}/token`)

    await startAuthorizationRedirect(oauth2, '/app')
    expect(pendingTerminalLoginCode()).toBeNull()
  })

  it('completes an OAUTH2 terminal login with the code, verifier and redirect URI, then clears the attempt', async () => {
    storeAttempt()
    setSessionHint(true)
    vi.mocked(completeTerminalLogin).mockResolvedValue({ status: 'APPROVED', user: { id: 'u1' } })

    await expect(completeTerminalLoginCallback({ userCode: 'K7M2-9P4Q', code: 'abc', state: 'st', metadata: oauth2 }))
      .resolves.toEqual({ status: 'APPROVED', user: { id: 'u1' } })
    expect(completeTerminalLogin).toHaveBeenCalledWith({ userCode: 'K7M2-9P4Q', code: 'abc', codeVerifier: 'ver', redirectUri: 'https://app.example/token' })
    expectAttemptCleared()
    // the browser's own session data is not touched
    expect(hasSessionHint()).toBe(true)
  })

  it('exchanges the AUTH_0 code with Auth0 and completes with the access token', async () => {
    storeAttempt('https://app.example/')
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ access_token: 'jwt', id_token: 'x' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    vi.mocked(completeTerminalLogin).mockResolvedValue({ status: 'APPROVED', user: {} })

    await completeTerminalLoginCallback({ userCode: 'K7M2-9P4Q', code: 'abc', state: 'st', metadata: auth0 })
    const [tokenUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(tokenUrl).toBe('https://tenant.auth0.example/oauth/token')
    const form = new URLSearchParams(init.body as string)
    expect(form.get('code_verifier')).toBe('ver')
    expect(form.get('redirect_uri')).toBe('https://app.example/')
    expect(completeTerminalLogin).toHaveBeenCalledWith({ userCode: 'K7M2-9P4Q', accessToken: 'jwt' })
    expectAttemptCleared()
  })

  it('refuses a state that does not match this browser, and still clears the attempt', async () => {
    storeAttempt()
    await expect(completeTerminalLoginCallback({ userCode: 'K7M2-9P4Q', code: 'abc', state: 'other', metadata: oauth2 }))
      .rejects.toThrow(/state mismatch/)
    expect(completeTerminalLogin).not.toHaveBeenCalled()
    expectAttemptCleared()
  })

  it('refuses an attempt without its PKCE verifier', async () => {
    storeAttempt()
    sessionStorage.removeItem(PKCE_STORAGE.verifier)
    await expect(completeTerminalLoginCallback({ userCode: 'K7M2-9P4Q', code: 'abc', state: 'st', metadata: oauth2 }))
      .rejects.toThrow(/PKCE verifier/)
    expect(completeTerminalLogin).not.toHaveBeenCalled()
  })
})
