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
 * @file Automatic logoff after user inactivity: the timer, the warning and the sign-out.
 */

'use client'

import { DIALOG_BOUNDS } from '@/components/ui/controls'
import { useEffect, useRef, useState } from 'react'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import apiClient from '@/lib/api/client'
import { resumeSession } from '@/lib/api/auth'
import { useAuth } from '@/lib/auth/use-auth'
import {
  INACTIVITY_SIGN_OUT_FLAG,
  INACTIVITY_WARNING_SECONDS,
  lastUserActivityAt,
  recordUserActivity,
  setUserInactivityTimeout,
  startUserActivityTracking,
  userActivityAgeSeconds,
} from '@/lib/auth/user-activity'

/** An active user whose page sent nothing for this long has the session renewed, in milliseconds. */
const KEEPALIVE_AFTER_MS = 4 * 60 * 1000

/**
 * Signs the user out when the server's user inactivity timeout runs out, and warns shortly
 * before. Renders nothing unless the server has such a timeout and a user is signed in.
 *
 * The server enforces the same timeout by itself (it ends the session at the next request);
 * this component is what the user sees. While the user is active on a page that sends no
 * request, it renews the session so the user's activity reaches the server.
 *
 * @returns The warning dialog, or null.
 */
export function InactivityLogoff() {
  const { isAuthenticated, authMetadata, logout } = useAuth()
  const timeout = authMetadata?.values?.userInactivityTimeoutSeconds
  const active = isAuthenticated && typeof timeout === 'number' && timeout > 0
  const [remaining, setRemaining] = useState<number | null>(null)
  const signingOut = useRef(false)
  const logoutRef = useRef(logout)

  useEffect(() => {
    logoutRef.current = logout
  }, [logout])

  useEffect(() => {
    setUserInactivityTimeout(active ? timeout : null)
    if (!active) return
    signingOut.current = false
    try {
      window.sessionStorage.removeItem(INACTIVITY_SIGN_OUT_FLAG)
    } catch {
      // nothing to forget
    }
    const stopTracking = startUserActivityTracking()
    /** One look at the clock: sign out, warn, or keep the server informed. */
    const tick = () => {
      if (signingOut.current) return
      const now = Date.now()
      const left = timeout - userActivityAgeSeconds(now)
      if (left <= 0) {
        signingOut.current = true
        setRemaining(null)
        try {
          window.sessionStorage.setItem(INACTIVITY_SIGN_OUT_FLAG, '1')
        } catch {
          // the login page then shows its ordinary signed-out state
        }
        void logoutRef.current()
        return
      }
      setRemaining(left <= INACTIVITY_WARNING_SECONDS ? left : null)
      const lastRequestAt = apiClient.lastRequestAt()
      if (lastUserActivityAt() > lastRequestAt && now - lastRequestAt >= KEEPALIVE_AFTER_MS) {
        // any request states the user's activity; errors are the 401 handler's business
        resumeSession().catch(() => undefined)
      }
    }
    const timer = window.setInterval(tick, 1000)
    return () => {
      window.clearInterval(timer)
      stopTracking()
    }
  }, [active, timeout])

  if (!active || remaining === null) return null
  return (
    <AlertDialog.Root open>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[300] bg-black/40" />
        <AlertDialog.Content
          data-qqq-id="inactivity-logoff-warning"
          className={`${DIALOG_BOUNDS} fixed left-1/2 top-1/2 z-[301] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-4 sm:p-6 shadow-lg`}
        >
          <AlertDialog.Title className="text-lg font-semibold">Are you still there?</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm text-muted-foreground" aria-live="polite">
            You will be signed out in {remaining} {remaining === 1 ? 'second' : 'seconds'} because of inactivity.
          </AlertDialog.Description>
          <div className="mt-4 flex justify-end">
            <AlertDialog.Action
              data-qqq-id="inactivity-logoff-stay"
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
              onClick={() => {
                recordUserActivity()
                setRemaining(null)
              }}
            >
              Stay signed in
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
