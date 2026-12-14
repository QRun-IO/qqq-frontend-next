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

// Tests for auth API functions

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'

// Mock the API client
vi.mock('./client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    setUnauthorizedCallback: vi.fn(),
    getInstance: () => ({ defaults: { baseURL: '/qqq/v1' } }),
  },
}))

/**
 * An HTTP error as axios reports it.
 *
 * @param status - The response status.
 * @param error - The backend's error message.
 * @returns The error.
 */
function httpError(status: number, error: string): AxiosError {
  const response = { status, statusText: '', data: { error }, headers: {}, config: {} } as AxiosResponse
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', undefined, undefined, response)
}

describe('Auth API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('should fetch auth metadata from API when cache is empty', async () => {
    const { default: apiClient } = await import('./client')
    const mockMetadata = {
      name: 'test-auth',
      type: 'FULLY_ANONYMOUS' as const,
      values: {},
    }
    vi.mocked(apiClient.get).mockResolvedValue(mockMetadata)

    const { getAuthenticationMetaData } = await import('./auth')
    const result = await getAuthenticationMetaData()

    expect(result).toEqual(mockMetadata)
    expect(apiClient.get).toHaveBeenCalledWith('/metaData/authentication')
  })

  it('should return cached auth metadata when cache is valid', async () => {
    const { default: apiClient } = await import('./client')
    const mockMetadata = {
      name: 'cached-auth',
      type: 'OAUTH2' as const,
      values: { clientId: 'test', baseUrl: 'https://example.com' },
    }

    // Pre-populate cache
    localStorage.setItem(
      'qqqAuthMetadata:/qqq/v1',
      JSON.stringify({ data: mockMetadata, timestamp: Date.now() })
    )

    const { getAuthenticationMetaData } = await import('./auth')
    const result = await getAuthenticationMetaData()

    expect(result).toEqual(mockMetadata)
    // Should NOT have called the API
    expect(apiClient.get).not.toHaveBeenCalled()
  })

  it('should re-fetch when cache is expired', async () => {
    const { default: apiClient } = await import('./client')
    const freshMetadata = {
      name: 'fresh-auth',
      type: 'AUTH_0' as const,
      values: {},
    }
    vi.mocked(apiClient.get).mockResolvedValue(freshMetadata)

    // Set expired cache (2 hours ago)
    const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000
    localStorage.setItem(
      'qqqAuthMetadata:/qqq/v1',
      JSON.stringify({ data: { name: 'old', type: 'MOCK', values: {} }, timestamp: twoHoursAgo })
    )

    const { getAuthenticationMetaData } = await import('./auth')
    const result = await getAuthenticationMetaData()

    expect(result).toEqual(freshMetadata)
    expect(apiClient.get).toHaveBeenCalled()
  })

  it('re-fetches a valid cached copy when the URL carries ?clearAuthenticationMetaDataLocalStorage (Material)', async () => {
    const { default: apiClient } = await import('./client')
    const freshMetadata = { name: 'fresh-auth', type: 'MOCK' as const, values: {} }
    vi.mocked(apiClient.get).mockResolvedValue(freshMetadata)
    localStorage.setItem('qqqAuthMetadata:/qqq/v1', JSON.stringify({ data: { name: 'stale', type: 'OAUTH2', values: {} }, timestamp: Date.now() }))
    window.history.replaceState(null, '', '/app?clearAuthenticationMetaDataLocalStorage')
    try {
      const { getAuthenticationMetaData } = await import('./auth')
      expect(await getAuthenticationMetaData()).toEqual(freshMetadata)
      expect(apiClient.get).toHaveBeenCalledWith('/metaData/authentication')
      expect(JSON.parse(localStorage.getItem('qqqAuthMetadata:/qqq/v1')!).data).toEqual(freshMetadata)
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('clearAuthMetadataCache should remove the cache entry', async () => {
    localStorage.setItem('qqqAuthMetadata:/qqq/v1', JSON.stringify({ data: {}, timestamp: Date.now() }))

    const { clearAuthMetadataCache } = await import('./auth')
    clearAuthMetadataCache()

    expect(localStorage.getItem('qqqAuthMetadata:/qqq/v1')).toBeNull()
  })

  it('should call logout endpoint and clear cache', async () => {
    const { default: apiClient } = await import('./client')
    vi.mocked(apiClient.post).mockResolvedValue(undefined)

    localStorage.setItem('qqqAuthMetadata:/qqq/v1', JSON.stringify({ data: {}, timestamp: Date.now() }))
    localStorage.setItem('accessToken', 'test-token')

    const { logout } = await import('./auth')
    await logout()

    expect(apiClient.post).toHaveBeenCalledWith('/logout')
    expect(localStorage.getItem('qqqAuthMetadata:/qqq/v1')).toBeNull()
    expect(localStorage.getItem('accessToken')).toBeNull()
  })

  it('returns the parsed logout response with the end-session URL (GC-4.3.0 contract)', async () => {
    const { default: apiClient } = await import('./client')
    vi.mocked(apiClient.post).mockResolvedValue({ status: 'LOGGED_OUT', endSessionUrl: 'https://idp.example/logout?id_token_hint=t', nativeLogoutData: { a: 1 } })
    const { logout } = await import('./auth')
    await expect(logout()).resolves.toEqual({ status: 'LOGGED_OUT', endSessionUrl: 'https://idp.example/logout?id_token_hint=t', nativeLogoutData: { a: 1 } })
  })

  it('treats an empty logout body from an older backend as logged out', async () => {
    const { default: apiClient } = await import('./client')
    vi.mocked(apiClient.post).mockResolvedValue('')
    const { logout } = await import('./auth')
    await expect(logout()).resolves.toEqual({ status: 'LOGGED_OUT', endSessionUrl: undefined })
  })

  it('drops an end-session URL that is not absolute http(s)', async () => {
    const { default: apiClient } = await import('./client')
    const { logout, safeEndSessionUrl } = await import('./auth')
    for (const bad of ['javascript:alert(1)', '/login', 'data:text/html,x', '', 42, null]) {
      vi.mocked(apiClient.post).mockResolvedValue({ status: 'LOGGED_OUT', endSessionUrl: bad })
      expect((await logout()).endSessionUrl).toBeUndefined()
      expect(safeEndSessionUrl(bad)).toBeUndefined()
    }
    expect(safeEndSessionUrl('https://idp.example/logout')).toBe('https://idp.example/logout')
  })

  // A-15: only https (or http on a loopback host), never credentials or control characters
  it('drops an end-session URL that is plain http off loopback, or carries credentials or control characters', async () => {
    const { safeEndSessionUrl } = await import('./auth')
    for (const bad of [
      'http://idp.example/logout',
      'https://user:pass@idp.example/logout',
      'https://user@idp.example/logout',
      '\thttps://idp.example/logout',
      'https://idp.example/log\nout',
      'https://idp.example\\@evil.example/',
      '//idp.example/logout',
    ]) {
      expect(safeEndSessionUrl(bad), JSON.stringify(bad)).toBeUndefined()
    }
    expect(safeEndSessionUrl('http://localhost:8080/logout')).toBe('http://localhost:8080/logout')
    expect(safeEndSessionUrl('http://127.0.0.1/logout')).toBe('http://127.0.0.1/logout')
    expect(safeEndSessionUrl('http://[::1]:9000/logout')).toBe('http://[::1]:9000/logout')
  })

  // A-18: strict LogoutResponseV1 status validation
  describe('parseLogoutResponse (LogoutResponseV1, A-18)', () => {
    it('accepts the documented empty legacy answers (200/204 with no body, or {}) as logged out', async () => {
      const { parseLogoutResponse } = await import('./auth')
      for (const empty of [undefined, null, '', '   ', {}]) {
        expect(parseLogoutResponse(empty), JSON.stringify(empty)).toEqual({ status: 'LOGGED_OUT' })
      }
    })

    it('accepts a modern answer only when status is exactly LOGGED_OUT', async () => {
      const { parseLogoutResponse } = await import('./auth')
      expect(parseLogoutResponse({ status: 'LOGGED_OUT', endSessionUrl: 'https://idp.example/end', nativeLogoutData: { k: 1 } }))
        .toEqual({ status: 'LOGGED_OUT', endSessionUrl: 'https://idp.example/end', nativeLogoutData: { k: 1 } })
      expect(parseLogoutResponse({ status: 'LOGGED_OUT' })).toEqual({ status: 'LOGGED_OUT', endSessionUrl: undefined })
    })

    it.each([
      ['an unexpected status', { status: 'FAILED' }],
      ['a lower-case status', { status: 'logged_out' }],
      ['a contradictory status with an end-session url', { status: 'STILL_LOGGED_IN', endSessionUrl: 'https://idp.example/end' }],
      ['a non-string status', { status: true }],
      ['a null status', { status: null }],
      ['a missing status on a non-empty object', { endSessionUrl: 'https://idp.example/end' }],
    ])('reports %s as a failed server logout', async (_label, body) => {
      const { parseLogoutResponse } = await import('./auth')
      const result = parseLogoutResponse(body)
      expect(result.serverLogoutFailed).toBe(true)
      expect(result.status).toBeUndefined()
      expect(result.endSessionUrl).toBeUndefined()
      expect(result.serverError).toBeTruthy()
    })

    it.each([
      ['a JSON array', [{ status: 'LOGGED_OUT' }]],
      ['a non-empty string', 'LOGGED_OUT'],
      ['an HTML page', '<html>login</html>'],
      ['a number', 204],
      ['a boolean', true],
    ])('reports a malformed body (%s) as a failed server logout', async (_label, body) => {
      const { parseLogoutResponse } = await import('./auth')
      const result = parseLogoutResponse(body)
      expect(result.serverLogoutFailed).toBe(true)
      expect(result.status).toBeUndefined()
    })

    it('surfaces a contradictory answer from logout() as a failed server logout, and still clears local state', async () => {
      const { default: apiClient } = await import('./client')
      vi.mocked(apiClient.post).mockResolvedValue({ status: 'ERROR', endSessionUrl: 'https://idp.example/end' })
      localStorage.setItem('accessToken', 'test-token')
      const { logout } = await import('./auth')
      const result = await logout()
      expect(result).toMatchObject({ serverLogoutFailed: true })
      expect(result.endSessionUrl).toBeUndefined()
      expect(localStorage.getItem('accessToken')).toBeNull()
    })
  })

  it('treats a 401 from logout as an already-expired session, not a failure', async () => {
    const { default: apiClient } = await import('./client')
    vi.mocked(apiClient.post).mockRejectedValue(httpError(401, 'Session is expired.'))
    localStorage.setItem('accessToken', 'test-token')
    const { logout } = await import('./auth')
    await expect(logout()).resolves.toEqual({ status: 'LOGGED_OUT' })
    expect(localStorage.getItem('accessToken')).toBeNull()
  })

  it('reports a 500 or network failure instead of swallowing it, and still clears local state', async () => {
    const { default: apiClient } = await import('./client')
    const { logout } = await import('./auth')
    vi.mocked(apiClient.post).mockRejectedValue(httpError(500, 'Session store unavailable'))
    localStorage.setItem('qqqAuthMetadata:/qqq/v1', JSON.stringify({ data: {}, timestamp: Date.now() }))
    localStorage.setItem('accessToken', 'test-token')
    const failed = await logout()
    expect(failed.serverLogoutFailed).toBe(true)
    expect(failed.serverError).toBe('Session store unavailable')
    expect(failed.status).toBeUndefined()
    expect(localStorage.getItem('qqqAuthMetadata:/qqq/v1')).toBeNull()
    expect(localStorage.getItem('accessToken')).toBeNull()

    vi.mocked(apiClient.post).mockRejectedValue(new Error('Network Error'))
    await expect(logout()).resolves.toMatchObject({ serverLogoutFailed: true, serverError: 'Network Error' })
  })

  it('posts manageSession as the JSON body v1 reads (QRun-IO/qqq#670)', async () => {
    const { default: apiClient } = await import('./client')
    vi.mocked(apiClient.post).mockResolvedValue({ uuid: 'u', values: { user: { name: 'Alice' } } })
    const { manageSession } = await import('./auth')
    await expect(manageSession('token-1')).resolves.toEqual({ uuid: 'u', values: { user: { name: 'Alice' } } })
    expect(apiClient.post).toHaveBeenCalledWith('/manageSession', { accessToken: 'token-1' })
  })

  it('completes OAuth2 PKCE and resumes sessions through the v1 manageSession', async () => {
    const { default: apiClient } = await import('./client')
    vi.mocked(apiClient.post).mockResolvedValue({ uuid: 'u' })
    const { createOAuth2Session, resumeSession } = await import('./auth')
    await createOAuth2Session({ code: 'c', codeVerifier: 'v', redirectUri: 'https://app/token' })
    expect(apiClient.post).toHaveBeenCalledWith('/manageSession', { code: 'c', codeVerifier: 'v', redirectUri: 'https://app/token' })
    await resumeSession()
    expect(apiClient.post).toHaveBeenLastCalledWith('/manageSession', {})
  })

  it('resumes without reading the session cookie, which is HttpOnly (QRun-IO/qqq#733)', async () => {
    const { default: apiClient } = await import('./client')
    vi.mocked(apiClient.post).mockResolvedValue({ values: { user: { name: 'Alice' } } })
    const cookie = vi.spyOn(Document.prototype, 'cookie', 'get')
    const { resumeSession } = await import('./auth')
    await expect(resumeSession()).resolves.toEqual({ values: { user: { name: 'Alice' } } })
    expect(apiClient.post).toHaveBeenCalledWith('/manageSession', {})
    expect(cookie).not.toHaveBeenCalled()
    cookie.mockRestore()
  })

  describe('TABLE_BASED password sign-in (QRun-IO/qqq#700)', () => {
    it('encodes UTF-8 credentials and keeps colons in the password', async () => {
      const { encodeBasicCredentials } = await import('./auth')
      expect(encodeBasicCredentials('tess', 'pa:ss')).toBe(btoa('tess:pa:ss'))
      // "é" is two UTF-8 bytes (0xC3 0xA9), not one Latin-1 byte
      expect(atob(encodeBasicCredentials('josé', 'x'))).toBe('jos\u00c3\u00a9:x')
    })

    it('refuses a username with a colon', async () => {
      const { encodeBasicCredentials } = await import('./auth')
      expect(() => encodeBasicCredentials('a:b', 'x')).toThrow('A username cannot contain a colon.')
    })

    it('posts to v1 manageSession with an Authorization: Basic header and no credentials in the body', async () => {
      const { default: apiClient } = await import('./client')
      vi.mocked(apiClient.post).mockResolvedValue({ uuid: 's-1', values: { user: { name: 'Tess Table' } } })
      const { createPasswordSession } = await import('./auth')
      await expect(createPasswordSession('tess', 'secret')).resolves.toEqual({ uuid: 's-1', values: { user: { name: 'Tess Table' } } })
      expect(apiClient.post).toHaveBeenCalledWith('/manageSession', {}, { headers: { Authorization: `Basic ${btoa('tess:secret')}` } })
    })
  })
})
