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
 * @file API Client — Singleton Axios instance with global 401 interceptor for all QQQ API calls.
 */

import { userActivityHeader } from '@/lib/auth/user-activity'
import { anyAbortSignal } from '@/lib/utils/abort'
import { getErrorMessage } from '@/lib/utils/error-utils'
import { quoteUnsafeIntegers } from '@/lib/utils/json-long'

import axios, { CanceledError, type AxiosInstance, type AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios'

/** Request config carrying the session generation it was sent in. */
type EpochConfig = InternalAxiosRequestConfig & { qqqSessionEpoch?: number }


/** Base URL for all QQQ API requests, read from the environment at module load time. */
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || '/qqq/v1'

/**
 * Whether a request URL is a session endpoint whose 401 means "sign-in denied"
 * rather than "the current session expired".
 *
 * The terminal login calls a signed-out browser makes (`lookup`, `complete`, `deny`) are
 * included: a 401 from them concerns the terminal's sign-in, never this browser's session,
 * which must be left untouched.
 *
 * @param url - The request URL (relative to its base URL).
 * @returns True for `/manageSession`, `/logout` and the signed-out terminal login calls.
 */
export function isSessionEndpoint(url: string | undefined): boolean {
  return Boolean(url && /(^|\/)(manageSession|logout|terminalLogin\/(lookup|complete|deny))(\?|$)/.test(url))
}

/**
 * The browser's time zone as the `X-QQQ-UserTimezone` header, which the backend keeps in the
 * session and evaluates relative dates in ("Today", "Last 7 days", "This month"). Without it
 * those are read in the instance's default zone, which can differ from the zone dates are
 * shown and picked in.
 *
 * @returns The header, or nothing when the browser does not report a zone.
 */
export function userTimeZoneHeader(): Record<string, string> {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return timeZone ? { 'X-QQQ-UserTimezone': timeZone } : {}
  } catch {
    return {}
  }
}

/**
 * The UI API client channel of this app (QRun-IO/qqq docs/UI-API-CLIENT-CHANNELS.md): every
 * request names its client, for audit attribution. A channel never grants anything.
 */
export const CLIENT_CHANNEL_HEADER = { 'X-QQQ-Client': 'next-ui' } as const

/**
 * The header every state-changing request carries (GC-4.3.0 unified auth contract). The
 * backend's CSRF guard refuses a cookie-authenticated POST, PUT, PATCH or DELETE without it:
 * a cross-site form or simple request cannot set a custom header, so its presence proves the
 * request came from this app's scripts.
 */
export const CSRF_HEADER = { 'X-QQQ-CSRF': '1' } as const

/** HTTP methods that change server state and so carry {@link CSRF_HEADER}. */
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Whether a request method changes server state.
 *
 * @param method - The HTTP method, in any case; GET when absent.
 * @returns True for POST, PUT, PATCH and DELETE.
 */
export function isStateChangingMethod(method: string | undefined): boolean {
  return STATE_CHANGING_METHODS.has((method ?? 'GET').toUpperCase())
}

/**
 * The CSRF header for a request made outside this client (`fetch` streams, keepalive beacons).
 *
 * @param method - The request's HTTP method.
 * @returns {@link CSRF_HEADER} for a state-changing method, otherwise no headers.
 */
export function csrfHeaders(method: string | undefined): Record<string, string> {
  return isStateChangingMethod(method) ? { ...CSRF_HEADER } : {}
}

/**
 * Singleton HTTP client wrapping Axios for all QQQ API communication.
 *
 * Automatically attaches the `sessionUUID` cookie on every request via
 * `withCredentials: true` and intercepts 401 responses globally so that
 * the application can trigger a logout / redirect-to-login flow without
 * each call site having to handle it individually.
 */
class APIClient {
  /** Underlying Axios instance pre-configured with the QQQ base URL and credentials. */
  private client: AxiosInstance

  /**
   * Optional callback invoked when the server returns a 401 Unauthorized response.
   * Typically wired to the auth provider's logout / redirect-to-login function.
   */
  private unauthorizedCallback?: () => void

  /**
   * The session generation. `endSession` advances it and aborts every request of the old
   * one, so a response that would arrive after logout is never received: the browser drops
   * it (and its `Set-Cookie`), and a response already on its way is discarded.
   */
  private sessionEpoch = 0

  /** Aborts the current session generation's requests. */
  private sessionAbort = new AbortController()

  /** When this client last sent a request (epoch milliseconds); 0 before the first one. */
  private requestSentAt = 0

  /**
   * Creates the Axios instance and registers the global 401 response interceptor.
   */
  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      withCredentials: true, // Send sessionUUID cookie
      timeout: 30_000,
      // A LONG beyond 2^53 reaches the app as its exact digits (a string), not a rounded double.
      transformResponse: [
        (data: unknown) => (typeof data === 'string' ? quoteUnsafeIntegers(data) : data),
        ...(Array.isArray(axios.defaults.transformResponse) ? axios.defaults.transformResponse : axios.defaults.transformResponse ? [axios.defaults.transformResponse] : []),
      ],
      headers: {
        'Content-Type': 'application/json',
        ...userTimeZoneHeader(),
        ...CLIENT_CHANNEL_HEADER,
      },
    })

    // Every request belongs to the session generation it is sent in, and states how long ago
    // the user last did something when the server has a user inactivity timeout: this app
    // polls, and a request alone must not keep a session alive.
    this.client.interceptors.request.use((config: EpochConfig) => {
      config.qqqSessionEpoch = this.sessionEpoch
      const now = Date.now()
      this.requestSentAt = now
      for (const [name, value] of Object.entries(userActivityHeader(now))) config.headers.set(name, value)
      // state-changing requests prove they come from this app (the backend's CSRF guard)
      for (const [name, value] of Object.entries(csrfHeaders(config.method))) config.headers.set(name, value)
      const sessionSignal = this.sessionAbort.signal
      config.signal = config.signal ? anyAbortSignal([config.signal as AbortSignal, sessionSignal]) : sessionSignal
      return config
    })

    // Global 401 interceptor — triggers the re-authentication flow. Session calls
    // (manageSession, logout) report their own 401s to the auth provider instead.
    this.client.interceptors.response.use(
      (response) => {
        if (this.isStale(response.config)) throw this.discarded(response.config)
        return response
      },
      (error: AxiosError) => {
        if (this.isStale(error.config)) return Promise.reject(error instanceof CanceledError ? error : this.discarded(error.config))
        if (error.response?.status === 401 && this.unauthorizedCallback && !isSessionEndpoint(error.config?.url)) {
          this.unauthorizedCallback()
        }
        // Surface the backend's own explanation (e.g. "Permission denied.") instead of
        // axios' generic "Request failed with status code 403".
        const backendMessage = getErrorMessage(error, error.message)
        if (typeof backendMessage === 'string' && backendMessage.trim()) {
          error.message = backendMessage.trim()
        }
        return Promise.reject(error)
      }
    )
  }

  /**
   * Whether a request was sent in an ended session generation.
   *
   * @param config - The request's config.
   * @returns True when its generation has ended.
   */
  private isStale(config: EpochConfig | InternalAxiosRequestConfig | undefined): boolean {
    const epoch = (config as EpochConfig | undefined)?.qqqSessionEpoch
    return epoch !== undefined && epoch !== this.sessionEpoch
  }

  /**
   * The error a discarded response rejects with.
   *
   * @param config - The request's config.
   * @returns A cancellation, which callers already treat as "no result".
   */
  private discarded(config: InternalAxiosRequestConfig | undefined): CanceledError<unknown> {
    return new CanceledError('Response discarded: the session ended', config)
  }

  /**
   * Ends the current session generation: aborts every request still in flight and discards
   * any response of it that still arrives. Call before logging out, so no late response can
   * refresh the session cookie the logout expires, or change client auth state.
   */
  endSession(): void {
    this.sessionAbort.abort()
    this.sessionEpoch += 1
    this.sessionAbort = new AbortController()
  }

  /**
   * When this client last sent a request, so an active user on a quiet page can be noticed.
   *
   * @returns Epoch milliseconds; 0 before the first request.
   */
  lastRequestAt(): number {
    return this.requestSentAt
  }

  /**
   * The current session generation's abort signal, for requests made with `fetch` (streams).
   *
   * @returns The signal, aborted by `endSession`.
   */
  sessionSignal(): AbortSignal {
    return this.sessionAbort.signal
  }

  /**
   * Registers a callback to be invoked whenever the API returns a 401 Unauthorized response.
   *
   * The auth provider calls this during initialisation so that any unauthenticated
   * API response automatically triggers the logout / redirect flow.
   *
   * @param callback - Typically wired to the `AuthProvider`'s logout function so
   *   that a session timeout or expired cookie automatically triggers a redirect
   *   to the login page. Invoked automatically on HTTP 401 before the failed
   *   request's `Promise.reject` is propagated to the call site.
   */
  setUnauthorizedCallback(callback: () => void): void {
    this.unauthorizedCallback = callback
  }

  /**
   * Starts the re-authentication flow for a 401 received outside this client (streamed
   * `fetch` requests, which axios cannot make).
   */
  notifyUnauthorized(): void {
    this.unauthorizedCallback?.()
  }

  /**
   * Performs an HTTP GET request and returns the response body.
   *
   * On a 401 response the global unauthorized callback is invoked (typically
   * redirecting to the login page) before this promise rejects.
   *
   * @param url - Path relative to the API base URL (e.g. `/metaData`).
   * @param config - Optional Axios request configuration (query params, headers, etc.).
   * @returns The deserialized `response.data` typed as `T`. Rejects with an
   *   `AxiosError` on any non-2xx status; on 401 the auth redirect fires first.
   */
  async get<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.client.get<T>(url, config)
    return response.data
  }

  /**
   * Performs an HTTP POST request and returns the response body.
   *
   * On a 401 response the global unauthorized callback is invoked (typically
   * redirecting to the login page) before this promise rejects.
   *
   * @param url - Path relative to the API base URL.
   * @param data - Request body to serialize and send. Pass `FormData` for
   *   multipart uploads; pass a plain object for JSON bodies.
   * @param config - Optional Axios request configuration.
   * @returns The deserialized `response.data` typed as `T`. Rejects with an
   *   `AxiosError` on any non-2xx status; on 401 the auth redirect fires first.
   */
  async post<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.client.post<T>(url, data, config)
    return response.data
  }

  /**
   * Performs an HTTP PUT request and returns the response body.
   *
   * On a 401 response the global unauthorized callback is invoked (typically
   * redirecting to the login page) before this promise rejects.
   *
   * @param url - Path relative to the API base URL.
   * @param data - Request body to serialize and send. Pass `FormData` for
   *   multipart uploads; pass a plain object for JSON bodies.
   * @param config - Optional Axios request configuration.
   * @returns The deserialized `response.data` typed as `T`. Rejects with an
   *   `AxiosError` on any non-2xx status; on 401 the auth redirect fires first.
   */
  async put<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.client.put<T>(url, data, config)
    return response.data
  }

  /**
   * Performs an HTTP PATCH request and returns the response body.
   *
   * On a 401 response the global unauthorized callback is invoked (typically
   * redirecting to the login page) before this promise rejects.
   *
   * @param url - Path relative to the API base URL.
   * @param data - Request body to serialize and send. Pass `FormData` for
   *   multipart uploads; pass a plain object for JSON bodies.
   * @param config - Optional Axios request configuration.
   * @returns The deserialized `response.data` typed as `T`. Rejects with an
   *   `AxiosError` on any non-2xx status; on 401 the auth redirect fires first.
   */
  async patch<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.client.patch<T>(url, data, config)
    return response.data
  }

  /**
   * Performs an HTTP DELETE request and returns the response body.
   *
   * On a 401 response the global unauthorized callback is invoked (typically
   * redirecting to the login page) before this promise rejects.
   *
   * @param url - Path relative to the API base URL.
   * @param config - Optional Axios request configuration.
   * @returns The deserialized `response.data` typed as `T`. Rejects with an
   *   `AxiosError` on any non-2xx status; on 401 the auth redirect fires first.
   */
  async delete<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.client.delete<T>(url, config)
    return response.data
  }

  /**
   * Exposes the raw Axios instance for use-cases that require lower-level access
   * (e.g. MSW handler registration in tests).
   *
   * @returns The underlying `AxiosInstance`.
   */
  getInstance(): AxiosInstance {
    return this.client
  }
}

/** Shared singleton instance used by all API modules. */
const apiClient = new APIClient()
export default apiClient

/**
 * URL of a v1 API path for links the browser opens itself (file downloads), rather
 * than requests made through the client.
 *
 * @param path - Path relative to the API base URL, starting with `/` (e.g. `/table/person/1/photo/a.png`).
 * @returns The path under the configured API base URL (default `/qqq/v1`).
 */
export function apiUrl(path: string): string {
  return `${(apiClient.getInstance().defaults.baseURL ?? API_BASE_URL).replace(/\/+$/, '')}${path}`
}
