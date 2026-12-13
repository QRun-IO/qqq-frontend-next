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

/**
 * @file AuthProvider — manages authentication state for AUTH_0, OAUTH2, TABLE_BASED, FULLY_ANONYMOUS, and MOCK auth types.
 */
'use client'

// Session lifecycle by auth type:
//   MOCK / FULLY_ANONYMOUS — `POST /qqq/v1/manageSession` creates the session; its
//     `values.user` is the displayed identity. A denied session (401) is an error,
//     never a silent anonymous fallback.
//   OAUTH2 — the login page redirects to the identity provider (PKCE); the /token
//     callback posts code + verifier to the backend, which exchanges them using its
//     client secret. Reloads resume the session with an empty `manageSession`, which
//     the backend answers from the `sessionUUID` cookie.
//   AUTH_0 — same redirect; the callback exchanges the code with Auth0 as a public
//     client and posts the access token to the backend.
//   TABLE_BASED — the login page asks for a username and password, sent once as
//     `Authorization: Basic` to `POST /qqq/v1/manageSession`; the backend checks them
//     against its user table and stores a session row (QRun-IO/qqq#700). Reloads
//     resume the session like OAUTH2.
// The session cookies are HttpOnly and never read or written here (QRun-IO/qqq#733):
// the backend sets them at sign-in, resumes from them, and expires them at logout.
// Explicit logout ends the backend session, clears per-user client data, and keeps
// the tab signed out until the user signs in again. It has two tiers (GC-4.3.0 unified
// auth contract): Sign out ends the QQQ session only; Switch account (OAUTH2 / AUTH_0)
// also ends the identity provider session through its end-session URL. A server logout
// failure other than 401 is never hidden: the browser is still signed out, and the login
// page says the server session may still be active. A 401 from any other call means
// the session expired: the user is sent to /login?returnTo=<page>, which signs in
// again automatically where the auth type allows it.

import React, { createContext, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

import { resetUiApiExtensions } from '@/lib/api/ui-api-extensions'
import type { QAuthenticationMetaData } from '@/types'
import {
  clearAuthMetadataCache,
  createOAuth2Session,
  createPasswordSession,
  getAuthenticationMetaData,
  logout as apiLogout,
  type LogoutResponse,
  manageSession,
  resumeSession,
  type SessionResponse,
} from '@/lib/api/auth'
import { checkUiApiCompatibility } from '@/lib/api/ui-api-version'
import apiClient from '@/lib/api/client'
import { analytics } from '@/lib/analytics/analytics'
import { queryClient } from '@/lib/query-client'
import { getErrorMessage, getErrorStatusCode } from '@/lib/utils/error-utils'
import {
  claimClientData,
  clearUserClientData,
  getLogoutWarning,
  getStoredUser,
  hasSessionHint,
  isSignedOut as readSignedOut,
  resetReauthAttempts,
  setLogoutWarning,
  setSessionHint,
  setSignedOut,
  storeSessionValues,
  storeUser,
  userFromSessionValues,
} from './auth-storage'
import {
  buildEndSessionUrl,
  exchangeAuth0Code,
  identityFromIdToken,
  navigateToProvider,
  PKCE_STORAGE,
  redirectUri,
  startAuthorizationRedirect,
  validateProviderLogoutUrl,
} from './oidc'
import { currentReturnTo } from './return-to'

/**
 * Represents the currently authenticated user's basic identity.
 */
export interface AuthUser {
  /** Display name of the user. */
  name?: string
  /** Email address (or identity reference) of the user. */
  email?: string
  /** Unique identifier for the user. */
  id?: string
}

/**
 * Shape of the value provided by {@link AuthContext}.
 *
 * Consumers should access this via the {@link useAuth} hook rather than
 * reading the context directly.
 */
export interface AuthContextType {
  /** Whether the current user has an active, validated session. */
  isAuthenticated: boolean
  /** True while checking authentication, signing in or signing out. */
  isLoading: boolean
  /** The authenticated user, or `null` while unauthenticated. */
  user: AuthUser | null
  /** Raw authentication metadata returned by the backend. */
  authMetadata: QAuthenticationMetaData | null
  /** Why the last sign-in failed (shown by the login page), or null. */
  authError: string | null
  /** True after an explicit logout, until the user signs in again. */
  isSignedOut: boolean
  /**
   * Signs in: creates the session for anonymous types, or redirects to the
   * identity provider for OAUTH2 / AUTH_0.
   *
   * @param returnTo - Validated in-app path to return to afterwards.
   */
  signIn: (returnTo: string) => Promise<void>
  /**
   * Signs in with a username and password (TABLE_BASED). Failures are reported
   * through `authError`; the password is never stored.
   *
   * @param username - The username.
   * @param password - The password.
   */
  signInWithPassword: (username: string, password: string) => Promise<void>
  /**
   * Sign out (app sign-out): ends the QQQ server session (`POST /logout`), clears local
   * auth state and caches, and goes to the login page. The identity provider session is
   * left alone; the next sign-in still asks for credentials (`prompt=login`, `max_age=0`).
   * A server logout failure other than 401 is reported through {@link logoutWarning}.
   */
  logout: () => Promise<void>
  /**
   * Switch account / sign out of the organization (provider sign-out, OAUTH2 and AUTH_0):
   * everything {@link logout} does, then sends the browser to the identity provider's
   * end-session URL (from `POST /logout`, else OIDC discovery `end_session_endpoint` or
   * Auth0 `/v2/logout`) so another person can sign in on a shared device. Falls back to
   * {@link logout} for other authentication types.
   */
  switchAccount: () => Promise<void>
  /** Whether {@link switchAccount} ends an identity provider session (OAUTH2 or AUTH_0). */
  canSwitchAccount: boolean
  /**
   * Why the last sign-out may not have ended the server session (the server answered
   * `POST /logout` with an error other than 401), or null. Cleared on the next sign-in.
   */
  logoutWarning: string | null
  /**
   * Handles the OAuth2/PKCE redirect callback.
   *
   * @param code         - The authorization code returned by the identity provider.
   * @param state        - The state nonce returned by the identity provider (validated against sessionStorage).
   * @param codeVerifier - The PKCE code_verifier stored before the redirect.
   */
  handleOAuthCallback: (code: string, state: string, codeVerifier?: string) => Promise<void>
}

/**
 * React context that holds the current authentication state.
 *
 * Prefer using the {@link useAuth} hook to consume this context.
 */
export const AuthContext = createContext<AuthContextType | undefined>(undefined)

/**
 * Props for the {@link AuthProvider} component.
 */
export interface AuthProviderProps {
  /** Child elements that will receive access to the auth context. */
  children: ReactNode
  /**
   * Optional callback invoked when the initial auth setup fails.
   *
   * @param error - The error that caused the auth setup to fail.
   */
  onAuthError?: (error: Error) => void
}

const ANONYMOUS_TYPES = new Set(['MOCK', 'FULLY_ANONYMOUS'])
/** Types whose session the backend resumes from its `sessionUUID` cookie after a reload. */
const RESUMABLE_TYPES = new Set(['OAUTH2', 'AUTH_0', 'TABLE_BASED'])
/** Types that redirect to an identity provider to sign in and out. */
const PROVIDER_TYPES = new Set(['OAUTH2', 'AUTH_0'])

/**
 * The two sign-out tiers: `app` ends the QQQ session only; `provider` also ends the
 * identity provider session (switch account / sign out of the organization).
 */
type LogoutTier = 'app' | 'provider'

/**
 * The warning shown when the server could not end the session.
 *
 * @param detail - The server's explanation, when it gave one.
 * @returns The message for the login page.
 */
export function logoutFailureMessage(detail?: string): string {
  return `You were signed out of this browser, but the server could not confirm the sign-out${detail ? ` (${detail})` : ''}. Your server session may stay active until it expires; close the browser if this is a shared device.`
}

/**
 * A readable message for a failed sign-in.
 *
 * @param error - The error thrown by a session call.
 * @returns The message shown on the login page.
 */
function signInErrorMessage(error: unknown): string {
  const status = getErrorStatusCode(error)
  const detail = getErrorMessage(error, '')
  if (status === 401 || status === 403) return `Sign-in was denied${detail ? `: ${detail}` : '.'}`
  return `Sign-in failed${detail ? `: ${detail}` : '.'}`
}

/**
 * The identity to display for a session.
 *
 * @param response - The manageSession response.
 * @param fallback - Display identity when the session carries no display fields.
 * @returns The user.
 */
function sessionUser(response: SessionResponse, fallback: AuthUser | null): AuthUser {
  const session = userFromSessionValues(response.values)
  if (!session) return fallback ?? {}
  if (session.name || session.email) return session
  // An ID-only backend identity must retain its authoritative ID without dropping
  // the provider's display profile. Never reuse a profile for a different user ID.
  if (session.id && fallback?.id && session.id !== fallback.id) return session
  return { ...session, name: fallback?.name, email: fallback?.email }
}

/**
 * Top-level authentication provider.
 *
 * On mount it fetches backend authentication metadata and establishes or resumes
 * the session for the configured auth type. It also wires up the global 401
 * interceptor so that expired sessions redirect to the login page.
 *
 * @param props - Component props.
 * @param props.children - Application subtree that needs auth context.
 * @param props.onAuthError - Optional error handler called when auth initialization fails.
 * @returns The rendered auth context provider wrapping the component tree.
 */
export function AuthProvider({ children, onAuthError }: AuthProviderProps) {
  const router = useRouter()
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authMetadata, setAuthMetadata] = useState<QAuthenticationMetaData | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [signedOut, setSignedOutState] = useState(false)
  const [logoutWarning, setLogoutWarningState] = useState<string | null>(null)
  const redirectingToLogin = useRef(false)

  /**
   * Resolves the authentication metadata (cached for a few minutes).
   *
   * @returns The metadata.
   */
  const loadMetadata = useCallback(async () => {
    const metadata = await getAuthenticationMetaData()
    setAuthMetadata(metadata)
    return metadata
  }, [])

  /**
   * Creates (anonymous types) or resumes (OAUTH2 / AUTH_0 / TABLE_BASED) a session.
   *
   * @param metadata - Authentication metadata.
   * @returns The user when a session exists, or null when the user must sign in.
   */
  const establishSession = useCallback(async (metadata: QAuthenticationMetaData): Promise<AuthUser | null> => {
    if (ANONYMOUS_TYPES.has(metadata.type)) {
      const response = await manageSession('anonymous')
      const anonymous = sessionUser(response, { name: 'Anonymous', email: 'anonymous@localhost' })
      claimClientData(anonymous)
      storeSessionValues(response.values)
      return anonymous
    }
    if (RESUMABLE_TYPES.has(metadata.type)) {
      // only a browser that signed in asks: the HttpOnly cookie itself cannot be seen here
      if (!hasSessionHint()) return null
      try {
        const response = await resumeSession()
        const resumed = sessionUser(response, getStoredUser())
        claimClientData(resumed)
        storeUser(resumed)
        storeSessionValues(response.values)
        return resumed
      } catch (error) {
        if (getErrorStatusCode(error) === 401) {
          setSessionHint(false)
          return null
        }
        throw error
      }
    }
    throw new Error(`Unsupported authentication type: ${String(metadata.type)}`)
  }, [])

  /**
   * Applies the outcome of a session attempt to the provider state.
   *
   * @param result - The user (signed in) or null (not signed in).
   */
  const applySession = useCallback((result: AuthUser | null) => {
    setUser(result)
    setIsAuthenticated(result !== null)
    if (result) {
      redirectingToLogin.current = false
      setAuthError(null)
    }
  }, [])

  // Global 401 callback: the session expired — drop it and go to login with returnTo.
  useEffect(() => {
    apiClient.setUnauthorizedCallback(() => {
      setIsAuthenticated(false)
      setUser(null)
      setSessionHint(false)
      clearAuthMetadataCache()
      resetUiApiExtensions()
      // Drop cached data once protected pages have unmounted, so nothing refetches with the dead session.
      setTimeout(() => queryClient.clear(), 0)
      if (redirectingToLogin.current || /^\/login(\/|$)/.test(window.location.pathname)) return
      redirectingToLogin.current = true
      router.push(`/login?returnTo=${encodeURIComponent(currentReturnTo())}`)
    })
  }, [router])

  useEffect(() => {
    let cancelled = false

    /**
     * Fetches auth metadata and initialises the session on mount.
     *
     * @returns A promise that resolves when auth initialisation is complete.
     */
    async function initAuth() {
      try {
        // a server outside the UI API range this build supports stops here with a clear message
        const compatibility = await checkUiApiCompatibility()
        if (cancelled) return
        if (!compatibility.compatible) {
          setAuthError(compatibility.message ?? 'This app does not support the UI API version of the server.')
          applySession(null)
          return
        }
        const metadata = await loadMetadata()
        if (cancelled) return
        // The provider callback (/token, /callback) establishes the session itself.
        if (/^\/(token|callback)(\/|$)/.test(window.location.pathname)) return
        if (readSignedOut()) {
          setLogoutWarningState(getLogoutWarning())
          setSignedOutState(true)
          applySession(null)
          return
        }
        const result = await establishSession(metadata)
        if (!cancelled) applySession(result)
      } catch (error) {
        if (cancelled) return
        if (onAuthError && error instanceof Error) onAuthError(error)
        console.warn('[Auth] Setup failed:', error instanceof Error ? error.message : error)
        setAuthError(signInErrorMessage(error))
        applySession(null)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void initAuth()

    return () => {
      cancelled = true
    }
  // intentional: runs once per mount; later sign-ins go through signIn()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAuthError])

  const signIn = useCallback(async (returnTo: string) => {
    setAuthError(null)
    setSignedOut(false)
    setSignedOutState(false)
    setLogoutWarning(null)
    setLogoutWarningState(null)
    setIsLoading(true)
    try {
      const metadata = await loadMetadata()
      if (RESUMABLE_TYPES.has(metadata.type)) {
        const resumed = await establishSession(metadata)
        if (resumed || metadata.type === 'TABLE_BASED') {
          // TABLE_BASED without a session: the login page asks for credentials
          applySession(resumed)
          setIsLoading(false)
          return
        }
        await startAuthorizationRedirect(metadata, returnTo)
        return // the browser is leaving for the identity provider
      }
      applySession(await establishSession(metadata))
      setIsLoading(false)
    } catch (error) {
      console.warn('[Auth] Sign-in failed:', error instanceof Error ? error.message : error)
      setAuthError(signInErrorMessage(error))
      applySession(null)
      setIsLoading(false)
    }
  }, [applySession, establishSession, loadMetadata])

  const signInWithPassword = useCallback(async (username: string, password: string) => {
    setAuthError(null)
    try {
      // The backend points both session cookies at the new session, so an earlier
      // cookie cannot shadow it (QRun-IO/qqq#733).
      const response = await createPasswordSession(username, password)
      const signedIn = sessionUser(response, { name: username, email: username })
      const previous = getStoredUser()
      if (previous && previous.email !== signedIn.email) {
        // a different user on this browser: drop the previous user's cached pages and recents
        clearUserClientData()
        resetUiApiExtensions()
        queryClient.clear()
      }
      storeUser(signedIn)
      storeSessionValues(response.values)
      setSessionHint(true)
      setSignedOut(false)
      setSignedOutState(false)
      setLogoutWarning(null)
      setLogoutWarningState(null)
      resetReauthAttempts()
      applySession(signedIn)
    } catch (error) {
      console.warn('[Auth] Password sign-in failed:', error instanceof Error ? error.message : error)
      setAuthError(signInErrorMessage(error))
      applySession(null)
    }
  }, [applySession])

  const endSession = useCallback(async (tier: LogoutTier) => {
    // Do not offer another sign-in until the old response has expired its cookies (#984).
    let leavingForProvider = false
    setIsLoading(true)
    try {
      const metadata = authMetadata
      const loginPath = `/login?returnTo=${encodeURIComponent(currentReturnTo())}`
      const providerLogout = tier === 'provider' && Boolean(metadata && PROVIDER_TYPES.has(metadata.type))
      // Signed out first: protected pages unmount (no refetch with an ending session) and the
      // login page shows the signed-out state instead of signing in again. Provider logouts
      // leave the page for the identity provider instead, so no in-app navigation is started.
      redirectingToLogin.current = true
      setSignedOut(true)
      setSessionHint(false)
      if (!providerLogout) {
        setSignedOutState(true)
        setIsAuthenticated(false)
        setUser(null)
      }
      // End the session's request generation first: requests still in flight are aborted and
      // any late response is discarded, so none can refresh the sessionId cookie the logout
      // expires or change auth state after it.
      apiClient.endSession()
      // the backend also expires both session cookies (QRun-IO/qqq#674); a 401 means the session
      // had already ended. Any other failure still signs this browser out, and is shown to the
      // user: the server session may still be active until it expires.
      const result = await apiLogout().catch((error: unknown): LogoutResponse => ({
        serverLogoutFailed: true,
        serverError: error instanceof Error ? error.message : undefined,
      }))
      const warning = result.serverLogoutFailed ? logoutFailureMessage(result.serverError) : null
      if (warning) console.warn('[Auth] Backend logout failed:', result.serverError)
      resetReauthAttempts()
      clearUserClientData()
      // Forget the analytics identity with the session (Material resets its providers on logout)
      analytics.reset()
      clearAuthMetadataCache()
      resetUiApiExtensions()
      queryClient.clear()
      // kept in this tab's sessionStorage, so it is still shown after the provider sign-out page
      setLogoutWarning(warning)
      setLogoutWarningState(warning)

      if (providerLogout && metadata) {
        try {
          // the backend's end-session URL for this session first, else the provider's own
          const candidate = result.endSessionUrl ?? await buildEndSessionUrl(metadata, `${window.location.origin}/login`)
          // validated right before leaving, whichever source it came from (A-15)
          const target = candidate ? await validateProviderLogoutUrl(metadata, candidate) : null
          if (target) {
            navigateToProvider(target)
            leavingForProvider = true
            return
          }
          if (candidate) console.warn('[Auth] Identity provider sign-out URL refused: not an https URL on the provider origin.')
        } catch (error) {
          console.warn('[Auth] Identity provider sign-out unavailable:', error instanceof Error ? error.message : error)
        }
      }
      setSignedOutState(true)
      setIsAuthenticated(false)
      setUser(null)
      router.push(loginPath)
    } finally {
      if (!leavingForProvider) setIsLoading(false)
    }
  }, [authMetadata, router])

  const handleLogout = useCallback(() => endSession('app'), [endSession])
  const switchAccount = useCallback(() => endSession('provider'), [endSession])

  const handleOAuthCallback = useCallback(async (code: string, state: string, codeVerifier?: string) => {
    const storedState = sessionStorage.getItem(PKCE_STORAGE.state)
    sessionStorage.removeItem(PKCE_STORAGE.state)
    if (!storedState || storedState !== state) {
      throw new Error('The sign-in response did not match this browser session (state mismatch).')
    }
    if (!codeVerifier) {
      throw new Error('The sign-in attempt is missing its PKCE verifier.')
    }
    const metadata = await loadMetadata()
    const uri = sessionStorage.getItem(PKCE_STORAGE.redirectUri) ?? redirectUri(metadata)
    let response: SessionResponse
    let fallback: AuthUser | null = null
    if (metadata.type === 'AUTH_0') {
      const tokens = await exchangeAuth0Code(metadata, code, codeVerifier)
      fallback = identityFromIdToken(tokens.id_token)
      response = await manageSession(tokens.access_token)
    } else if (metadata.type === 'OAUTH2') {
      response = await createOAuth2Session({ code, codeVerifier, redirectUri: uri })
    } else {
      throw new Error(`Sign-in callbacks are not used by ${metadata.type} authentication.`)
    }
    sessionStorage.removeItem(PKCE_STORAGE.redirectUri)
    const signedIn = sessionUser(response, fallback)
    claimClientData(signedIn)
    storeUser(signedIn)
    storeSessionValues(response.values)
    setSessionHint(true)
    setSignedOut(false)
    setSignedOutState(false)
    setLogoutWarning(null)
    setLogoutWarningState(null)
    resetReauthAttempts()
    applySession(signedIn)
    setIsLoading(false)
  }, [applySession, loadMetadata])

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        isLoading,
        user,
        authMetadata,
        authError,
        isSignedOut: signedOut,
        signIn,
        signInWithPassword,
        logout: handleLogout,
        switchAccount,
        canSwitchAccount: Boolean(authMetadata && PROVIDER_TYPES.has(authMetadata.type)),
        logoutWarning,
        handleOAuthCallback,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
