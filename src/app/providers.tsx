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
 * @file Client-side providers wrapper — supplies TanStack Query, authentication, theme, and toast infrastructure.
 */

'use client'

// Client-side providers wrapper
// Separated from root layout to avoid Server Component issues with useEffect/contexts

import React, { useEffect, useState, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'

import { queryClient } from '@/lib/query-client'
import { AuthProvider } from '@/lib/auth/auth-provider'
import { InactivityLogoff } from '@/components/layout/InactivityLogoff'
import { ThemeProvider } from '@/lib/theme/theme-provider'
import { injectThemeTokens } from '@/lib/theme/tokens'
import { AppToaster } from '@/components/feedback/Toast'
import { QaCaptureLoader } from '@/components/qa-capture/QaCaptureLoader'

// Inject default theme tokens on first render
if (typeof window !== 'undefined') {
  injectThemeTokens()
}

const isMockMode = process.env.NEXT_PUBLIC_MOCK_API === 'true'

/**
 * Root client-side providers wrapper.
 *
 * In mock mode (`NEXT_PUBLIC_MOCK_API=true`) this component blocks rendering
 * until the MSW service worker has fully started so that `AuthProvider` does not
 * fire API calls before the mock handler is registered.
 *
 * @param props - Component props.
 * @param props.children - The application tree to wrap with all providers.
 * @returns The full provider tree, or a mock-loading spinner while MSW initializes.
 */
export default function Providers({ children }: { children: ReactNode }) {
  // When mock mode is enabled, block rendering until the MSW service worker
  // is fully started — otherwise AuthProvider fires its first API call before
  // MSW is ready and gets a real 404.
  const [mockReady, setMockReady] = useState(!isMockMode)

  useEffect(() => {
    if (!isMockMode) return
    import('@/mocks/init')
      .then(({ initMocks }) => initMocks())
      .then(() => setMockReady(true))
      .catch((e) => {
        console.error('[MSW] Failed to start mock worker:', e)
        setMockReady(true) // unblock the app anyway
      })
  }, [])

  if (!mockReady) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-3 text-indigo-500">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
        <span className="text-sm font-medium">Starting mock API…</span>
      </div>
    )
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          {/* QA capture (qa-capture extension): nothing is loaded unless the server enables it for this user */}
          <QaCaptureLoader />
          {/* Automatic logoff: nothing is rendered unless the server has a user inactivity timeout */}
          <InactivityLogoff />
          {children}
        </AuthProvider>
      </ThemeProvider>
      <AppToaster />
    </QueryClientProvider>
  )
}
