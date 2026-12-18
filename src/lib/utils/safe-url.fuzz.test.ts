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
import { expect, it } from 'vitest'
import { toSafeUrl } from './safe-url'

const base = 'https://app.example.test/app/orders/1'
const atoms = ['A', '9', '.', '/', '#', ':', '@', '?', '%', '%2e', '%2f', ' ', '東', 'é', '0']
const invalid = ['\t', '\r', '\n', '\0', '\x7f', '\\']
const seed = 20261217

/** Exercise the production widget URL validator with replayable generated input. */
it('preserves the navigation origin and rejects unsafe widget destinations', () => {
  let state = seed
  const pick = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state / 2 ** 32) * n)
  }

  const budget = process.env.QQQ_LONG_FUZZ === '1' ? 20000 : 512
  for (let index = 0; index < budget; index++) {
    const value = Array.from({ length: pick(48) }, () => atoms[pick(atoms.length)]).join('')
    const replay = 'seed ' + seed + ', case ' + index
    const suffix = encodeURIComponent(value)
    const internal = '/app/orders?key=' + suffix
    expect(toSafeUrl(internal, base), replay).toEqual({ kind: 'internal', href: internal })
    const external = 'https://reports.example.test/?key=' + suffix
    expect(toSafeUrl(external, base), replay).toEqual({ kind: 'external', href: external })
    const rejected = [
      '//' + value, 'javascript:' + value, 'https://user@reports.example.test/' + suffix,
      '/.//reports.example.test/' + suffix, '/app/' + invalid[pick(invalid.length)] + value,
    ]
    for (const raw of rejected) expect(toSafeUrl(raw, base), replay).toBeNull()

    const candidate = toSafeUrl(value, base)
    if (!candidate) continue
    const resolved = new URL(candidate.href, base)
    expect(resolved.protocol, replay).toMatch(/^https?:$/)
    expect(resolved.username + resolved.password, replay).toBe('')
    expect(resolved.origin === new URL(base).origin, replay).toBe(candidate.kind === 'internal')
  }
}, 60000)
