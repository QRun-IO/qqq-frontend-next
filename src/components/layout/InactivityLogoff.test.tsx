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

import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { QAuthenticationMetaData } from '@/types'
import type { AuthContextType } from '@/lib/auth/auth-provider'

const authState = vi.hoisted(() => ({ value: null as unknown as AuthContextType }))
const api = vi.hoisted(() => ({ lastRequestAt: 0, resumeSession: vi.fn(async () => ({})) }))

vi.mock('@/lib/auth/use-auth', () => ({ useAuth: () => authState.value }))
vi.mock('@/lib/api/auth', () => ({ resumeSession: api.resumeSession }))
vi.mock('@/lib/api/client', () => ({ default: { lastRequestAt: () => api.lastRequestAt } }))

import { InactivityLogoff } from './InactivityLogoff'
import { INACTIVITY_SIGN_OUT_FLAG, resetUserActivityForTests, userActivityHeader, userInactivityTimeout } from '@/lib/auth/user-activity'

const T0 = 1_800_000_000_000

/**
 * Sets the auth context the component sees.
 *
 * @param timeout - The server's user inactivity timeout in seconds, or undefined for none.
 * @param isAuthenticated - Whether a user is signed in.
 * @returns The logout mock.
 */
function withAuth(timeout: number | undefined, isAuthenticated = true) {
  const logout = vi.fn(async () => {})
  const metadata: QAuthenticationMetaData = { name: 'oauth2', type: 'OAUTH2', values: { clientId: 'c', userInactivityTimeoutSeconds: timeout } }
  authState.value = { isAuthenticated, isLoading: false, user: null, authMetadata: metadata, authError: null, isSignedOut: false, logout } as unknown as AuthContextType
  return logout
}

/**
 * Lets the given time pass, one tick of the component's clock at a time.
 *
 * @param seconds - Seconds to advance.
 */
function pass(seconds: number) {
  act(() => {
    vi.advanceTimersByTime(seconds * 1000)
  })
}

describe('InactivityLogoff', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    window.localStorage.clear()
    window.sessionStorage.clear()
    resetUserActivityForTests()
    api.lastRequestAt = T0
    api.resumeSession.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
    resetUserActivityForTests()
  })

  it('does nothing when the server has no user inactivity timeout or nobody is signed in', () => {
    const logout = withAuth(undefined)
    const { unmount } = render(<InactivityLogoff />)
    pass(3600)
    expect(logout).not.toHaveBeenCalled()
    expect(userInactivityTimeout()).toBeNull()
    expect(userActivityHeader()).toEqual({})
    unmount()

    const signedOutLogout = withAuth(900, false)
    render(<InactivityLogoff />)
    pass(3600)
    expect(signedOutLogout).not.toHaveBeenCalled()
    expect(screen.queryByText(/signed out in/)).toBeNull()
  })

  it('warns a minute before and signs the user out when the timeout runs out', () => {
    const logout = withAuth(900)
    render(<InactivityLogoff />)
    expect(userInactivityTimeout()).toBe(900)

    pass(839)
    expect(screen.queryByText(/signed out in/)).toBeNull()
    pass(2)
    expect(screen.getByText(/You will be signed out in 59 seconds because of inactivity/)).toBeInTheDocument()
    expect(logout).not.toHaveBeenCalled()

    pass(59)
    expect(logout).toHaveBeenCalledTimes(1)
    expect(window.sessionStorage.getItem(INACTIVITY_SIGN_OUT_FLAG)).toBe('1')
    expect(screen.queryByText(/signed out in/)).toBeNull()

    // once is enough, however long the sign-out takes
    pass(120)
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('polling does not count: only a user action starts the time again', () => {
    const logout = withAuth(900)
    render(<InactivityLogoff />)
    pass(850)
    expect(screen.getByText(/signed out in/)).toBeInTheDocument()

    // the page keeps talking to the server; that is not the user
    api.lastRequestAt = Date.now()
    window.dispatchEvent(new Event('focus'))
    pass(10)
    expect(screen.getByText(/signed out in/)).toBeInTheDocument()

    fireEvent.keyDown(document.body, { key: 'a' })
    pass(1)
    expect(screen.queryByText(/signed out in/)).toBeNull()
    pass(830)
    expect(logout).not.toHaveBeenCalled()
    pass(70)
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('"Stay signed in" is a user action', () => {
    const logout = withAuth(900)
    render(<InactivityLogoff />)
    pass(870)
    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }))
    expect(screen.queryByText(/signed out in/)).toBeNull()
    pass(800)
    expect(logout).not.toHaveBeenCalled()
  })

  it('tells the server about an active user whose page sends no requests', () => {
    withAuth(900)
    render(<InactivityLogoff />)

    // quiet page, idle user: nothing is sent on the user's behalf
    pass(300)
    expect(api.resumeSession).not.toHaveBeenCalled()

    // the user is here, and the page has sent nothing for four minutes
    fireEvent.pointerDown(document.body)
    pass(1)
    expect(api.resumeSession).toHaveBeenCalledTimes(1)

    // the request went out: no more until the page is quiet for that long again
    api.lastRequestAt = Date.now()
    api.resumeSession.mockClear()
    fireEvent.pointerDown(document.body)
    pass(60)
    expect(api.resumeSession).not.toHaveBeenCalled()
  })
})
