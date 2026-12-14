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

// Two-tier logout (GC-4.3.0 unified auth contract): Sign out ends the QQQ session only;
// Switch account also ends the identity provider session. Server logout failures are shown.

import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'

import type { QAuthenticationMetaData } from '@/types'

// the UI API version check (a real request otherwise) is covered in ui-api-version.test.ts
vi.mock('@/lib/api/ui-api-version', () => ({ checkUiApiCompatibility: vi.fn(async () => ({ compatible: true, info: { apiVersion: '1.1.0', features: [], extensions: [], preSemver: false } })) }))
vi.mock('@/lib/api/auth', () => ({
  getAuthenticationMetaData: vi.fn(),
  manageSession: vi.fn(),
  createPasswordSession: vi.fn(),
  resumeSession: vi.fn(),
  logout: vi.fn(),
  clearAuthMetadataCache: vi.fn(),
}))

import { getAuthenticationMetaData, logout, manageSession, resumeSession } from '@/lib/api/auth'
import { AuthProvider, logoutFailureMessage } from './auth-provider'
import { useAuth } from './use-auth'
import * as oidc from './oidc'
import { getLogoutWarning, getStoredUser, hasSessionHint, isSignedOut, setSessionHint } from './auth-storage'

const oauth2: QAuthenticationMetaData = { name: 'oauth', type: 'OAUTH2', values: { baseUrl: 'https://idp.example/realm', clientId: 'qqq' } }
const auth0: QAuthenticationMetaData = { name: 'auth0', type: 'AUTH_0', values: { baseUrl: 'https://tenant.auth0.example', clientId: 'spa' } }

let auth: ReturnType<typeof useAuth> | null = null

/** Captures the auth context and shows the resolved state. */
function Probe() {
  auth = useAuth()
  if (auth.isLoading) return <p>loading</p>
  return <p>{auth.isAuthenticated ? `signed in: ${auth.user?.name}` : `signed out: ${auth.logoutWarning ?? 'no warning'}`}</p>
}

/**
 * Renders the provider with a resumed session for the given auth type.
 *
 * @param metadata - The authentication metadata the backend returns.
 */
async function signedInAs(metadata: QAuthenticationMetaData) {
  vi.mocked(getAuthenticationMetaData).mockResolvedValue(metadata)
  vi.mocked(resumeSession).mockResolvedValue({ values: { user: { name: 'Dana', email: 'dana@example.com' } } })
  vi.mocked(manageSession).mockResolvedValue({ values: { user: { name: 'Dana', email: 'dana@example.com' } } })
  setSessionHint(true)
  render(<AuthProvider><Probe /></AuthProvider>)
  await screen.findByText('signed in: Dana')
}

describe('AuthProvider two-tier logout', () => {
  let navigate: ReturnType<typeof vi.spyOn>
  let endSessionUrl: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    vi.mocked(logout).mockReset()
    vi.mocked(resumeSession).mockReset()
    vi.mocked(manageSession).mockReset()
    navigate = vi.spyOn(oidc, 'navigateToProvider').mockImplementation(() => undefined)
    endSessionUrl = vi.spyOn(oidc, 'buildEndSessionUrl')
    auth = null
  })
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
  })

  it('Sign out ends the QQQ session only: no identity provider redirect, local state cleared', async () => {
    vi.mocked(logout).mockResolvedValue({ status: 'LOGGED_OUT', endSessionUrl: 'https://idp.example/realm/logout?id_token_hint=x' })
    await signedInAs(oauth2)
    await act(async () => { await auth?.logout() })
    expect(logout).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
    expect(endSessionUrl).not.toHaveBeenCalled()
    expect(screen.getByText('signed out: no warning')).toBeInTheDocument()
    expect(isSignedOut()).toBe(true)
    expect(hasSessionHint()).toBe(false)
    expect(getStoredUser()).toBeNull()
  })

  it('Switch account goes to the end-session URL the backend returned from POST /logout', async () => {
    vi.mocked(logout).mockResolvedValue({ status: 'LOGGED_OUT', endSessionUrl: 'https://idp.example/realm/logout?id_token_hint=x' })
    await signedInAs(oauth2)
    expect(auth?.canSwitchAccount).toBe(true)
    await act(async () => { await auth?.switchAccount() })
    expect(logout).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith('https://idp.example/realm/logout?id_token_hint=x')
    // the backend URL wins over the discovered endpoint
    expect(endSessionUrl).not.toHaveBeenCalled()
    expect(isSignedOut()).toBe(true)
    expect(hasSessionHint()).toBe(false)
    expect(getStoredUser()).toBeNull()
  })

  it('Switch account falls back to the OIDC discovery end_session_endpoint when the backend returns none', async () => {
    vi.mocked(logout).mockResolvedValue({ status: 'LOGGED_OUT' })
    endSessionUrl.mockResolvedValue('https://idp.example/realm/protocol/openid-connect/logout?client_id=qqq')
    await signedInAs(oauth2)
    await act(async () => { await auth?.switchAccount() })
    expect(endSessionUrl).toHaveBeenCalledWith(oauth2, `${window.location.origin}/login`)
    expect(navigate).toHaveBeenCalledWith('https://idp.example/realm/protocol/openid-connect/logout?client_id=qqq')
  })

  // A-15: the final URL is validated immediately before leaving, whichever source it came from
  it.each([
    ['an off-origin', 'https://evil.example/logout'],
    ['a plain-http', 'http://idp.example/realm/logout'],
    ['a credential-bearing', 'https://user:pass@idp.example/realm/logout'],
  ])('Switch account refuses %s end-session URL from the backend and signs out locally', async (_label, url) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(logout).mockResolvedValue({ status: 'LOGGED_OUT', endSessionUrl: url })
    await signedInAs(oauth2)
    await act(async () => { await auth?.switchAccount() })
    expect(navigate).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalled()
    expect(isSignedOut()).toBe(true)
    expect(getStoredUser()).toBeNull()
    vi.unstubAllGlobals()
  })

  it('Switch account refuses a discovery fallback URL that is not on the provider origin', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(logout).mockResolvedValue({ status: 'LOGGED_OUT' })
    endSessionUrl.mockResolvedValue('https://evil.example/protocol/openid-connect/logout?client_id=qqq')
    await signedInAs(oauth2)
    await act(async () => { await auth?.switchAccount() })
    expect(endSessionUrl).toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
    expect(isSignedOut()).toBe(true)
    vi.unstubAllGlobals()
  })

  it('Switch account falls back to Auth0 /v2/logout for AUTH_0 without a backend end-session URL', async () => {
    vi.mocked(logout).mockResolvedValue({ status: 'LOGGED_OUT' })
    await signedInAs(auth0)
    await act(async () => { await auth?.switchAccount() })
    expect(navigate).toHaveBeenCalledWith(`https://tenant.auth0.example/v2/logout?client_id=spa&returnTo=${encodeURIComponent(`${window.location.origin}/login`)}`)
  })

  it('a server logout failure (500) still signs this browser out and surfaces a warning', async () => {
    vi.mocked(logout).mockResolvedValue({ serverLogoutFailed: true, serverError: 'Internal Server Error' })
    await signedInAs(oauth2)
    await act(async () => { await auth?.logout() })
    const warning = logoutFailureMessage('Internal Server Error')
    expect(screen.getByText(`signed out: ${warning}`)).toBeInTheDocument()
    expect(auth?.logoutWarning).toContain('server could not confirm the sign-out')
    expect(getLogoutWarning()).toBe(warning)
    expect(isSignedOut()).toBe(true)
    expect(hasSessionHint()).toBe(false)
    expect(getStoredUser()).toBeNull()
  })

  it('a server logout failure during Switch account still ends the provider session and keeps the warning for the return', async () => {
    vi.mocked(logout).mockResolvedValue({ serverLogoutFailed: true, serverError: 'Bad Gateway' })
    endSessionUrl.mockResolvedValue('https://idp.example/realm/logout')
    await signedInAs(oauth2)
    await act(async () => { await auth?.switchAccount() })
    expect(navigate).toHaveBeenCalledWith('https://idp.example/realm/logout')
    // sessionStorage survives the identity provider round trip in this tab
    expect(getLogoutWarning()).toBe(logoutFailureMessage('Bad Gateway'))
  })

  it('an unexpected rejection from the logout call is treated as a failed server logout, never hidden', async () => {
    vi.mocked(logout).mockRejectedValue(new Error('Network Error'))
    await signedInAs(oauth2)
    await act(async () => { await auth?.logout() })
    expect(auth?.logoutWarning).toBe(logoutFailureMessage('Network Error'))
    expect(isSignedOut()).toBe(true)
  })

  it('keeps the warning while signed out and clears it on the next sign-in', async () => {
    vi.mocked(logout).mockResolvedValue({ serverLogoutFailed: true, serverError: 'Internal Server Error' })
    await signedInAs({ name: 'mock', type: 'MOCK' })
    await act(async () => { await auth?.logout() })
    expect(auth?.logoutWarning).toBe(logoutFailureMessage('Internal Server Error'))
    await act(async () => { await auth?.signIn('/app') })
    expect(auth?.logoutWarning).toBeNull()
    expect(getLogoutWarning()).toBeNull()
  })

  it('Switch account for a type without an identity provider is the app sign-out', async () => {
    vi.mocked(logout).mockResolvedValue({ status: 'LOGGED_OUT' })
    await signedInAs({ name: 'mock', type: 'MOCK' })
    expect(auth?.canSwitchAccount).toBe(false)
    await act(async () => { await auth?.switchAccount() })
    expect(navigate).not.toHaveBeenCalled()
    expect(screen.getByText('signed out: no warning')).toBeInTheDocument()
  })
})
