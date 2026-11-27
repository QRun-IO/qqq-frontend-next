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

import { parseJsonKeepingLongs, quoteUnsafeIntegers } from './json-long'

describe('json-long', () => {
  it('keeps an integer above 2^53 as its exact digits', () => {
    expect(parseJsonKeepingLongs('{"values":{"id":9007199254740993,"n":-9223372036854775807}}')).toEqual({
      values: { id: '9007199254740993', n: '-9223372036854775807' },
    })
  })

  it('leaves safe integers, fractions, exponents and strings alone', () => {
    const text = '{"a":9007199254740991,"b":1234567890123456.5,"c":1.2345678901234567e30,"d":"9007199254740993","e":[1,2]}'
    expect(parseJsonKeepingLongs(text)).toEqual(JSON.parse(text))
  })

  it('ignores digits inside strings with escaped quotes', () => {
    const text = '{"a":"say \\"9007199254740993\\" 9007199254740993","b":9007199254740993}'
    expect(parseJsonKeepingLongs(text)).toEqual({ a: 'say "9007199254740993" 9007199254740993', b: '9007199254740993' })
  })

  it('returns text without a long digit run unchanged', () => {
    const text = '{"a":1}'
    expect(quoteUnsafeIntegers(text)).toBe(text)
  })

  it('does not quote a long safe-magnitude integer written with 16 digits', () => {
    expect(parseJsonKeepingLongs('{"a":1000000000000000}')).toEqual({ a: 1_000_000_000_000_000 })
  })
})
