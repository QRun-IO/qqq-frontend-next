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
 * @file Terminal login API — the browser half of the CLI / TUI sign-in
 * (`/qqq/v1/terminalLogin`). A terminal starts a login and shows a short user code;
 * the user opens `/terminal-login?code=...` here and approves or denies it.
 *
 * `complete` carries the result of a fresh identity-provider sign-in (OAUTH2 code +
 * PKCE verifier, or an AUTH_0 access token) for the terminal only: the backend sets no
 * cookie on this browser, so the browser's own session is left untouched. `approve`
 * reuses the browser's existing session (MOCK, FULLY_ANONYMOUS, TABLE_BASED).
 */

import apiClient from './client'

/** A pending terminal login, as returned by `GET /terminalLogin/lookup`. */
export interface TerminalLoginLookup {
  /** Always `PENDING` for a login that can still be approved. */
  status: 'PENDING'
  /** The user code, formatted `XXXX-XXXX`. */
  userCode: string
  /** The terminal client that asked (for example `qqq-cli`). */
  clientName: string
  /** The host the terminal runs on. */
  clientHost: string
  /** The client channel the terminal identifies as. */
  clientChannel: string
  /** Seconds until the pending login expires. */
  expiresIn: number
}

/** `complete` body for OAUTH2: the backend exchanges the code with the identity provider. */
export interface TerminalLoginCompleteOAuth2 {
  /** The terminal's user code. */
  userCode: string
  /** The authorization code returned by the identity provider. */
  code: string
  /** The PKCE verifier of this authorization attempt. */
  codeVerifier: string
  /** The redirect URI the authorization request used. */
  redirectUri: string
}

/** `complete` body for AUTH_0: the access token the browser obtained from Auth0. */
export interface TerminalLoginCompleteAuth0 {
  /** The terminal's user code. */
  userCode: string
  /** The Auth0 access token (a JWT the backend verifies). */
  accessToken: string
}

/** Body of `POST /terminalLogin/complete`. */
export type TerminalLoginCompletePayload = TerminalLoginCompleteOAuth2 | TerminalLoginCompleteAuth0

/** Response of `complete` and `approve`. */
export interface TerminalLoginApproved {
  /** `APPROVED`: the terminal receives its session. */
  status: 'APPROVED'
  /** The user the terminal is signed in as. */
  user?: Record<string, unknown>
}

/** Response of `deny`. */
export interface TerminalLoginDenied {
  /** `DENIED`: the terminal is told the sign-in was refused. */
  status: 'DENIED'
}

/** Header the backend requires on `approve`, so a cross-site form post cannot approve. */
export const TERMINAL_APPROVE_HEADER = { 'X-QQQ-Terminal-Approve': '1' } as const

/**
 * Looks up a pending terminal login by its user code.
 *
 * @param userCode - The code shown in the terminal (`XXXX-XXXX`).
 * @returns The pending login; rejects with a 404 when the code is unknown, expired or used.
 */
export async function lookupTerminalLogin(userCode: string): Promise<TerminalLoginLookup> {
  return apiClient.get<TerminalLoginLookup>('/terminalLogin/lookup', { params: { userCode } })
}

/**
 * Completes a terminal login with a fresh identity-provider sign-in. The backend signs the
 * terminal in and sets no cookie on this browser.
 *
 * @param payload - The OAUTH2 code exchange values or the AUTH_0 access token.
 * @returns The approval.
 */
export async function completeTerminalLogin(payload: TerminalLoginCompletePayload): Promise<TerminalLoginApproved> {
  return apiClient.post<TerminalLoginApproved>('/terminalLogin/complete', payload)
}

/**
 * Approves a terminal login as the user of this browser's existing session.
 *
 * @param userCode - The terminal's user code.
 * @returns The approval.
 */
export async function approveTerminalLogin(userCode: string): Promise<TerminalLoginApproved> {
  return apiClient.post<TerminalLoginApproved>('/terminalLogin/approve', { userCode }, { headers: { ...TERMINAL_APPROVE_HEADER } })
}

/**
 * Denies a terminal login.
 *
 * @param userCode - The terminal's user code.
 * @returns The denial.
 */
export async function denyTerminalLogin(userCode: string): Promise<TerminalLoginDenied> {
  return apiClient.post<TerminalLoginDenied>('/terminalLogin/deny', { userCode })
}
