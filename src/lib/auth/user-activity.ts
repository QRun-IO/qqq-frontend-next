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
 * @file User activity for automatic logoff (UI API 1.12.0).
 *
 * A request is not a user action: this app polls. When the server has a user inactivity
 * timeout, only what the user does (a key, a pointer, a touch, a wheel) keeps the session
 * alive. This module remembers when that last happened, shares it between the tabs of one
 * browser (they share the session), and states it to the server on every request as
 * `X-QQQ-User-Activity-Age`.
 */

/** The request header that states the age of the last user action, in whole seconds. */
export const USER_ACTIVITY_AGE_HEADER = 'X-QQQ-User-Activity-Age'

/** Where the tabs of one browser share the time of the last user action (epoch milliseconds). */
export const USER_ACTIVITY_STORAGE_KEY = 'qqq.lastUserActivityAt'

/** Session storage flag the login page reads to say the user was signed out for inactivity. */
export const INACTIVITY_SIGN_OUT_FLAG = 'qqq.signedOutForInactivity'

/** How long before the logoff the user is warned, in seconds. */
export const INACTIVITY_WARNING_SECONDS = 60

/** Events that are a user action. Pointer movement counts; it is written at most once a second. */
const USER_ACTION_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const

/** Shared storage is written at most this often, in milliseconds. */
const SHARE_INTERVAL_MS = 1000

let timeoutSeconds: number | null = null
let lastActivityAt = 0
let lastSharedAt = 0

/**
 * Reads the time of the last user action another tab shared.
 *
 * @returns Epoch milliseconds, or 0 when nothing usable is stored.
 */
function sharedActivityAt(): number {
  try {
    const value = Number(window.localStorage.getItem(USER_ACTIVITY_STORAGE_KEY))
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

/**
 * Sets the server's user inactivity timeout, from the authentication metadata.
 *
 * @param seconds - The timeout in seconds; anything but a positive number switches it off.
 */
export function setUserInactivityTimeout(seconds: number | null | undefined): void {
  timeoutSeconds = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : null
}

/**
 * The server's user inactivity timeout.
 *
 * @returns Seconds, or null when the server has none.
 */
export function userInactivityTimeout(): number | null {
  return timeoutSeconds
}

/**
 * Records a user action. Call it from a real user event, a sign-in or a page load, never
 * from a timer or a response.
 *
 * @param now - The time of the action (epoch milliseconds).
 */
export function recordUserActivity(now: number = Date.now()): void {
  if (now > lastActivityAt) lastActivityAt = now
  if (now - lastSharedAt < SHARE_INTERVAL_MS) return
  lastSharedAt = now
  try {
    window.localStorage.setItem(USER_ACTIVITY_STORAGE_KEY, String(lastActivityAt))
  } catch {
    // storage is unavailable: this tab still knows its own activity
  }
}

/**
 * The time of the last user action in any tab of this browser.
 *
 * @returns Epoch milliseconds; 0 when none was ever seen.
 */
export function lastUserActivityAt(): number {
  return Math.max(lastActivityAt, typeof window === 'undefined' ? 0 : sharedActivityAt())
}

/**
 * How long ago the user last did something.
 *
 * @param now - The current time (epoch milliseconds).
 * @returns Whole seconds, never negative.
 */
export function userActivityAgeSeconds(now: number = Date.now()): number {
  return Math.max(0, Math.floor((now - lastUserActivityAt()) / 1000))
}

/**
 * The header that states the user's activity to the server, for every request of a session.
 *
 * @param now - The current time (epoch milliseconds).
 * @returns The header, or nothing when the server has no user inactivity timeout.
 */
export function userActivityHeader(now: number = Date.now()): Record<string, string> {
  return timeoutSeconds === null ? {} : { [USER_ACTIVITY_AGE_HEADER]: String(userActivityAgeSeconds(now)) }
}

/**
 * Starts listening for user actions in this tab. Loading the page is one.
 *
 * @returns A function that stops listening.
 */
export function startUserActivityTracking(): () => void {
  recordUserActivity()
  /** Records the event as a user action. */
  const onUserAction = () => {
    recordUserActivity()
  }
  for (const type of USER_ACTION_EVENTS) window.addEventListener(type, onUserAction, { capture: true, passive: true })
  return () => {
    for (const type of USER_ACTION_EVENTS) window.removeEventListener(type, onUserAction, { capture: true })
  }
}

/**
 * Forgets everything; for tests.
 */
export function resetUserActivityForTests(): void {
  timeoutSeconds = null
  lastActivityAt = 0
  lastSharedAt = 0
}
