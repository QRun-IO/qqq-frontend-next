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
 * @file Terminal login (CLI / TUI) browser helpers — user code formatting, the pending
 * code carried across the identity-provider redirect, and the callback handoff that
 * completes the terminal's sign-in without touching this browser's session.
 *
 * The OAUTH2 / AUTH_0 approval reuses the instance's existing identity-provider client
 * and redirect URI (`/token`, or `/` for AUTH_0), so terminals work on every deployment
 * with no extra client or redirect URI registered at the provider.
 */

import type { QAuthenticationMetaData } from '@/types'
import { completeTerminalLogin, type TerminalLoginApproved } from '@/lib/api/terminal-login'
import { exchangeAuth0Code, PKCE_STORAGE, redirectUri, TERMINAL_LOGIN_STORAGE_KEY } from './oidc'

export { TERMINAL_LOGIN_STORAGE_KEY }

/** The terminal login page. */
export const TERMINAL_LOGIN_PATH = '/terminal-login'

/**
 * Normalizes what a user typed or pasted into a `XXXX-XXXX` user code: case, spaces and
 * dashes do not matter.
 *
 * @param raw - The typed value or the `code` query parameter.
 * @returns The formatted code, or null when it is not eight letters or digits.
 */
export function formatUserCode(raw: string | null | undefined): string | null {
  if (!raw) return null
  const compact = raw.toUpperCase().replace(/[\s-]/g, '')
  if (!/^[A-Z0-9]{8}$/.test(compact)) return null
  return `${compact.slice(0, 4)}-${compact.slice(4)}`
}

/**
 * The terminal user code an authorization attempt in this tab is approving, if any.
 *
 * @returns The code, or null for an ordinary browser sign-in.
 */
export function pendingTerminalLoginCode(): string | null {
  try {
    return sessionStorage.getItem(TERMINAL_LOGIN_STORAGE_KEY)
  } catch {
    return null
  }
}

/** Removes the terminal code and the PKCE values of the attempt from sessionStorage. */
export function clearTerminalLoginAttempt(): void {
  sessionStorage.removeItem(TERMINAL_LOGIN_STORAGE_KEY)
  sessionStorage.removeItem(PKCE_STORAGE.verifier)
  sessionStorage.removeItem(PKCE_STORAGE.state)
  sessionStorage.removeItem(PKCE_STORAGE.redirectUri)
  sessionStorage.removeItem(PKCE_STORAGE.returnTo)
}

/**
 * The page a finished terminal login shows.
 *
 * @param outcome - `approved` or `denied`, or an error message.
 * @returns The terminal login page URL.
 */
export function terminalLoginResultPath(outcome: { done: 'approved' | 'denied' } | { error: string }): string {
  return 'done' in outcome
    ? `${TERMINAL_LOGIN_PATH}?done=${outcome.done}`
    : `${TERMINAL_LOGIN_PATH}?error=${encodeURIComponent(outcome.error)}`
}

/** Values the identity provider returned to the redirect URI. */
export interface TerminalLoginCallbackParams {
  /** The terminal user code being approved. */
  userCode: string
  /** The authorization code. */
  code: string
  /** The state nonce returned by the provider. */
  state: string
  /** The instance's authentication metadata (OAUTH2 or AUTH_0). */
  metadata: QAuthenticationMetaData
}

/**
 * Completes a terminal login from the identity-provider callback. Validates the state
 * nonce, then hands the sign-in to the backend for the terminal only: OAUTH2 posts the
 * code, PKCE verifier and redirect URI; AUTH_0 exchanges the code with Auth0 (public PKCE
 * client) and posts the access token. Nothing about this browser's own session (stored
 * user, session hint, cookies) is read or changed. The attempt's sessionStorage values are
 * always removed.
 *
 * @param params - See {@link TerminalLoginCallbackParams}.
 * @returns The backend approval.
 * @throws When the state does not match, the verifier is missing, the auth type has no
 *   provider callback, or the exchange or backend call fails.
 */
export async function completeTerminalLoginCallback(params: TerminalLoginCallbackParams): Promise<TerminalLoginApproved> {
  const { userCode, code, state, metadata } = params
  const storedState = sessionStorage.getItem(PKCE_STORAGE.state)
  const codeVerifier = sessionStorage.getItem(PKCE_STORAGE.verifier)
  const uri = sessionStorage.getItem(PKCE_STORAGE.redirectUri) ?? redirectUri(metadata)
  try {
    if (!storedState || storedState !== state) {
      throw new Error('The sign-in response did not match this browser session (state mismatch).')
    }
    if (!codeVerifier) {
      throw new Error('The sign-in attempt is missing its PKCE verifier.')
    }
    if (metadata.type === 'OAUTH2') {
      return await completeTerminalLogin({ userCode, code, codeVerifier, redirectUri: uri })
    }
    if (metadata.type === 'AUTH_0') {
      // exchangeAuth0Code reads the attempt's redirect URI, so it runs before the cleanup
      const tokens = await exchangeAuth0Code(metadata, code, codeVerifier)
      return await completeTerminalLogin({ userCode, accessToken: tokens.access_token })
    }
    throw new Error(`Sign-in callbacks are not used by ${metadata.type} authentication.`)
  } finally {
    clearTerminalLoginAttempt()
  }
}
