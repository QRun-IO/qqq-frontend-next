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

import type { QInstance, QWidgetMetaData } from '@/types'
import { ACCOUNT_MENU_LINKS_MAX, ACCOUNT_MENU_LINKS_WIDGET_TYPE, accountMenuLinkGroups, accountMenuLinkHref } from './account-menu-links'

/**
 * Instance metadata with the given widgets.
 *
 * @param widgets - Widgets by name.
 * @returns The metadata slice the reader takes.
 */
function instance(widgets: Record<string, Partial<QWidgetMetaData>>): Pick<QInstance, 'widgets'> {
  return { widgets: Object.fromEntries(Object.entries(widgets).map(([name, widget]) => [name, { name, label: name, hasPermission: true, ...widget }])) } as Pick<QInstance, 'widgets'>
}

const links = (...declared: unknown[]) => ({ type: ACCOUNT_MENU_LINKS_WIDGET_TYPE, label: 'Local tools', defaultValues: { links: declared } })

describe('accountMenuLinkHref', () => {
  it.each([
    ['https://mail.example.com/inbox?folder=1#top', 'https://mail.example.com/inbox?folder=1#top'],
    ['https://example.com', 'https://example.com/'],
    ['  https://example.com/a  ', 'https://example.com/a'],
    ['http://localhost:8025/', 'http://localhost:8025/'],
    ['http://LOCALHOST:8025', 'http://localhost:8025/'],
    ['http://127.0.0.1:15672/#/queues', 'http://127.0.0.1:15672/#/queues'],
    ['http://[::1]:9000/admin', 'http://[::1]:9000/admin'],
    ['https://localhost:8443/', 'https://localhost:8443/'],
  ])('allows %s', (declared, href) => {
    expect(accountMenuLinkHref(declared)).toBe(href)
  })

  it.each([
    ['plain http to another host', 'http://mail.example.com/'],
    ['http to a name that only starts like this machine', 'http://localhost.example.com/'],
    ['http to an address that only starts like this machine', 'http://127.0.0.1.example.com/'],
    ['http to another loopback spelling', 'http://127.0.0.2/'],
    ['http to a private address', 'http://192.168.1.10/'],
    ['a user name and password', 'https://admin:secret@id.example.com/'],
    ['a user name alone', 'https://admin@id.example.com/'],
    ['credentials on this machine', 'http://admin:secret@localhost:8025/'],
    ['a script', 'javascript:alert(1)'],
    ['a script with odd spelling', ' JaVaScRiPt:alert(1)'],
    ['a data URL', 'data:text/html,<script>alert(1)</script>'],
    ['a file', 'file:///etc/passwd'],
    ['another scheme', 'ftp://files.example.com/'],
    ['a relative path', '/app/person'],
    ['a protocol-relative URL', '//example.com/'],
    ['a bare host', 'example.com'],
    ['an empty string', ''],
    ['blank space', '   '],
    ['a number', 8025],
    ['nothing', undefined],
    ['an object', { href: 'https://example.com/' }],
  ])('refuses %s', (_what, declared) => {
    expect(accountMenuLinkHref(declared)).toBeUndefined()
  })
})

describe('accountMenuLinkGroups', () => {
  it('reads a declared group: label, links in order, and well-formed icon names', () => {
    const groups = accountMenuLinkGroups(instance({
      localTools: links(
        { label: 'Mail inbox', url: 'http://localhost:8025/', icon: 'mail' },
        { label: '  Identity provider  ', url: 'https://id.example.com/admin/' },
        { label: 'Message broker', url: 'http://127.0.0.1:15672/', icon: '<svg onload=alert(1)>' },
      ),
    }))
    expect(groups).toEqual([{
      name: 'localTools',
      label: 'Local tools',
      links: [
        { label: 'Mail inbox', href: 'http://localhost:8025/', icon: 'mail' },
        { label: 'Identity provider', href: 'https://id.example.com/admin/' },
        { label: 'Message broker', href: 'http://127.0.0.1:15672/' },
      ],
    }])
  })

  it('is empty when the application declares nothing, and before metadata loads', () => {
    expect(accountMenuLinkGroups(undefined)).toEqual([])
    expect(accountMenuLinkGroups({ widgets: {} })).toEqual([])
    expect(accountMenuLinkGroups(instance({ chart: { type: 'chart', defaultValues: { links: [{ label: 'x', url: 'https://example.com/' }] } } }))).toEqual([])
  })

  it('drops every link that is not a label and an allowed URL, and keeps the rest', () => {
    const [group] = accountMenuLinkGroups(instance({
      tools: links(
        { label: 'Good', url: 'https://example.com/' },
        { label: 'Plain http', url: 'http://example.com/' },
        { label: 'Script', url: 'javascript:alert(1)' },
        { label: 'Credentials', url: 'https://user:pw@example.com/' },
        { label: '', url: 'https://example.com/' },
        { label: '   ', url: 'https://example.com/' },
        { url: 'https://example.com/' },
        { label: 'No address' },
        { label: { text: 'Object' }, url: 'https://example.com/' },
        'https://example.com/',
        null,
        ['Array', 'https://example.com/'],
        { label: 'Also good', url: 'http://[::1]:3000/' },
      ),
    }))
    expect(group.links.map((link) => link.label)).toEqual(['Good', 'Also good'])
  })

  it('shows no group that is left without links, is hidden by permission, or is malformed', () => {
    expect(accountMenuLinkGroups(instance({
      empty: links(),
      allBad: links({ label: 'Script', url: 'javascript:alert(1)' }),
      denied: { ...links({ label: 'Good', url: 'https://example.com/' }), hasPermission: false },
      notAList: { type: ACCOUNT_MENU_LINKS_WIDGET_TYPE, defaultValues: { links: { label: 'Good', url: 'https://example.com/' } } },
      aString: { type: ACCOUNT_MENU_LINKS_WIDGET_TYPE, defaultValues: { links: '[{"label":"Good","url":"https://example.com/"}]' } },
      noValues: { type: ACCOUNT_MENU_LINKS_WIDGET_TYPE },
    }))).toEqual([])
  })

  it('keeps several groups in metadata order, names a group without a label, and caps a long one', () => {
    const many = Array.from({ length: ACCOUNT_MENU_LINKS_MAX + 5 }, (_, index) => ({ label: `Tool ${index + 1}`, url: `https://example.com/${index + 1}` }))
    const groups = accountMenuLinkGroups(instance({
      second: { ...links({ label: 'B', url: 'https://example.com/b' }), label: 'Second' },
      first: { ...links(...many), label: '   ' },
    }))
    expect(groups.map((group) => [group.name, group.label, group.links.length])).toEqual([['second', 'Second', 1], ['first', 'Links', ACCOUNT_MENU_LINKS_MAX]])
    expect(groups[1].links.at(-1)?.label).toBe(`Tool ${ACCOUNT_MENU_LINKS_MAX}`)
  })

  it('shortens an overlong label instead of trusting it', () => {
    const [group] = accountMenuLinkGroups(instance({ tools: links({ label: 'x'.repeat(500), url: 'https://example.com/' }) }))
    expect(group.links[0].label).toHaveLength(80)
  })
})
