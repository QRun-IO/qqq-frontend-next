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
 * @file TerminalLoginContent — approves or denies a CLI / TUI sign-in (`/terminal-login`).
 */

'use client'

// States (from the URL first, then the lookup):
//   ?done=approved|denied — the outcome; the user returns to the terminal.
//   ?error=...            — the identity-provider handoff failed.
//   no ?code              — a form to type or paste the code the terminal shows.
//   ?code=XXXX-XXXX       — the pending login (client, host, code) with Approve / Deny.
// Approve on OAUTH2 / AUTH_0 sends the browser through the instance's existing
// identity-provider client and redirect URI; the callback completes the terminal's
// sign-in without signing this browser in or out. Other auth types approve with the
// browser's own session (TABLE_BASED signs in on /login first).

import React, { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

import type { QLoginBranding } from '@/types'
import { getAuthenticationMetaData } from '@/lib/api/auth'
import {
  approveTerminalLogin,
  denyTerminalLogin,
  lookupTerminalLogin,
  type TerminalLoginLookup,
} from '@/lib/api/terminal-login'
import { useAuth } from '@/lib/auth/use-auth'
import { startAuthorizationRedirect } from '@/lib/auth/oidc'
import { formatUserCode, TERMINAL_LOGIN_PATH, terminalLoginResultPath } from '@/lib/auth/terminal-login'
import { useDocumentTitle } from '@/lib/hooks/use-document-title'
import { applyBrandingTheme, isSafeImageSource } from '@/lib/theme/apply-branding'
import { getErrorMessage, getErrorStatusCode } from '@/lib/utils/error-utils'

const PRIMARY_BUTTON = 'inline-flex flex-1 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'
const SECONDARY_BUTTON = 'inline-flex flex-1 items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'
const INPUT_CLASS = 'w-full rounded-md border border-input bg-background px-3 py-2 text-center font-mono text-lg uppercase tracking-widest text-foreground focus:outline-none focus:ring-2 focus:ring-ring aria-[invalid=true]:border-destructive'

/** Auth types that approve through a fresh identity-provider sign-in. */
const PROVIDER_TYPES = new Set(['OAUTH2', 'AUTH_0'])

/** Shown when the code is unknown, expired, already used, or malformed. */
const INVALID_CODE_MESSAGE = 'This code is not valid. It may have expired or already been used. Start the sign-in again from your terminal.'

/**
 * The application's logo and name, shown before sign-in.
 *
 * @param props - The branding.
 * @param props.branding - Pre-sign-in branding from the authentication metadata.
 * @returns The branding block, or null when the backend declares none.
 */
function TerminalBrand({ branding }: { branding?: QLoginBranding }) {
  const appName = branding?.appName?.trim()
  const logo = isSafeImageSource(branding?.logo) ? branding?.logo : undefined
  if (!appName && !logo) return null
  return (
    <div className="flex flex-col items-center gap-2" data-qqq-id="terminal-login-branding">
      {logo && (
        // eslint-disable-next-line @next/next/no-img-element -- branding logos are arbitrary backend assets
        <img src={logo} alt={appName ? '' : branding?.companyName?.trim() || 'Application logo'} className="max-h-16 max-w-full object-contain" />
      )}
      {appName && <p className="text-lg font-semibold text-foreground">{appName}</p>}
    </div>
  )
}

/**
 * Card wrapper shared by every terminal login state.
 *
 * @param props - The card contents.
 * @param props.branding - Pre-sign-in branding shown at the top of the card.
 * @param props.children - Card body.
 * @returns The card.
 */
export function TerminalLoginCard({ branding, children }: { branding?: QLoginBranding; children: React.ReactNode }) {
  return (
    <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 shadow-sm" data-qqq-id="terminal-login-card">
      <div className="flex flex-col items-center gap-4 text-center">
        <TerminalBrand branding={branding} />
        {children}
      </div>
    </div>
  )
}

/**
 * A spinner with a status line.
 *
 * @param props - The status.
 * @param props.message - The status line.
 * @returns The spinner and line.
 */
function Working({ message }: { message: string }) {
  return (
    <>
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" aria-hidden="true" />
      <p className="text-sm text-muted-foreground" role="status">{message}</p>
    </>
  )
}

/**
 * Form for typing or pasting the code a terminal shows.
 *
 * @param props - The form props.
 * @param props.initialError - Why the code in the URL was refused, if it was.
 * @param props.onSubmit - Receives the formatted code.
 * @returns The form.
 */
function CodeEntryForm({ initialError, onSubmit }: { initialError?: string; onSubmit: (userCode: string) => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | undefined>(initialError)
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const userCode = formatUserCode(value)
    if (!userCode) {
      setError('Enter the 8-character code shown in your terminal, for example K7M2-9P4Q.')
      return
    }
    onSubmit(userCode)
  }
  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-4" noValidate data-qqq-id="terminal-login-code-form">
      <h1 className="text-xl font-semibold text-foreground">Sign in a terminal</h1>
      <p className="text-sm text-muted-foreground">Enter the code shown in your terminal to continue.</p>
      <div className="flex flex-col gap-1 text-left">
        <label htmlFor="terminal-login-code" className="text-sm font-medium text-foreground">Code</label>
        <input
          id="terminal-login-code"
          name="code"
          className={INPUT_CLASS}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="XXXX-XXXX"
          maxLength={9}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'terminal-login-code-error' : undefined}
        />
        {error && <p id="terminal-login-code-error" role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <button type="submit" className={PRIMARY_BUTTON} data-qqq-id="button-terminal-login-continue">Continue</button>
    </form>
  )
}

/**
 * How long until the code expires, in words.
 *
 * @param seconds - Seconds remaining.
 * @returns For example "in 9 minutes".
 */
function expiresInWords(seconds: number): string {
  if (seconds < 60) return 'in less than a minute'
  const minutes = Math.round(seconds / 60)
  return `in ${minutes} minute${minutes === 1 ? '' : 's'}`
}

/** Result of the lookup of the code in the URL. */
type Lookup =
  | { status: 'loading' }
  | { status: 'ready'; login: TerminalLoginLookup }
  | { status: 'invalid'; message: string }

/**
 * Terminal login page body. Reads `code`, `done` and `error` from the URL.
 *
 * @returns The current state's card.
 */
export default function TerminalLoginContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { authMetadata, isAuthenticated, isLoading, signIn } = useAuth()
  const done = searchParams.get('done')
  const handoffError = searchParams.get('error')
  const rawCode = searchParams.get('code')
  const userCode = formatUserCode(rawCode)
  const branding = authMetadata?.branding
  const appName = branding?.appName?.trim()

  const [lookup, setLookup] = useState<Lookup>({ status: 'loading' })
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    applyBrandingTheme(branding)
  }, [branding])
  useDocumentTitle(appName ? `Terminal sign-in | ${appName}` : 'Terminal sign-in')

  useEffect(() => {
    if (done || handoffError || !userCode) return
    let cancelled = false
    setLookup({ status: 'loading' })
    setActionError(null)
    lookupTerminalLogin(userCode)
      .then((login) => {
        if (cancelled) return
        setLookup(login?.status === 'PENDING' ? { status: 'ready', login } : { status: 'invalid', message: INVALID_CODE_MESSAGE })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        const status = getErrorStatusCode(error)
        setLookup({
          status: 'invalid',
          message: status === 404 || status === 400 ? INVALID_CODE_MESSAGE : getErrorMessage(error, 'The code could not be checked. Try again.'),
        })
      })
    return () => {
      cancelled = true
    }
  }, [done, handoffError, userCode])

  const openCode = (code: string) => router.push(`${TERMINAL_LOGIN_PATH}?code=${encodeURIComponent(code)}`)

  const approve = async (code: string) => {
    setBusy('approve')
    setActionError(null)
    const here = `${TERMINAL_LOGIN_PATH}?code=${encodeURIComponent(code)}`
    try {
      const metadata = authMetadata ?? await getAuthenticationMetaData()
      if (PROVIDER_TYPES.has(metadata.type)) {
        // Same client id and redirect URI as a browser sign-in: nothing extra to register.
        await startAuthorizationRedirect(metadata, TERMINAL_LOGIN_PATH, { terminalLoginCode: code })
        return // the browser is leaving for the identity provider
      }
      if (!isAuthenticated) {
        if (metadata.type === 'TABLE_BASED') {
          // sign in with a password first; /login returns here to approve
          router.push(`/login?returnTo=${encodeURIComponent(here)}`)
          return
        }
        await signIn(here) // MOCK / FULLY_ANONYMOUS: create the session
      }
      await approveTerminalLogin(code)
      router.replace(terminalLoginResultPath({ done: 'approved' }))
    } catch (error) {
      console.warn('[TerminalLogin] Approve failed:', error instanceof Error ? error.message : error)
      setActionError(getErrorMessage(error, 'The terminal could not be signed in.'))
      setBusy(null)
    }
  }

  const deny = async (code: string) => {
    setBusy('deny')
    setActionError(null)
    try {
      await denyTerminalLogin(code)
      router.replace(terminalLoginResultPath({ done: 'denied' }))
    } catch (error) {
      console.warn('[TerminalLogin] Deny failed:', error instanceof Error ? error.message : error)
      setActionError(getErrorMessage(error, 'The terminal sign-in could not be denied.'))
      setBusy(null)
    }
  }

  if (done === 'approved') {
    return (
      <TerminalLoginCard branding={branding}>
        <h1 className="text-xl font-semibold text-foreground">Terminal signed in</h1>
        <p role="status" className="text-sm text-muted-foreground" data-qqq-id="terminal-login-approved">
          Terminal signed in — you can close this tab and return to your terminal.
        </p>
      </TerminalLoginCard>
    )
  }

  if (done === 'denied') {
    return (
      <TerminalLoginCard branding={branding}>
        <h1 className="text-xl font-semibold text-foreground">Terminal sign-in denied</h1>
        <p role="status" className="text-sm text-muted-foreground" data-qqq-id="terminal-login-denied">
          Terminal sign-in denied — you can close this tab.
        </p>
      </TerminalLoginCard>
    )
  }

  if (handoffError) {
    return (
      <TerminalLoginCard branding={branding}>
        <h1 className="text-xl font-semibold text-foreground">Terminal sign-in failed</h1>
        <p role="alert" className="text-sm text-destructive" data-qqq-id="terminal-login-error">{handoffError}</p>
        <p className="text-sm text-muted-foreground">Start the sign-in again from your terminal.</p>
      </TerminalLoginCard>
    )
  }

  if (!userCode) {
    return (
      <TerminalLoginCard branding={branding}>
        <CodeEntryForm
          key={rawCode ?? ''}
          initialError={rawCode ? 'That code is not in the expected format (XXXX-XXXX).' : undefined}
          onSubmit={openCode}
        />
      </TerminalLoginCard>
    )
  }

  if (lookup.status === 'loading') {
    return (
      <TerminalLoginCard branding={branding}>
        <h1 className="text-xl font-semibold text-foreground">Sign in a terminal</h1>
        <Working message="Checking the code..." />
      </TerminalLoginCard>
    )
  }

  if (lookup.status === 'invalid') {
    return (
      <TerminalLoginCard branding={branding}>
        <h1 className="text-xl font-semibold text-foreground">Code not valid</h1>
        <p role="alert" className="text-sm text-destructive" data-qqq-id="terminal-login-invalid">{lookup.message}</p>
        <button type="button" className={SECONDARY_BUTTON} onClick={() => router.push(TERMINAL_LOGIN_PATH)} data-qqq-id="button-terminal-login-other-code">
          Enter a different code
        </button>
      </TerminalLoginCard>
    )
  }

  const { login } = lookup
  const shownCode = formatUserCode(login.userCode) ?? userCode
  return (
    <TerminalLoginCard branding={branding}>
      <h1 className="text-xl font-semibold text-foreground">Sign in a terminal?</h1>
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground" data-qqq-id="terminal-login-client">{login.clientName || 'A terminal'}</span>
        {login.clientHost && (
          <>
            {' on '}
            <span className="font-medium text-foreground" data-qqq-id="terminal-login-host">{login.clientHost}</span>
          </>
        )}
        {' is asking to sign in as you.'}
      </p>
      <div className="w-full rounded-lg border border-border bg-muted px-4 py-3">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Verification code</p>
        <p className="font-mono text-3xl font-semibold tracking-[0.2em] text-foreground" data-qqq-id="terminal-login-code" aria-label={`Verification code ${shownCode.split('').join(' ')}`}>
          {shownCode}
        </p>
      </div>
      <div role="note" className="w-full rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100" data-qqq-id="terminal-login-warning">
        Only approve if you started this sign-in yourself and the code matches the one in your terminal.
        Never approve a code someone else sent you.
      </div>
      {login.expiresIn > 0 && (
        <p className="text-xs text-muted-foreground">This code expires {expiresInWords(login.expiresIn)}.</p>
      )}
      {actionError && <p role="alert" className="text-sm text-destructive" data-qqq-id="terminal-login-action-error">{actionError}</p>}
      {busy === 'approve' && <p role="status" className="text-sm text-muted-foreground">Approving...</p>}
      <div className="flex w-full gap-3">
        <button
          type="button"
          className={SECONDARY_BUTTON}
          onClick={() => void deny(shownCode)}
          disabled={busy !== null}
          data-qqq-id="button-terminal-login-deny"
        >
          Deny
        </button>
        <button
          type="button"
          className={PRIMARY_BUTTON}
          onClick={() => void approve(shownCode)}
          disabled={busy !== null || isLoading}
          data-qqq-id="button-terminal-login-approve"
        >
          Approve
        </button>
      </div>
    </TerminalLoginCard>
  )
}
