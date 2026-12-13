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

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { QAuthenticationMetaData } from '@/types'
import { buildAuthorizationUrl, buildEndSessionUrl, generateCodeChallenge, generateCodeVerifier, identityFromIdToken, redirectUri, safeProviderLogoutUrl, validateProviderLogoutUrl } from './oidc'

const oauth2: QAuthenticationMetaData = { name: 'OAuth2', type: 'OAUTH2', values: { baseUrl: 'https://idp.example/realm', clientId: 'qqq', scopes: 'openid profile email' } }
const auth0: QAuthenticationMetaData = { name: 'auth0', type: 'AUTH_0', values: { baseUrl: 'https://tenant.auth0.example/', clientId: 'spa', audience: 'https://api.example' } }

function mockDiscovery(overrides: Record<string, string> = {}) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({
    issuer: 'https://idp.example/realm',
    authorization_endpoint: 'https://idp.example/realm/protocol/openid-connect/auth',
    end_session_endpoint: 'https://idp.example/realm/protocol/openid-connect/logout',
    ...overrides,
  }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('oidc helpers (QRun-IO/qqq#670)', () => {
  it('creates RFC 7636 verifiers and S256 challenges', async () => {
    const verifier = generateCodeVerifier()
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
    // RFC 7636 appendix B test vector
    expect(await generateCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })

  it('uses the Material-compatible /token redirect URI', () => {
    expect(redirectUri()).toBe(`${window.location.origin}/token`)
    expect(redirectUri(auth0)).toBe(`${window.location.origin}/`)
  })

  it('builds the OAUTH2 authorization URL from discovery with the backend scopes', async () => {
    const fetchMock = mockDiscovery()
    const url = new URL(await buildAuthorizationUrl(oauth2, 'challenge', 'state-1'))
    expect(fetchMock).toHaveBeenCalledWith('https://idp.example/realm/.well-known/openid-configuration', expect.anything())
    expect(url.origin + url.pathname).toBe('https://idp.example/realm/protocol/openid-connect/auth')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code', client_id: 'qqq', redirect_uri: `${window.location.origin}/token`,
      scope: 'openid profile email', state: 'state-1', code_challenge: 'challenge', code_challenge_method: 'S256',
      prompt: 'login', max_age: '0',
    })
  })

  it('builds the AUTH_0 authorization URL with the audience', async () => {
    const url = new URL(await buildAuthorizationUrl(auth0, 'c', 's'))
    expect(url.origin + url.pathname).toBe('https://tenant.auth0.example/authorize')
    expect(url.searchParams.get('audience')).toBe('https://api.example')
    expect(url.searchParams.get('redirect_uri')).toBe(`${window.location.origin}/`)
  })

  it('forces re-authentication on every sign-in for both provider types, so a lingering provider session cannot sign anyone in silently', async () => {
    mockDiscovery()
    for (const meta of [oauth2, auth0]) {
      const url = new URL(await buildAuthorizationUrl(meta, 'c', 's'))
      expect(url.searchParams.get('prompt')).toBe('login')
      expect(url.searchParams.get('max_age')).toBe('0')
    }
  })

  it('rejects metadata without a client id', async () => {
    await expect(buildAuthorizationUrl({ ...oauth2, values: { baseUrl: 'https://idp.example' } }, 'c', 's')).rejects.toThrow(/clientId/)
  })

  it('builds end-session URLs for OAUTH2 (discovered) and AUTH_0', async () => {
    mockDiscovery()
    expect(await buildEndSessionUrl({ ...oauth2, values: { ...oauth2.values, baseUrl: 'https://idp.example/realm2' } }, 'https://app.example/login'))
      .toBe('https://idp.example/realm/protocol/openid-connect/logout?client_id=qqq&post_logout_redirect_uri=https%3A%2F%2Fapp.example%2Flogin')
    expect(await buildEndSessionUrl(auth0, 'https://app.example/login'))
      .toBe('https://tenant.auth0.example/v2/logout?client_id=spa&returnTo=https%3A%2F%2Fapp.example%2Flogin')
  })

  it('reads display claims from an ID token', () => {
    const payload = btoa(JSON.stringify({ name: 'Dana', email: 'dana@example.com' })).replace(/=+$/, '')
    expect(identityFromIdToken(`h.${payload}.s`)).toEqual({ name: 'Dana', email: 'dana@example.com' })
    expect(identityFromIdToken('garbage')).toBeNull()
    expect(identityFromIdToken(undefined)).toBeNull()
  })
})

describe('identity provider sign-out URL validation (A-15)', () => {
  it('keeps only an https URL (http on loopback) without credentials on an allowed origin', () => {
    const allowed = ['https://idp.example']
    expect(safeProviderLogoutUrl('https://idp.example/realm/logout?x=1', allowed)).toBe('https://idp.example/realm/logout?x=1')
    expect(safeProviderLogoutUrl('http://localhost:8080/logout', ['http://localhost:8080'])).toBe('http://localhost:8080/logout')
    expect(safeProviderLogoutUrl('http://127.0.0.1/logout', ['http://127.0.0.1'])).toBe('http://127.0.0.1/logout')
    expect(safeProviderLogoutUrl('http://[::1]:9000/logout', ['http://[::1]:9000'])).toBe('http://[::1]:9000/logout')
    for (const bad of [
      'http://idp.example/logout',
      'https://user:pass@idp.example/logout',
      'https://user@idp.example/logout',
      'https://idp.example@evil.example/logout',
      '\thttps://idp.example/logout',
      'https://idp.example/log\rout',
      'https://idp.example\\@evil.example/',
      'https://evil.example/logout',
      'https://idp.example.evil.example/logout',
      'https://idp.example:8443/logout',
      '//idp.example/logout',
      '/logout',
      'javascript:alert(1)',
      undefined,
      42,
    ]) {
      expect(safeProviderLogoutUrl(bad, allowed), JSON.stringify(bad)).toBeNull()
    }
  })

  it('fails closed when no expected provider origin is known', () => {
    expect(safeProviderLogoutUrl('https://idp.example/logout', [])).toBeNull()
  })

  it('accepts a backend end-session URL on the configured provider origin without discovery', async () => {
    const fetchMock = mockDiscovery()
    const meta: QAuthenticationMetaData = { ...oauth2, values: { ...oauth2.values, baseUrl: 'https://idp.example/realm-a15-direct' } }
    expect(await validateProviderLogoutUrl(meta, 'https://idp.example/realm-a15-direct/logout?id_token_hint=t'))
      .toBe('https://idp.example/realm-a15-direct/logout?id_token_hint=t')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts a URL on the discovered end_session_endpoint origin for OAUTH2', async () => {
    mockDiscovery({ end_session_endpoint: 'https://sso.example/realm/logout' })
    const meta: QAuthenticationMetaData = { ...oauth2, values: { ...oauth2.values, baseUrl: 'https://idp.example/realm-a15-discovered' } }
    expect(await validateProviderLogoutUrl(meta, 'https://sso.example/realm/logout?client_id=qqq'))
      .toBe('https://sso.example/realm/logout?client_id=qqq')
    expect(await validateProviderLogoutUrl(meta, 'https://evil.example/logout')).toBeNull()
  })

  it('refuses an off-origin, insecure or credential-bearing URL from the backend or discovery fallback', async () => {
    mockDiscovery()
    const meta: QAuthenticationMetaData = { ...oauth2, values: { ...oauth2.values, baseUrl: 'https://idp.example/realm-a15-refuse' } }
    for (const bad of [
      'https://evil.example/logout',
      'http://idp.example/realm/logout',
      'https://user:pass@idp.example/realm/logout',
      '\thttps://idp.example/realm/logout',
      'javascript:alert(1)',
    ]) {
      expect(await validateProviderLogoutUrl(meta, bad), bad).toBeNull()
    }
  })

  it('trusts only the configured origin when discovery fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })))
    const meta: QAuthenticationMetaData = { ...oauth2, values: { ...oauth2.values, baseUrl: 'https://idp.example/realm-a15-down' } }
    expect(await validateProviderLogoutUrl(meta, 'https://sso.example/realm/logout')).toBeNull()
    expect(await validateProviderLogoutUrl(meta, 'https://idp.example/realm-a15-down/logout')).toBe('https://idp.example/realm-a15-down/logout')
  })

  it('constrains AUTH_0 to the configured tenant origin and never runs discovery', async () => {
    const fetchMock = mockDiscovery()
    expect(await validateProviderLogoutUrl(auth0, 'https://tenant.auth0.example/v2/logout?client_id=spa'))
      .toBe('https://tenant.auth0.example/v2/logout?client_id=spa')
    expect(await validateProviderLogoutUrl(auth0, 'https://evil.example/v2/logout')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses every URL when no provider base URL is configured', async () => {
    const meta: QAuthenticationMetaData = { name: 'OAuth2', type: 'OAUTH2', values: { clientId: 'qqq' } }
    expect(await validateProviderLogoutUrl(meta, 'https://idp.example/logout')).toBeNull()
  })
})
