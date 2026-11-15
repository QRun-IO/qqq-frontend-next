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
 * @file history-navigation — a `next/navigation` stand-in for unit tests whose hooks follow the
 * address, as the App Router's do: `usePathname` and `useSearchParams` re-render after
 * `history.pushState`, `history.replaceState` and a Back or Forward step, and nothing is
 * remounted. Use it for components whose state lives in the query string:
 *
 * ```ts
 * vi.mock('next/navigation', async () => (await import('../../../tests/helpers/history-navigation')).historyNavigation)
 * ```
 */

import { useMemo, useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())
let installed = false

/** Makes every write to the history, and every traversal, tell the hooks. Idempotent. */
function install(): void {
  if (installed) return
  installed = true
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = window.history[method].bind(window.history)
    window.history[method] = (...args: Parameters<History['pushState']>) => {
      original(...args)
      notify()
    }
  }
  window.addEventListener('popstate', notify)
}

/**
 * Subscribes a hook to address changes.
 *
 * @param listener - Called after every change.
 * @returns The unsubscribe function.
 */
function subscribe(listener: () => void): () => void {
  install()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Moves to an address as a router navigation would: a new history entry, and the hooks follow.
 *
 * @param href - Path and query string.
 */
function push(href: string): void {
  install()
  window.history.pushState(null, '', href)
}

/**
 * Replaces the current address as a router navigation would.
 *
 * @param href - Path and query string.
 */
function replace(href: string): void {
  install()
  window.history.replaceState(null, '', href)
}

/** The module to return from `vi.mock('next/navigation', ...)`. */
export const historyNavigation = {
  useRouter: () => ({ push, replace, back: () => window.history.back(), forward: () => window.history.forward(), refresh: () => undefined, prefetch: () => undefined }),
  usePathname: () => useSyncExternalStore(subscribe, () => window.location.pathname),
  useSearchParams: () => {
    const search = useSyncExternalStore(subscribe, () => window.location.search)
    return useMemo(() => new URLSearchParams(search), [search])
  },
  redirect: (href: string) => replace(href),
}
