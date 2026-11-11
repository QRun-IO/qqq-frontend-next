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
import { continuationUrl } from './external-navigation'

const AUTHORIZE =
  'https://slack.com/oauth/v2/authorize?client_id=1.2&scope=&user_scope=chat%3Awrite&redirect_uri=https%3A%2F%2Fapp.example.test%2Fqqq%2Fhooks%2Fslack%2Foauth%2Fcallback&state=abc.def'

it('recognizes an answer that is only an absolute https address, and returns it unchanged', () => {
  expect(continuationUrl(AUTHORIZE)).toBe(AUTHORIZE)
  expect(continuationUrl(`  ${AUTHORIZE}\n`)).toBe(AUTHORIZE)
})

it.each([
  ['an ordinary message', 'Slack disconnected.'],
  ['a sentence that contains an address', `Open ${AUTHORIZE}`],
  ['two addresses', `${AUTHORIZE} ${AUTHORIZE}`],
  ['plain http', 'http://slack.com/oauth/v2/authorize'],
  ['a script address', 'javascript:alert(1)'],
  ['a data address', 'data:text/html,<p>x</p>'],
  ['a protocol-relative address', '//slack.com/oauth'],
  ['a local path', '/app/preferences'],
  ['credentials in the address', 'https://user:secret@slack.com/oauth'],
  ['no host', 'https://'],
  ['an empty answer', ''],
  ['no answer', undefined],
])('leaves %s as a message', (_name, text) => {
  expect(continuationUrl(text)).toBeNull()
})
