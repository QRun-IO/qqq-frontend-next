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

// Tests for the terminal login API calls (the /qqq/v1/terminalLogin contract shared with qqq and qqq-cli)

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./client', () => ({
  default: { get: vi.fn(), post: vi.fn() },
}))

import apiClient from './client'
import { approveTerminalLogin, completeTerminalLogin, denyTerminalLogin, lookupTerminalLogin } from './terminal-login'

describe('terminal login API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('looks a code up with GET /terminalLogin/lookup?userCode=', async () => {
    const pending = { status: 'PENDING', userCode: 'K7M2-9P4Q', clientName: 'qqq-cli', clientHost: 'laptop', clientChannel: 'cli', expiresIn: 540 }
    vi.mocked(apiClient.get).mockResolvedValue(pending)
    await expect(lookupTerminalLogin('K7M2-9P4Q')).resolves.toEqual(pending)
    expect(apiClient.get).toHaveBeenCalledWith('/terminalLogin/lookup', { params: { userCode: 'K7M2-9P4Q' } })
  })

  it('completes an OAUTH2 login with the code, verifier and redirect URI', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 'APPROVED', user: { id: 'u1' } })
    const body = { userCode: 'K7M2-9P4Q', code: 'abc', codeVerifier: 'ver', redirectUri: 'https://app.example/token' }
    await expect(completeTerminalLogin(body)).resolves.toEqual({ status: 'APPROVED', user: { id: 'u1' } })
    expect(apiClient.post).toHaveBeenCalledWith('/terminalLogin/complete', body)
  })

  it('completes an AUTH_0 login with the access token', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 'APPROVED', user: {} })
    await completeTerminalLogin({ userCode: 'K7M2-9P4Q', accessToken: 'jwt' })
    expect(apiClient.post).toHaveBeenCalledWith('/terminalLogin/complete', { userCode: 'K7M2-9P4Q', accessToken: 'jwt' })
  })

  it('approves with the browser session and the X-QQQ-Terminal-Approve header', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 'APPROVED', user: {} })
    await approveTerminalLogin('K7M2-9P4Q')
    expect(apiClient.post).toHaveBeenCalledWith('/terminalLogin/approve', { userCode: 'K7M2-9P4Q' }, { headers: { 'X-QQQ-Terminal-Approve': '1' } })
  })

  it('denies with POST /terminalLogin/deny', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 'DENIED' })
    await expect(denyTerminalLogin('K7M2-9P4Q')).resolves.toEqual({ status: 'DENIED' })
    expect(apiClient.post).toHaveBeenCalledWith('/terminalLogin/deny', { userCode: 'K7M2-9P4Q' })
  })
})
