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

import { afterEach, describe, expect, it, vi } from 'vitest'
import { hasControlCharacters, isLoopbackHost, navigateToSafeUrl, parseSecureProviderUrl, toSafeUrl } from './safe-url'

const BASE = 'https://app.example.test/app/person/1'

describe('toSafeUrl (A-5 / A-20)', () => {
  it('returns a same-origin canonical path for in-app urls', () => {
    expect(toSafeUrl('/app/person?id=1#audit', BASE)).toEqual({ kind: 'internal', href: '/app/person?id=1#audit' })
    expect(toSafeUrl('  /app/pet  ', BASE)).toEqual({ kind: 'internal', href: '/app/pet' })
    expect(toSafeUrl('/app/a/../b/./c', BASE)).toEqual({ kind: 'internal', href: '/app/b/c' })
    // relative paths resolve against the trusted base, never against a payload-chosen origin
    expect(toSafeUrl('2', BASE)).toEqual({ kind: 'internal', href: '/app/person/2' })
    // an absolute url on the page's own origin is internal too
    expect(toSafeUrl('https://app.example.test/app/x?y=1', BASE)).toEqual({ kind: 'internal', href: '/app/x?y=1' })
  })

  it('returns the canonical absolute url for other http(s) sites', () => {
    expect(toSafeUrl('https://docs.example.com/a b', BASE)).toEqual({ kind: 'external', href: 'https://docs.example.com/a%20b' })
    expect(toSafeUrl('HTTP://Docs.Example.com', BASE)).toEqual({ kind: 'external', href: 'http://docs.example.com/' })
  })

  it.each([
    ['a leading tab', '\tjavascript:alert(1)'],
    ['an embedded newline in the scheme', 'java\nscript:alert(1)'],
    ['an embedded carriage return', 'java\rscript:alert(1)'],
    ['an embedded tab', 'jav\tascript:alert(1)'],
    ['a NUL', '/app\u0000/x'],
    ['a DEL', '/app/\u007Fx'],
    ['a unit separator', '\u001F/app/x'],
    ['a newline in an otherwise safe path', '/app/person\n'],
    ['a tab in an https url', 'https://exa\tmple.com/'],
  ])('rejects %s before parsing', (_label, value) => {
    expect(hasControlCharacters(value)).toBe(true)
    expect(toSafeUrl(value, BASE)).toBeNull()
  })

  it.each([
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'mailto:ops@example.com',
    'tel:+15555550100',
    'file:///etc/passwd',
    'blob:https://app.example.test/1',
    'ftp://example.com/x',
  ])('rejects the non-http(s) scheme in %s', (value) => {
    expect(toSafeUrl(value, BASE)).toBeNull()
  })

  it.each([
    '//evil.example/x',
    '  //evil.example',
    '/\\evil.example',
    '\\\\evil.example',
    '\\/evil.example',
    '/app\\..\\x',
    'https:\\\\evil.example',
  ])('rejects protocol-relative and backslash url %s', (value) => {
    expect(toSafeUrl(value, BASE)).toBeNull()
  })

  it('rejects a path that dot-segment resolution collapses to //host', () => {
    expect(toSafeUrl('/.//evil.example/x', BASE)).toBeNull()
    expect(toSafeUrl('/app/..//evil.example', BASE)).toBeNull()
  })

  it('rejects userinfo, empty and non-string values', () => {
    expect(toSafeUrl('https://user:pass@example.com/', BASE)).toBeNull()
    expect(toSafeUrl('https://user@example.com/', BASE)).toBeNull()
    expect(toSafeUrl('https://app.example.test@evil.example/', BASE)).toBeNull()
    for (const value of ['', '   ', undefined, null, 42, {}, ['x']]) {
      expect(toSafeUrl(value, BASE)).toBeNull()
    }
  })

  it('defaults the trusted base to the current page', () => {
    expect(toSafeUrl('/app/person')).toEqual({ kind: 'internal', href: '/app/person' })
    expect(toSafeUrl(`${window.location.origin}/app/pet`)).toEqual({ kind: 'internal', href: '/app/pet' })
  })
})

describe('navigateToSafeUrl', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('pushes only the canonical internal path, and never follows a refused url', () => {
    const push = vi.fn()
    expect(navigateToSafeUrl('/app/a/../person', push, BASE)).toBe(true)
    expect(push).toHaveBeenCalledWith('/app/person')
    push.mockReset()
    for (const unsafe of ['\tjavascript:alert(1)', 'java\nscript:alert(1)', '//evil.example', 'data:text/html,x']) {
      expect(navigateToSafeUrl(unsafe, push, BASE)).toBe(false)
    }
    expect(push).not.toHaveBeenCalled()
  })

  it('leaves the app with the canonical absolute url for other sites', () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, origin: window.location.origin, href: window.location.href, assign })
    const push = vi.fn()
    expect(navigateToSafeUrl('https://docs.example.com/a b', push, BASE)).toBe(true)
    expect(assign).toHaveBeenCalledWith('https://docs.example.com/a%20b')
    expect(push).not.toHaveBeenCalled()
  })
})

describe('parseSecureProviderUrl (A-15)', () => {
  it('accepts https anywhere and http only on loopback hosts', () => {
    expect(parseSecureProviderUrl('https://idp.example/logout')?.href).toBe('https://idp.example/logout')
    for (const loopback of ['http://localhost:8080/logout', 'http://127.0.0.1/logout', 'http://[::1]:9000/logout']) {
      expect(parseSecureProviderUrl(loopback)?.href).toBe(loopback)
    }
    expect(parseSecureProviderUrl('http://idp.example/logout')).toBeNull()
    expect(parseSecureProviderUrl('http://localhost.evil.example/logout')).toBeNull()
    expect(parseSecureProviderUrl('http://127.0.0.2/logout')).toBeNull()
  })

  it('rejects credentials, control characters, backslashes, relative and other-scheme urls', () => {
    for (const bad of [
      'https://user:pass@idp.example/logout',
      'https://user@idp.example/logout',
      'http://user:pass@localhost/logout',
      '\thttps://idp.example/logout',
      'https://idp.example/log\nout',
      'https://idp.example\\@evil.example/',
      '/logout',
      '//idp.example/logout',
      'javascript:alert(1)',
      'data:text/html,x',
      '',
      42,
      null,
    ]) {
      expect(parseSecureProviderUrl(bad)).toBeNull()
    }
  })

  it('recognizes loopback host names', () => {
    expect(isLoopbackHost('localhost')).toBe(true)
    expect(isLoopbackHost('LOCALHOST')).toBe(true)
    expect(isLoopbackHost('[::1]')).toBe(true)
    expect(isLoopbackHost('127.0.0.1')).toBe(true)
    expect(isLoopbackHost('example.com')).toBe(false)
  })
})
