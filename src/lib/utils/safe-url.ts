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
 * @file safe-url — the one check every widget link and navigation goes through. Widget
 * payloads (chart urls, statistics links, quick links) can carry values users entered, so
 * a url becomes a link or a navigation only after it is parsed against a trusted base and
 * reduced to its canonical form: a same-origin `pathname + search + hash` for in-app
 * navigation, or an absolute `https:` / `http:` URL without credentials for leaving the app.
 */

/** ASCII control characters (C0 and DEL); browsers strip some of them while parsing a URL. */
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/

/** A leading URL scheme (`javascript:`, `https:`, ...). */
const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/** Schemes a widget link may leave the app with. */
const EXTERNAL_SCHEMES: ReadonlySet<string> = new Set(['https:', 'http:'])

/** Hosts for which a plain `http:` identity provider URL is accepted (local development). */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])

/** A url that passed {@link toSafeUrl}: where it goes and the canonical value to use. */
export interface SafeUrl {
  /** `internal` for a same-origin path (router / next/link), `external` for another site. */
  kind: 'internal' | 'external'
  /** The canonical value: a `/path?query#hash` for internal, an absolute URL for external. */
  href: string
}

/**
 * Whether a value contains an ASCII control character (U+0000–U+001F or U+007F). Such a value
 * is never a url this app follows: URL parsers silently drop tabs and newlines, so
 * `java\nscript:` or a leading `\t` could otherwise change how the value is classified.
 *
 * @param value - The raw value.
 * @returns True when any control character is present.
 */
export function hasControlCharacters(value: string): boolean {
  return CONTROL_CHARACTERS.test(value)
}

/**
 * Whether a host name is a loopback host (`localhost`, `127.0.0.1` or `[::1]`).
 *
 * @param hostname - A parsed URL's `hostname`.
 * @returns True for a loopback host.
 */
export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase())
}

/**
 * The trusted base a relative url is resolved against: the current page when there is one.
 *
 * @returns The page URL, or `http://localhost/` outside a browser.
 */
function defaultBase(): string {
  return typeof window === 'undefined' ? 'http://localhost/' : window.location.href
}

/**
 * Validates a url from widget data and returns its canonical form, or null when it must not
 * become a link or a navigation. Checked in this order, before any parsing decides what the
 * url is:
 *
 * 1. not a string, empty, or containing an ASCII control character (tab, CR, LF, NUL, DEL…);
 * 2. any backslash (browsers read `\` as `/`, turning `/\evil` into another host);
 * 3. protocol-relative (`//host`), which leaves the app's origin;
 * 4. a scheme outside `https:` / `http:` (`javascript:`, `data:`, `vbscript:`, `mailto:`…);
 * 5. credentials (`user:pass@host`) or a missing host on an absolute URL.
 *
 * A relative url, or an absolute one on the page's own origin, is internal and returned as
 * its resolved `pathname + search + hash` (never one that starts with `//`).
 *
 * @param raw - The url from the payload.
 * @param base - The trusted base URL (defaults to the current page).
 * @returns The classified canonical url, or null.
 */
export function toSafeUrl(raw: unknown, base: string = defaultBase()): SafeUrl | null {
  if (typeof raw !== 'string' || hasControlCharacters(raw)) return null
  const value = raw.trim()
  if (!value || value.includes('\\') || value.startsWith('//')) return null

  let baseUrl: URL
  let url: URL
  try {
    baseUrl = new URL(base)
    url = SCHEME.test(value) ? new URL(value) : new URL(value, baseUrl)
  } catch {
    return null
  }
  if (!EXTERNAL_SCHEMES.has(url.protocol) || url.username || url.password || !url.hostname) return null

  if (url.origin === baseUrl.origin) {
    // dot segments can collapse to `//host` (e.g. `/.//evil.example`); never hand that to the router
    if (url.pathname.startsWith('//')) return null
    return { kind: 'internal', href: `${url.pathname}${url.search}${url.hash}` }
  }
  // a relative url always resolves to the base origin, so only an absolute one gets here
  if (!SCHEME.test(value)) return null
  return { kind: 'external', href: url.href }
}

/**
 * Follows a widget url when {@link toSafeUrl} accepts it: in-app paths go through the given
 * router push, other sites through a page navigation. Anything else is ignored.
 *
 * @param raw - The url from the payload.
 * @param push - The in-app navigation (the Next router's `push`).
 * @param base - The trusted base URL (defaults to the current page).
 * @returns True when a navigation was started.
 */
export function navigateToSafeUrl(raw: unknown, push: (href: string) => void, base?: string): boolean {
  const safe = toSafeUrl(raw, base)
  if (!safe) return false
  if (safe.kind === 'internal') push(safe.href)
  else window.location.assign(safe.href)
  return true
}

/**
 * Parses an identity provider URL (an end-session endpoint) and keeps it only when it is
 * `https:` — or `http:` on a loopback host — with a host, no credentials, no control
 * characters and no backslashes. Origin constraints are left to the caller.
 *
 * @param raw - The candidate URL.
 * @returns The parsed URL, or null.
 */
export function parseSecureProviderUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || hasControlCharacters(raw) || raw.includes('\\')) return null
  const value = raw.trim()
  if (!value || !SCHEME.test(value)) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.username || url.password || !url.hostname) return null
  if (url.protocol === 'https:') return url
  return url.protocol === 'http:' && isLoopbackHost(url.hostname) ? url : null
}
