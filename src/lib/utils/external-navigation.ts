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
 * @file external-navigation — leaving the dashboard for another site, such as the consent
 * page of a service the user is connecting. An address is something to go to, never text to
 * show: a backend answer that is only an address is recognized here and opened.
 */

/**
 * The address a backend answer names when the answer is nothing but one absolute `https:`
 * address: no other words, no whitespace, no credentials in it. A sentence that merely
 * contains an address is an ordinary message and is not matched.
 *
 * @param text - The backend's answer (an action result message, for example).
 * @returns The address exactly as sent, or `null` when the answer is anything else.
 */
export function continuationUrl(text: string | null | undefined): string | null {
  const address = text?.trim()
  if (!address || /\s/.test(address) || !/^https:\/\//i.test(address)) return null
  try {
    const url = new URL(address)
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? address : null
  } catch {
    return null
  }
}

/**
 * Sends the browser to another site in this tab, so the site can return the user here.
 *
 * @param url - An absolute address (see {@link continuationUrl}).
 */
export function leaveTo(url: string): void {
  window.location.assign(url)
}
