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
 * @file Terminal login page (`/terminal-login`) — where a user approves or denies a CLI /
 * TUI sign-in. Outside the dashboard layout, so it opens without a browser session.
 */

'use client'

import React, { Suspense } from 'react'

import TerminalLoginContent, { TerminalLoginCard } from './TerminalLoginContent'

/**
 * `/terminal-login` — wraps the content in the `<Suspense>` boundary `useSearchParams()`
 * needs in the App Router and the static export.
 *
 * @returns The terminal login page in a full-screen centered container.
 */
export default function TerminalLoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted p-4">
      <Suspense
        fallback={
          <TerminalLoginCard>
            <p role="status" className="text-sm text-muted-foreground">Loading...</p>
          </TerminalLoginCard>
        }
      >
        <TerminalLoginContent />
      </Suspense>
    </main>
  )
}
