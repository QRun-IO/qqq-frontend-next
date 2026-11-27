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

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  USER_ACTIVITY_AGE_HEADER,
  USER_ACTIVITY_STORAGE_KEY,
  lastUserActivityAt,
  recordUserActivity,
  resetUserActivityForTests,
  setUserInactivityTimeout,
  startUserActivityTracking,
  userActivityAgeSeconds,
  userActivityHeader,
  userInactivityTimeout,
} from './user-activity'

const T0 = 1_800_000_000_000

describe('user activity (automatic logoff)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetUserActivityForTests()
  })

  afterEach(() => {
    resetUserActivityForTests()
  })

  it('states nothing unless the server has a user inactivity timeout', () => {
    recordUserActivity(T0)
    expect(userInactivityTimeout()).toBeNull()
    expect(userActivityHeader(T0 + 5000)).toEqual({})
    for (const off of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      setUserInactivityTimeout(off)
      expect(userInactivityTimeout()).toBeNull()
    }
    setUserInactivityTimeout(900.9)
    expect(userInactivityTimeout()).toBe(900)
    expect(userActivityHeader(T0 + 5000)).toEqual({ [USER_ACTIVITY_AGE_HEADER]: '5' })
    expect(USER_ACTIVITY_AGE_HEADER).toBe('X-QQQ-User-Activity-Age')
  })

  it('states the age of the last user action in whole seconds, never negative', () => {
    recordUserActivity(T0)
    expect(userActivityAgeSeconds(T0)).toBe(0)
    expect(userActivityAgeSeconds(T0 + 999)).toBe(0)
    expect(userActivityAgeSeconds(T0 + 61_500)).toBe(61)
    expect(userActivityAgeSeconds(T0 - 10_000)).toBe(0)
    // an earlier action never moves the time backward
    recordUserActivity(T0 - 60_000)
    expect(lastUserActivityAt()).toBe(T0)
  })

  it('shares the last user action with the other tabs of the browser, at most once a second', () => {
    recordUserActivity(T0)
    expect(window.localStorage.getItem(USER_ACTIVITY_STORAGE_KEY)).toBe(String(T0))
    recordUserActivity(T0 + 400)
    expect(window.localStorage.getItem(USER_ACTIVITY_STORAGE_KEY)).toBe(String(T0))
    expect(lastUserActivityAt()).toBe(T0 + 400)
    recordUserActivity(T0 + 1200)
    expect(window.localStorage.getItem(USER_ACTIVITY_STORAGE_KEY)).toBe(String(T0 + 1200))

    // another tab was used later: this tab sees it
    window.localStorage.setItem(USER_ACTIVITY_STORAGE_KEY, String(T0 + 30_000))
    expect(lastUserActivityAt()).toBe(T0 + 30_000)
    expect(userActivityAgeSeconds(T0 + 40_000)).toBe(10)

    // nonsense in storage is ignored
    window.localStorage.setItem(USER_ACTIVITY_STORAGE_KEY, 'soon')
    expect(lastUserActivityAt()).toBe(T0 + 1200)
  })

  it('counts keys, pointers, touches and the wheel, and nothing else, as user actions', () => {
    const stop = startUserActivityTracking()
    const loaded = lastUserActivityAt()
    expect(loaded).toBeGreaterThan(0)

    resetUserActivityForTests()
    window.localStorage.clear()
    for (const type of ['focus', 'visibilitychange', 'message', 'storage', 'load']) {
      window.dispatchEvent(new Event(type))
    }
    expect(lastUserActivityAt()).toBe(0)

    for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart']) {
      resetUserActivityForTests()
      window.localStorage.clear()
      document.body.dispatchEvent(new Event(type, { bubbles: true }))
      expect(lastUserActivityAt(), type).toBeGreaterThan(0)
    }

    stop()
    resetUserActivityForTests()
    window.localStorage.clear()
    document.body.dispatchEvent(new Event('keydown', { bubbles: true }))
    expect(lastUserActivityAt()).toBe(0)
  })
})
