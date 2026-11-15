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

import { describe, expect, it } from 'vitest'

import { backoffDelay } from './backoff'

const limits = { baseMs: 5_000, maxMs: 60_000 }

describe('backoffDelay', () => {
  it('doubles its ceiling per failure, up to the maximum', () => {
    const ceilings = [1, 2, 3, 4, 5, 6, 50].map((failures) => backoffDelay(failures, { ...limits, random: () => 1 }))
    expect(ceilings).toEqual([5_000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000])
  })

  it('waits between half the ceiling and the ceiling', () => {
    expect(backoffDelay(3, { ...limits, random: () => 0 })).toBe(10_000)
    expect(backoffDelay(3, { ...limits, random: () => 0.5 })).toBe(15_000)
    expect(backoffDelay(3, { ...limits, random: () => 0.999 })).toBeLessThanOrEqual(20_000)
  })

  it('spreads clients that failed at the same moment', () => {
    const waits = new Set(Array.from({ length: 50 }, () => backoffDelay(4, limits)))
    expect(waits.size).toBeGreaterThan(10)
    for (const wait of waits) {
      expect(wait).toBeGreaterThanOrEqual(20_000)
      expect(wait).toBeLessThanOrEqual(40_000)
    }
  })

  it('treats no failure yet like the first', () => {
    expect(backoffDelay(0, { ...limits, random: () => 1 })).toBe(5_000)
  })
})
