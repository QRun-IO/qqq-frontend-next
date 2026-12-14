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
 * @file OIDC / Auth0 browser helpers — PKCE, provider discovery, authorization and
 * end-session URLs, and the Auth0 public-client code exchange.
 *
 * These calls go to the identity provider, not the QQQ API, so they use `fetch`
 * directly. QQQ session calls live in `@/lib/api/auth`.
 */

import type { QAuthenticationMetaData } from '@/types'
import { parseSecureProviderUrl } from '@/lib/utils/safe-url'
import { clearProviderError } from './callback-errors'

/** sessionStorage keys that carry one authorization attempt across the IdP redirect. */
export const PKCE_STORAGE = {
  verifier: 'pkce_code_verifier',
  state: 'oauth_state',
  returnTo: 'oauth2ReturnTo',
  redirectUri: 'oauth2RedirectUri',
} as const

/** Scopes requested when the backend metadata does not declare any (Material parity). */
export const DEFAULT_SCOPES = 'openid profile email offline_access'

/** Provider endpoints from `/.well-known/openid-configuration`. */
export interface OidcProviderMetadata {
  issuer: string
  authorization_endpoint: string
  token_endpoint?: string
  end_session_endpoint?: string
}

/** Tokens returned by an authorization-code exchange. */
export interface TokenResponse {
  access_token: string
  id_token?: string
  token_type?: string
  expires_in?: number
}

/**
 * Base64url-encodes bytes without padding.
 *
 * @param bytes - Raw bytes.
 * @returns The encoded string.
 */
function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Generates a PKCE code_verifier: 32 random bytes, base64url (43 characters, RFC 7636 §4.1).
 *
 * @returns The verifier.
 */
export function generateCodeVerifier(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)))
}

/**
 * Derives the S256 code_challenge for a verifier (RFC 7636 §4.2).
 *
 * @param verifier - The PKCE code verifier.
 * @returns The base64url SHA-256 digest.
 */
export async function generateCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}

/**
 * Generates a random state nonce for CSRF protection.
 *
 * @returns 16 random bytes, base64url.
 */
export function generateState(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(16)))
}

/**
 * The redirect URI registered with the identity provider. Material used `/token`
 * for OAUTH2 and the origin root for AUTH_0; keep both client registrations valid.
 *
 * @param authMeta - Authentication metadata, when known.
 * @returns The Material-compatible callback URI.
 */
export function redirectUri(authMeta?: QAuthenticationMetaData): string {
  return `${window.location.origin}${authMeta?.type === 'AUTH_0' ? '/' : '/token'}`
}

/**
 * Removes trailing slashes from a provider base URL.
 *
 * @param baseUrl - The URL.
 * @returns The URL without trailing slashes.
 */
function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

/**
 * The provider base URL and client id, which OAUTH2 and AUTH_0 require.
 *
 * @param authMeta - Backend authentication metadata.
 * @returns The base URL and client id.
 * @throws When either is missing.
 */
function requireValues(authMeta: QAuthenticationMetaData): { baseUrl: string; clientId: string } {
  const baseUrl = authMeta.values?.baseUrl
  const clientId = authMeta.values?.clientId
  if (!baseUrl || !clientId) {
    throw new Error(`${authMeta.type} authentication metadata is missing baseUrl and/or clientId.`)
  }
  return { baseUrl, clientId }
}

const discoveryCache = new Map<string, Promise<OidcProviderMetadata>>()

/**
 * Loads (once per issuer) the OIDC provider metadata from its discovery document.
 *
 * @param baseUrl - The issuer URL from the QQQ authentication metadata.
 * @returns The provider endpoints.
 * @throws When discovery fails or omits the authorization endpoint.
 */
export function discoverProvider(baseUrl: string): Promise<OidcProviderMetadata> {
  const key = trimBase(baseUrl)
  let pending = discoveryCache.get(key)
  if (!pending) {
    pending = fetch(`${key}/.well-known/openid-configuration`, { headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Identity provider discovery failed (${response.status}).`)
        const metadata = await response.json() as OidcProviderMetadata
        if (!metadata.authorization_endpoint) throw new Error('Identity provider discovery has no authorization_endpoint.')
        return metadata
      })
    pending.catch(() => discoveryCache.delete(key))
    discoveryCache.set(key, pending)
  }
  return pending
}

/**
 * Builds the authorization-code + PKCE URL for OAUTH2 (discovered endpoint) or
 * AUTH_0 (`{baseUrl}/authorize`, with the API audience). Always forces re-authentication
 * (`prompt=login`, `max_age=0`).
 *
 * @param authMeta - Backend authentication metadata.
 * @param challenge - The S256 code challenge.
 * @param state - The CSRF state nonce.
 * @returns The authorization URL.
 */
export async function buildAuthorizationUrl(authMeta: QAuthenticationMetaData, challenge: string, state: string): Promise<string> {
  const { baseUrl, clientId } = requireValues(authMeta)
  const endpoint = authMeta.type === 'AUTH_0'
    ? `${trimBase(baseUrl)}/authorize`
    : (await discoverProvider(baseUrl)).authorization_endpoint
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri(authMeta),
    scope: authMeta.values?.scopes || DEFAULT_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    // The identity provider must be invisible: every sign-in asks for credentials. A session left
    // behind in the browser (another person, or a logout that only ended the app session) must
    // never sign the next user in silently. `prompt=login` alone was seen reusing retained SSO on
    // real Authentik, so `max_age=0` (re-authenticate, any session is too old) is sent as well.
    prompt: 'login',
    max_age: '0',
  })
  if (authMeta.values?.audience) params.set('audience', authMeta.values.audience)
  return `${endpoint}?${params.toString()}`
}

/**
 * sessionStorage key holding the terminal user code an authorization attempt approves.
 * Present only while a terminal login (`/terminal-login`) is at the identity provider: the
 * callback then completes the terminal's sign-in instead of signing this browser in.
 */
export const TERMINAL_LOGIN_STORAGE_KEY = 'qqq_terminal_login_code'

/** Options for {@link startAuthorizationRedirect}. */
export interface AuthorizationRedirectOptions {
  /**
   * The terminal user code this attempt approves. Every attempt sets or clears it, so an
   * abandoned terminal approval never turns a later browser sign-in into a terminal one.
   */
  terminalLoginCode?: string
}

/**
 * Stores a new PKCE attempt and sends the browser to the identity provider. The provider
 * redirects back to the registered redirect URI (`/token`, or `/` for AUTH_0) with the
 * same client id whether the attempt signs this browser in or approves a terminal login.
 *
 * @param authMeta - Backend authentication metadata (OAUTH2 or AUTH_0).
 * @param returnTo - Validated in-app path to return to after sign-in.
 * @param options - Optional terminal login the attempt approves.
 */
export async function startAuthorizationRedirect(authMeta: QAuthenticationMetaData, returnTo: string, options: AuthorizationRedirectOptions = {}): Promise<void> {
  const verifier = generateCodeVerifier()
  const state = generateState()
  const url = await buildAuthorizationUrl(authMeta, await generateCodeChallenge(verifier), state)
  clearProviderError()
  sessionStorage.setItem(PKCE_STORAGE.verifier, verifier)
  sessionStorage.setItem(PKCE_STORAGE.state, state)
  sessionStorage.setItem(PKCE_STORAGE.returnTo, returnTo)
  sessionStorage.setItem(PKCE_STORAGE.redirectUri, redirectUri(authMeta))
  if (options.terminalLoginCode) sessionStorage.setItem(TERMINAL_LOGIN_STORAGE_KEY, options.terminalLoginCode)
  else sessionStorage.removeItem(TERMINAL_LOGIN_STORAGE_KEY)
  window.location.assign(url)
}

/**
 * Exchanges an Auth0 authorization code for tokens as a public (PKCE) client.
 *
 * @param authMeta - AUTH_0 authentication metadata.
 * @param code - The authorization code.
 * @param codeVerifier - The PKCE verifier for this attempt.
 * @returns The token response.
 */
export async function exchangeAuth0Code(authMeta: QAuthenticationMetaData, code: string, codeVerifier: string): Promise<TokenResponse> {
  const { baseUrl, clientId } = requireValues(authMeta)
  const response = await fetch(`${trimBase(baseUrl)}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: codeVerifier,
      redirect_uri: sessionStorage.getItem(PKCE_STORAGE.redirectUri) ?? redirectUri(authMeta),
    }).toString(),
  })
  const body = await response.json().catch(() => ({})) as Partial<TokenResponse> & { error?: string; error_description?: string }
  if (!response.ok || !body.access_token) {
    throw new Error(body.error_description || body.error || `Token exchange failed (${response.status}).`)
  }
  return body as TokenResponse
}

/**
 * Reads display identity claims from an (already provider-verified) ID token.
 * Used only for display; the backend validates the access token itself.
 *
 * @param idToken - A compact JWT.
 * @returns name and email when present.
 */
export function identityFromIdToken(idToken: string | undefined): { name?: string; email?: string } | null {
  if (!idToken) return null
  try {
    const payload = JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>
    const name = typeof payload.name === 'string' ? payload.name : undefined
    const email = typeof payload.email === 'string' ? payload.email : undefined
    return name || email ? { name, email } : null
  } catch {
    return null
  }
}

/**
 * The identity provider sign-out URL, when the provider has one.
 *
 * @param authMeta - Backend authentication metadata.
 * @param postLogoutRedirect - Where the provider should send the browser afterwards.
 * @returns The URL, or null when the provider publishes no end-session endpoint.
 */
export async function buildEndSessionUrl(authMeta: QAuthenticationMetaData, postLogoutRedirect: string): Promise<string | null> {
  const { baseUrl, clientId } = requireValues(authMeta)
  if (authMeta.type === 'AUTH_0') {
    return `${trimBase(baseUrl)}/v2/logout?${new URLSearchParams({ client_id: clientId, returnTo: postLogoutRedirect })}`
  }
  const endpoint = (await discoverProvider(baseUrl)).end_session_endpoint
  if (!endpoint) return null
  return `${endpoint}?${new URLSearchParams({ client_id: clientId, post_logout_redirect_uri: postLogoutRedirect })}`
}

/**
 * Keeps a provider sign-out URL only when it is safe to leave the app for: `https:` (or
 * `http:` on `localhost`, `127.0.0.1` or `[::1]`), no `user:pass@` credentials, no control
 * characters or backslashes, and on one of the expected identity provider origins. With no
 * expected origin the URL is refused (fail closed).
 *
 * @param candidate - The end-session URL (from the backend or built from discovery).
 * @param allowedOrigins - The identity provider origins the URL may point at.
 * @returns The canonical URL, or null.
 */
export function safeProviderLogoutUrl(candidate: unknown, allowedOrigins: readonly string[]): string | null {
  const url = parseSecureProviderUrl(candidate)
  if (!url || !allowedOrigins.includes(url.origin)) return null
  return url.href
}

/**
 * The origin of a URL, or null when it does not parse.
 *
 * @param value - The URL.
 * @returns Its origin, or null.
 */
function originOf(value: string | undefined): string | null {
  if (!value) return null
  try {
    const origin = new URL(value).origin
    return origin === 'null' ? null : origin
  } catch {
    return null
  }
}

/**
 * Validates the final identity provider sign-out URL immediately before the browser is sent
 * there, whether the backend returned it (`endSessionUrl`) or it was built from the OIDC
 * discovery document / Auth0 base URL. The URL must pass {@link safeProviderLogoutUrl} with
 * the configured provider origin (`baseUrl`) or, for OAUTH2, the origin of the discovered
 * `end_session_endpoint` as the expected origins. Discovery runs only when the URL is not
 * on the configured origin, and a discovery failure only narrows the allowed origins.
 *
 * @param authMeta - Backend authentication metadata (the provider's configuration).
 * @param candidate - The end-session URL to validate.
 * @returns The canonical URL to navigate to, or null when it must not be followed.
 */
export async function validateProviderLogoutUrl(authMeta: QAuthenticationMetaData, candidate: string): Promise<string | null> {
  const baseUrl = authMeta.values?.baseUrl
  const configured = originOf(baseUrl)
  const origins = configured ? [configured] : []
  const direct = safeProviderLogoutUrl(candidate, origins)
  if (direct || !baseUrl || authMeta.type === 'AUTH_0') return direct
  try {
    const discovered = originOf((await discoverProvider(baseUrl)).end_session_endpoint)
    if (discovered) origins.push(discovered)
  } catch {
    // discovery unavailable: only the configured origin is trusted
  }
  return safeProviderLogoutUrl(candidate, origins)
}

/**
 * Sends the browser to an identity provider page (its end-session endpoint). A separate
 * function so the destination can be observed in tests.
 *
 * @param url - The absolute provider URL.
 */
export function navigateToProvider(url: string): void {
  window.location.assign(url)
}
