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

// The header account menu (moved from the sidebar footer; IA review 2026-10-15) and the Help menu

import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render as renderWithoutProviders, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { axe } from 'jest-axe'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

import { server } from '@/mocks/node'
import { uiApiVersionHandler } from '@/mocks/ui-api-version'
import { preferencesFixture } from '@/mocks/fixtures/preferences'
import { qInstance } from '@/mocks/fixtures/q-instance'
import { ThemeProvider } from '@/lib/theme/theme-provider'
import { setSingleKeyShortcutsEnabled } from '@/lib/keyboard/single-key-shortcuts'
import { AccountMenu } from './AccountMenu'
import { HelpMenu } from './HelpMenu'

/**
 * Renders with the providers the header has.
 * @param ui - Element under test.
 * @returns Testing Library render result.
 */
function render(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderWithoutProviders(<QueryClientProvider client={client}>{ui}</QueryClientProvider>, { wrapper: ThemeProvider })
}

describe('AccountMenu', () => {
  it('opens from the avatar with the user, Preferences, dark mode and Sign out, and returns focus on Escape', async () => {
    const user = userEvent.setup()
    const logout = vi.fn()
    render(<AccountMenu userName="Alice" userEmail="alice@example.com" logout={logout} />)
    const trigger = screen.getByRole('button', { name: 'Account: Alice' })
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    await user.click(trigger)
    const menu = screen.getByRole('menu', { name: 'Account: Alice' })
    expect(menu).toHaveTextContent('alice@example.com')
    expect(screen.getByRole('menuitem', { name: 'Preferences' })).toHaveAttribute('href', '/app/preferences')
    // focus starts on the first item; arrows move between items
    expect(screen.getByRole('menuitem', { name: 'Preferences' })).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus()
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveAttribute('data-qqq-id', 'sidenav-logout-button')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
    await user.click(trigger)
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('offers both sign-out tiers: Switch account (identity provider) and Sign out (this app)', async () => {
    const user = userEvent.setup()
    const logout = vi.fn()
    const switchAccount = vi.fn()
    render(<AccountMenu userName="Alice" logout={logout} switchAccount={switchAccount} />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    const switchItem = screen.getByRole('menuitem', { name: 'Switch account' })
    expect(switchItem).toHaveAttribute('data-qqq-id', 'menu-item-switch-account')
    expect(switchItem).toHaveAccessibleDescription('Also signs out of your organization')
    await user.click(switchItem)
    expect(switchAccount).toHaveBeenCalledTimes(1)
    expect(logout).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(logout).toHaveBeenCalledTimes(1)
    expect(switchAccount).toHaveBeenCalledTimes(1)
  })

  it('offers no Switch account item without an identity provider sign-out', async () => {
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" logout={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Switch account' })).toBeNull()
  })

  it('switches dark mode without leaving the page', async () => {
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    const toggle = screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await user.click(toggle)
    expect(document.documentElement).toHaveClass('dark')
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Dark mode' }))
    expect(document.documentElement).not.toHaveClass('dark')
  })

  it('names a user without a name "Anonymous" and shows initials', async () => {
    render(<AccountMenu userEmail="ann@example.com" />)
    expect(screen.getByRole('button', { name: 'Account: Anonymous' })).toBeInTheDocument()
    expect(document.querySelector('[data-qqq-id="header-user-avatar"]')).toHaveTextContent('A')
    expect(document.querySelector('[data-qqq-id="header-user-avatar"] img')).toBeNull()
  })

  it('never asks Gravatar from the browser (a chosen Gravatar comes through the profile)', () => {
    render(<AccountMenu userName="Avery Quinn" userEmail="avery@example.com" />)
    expect(document.querySelector('img[src*="gravatar"]')).toBeNull()
    expect(document.querySelector('[data-qqq-id="header-user-avatar"]')).toHaveTextContent('AQ')
  })

  it('lists only the preference sections that opt into the menu', async () => {
    server.use(http.get('/qqq/v1/preferences', () => HttpResponse.json(preferencesFixture)))
    render(<AccountMenu userName="Alice" />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Account: Alice' }))
    const item = await screen.findByRole('menuitem', { name: 'Access tokens' })
    expect(item).toHaveAttribute('href', '/app/preferences?section=access-tokens')
    expect(screen.queryByRole('menuitem', { name: 'Regional settings' })).not.toBeInTheDocument()
  })
})

describe('AccountMenu application-declared links', () => {
  /**
   * Serves instance metadata with one more widget.
   *
   * @param widgets - Widgets to add, by name.
   */
  function declare(widgets: Record<string, unknown>) {
    const named = Object.fromEntries(Object.entries(widgets).map(([name, widget]) => [name, { name, hasPermission: true, ...(widget as object) }]))
    server.use(http.get('/qqq/v1/metaData', () => HttpResponse.json({ ...qInstance, widgets: { ...qInstance.widgets, ...named } })))
  }
  const localTools = {
    label: 'Local tools',
    type: 'ACCOUNT_MENU_LINKS',
    defaultValues: {
      links: [
        { label: 'Mail inbox', url: 'http://localhost:8025/', icon: 'mail' },
        { label: 'Identity provider', url: 'https://id.example.com/admin/' },
        { label: 'Plain http elsewhere', url: 'http://tools.example.com/' },
        { label: 'Script', url: 'javascript:alert(1)' },
        { label: 'Credentials', url: 'https://admin:secret@id.example.com/' },
        { label: 'Message broker', url: 'http://127.0.0.1:15672/' },
      ],
    },
  }

  it('shows a declared group under the account menu: safe links only, each a menu item that opens in a new tab', async () => {
    declare({ localTools })
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" logout={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    const group = await screen.findByRole('group', { name: 'Local tools' })
    expect(group).toHaveAttribute('data-qqq-id', 'account-menu-links-localTools')

    const items = within(group).getAllByRole('menuitem')
    expect(items.map((item) => [item.textContent, item.getAttribute('href')])).toEqual([
      ['Mail inbox(opens in a new tab)', 'http://localhost:8025/'],
      ['Identity provider(opens in a new tab)', 'https://id.example.com/admin/'],
      ['Message broker(opens in a new tab)', 'http://127.0.0.1:15672/'],
    ])
    for (const item of items) {
      expect(item).toHaveAttribute('target', '_blank')
      expect(item).toHaveAttribute('rel', 'noopener noreferrer')
      expect(item.tagName).toBe('A')
    }
    expect(items[0]).toHaveAccessibleName('Mail inbox (opens in a new tab)')
    expect(items[0]).toHaveAttribute('data-qqq-id', 'menu-item-link-localTools-0')
    // the declared icon, from the set the menu's other metadata icons use
    expect(items[0].querySelector('[data-qqq-icon="mail"]')).not.toBeNull()

    // nothing of a refused link reaches the page
    const menu = screen.getByRole('menu', { name: 'Account: Alice' })
    expect(menu).not.toHaveTextContent(/Plain http elsewhere|Script|Credentials/)
    expect(menu.innerHTML).not.toMatch(/javascript:|secret|tools\.example\.com/)
    expect(await axe(menu)).toHaveNoViolations()
  })

  it('reaches the links with the arrow keys, between Preferences and About, and closes when one is chosen', async () => {
    declare({ localTools })
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" logout={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    const mail = await screen.findByRole('menuitem', { name: /Mail inbox/ })
    await user.keyboard('{End}')
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus()
    // About is the last item before Sign out
    await user.keyboard('{ArrowUp}')
    expect(screen.getByRole('menuitem', { name: /^About / })).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(screen.getByRole('menuitem', { name: /Message broker/ })).toHaveFocus()
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(mail).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })).toHaveFocus()

    mail.addEventListener('click', (event) => event.preventDefault())
    await user.click(mail)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('renders nothing for links when the application declares none', async () => {
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" logout={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    await screen.findByRole('menuitem', { name: 'Preferences' })
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument())
    expect(screen.queryByRole('group')).toBeNull()
    expect(document.querySelector('[data-qqq-id^="account-menu-links"], [data-qqq-id^="menu-item-link"]')).toBeNull()
    expect(document.querySelector('a[target="_blank"]')).toBeNull()
  })

  it('renders nothing for a group whose links are all refused, or that the user may not see', async () => {
    declare({
      allBad: { label: 'Refused', type: 'ACCOUNT_MENU_LINKS', defaultValues: { links: [{ label: 'Script', url: 'javascript:alert(1)' }, { label: 'Http', url: 'http://example.com/' }] } },
      denied: { ...localTools, label: 'Hidden', hasPermission: false },
    })
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    await screen.findByRole('menuitem', { name: 'Preferences' })
    // metadata has loaded once the instance's own widgets are known; give the menu a turn to use it
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.getByRole('menu')).not.toHaveTextContent(/Refused|Hidden|Mail inbox/)
  })
})

describe('About in the account menu', () => {
  /**
   * Answers the instance metadata with the given branding and environment values.
   * @param appName - Branding `appName`, if any.
   * @param environmentValues - The published environment values, if any.
   */
  function metaData(appName: string | undefined, environmentValues?: Record<string, string>) {
    server.use(http.get('/qqq/v1/metaData', () => HttpResponse.json({
      apps: {}, appTree: [], tables: {}, processes: {}, reports: {}, widgets: {},
      branding: appName ? { appName } : {},
      ...(environmentValues ? { environmentValues } : {}),
    })))
  }

  it('names the running release under About, opens the dialog, and returns focus to the account button', async () => {
    metaData('Acme Orders', { APP_ENVIRONMENT: 'dev', APP_VERSION: '0.2.0-SNAPSHOT.1a2b3c4', APP_COMMIT: '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d' })
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" logout={vi.fn()} />)
    const trigger = screen.getByRole('button', { name: 'Account: Alice' })
    await user.click(trigger)
    const about = await screen.findByRole('menuitem', { name: 'About Acme Orders 0.2.0-SNAPSHOT.1a2b3c4' })
    expect(about).toHaveAttribute('data-qqq-id', 'menu-item-about')
    // the last item before Sign out, reachable with the arrow keys like every other item
    await user.keyboard('{End}')
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(about).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('menu')).toBeNull()
    const dialog = await screen.findByRole('dialog', { name: 'About Acme Orders' })
    expect(dialog).toHaveTextContent('Environment')
    expect(dialog).toHaveTextContent('0.2.0-SNAPSHOT.1a2b3c4')
    expect(dialog.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(trigger).toHaveFocus()
  })

  it('shows About without a release against a server that reports none, and the dialog shows no error', async () => {
    metaData('Acme Orders')
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    const about = await screen.findByRole('menuitem', { name: 'About Acme Orders' })
    expect(document.querySelector('[data-qqq-id="menu-item-about-release"]')).toBeNull()
    await user.click(about)
    const dialog = await screen.findByRole('dialog', { name: 'About Acme Orders' })
    expect(dialog).toHaveTextContent('This server does not report its release.')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('still offers About when the application has no name or the metadata cannot be read', async () => {
    server.use(http.get('/qqq/v1/metaData', () => new HttpResponse(null, { status: 500 })))
    const user = userEvent.setup()
    render(<AccountMenu userName="Alice" />)
    await user.click(screen.getByRole('button', { name: 'Account: Alice' }))
    await user.click(screen.getByRole('menuitem', { name: 'About this application' }))
    expect(await screen.findByRole('dialog', { name: 'About this application' })).toBeInTheDocument()
  })
})

describe('HelpMenu', () => {
  it('opens help, not shortcuts: Keyboard shortcuts is one of its items (WCAG 3.2.6)', async () => {
    const user = userEvent.setup()
    const onShortcuts = vi.fn()
    render(<HelpMenu onSearchHelp={vi.fn()} onShortcuts={onShortcuts} />)
    await user.click(screen.getByRole('button', { name: 'Help' }))
    const shortcuts = screen.getByRole('menuitem', { name: /Keyboard shortcuts/ })
    expect(shortcuts).toHaveTextContent('?')
    await user.click(shortcuts)
    expect(onShortcuts).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('drops the ? hint while single-key shortcuts are off', async () => {
    setSingleKeyShortcutsEnabled(false)
    try {
      render(<HelpMenu onSearchHelp={vi.fn()} onShortcuts={vi.fn()} />)
      await userEvent.setup().click(screen.getByRole('button', { name: 'Help' }))
      expect(screen.getByRole('menuitem', { name: /Keyboard shortcuts/ })).not.toHaveTextContent('?')
    } finally {
      setSingleKeyShortcutsEnabled(true)
    }
  })
})

describe("What's new in the Help menu", () => {
  it('hides the entry without the extension and makes no summary request', async () => {
    server.use(uiApiVersionHandler())
    const request = vi.fn()
    server.use(http.get('/qqq/v1/qbit/release-notes/summary', () => { request(); return HttpResponse.json({ unreadCount: 2 }) }))
    render(<HelpMenu onSearchHelp={vi.fn()} onShortcuts={vi.fn()} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Help' }))
    expect(screen.getByRole('menuitem', { name: /Keyboard shortcuts/ })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /What's new/ })).not.toBeInTheDocument()
    expect(request).not.toHaveBeenCalled()
  })
  it.each([0, 3, 12])('shows the installed entry with unread count %i', async (unreadCount) => {
    server.use(uiApiVersionHandler('release-notes'), http.get('/qqq/v1/qbit/release-notes/summary', () => HttpResponse.json({ unreadCount })))
    render(<HelpMenu onSearchHelp={vi.fn()} onShortcuts={vi.fn()} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Help' }))
    expect(await screen.findByRole('menuitem', { name: /What's new/ })).toHaveAttribute('href', '/app/whats-new')
    if (unreadCount) expect(await screen.findByLabelText(`${unreadCount} unread releases`)).toHaveTextContent(unreadCount > 9 ? '9+' : String(unreadCount))
    else expect(document.querySelector('[data-qqq-id="whats-new-unread"]')).toBeNull()
  })
})
