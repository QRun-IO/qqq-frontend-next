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
 * @file AccountMenu — the signed-in user's avatar at the far right of the header (the usual
 * "my account" place): name and email, Preferences and the sections that opt into the menu,
 * dark mode, QA mode status, the links the application declares for its environment, About (which
 * release is running) and sign out.
 */

'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Bug, ChevronDown, ExternalLink, Info, LogOut, Moon, Settings, Users, Wrench } from 'lucide-react'

import { useMetaData } from '@/lib/hooks/use-metadata'
import { toolsTarget } from '@/components/tools/tools-catalog'

import { readBuildInfo } from '@/lib/about/build-info'
import { getPreferences } from '@/lib/api/preferences'
import { useMediaQuery } from '@/lib/hooks/use-media-query'
import { useQaCaptureCapability } from '@/lib/hooks/use-qa-capture'
import { queryKeys } from '@/lib/query-client'
import { useTheme } from '@/lib/theme/theme-provider'
import { cn } from '@/lib/utils/cn'
import { useMyProfile } from '@/lib/hooks/use-my-profile'
import { UserAvatar } from '@/components/ui/UserAvatar'
import { ABOUT_FALLBACK_NAME, AboutDialog } from './AboutDialog'
import { MetadataIcon } from './MetadataIcon'
import { accountMenuLinkGroups } from './account-menu-links'
import { HEADER_MENU_ITEM_CLASS, HeaderMenu, HeaderMenuSeparator } from './HeaderMenu'

/** Below this width the header shows only Search, Jobs, Notifications and the avatar. */
export const COMPACT_HEADER_QUERY = '(max-width: 639px)'

/** Props for {@link AccountMenu}. */
export interface AccountMenuProps {
  /** Display name of the signed-in user ("Anonymous" when absent, as Material does). */
  userName?: string
  /** Email of the signed-in user. */
  userEmail?: string
  /** Signs out of this app (the QQQ session); the Sign out item is shown only with it. */
  logout?: () => void
  /**
   * Signs out of this app and of the identity provider, so another person can sign in
   * (OAUTH2 / AUTH_0); the Switch account item is shown only with it.
   */
  switchAccount?: () => void
  /**
   * Items shown first on compact screens, where the header has no room for them (Help, Ask).
   * Each must have a `menuitem` role; call `close` when chosen.
   */
  compactItems?: (close: (then?: () => void) => void) => React.ReactNode
}

/**
 * The account avatar and its menu.
 *
 * @param props - Component properties.
 * @returns The avatar button and menu.
 */
export function AccountMenu({ userName, userEmail, logout, switchAccount, compactItems }: AccountMenuProps) {
  // the photo (or the Gravatar the user chose, served by the server) and the name from their
  // profile; else initials. Branding alone never sends anyone's email hash to a third party.
  const profile = useMyProfile()
  const displayName = profile.displayName || userName || 'Anonymous'
  const capability = useQaCaptureCapability()
  const qaMode = capability?.enabled && capability.reason === 'QA_MODE'
  // About: the application's name and the build facts the server publishes to signed-in users
  const metadata = useMetaData()
  const appName = metadata.data?.branding?.appName?.trim() || undefined
  const build = readBuildInfo(metadata.data?.environmentValues)
  const [aboutOpen, setAboutOpen] = useState(false)

  const avatar = <UserAvatar src={profile.avatarUrl} name={displayName} size={32} data-qqq-id="header-user-avatar" />

  return (
    <>
      <HeaderMenu
        label={qaMode ? `Account: ${displayName} (QA mode on)` : `Account: ${displayName}`}
        qqqId="button-account"
        triggerClassName="gap-1 px-1"
        // declared links can make the menu taller than a phone: it scrolls within the space it has
        menuClassName="max-h-[var(--radix-popover-content-available-height)] overflow-y-auto"
        trigger={(
          <>
            <span className="relative">
              {avatar}
              {/* QA mode shows as a dot on the avatar; its name is in the button's label */}
              {qaMode && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-amber-500" aria-hidden="true" data-qqq-id="qa-mode-dot" />}
            </span>
            <ChevronDown className="hidden h-4 w-4 text-muted-foreground min-[1440px]:block" aria-hidden="true" />
          </>
        )}
      >
        {(close) => (
          <AccountMenuItems displayName={displayName} userEmail={userEmail} logout={logout} switchAccount={switchAccount} close={close} compactItems={compactItems}
            aboutLabel={`About ${appName ?? ABOUT_FALLBACK_NAME}`} release={build.release} onAbout={() => setAboutOpen(true)} />
        )}
      </HeaderMenu>
      {/* opened once the menu has closed and focus is back on the account button, where it returns on close */}
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} appName={appName} build={build} />
    </>
  )
}

/**
 * The menu's items; preference sections load when the menu opens.
 *
 * @param props - Component properties.
 * @returns The items.
 */
function AccountMenuItems({ displayName, userEmail, logout, switchAccount, close, compactItems, aboutLabel, release, onAbout }: {
  displayName: string
  userEmail?: string
  logout?: () => void
  switchAccount?: () => void
  close: (then?: () => void) => void
  compactItems?: (close: (then?: () => void) => void) => React.ReactNode
  /** The About item's text ("About Acme Orders"). */
  aboutLabel: string
  /** The release the server reports, shown under the About item when known. */
  release?: string
  /** Opens the About dialog. */
  onAbout: () => void
}) {
  const { theme, isDarkMode, setDarkMode } = useTheme()
  const metadata = useMetaData()
  const tools = toolsTarget(metadata.data)
  const linkGroups = accountMenuLinkGroups(metadata.data)
  const capability = useQaCaptureCapability()
  const preferences = useQuery({ queryKey: queryKeys.preferencesIndex(), queryFn: getPreferences, retry: false })
  const qaSection = capability?.enabled && capability.reason === 'QA_MODE' ? capability.qaMode.preferenceSection : undefined
  // the compact header (below Tailwind's sm, 640 px) has no room for Help and Ask
  const isCompact = useMediaQuery(COMPACT_HEADER_QUERY)
  const compact = isCompact ? compactItems?.(close) : null

  return (
    <>
      <div className="px-4 pb-2 pt-2" data-qqq-id="header-user-identity">
        <p className="truncate text-sm font-semibold text-foreground" data-qqq-id="header-user-name">{displayName}</p>
        {userEmail && <p className="truncate text-xs text-muted-foreground" data-qqq-id="header-user-email">{userEmail}</p>}
      </div>
      <HeaderMenuSeparator />
      {compact && (
        <div data-qqq-id="account-menu-compact">
          {compact}
          <HeaderMenuSeparator />
        </div>
      )}
      {tools && <Link href={tools.path} role="menuitem" onClick={() => close()} className={HEADER_MENU_ITEM_CLASS} data-qqq-id="menu-item-tools">
        <Wrench className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{tools.label}
      </Link>}
      <Link href="/app/preferences" role="menuitem" onClick={() => close()} className={HEADER_MENU_ITEM_CLASS} data-qqq-id="menu-item-preferences">
        <Settings className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        Preferences
      </Link>
      {preferences.data?.sections.filter((section) => section.showInUserMenu).map((section) => (
        <Link key={section.name} href={`/app/preferences?section=${encodeURIComponent(section.name)}`} role="menuitem" onClick={() => close()}
          className={HEADER_MENU_ITEM_CLASS} data-qqq-id={`menu-item-preferences-${section.name}`}>
          <MetadataIcon icon={section.icon} kind="section" className="h-4 w-4 text-muted-foreground" />
          {section.label}
        </Link>
      ))}
      {/* Applies immediately, without leaving the page; full display settings live on the Preferences page. */}
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={isDarkMode}
        disabled={Boolean(theme)}
        title={theme ? 'This application theme requires light mode.' : undefined}
        onClick={() => setDarkMode(!isDarkMode)}
        className={HEADER_MENU_ITEM_CLASS}
        data-qqq-id="menu-item-dark-mode"
      >
        <Moon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <span className="flex-1 text-left">Dark mode</span>
        <span aria-hidden="true" className={cn('relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors', isDarkMode ? 'bg-primary' : 'bg-muted-foreground/30')}>
          <span className={cn('inline-block h-4 w-4 rounded-full bg-background shadow-sm transition-transform', isDarkMode ? 'translate-x-4' : 'translate-x-0.5')} />
        </span>
      </button>
      {capability?.enabled && capability.reason === 'QA_MODE' && (
        qaSection ? (
          <Link href={`/app/preferences?section=${encodeURIComponent(qaSection)}`} role="menuitem" onClick={() => close()}
            className={HEADER_MENU_ITEM_CLASS} data-qqq-id="qa-mode-indicator">
            <Bug className="h-4 w-4 text-amber-600" aria-hidden="true" />
            QA mode: on
          </Link>
        ) : (
          <p className="flex items-center gap-3 px-4 py-2.5 text-sm text-foreground" data-qqq-id="qa-mode-indicator">
            <Bug className="h-4 w-4 text-amber-600" aria-hidden="true" />
            QA mode: on
          </p>
        )
      )}
      {/* Links the application declares for this environment (`account-menu-links`): nothing is
          rendered when it declares none. Accessibility: each group is a `group` named by its
          heading; each link is a `menuitem`, so the arrow keys, Home and End reach it like any
          other item; it opens in a new tab, which its name says ("opens in a new tab") and a
          trailing icon shows; `rel="noopener noreferrer"` keeps the opened page from reaching
          back into this one or learning the address it came from. */}
      {linkGroups.map((group) => (
        <div key={group.name} role="group" aria-labelledby={`account-menu-links-${group.name}`} data-qqq-id={`account-menu-links-${group.name}`}>
          <HeaderMenuSeparator />
          <p id={`account-menu-links-${group.name}`} className="truncate px-4 pb-1 pt-2 text-xs font-semibold text-muted-foreground" data-qqq-id="account-menu-links-label">
            {group.label}
          </p>
          {group.links.map((link, index) => (
            <a key={`${index}:${link.href}`} href={link.href} target="_blank" rel="noopener noreferrer" role="menuitem" onClick={() => close()}
              className={HEADER_MENU_ITEM_CLASS} data-qqq-id={`menu-item-link-${group.name}-${index}`}>
              {link.icon
                ? <MetadataIcon iconName={link.icon} kind="section" className="h-4 w-4 text-muted-foreground" />
                : <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className="min-w-0 flex-1 truncate" title={link.label}>{link.label}</span>
              <span className="sr-only">(opens in a new tab)</span>
              {link.icon && <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            </a>
          ))}
        </div>
      ))}
      {/* after declared links, a separator keeps About from reading as one of them */}
      {linkGroups.length > 0 && <HeaderMenuSeparator />}
      {/* Which release is running: named here, with the build details one step away */}
      <button type="button" role="menuitem" onClick={() => close(onAbout)} className={HEADER_MENU_ITEM_CLASS} data-qqq-id="menu-item-about">
        <Info className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{aboutLabel}</span>
          {release && <span className="block truncate text-xs font-normal text-muted-foreground" data-qqq-id="menu-item-about-release">{release}</span>}
        </span>
      </button>
      {(logout || switchAccount) && <HeaderMenuSeparator />}
      {/* Two tiers: Sign out ends this app's session; Switch account also ends the identity
          provider session, so the next person on a shared device signs in as themselves */}
      {switchAccount && (
        <button type="button" role="menuitem" onClick={() => close(switchAccount)} className={HEADER_MENU_ITEM_CLASS}
          aria-label="Switch account" aria-describedby="account-menu-switch-account-hint" data-qqq-id="menu-item-switch-account">
          <Users className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate">Switch account</span>
            <span id="account-menu-switch-account-hint" className="block truncate text-xs font-normal text-muted-foreground">Also signs out of your organization</span>
          </span>
        </button>
      )}
      {logout && (
        <button type="button" role="menuitem" onClick={() => close(logout)} className={HEADER_MENU_ITEM_CLASS} data-qqq-id="sidenav-logout-button">
          <LogOut className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          Sign out
        </button>
      )}
    </>
  )
}
