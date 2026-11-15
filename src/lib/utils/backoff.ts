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
 * @file backoff — how long a background request waits before it tries again after failing.
 */

/** Limits of a backoff. */
export interface BackoffOptions {
  /** Ceiling of the wait after the first failure, in milliseconds. */
  baseMs: number
  /** Ceiling of any wait, in milliseconds. */
  maxMs: number
  /** Source of randomness in `[0, 1)`; `Math.random` unless a test fixes it. */
  random?: () => number
}

/**
 * The wait before the next attempt, after `failures` consecutive failures: a ceiling that doubles
 * per failure from `baseMs` up to `maxMs`, of which half is fixed and half is random ("equal
 * jitter"). The random half spreads out clients that all failed at the same moment (a server
 * restart), so they do not all return at the same moment.
 *
 * @param failures - Consecutive failures so far (1 after the first).
 * @param options - See {@link BackoffOptions}.
 * @returns Milliseconds, between half the ceiling and the ceiling.
 */
export function backoffDelay(failures: number, { baseMs, maxMs, random = Math.random }: BackoffOptions): number {
  const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, Math.min(failures, 31) - 1))
  return Math.round(ceiling / 2 + random() * (ceiling / 2))
}
