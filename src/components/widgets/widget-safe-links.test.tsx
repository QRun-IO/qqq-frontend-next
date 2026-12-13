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

import React from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'

import { WidgetLink } from './QqqStatisticsWidgets'
import { QuickLinksWidget } from './QuickLinksWidget'

/** Urls a widget payload may carry that must never become a link (A-5 / A-20). */
const UNSAFE_URLS = [
  'javascript:alert(1)',
  '\tjavascript:alert(1)',
  'java\nscript:alert(1)',
  'jav\tascript:alert(1)',
  ' JavaScript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  '//evil.example/x',
  '/\\evil.example',
  '\\\\evil.example',
  'https://user:pass@evil.example/',
  '/app/person\n',
]

describe('WidgetLink (statistics widgets, A-5 / A-20)', () => {
  it('renders an in-app link with the canonical same-origin path', () => {
    render(<WidgetLink href="/app/a/../person?x=1" qqqId="l">5</WidgetLink>)
    const link = screen.getByRole('link', { name: '5' })
    expect(link).toHaveAttribute('href', '/app/person?x=1')
    expect(link).not.toHaveAttribute('target')
  })

  it('opens another http(s) site in a new tab with the canonical absolute url', () => {
    render(<WidgetLink href="https://docs.example.com/a b">docs</WidgetLink>)
    const link = screen.getByRole('link', { name: 'docs' })
    expect(link).toHaveAttribute('href', 'https://docs.example.com/a%20b')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it.each(UNSAFE_URLS)('renders %j as plain text, never as a link', (href) => {
    const { container } = render(<WidgetLink href={href} qqqId="refused">count</WidgetLink>)
    expect(screen.queryByRole('link')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
    expect(container.querySelector('[data-qqq-id="refused"]')).toHaveTextContent('count')
  })
})

describe('QuickLinksWidget (A-5 / A-20)', () => {
  it('links only validated urls and renders refused ones as plain text', () => {
    const links = [
      { label: 'Home', url: '/app/./home' },
      { label: 'Docs', url: 'https://docs.example.com/guide' },
      ...UNSAFE_URLS.map((url, index) => ({ label: `Bad ${index}`, url })),
    ]
    const { container } = render(<QuickLinksWidget widgetName="ql" data={{ type: 'quickLinks', links }} />)

    const home = screen.getByRole('link', { name: 'Home' })
    expect(home).toHaveAttribute('href', '/app/home')
    expect(home).not.toHaveAttribute('target')

    const docs = screen.getByRole('link', { name: 'Docs (opens in new tab)' })
    expect(docs).toHaveAttribute('href', 'https://docs.example.com/guide')
    expect(docs).toHaveAttribute('target', '_blank')
    expect(docs).toHaveAttribute('rel', 'noopener noreferrer')

    expect(container.querySelectorAll('a')).toHaveLength(2)
    UNSAFE_URLS.forEach((_url, index) => {
      const refused = container.querySelector(`[data-qqq-id="quick-link-ql-${index + 2}"]`)
      expect(refused?.tagName).toBe('SPAN')
      expect(refused).toHaveAttribute('data-qqq-link-refused', 'true')
      expect(refused).toHaveTextContent(`Bad ${index}`)
    })
  })

  it('treats a same-origin absolute url as in-app and never opens it in a new tab', () => {
    render(<QuickLinksWidget widgetName="ql2" data={{ type: 'quickLinks', links: [{ label: 'Self', url: `${window.location.origin}/app/pet` }] }} />)
    const link = screen.getByRole('link', { name: 'Self' })
    expect(link).toHaveAttribute('href', '/app/pet')
    expect(link).not.toHaveAttribute('target')
  })
})
