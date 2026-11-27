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
 * @file json-long — keeps integers beyond 2^53 exact when a JSON response is parsed.
 *
 * `JSON.parse` turns a LONG such as 9007199254740993 into the nearest double
 * (9007199254740992), so an edit form would prefill, and then save, a different number
 * (QRun-IO/qqq#1031). The response text is rewritten before parsing so only those unsafe
 * integer literals become strings of their exact digits; everything else parses as before.
 */

/** A run of 16 or more digits is the only text that can hold an integer beyond 2^53. */
const LONG_DIGIT_RUN = /\d{16,}/

/** A JSON number token, matched at the scan position. */
const NUMBER_TOKEN = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y

/**
 * Rewrites every integer literal of a JSON text that a double cannot hold exactly as a
 * string of the same digits. Strings, safe integers, fractions and exponents are untouched.
 *
 * @param text - A JSON text (any other text is returned unchanged when it holds no long digit run).
 * @returns The text with unsafe integer literals quoted.
 */
export function quoteUnsafeIntegers(text: string): string {
  if (!LONG_DIGIT_RUN.test(text)) return text
  let out = ''
  let index = 0
  let copiedFrom = 0
  while (index < text.length) {
    const character = text[index] as string
    if (character === '"') {
      index = endOfString(text, index)
      continue
    }
    if (character === '-' || (character >= '0' && character <= '9')) {
      NUMBER_TOKEN.lastIndex = index
      const match = NUMBER_TOKEN.exec(text)
      if (match) {
        const token = match[0]
        if (/^-?\d{16,}$/.test(token) && !Number.isSafeInteger(Number(token))) {
          out += text.slice(copiedFrom, index) + '"' + token + '"'
          copiedFrom = index + token.length
        }
        index += token.length
        continue
      }
    }
    index += 1
  }
  return out + text.slice(copiedFrom)
}

/**
 * The index just after the string literal that starts at `start`.
 *
 * @param text - The JSON text.
 * @param start - Index of the opening quote.
 * @returns The index after the closing quote (the end of the text when unterminated).
 */
function endOfString(text: string, start: number): number {
  let index = start + 1
  while (index < text.length) {
    const character = text[index]
    if (character === '\\') index += 2
    else if (character === '"') return index + 1
    else index += 1
  }
  return text.length
}

/**
 * Parses JSON keeping integers beyond 2^53 as exact digit strings.
 *
 * @param text - The JSON text.
 * @returns The parsed value.
 * @throws SyntaxError when `text` is not JSON.
 */
export function parseJsonKeepingLongs(text: string): unknown {
  return JSON.parse(quoteUnsafeIntegers(text))
}
