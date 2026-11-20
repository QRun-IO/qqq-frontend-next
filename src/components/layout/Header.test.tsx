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

// The header's two sides: the breadcrumb and the controls. Whether they stay apart is a matter of
// layout and is measured in a browser (tests/e2e/breadcrumb-long-segment.spec.ts); these tests
// pin the rules that layout is built from, so that a change to one of them fails here first.

import React from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/person/a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086',
  useSearchParams: () => new URLSearchParams(''),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))
vi.mock('@/components/jobs/JobsHeaderButton', () => ({
  JobsHeaderButton: () => <button type="button" data-qqq-id="button-jobs">Jobs</button>,
}))

import Header from './Header'

beforeEach(() => vi.stubGlobal('ResizeObserver', class {
  observe() {}
  disconnect() {}
}))
afterEach(() => vi.unstubAllGlobals())

/**
 * Draws the header as the dashboard does, with every optional control.
 *
 * @param onSearchOpen - Called when search is asked for.
 * @returns The header element.
 */
function draw(onSearchOpen = vi.fn()) {
  render(
    <Header
      onSearchOpen={onSearchOpen}
      pathToLabelMap={{ '/app/person': 'Person' }}
      assistantButton={<button type="button">Ask</button>}
      notificationsButton={<button type="button">Notifications</button>}
      helpMenu={<button type="button">Help</button>}
      accountMenu={<button type="button">Account</button>}
    />
  )
  return screen.getByRole('banner')
}

describe('Header', () => {
  it('gives the breadcrumb a side that shrinks, and the controls a side that holds them', () => {
    const header = draw()
    const [left, controls] = Array.from(header.children) as HTMLElement[]
    expect(header.children).toHaveLength(2)

    // the breadcrumb's side takes what is left and may shrink to nothing: its labels are cut, or wrap
    expect(left).toHaveClass('min-w-0', 'flex-1')
    expect(within(left).getByRole('navigation', { name: 'Breadcrumb' })).toHaveClass('min-w-0', 'flex-1')

    // The controls' side shares the row from 768 px but is never narrower than what it holds: with
    // a `min-w-0` it was half the row whatever it held, and its right-aligned controls spilled out
    // of its left edge, over the breadcrumb.
    expect(controls).toHaveAttribute('data-qqq-id', 'header-controls')
    expect(controls).toHaveClass('md:flex-1', 'md:justify-end')
    expect(controls.className).not.toMatch(/min-w-0|overflow/)
  })

  it('lets the search field alone give way, down to its icon, and keeps every other control its size', () => {
    const header = draw()
    const controls = header.querySelector('[data-qqq-id="header-controls"]') as HTMLElement
    const search = within(controls).getByRole('button', { name: 'Search or jump to' })
    // as wide as its side allows, at most 560 px, and the one control that shrinks
    expect(search).toHaveClass('md:w-full', 'md:max-w-[560px]', 'md:shrink', 'min-w-10')
    // its placeholder fills the field but asks for no room of its own, and is cut when the field is narrow
    const placeholder = within(search).getByText('Search or jump to…')
    expect(placeholder).toHaveClass('w-0', 'flex-1', 'truncate')
    expect(search.querySelector('svg')).toHaveClass('shrink-0')
    // the menu button keeps its size at every width
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveClass('shrink-0', 'min-w-10')
    expect(screen.getByRole('button', { name: 'Menu' }).className).not.toMatch(/md:shrink/)
  })

  it('keeps the controls in order, and search opens the search box', async () => {
    const onSearchOpen = vi.fn()
    const header = draw(onSearchOpen)
    const controls = header.querySelector('[data-qqq-id="header-controls"]') as HTMLElement
    expect(within(controls).getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual(['Search or jump to', 'Ask', 'Jobs', 'Notifications', 'Help', 'Account'])
    await userEvent.click(within(controls).getByRole('button', { name: 'Search or jump to' }))
    expect(onSearchOpen).toHaveBeenCalledTimes(1)
  })
})
