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
 * @file Dashboard layout — authenticated route group shell providing sidebar, header, banners, command palette, and global keyboard shortcuts.
 */

'use client'

/** Dashboard layout — authenticated route group shell providing sidebar, header, banners, command palette, and global keyboard shortcuts. */

import { SecuredDataProvider, SecuredDataBannerSlot } from '@/components/secured-data/SecuredDataProvider'
import React, { useEffect, useLayoutEffect, useState, useCallback, useMemo, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'

import { useQuery } from '@tanstack/react-query'

import { useAuth } from '@/lib/auth/use-auth'
import { useQContext, QContextProvider } from '@/lib/context/q-context'
import { useAppTreeRoutes } from '@/lib/hooks/use-routes'
import { usePublishedMetadata } from '@/lib/hooks/use-published-metadata'
import { useDocumentTitle } from '@/lib/hooks/use-document-title'
import { loadMetaData } from '@/lib/api/metadata'
import { ApplicationLoading } from '@/components/layout/ApplicationLoading'
import { applyBrandingTheme } from '@/lib/theme/apply-branding'
import { skipToFirstZone } from '@/lib/utils/skip-link'
import { readMaterialTheme } from '@/lib/theme/material-theme'
import { useTheme } from '@/lib/theme/theme-provider'
import { recordAnalytics } from '@/lib/analytics'
import { useAnalytics } from '@/lib/analytics/use-analytics'
import { queryKeys } from '@/lib/query-client'
import { scrollPageToTop } from '@/lib/utils/scroll-to-top'
import { Sparkles } from 'lucide-react'

import Sidebar from '@/components/layout/Sidebar'
import Header from '@/components/layout/Header'
import BannerComponent from '@/components/layout/Banner'
import BrandedHeaderBar from '@/components/layout/BrandedHeaderBar'
import CompanyFooter from '@/components/layout/CompanyFooter'
import { buildBreadcrumbs, buildDocumentTitle } from '@/components/layout/Breadcrumbs'
import { CommandMenu } from '@/components/feedback/CommandMenu'
import { KeyboardShortcutsDialog } from '@/components/feedback/KeyboardShortcutsDialog'
import { AccountMenu } from '@/components/layout/AccountMenu'
import { HelpMenu, HelpMenuItems } from '@/components/layout/HelpMenu'
import { HEADER_MENU_ITEM_CLASS } from '@/components/layout/HeaderMenu'
import { singleKeyShortcutsEnabled } from '@/lib/keyboard/single-key-shortcuts'
import { useSingleKeyShortcutsSync } from '@/lib/keyboard/use-single-key-shortcuts-sync'
import { HelpPanelProvider } from '@/components/help/HelpPanelProvider'
import { AssistantProvider, useAssistantController } from '@/components/assistant/AssistantProvider'
import { AssistantHeaderButton } from '@/components/assistant/AssistantHeaderButton'
import { AssistantMount } from '@/components/assistant/AssistantMount'
import { AlertsBell, useAlertsInstalled } from '@/components/alerts/AlertsBell'
import { NotificationBannerSlot } from '@/components/alerts/NotificationBannerSlot'

/**
 * Inner layout that renders the full dashboard chrome.
 *
 * Must be a child of `QContextProvider` in order to read and write QContext.
 * Responsibilities:
 * - Fetches full application metadata via TanStack Query (30-minute stale time).
 * - Generates sidebar routes and path-to-label map from the app tree.
 * - Syncs branding, accent color, favicon, and document title to the DOM.
 * - Applies the application theme (tokens, rules, customCss) and the branded header bar.
 * - Configures analytics and records a page view per screen.
 * - Redirects unauthenticated users to `/login`.
 * - Registers global keyboard shortcuts: Cmd+K and `/` (search), `?` (keyboard shortcuts); the
 *   single-key ones only while the user has not turned single-key shortcuts off (WCAG 2.1.4).
 * - Renders the desktop sidebar, mobile sidebar drawer, banners, header, and main content slot
 *   (or a chromeless shell when `embedMode !== 'none'`).
 *
 * @param children - The authenticated page content to render in the main slot.
 * @returns The full dashboard layout, a loading spinner, or `null` during redirect.
 */
function DashboardLayoutContent({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { isAuthenticated, isLoading: authLoading, user, logout, switchAccount, canSwitchAccount } = useAuth()
  const { setPathToLabelMap, setBranding, setAccentColor, setUserId, pageHeader, embedMode, isEmbedded } = useQContext()

  // Mobile sidebar drawer state
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  // The one search box (pages, records, actions, help, Ask): Cmd/Ctrl+K, `/`, the header field
  const [commandOpen, setCommandOpen] = useState(false)
  // opened from Help > Search help: scoped to help articles
  const [commandHelpOnly, setCommandHelpOnly] = useState(false)
  const openSearch = useCallback((helpOnly = false) => {
    setCommandHelpOnly(helpOnly)
    setCommandOpen(true)
  }, [])

  // Keyboard shortcuts sheet (`?`, or Help > Keyboard shortcuts)
  const [helpOpen, setHelpOpen] = useState(false)

  // Load full application metadata
  usePublishedMetadata(isAuthenticated)
  const {
    data: metaData,
    isLoading: metaLoading,
    error: metaError,
    refetch: reloadMetaData,
  } = useQuery({
    queryKey: queryKeys.metadataAll(),
    queryFn: loadMetaData,
    staleTime: 1000 * 60 * 30, // 30 minutes
    // Catch publications from another device when a Studio user returns to this tab.
    refetchOnWindowFocus: query => query.state.data?.apps?.studioTools ? 'always' : false,
    enabled: isAuthenticated,
  })

  // QQQ Assistant (qbit-assistant): hidden and inert unless its /assistant/config probe enables it
  const alertsInstalled = useAlertsInstalled()
  const assistant = useAssistantController(metaData, isAuthenticated)
  const { enabled: assistantEnabled, toggle: toggleAssistant } = assistant

  // The user's single-key shortcut setting (server Keyboard section, or this browser's choice)
  useSingleKeyShortcutsSync(isAuthenticated)

  // Generate sidebar routes and path map from app tree
  const { sidebarRoutes, pathToLabelMap, ancestorAppMap, navTargets, homePath, sectionRedirects } = useAppTreeRoutes(metaData)

  // A section heading is not a page: its name as a path (an old link to a group that used to be an
  // app) goes to the app that heads it, at the section
  useEffect(() => {
    const target = sectionRedirects[(pathname ?? '').replace(/\/+$/, '')]
    if (target) router.replace(target)
  }, [pathname, sectionRedirects, router])

  // Every route change starts at the top of the page (Material App scrolls to 0 on each pathname)
  useEffect(() => {
    scrollPageToTop()
  }, [pathname])


  // Sync pathToLabelMap to QContext
  useEffect(() => {
    if (Object.keys(pathToLabelMap).length > 0) {
      setPathToLabelMap(pathToLabelMap)
    }
  }, [pathToLabelMap, setPathToLabelMap])

  // Install branding before the first branded shell is painted.
  useLayoutEffect(() => {
    if (metaData?.branding) {
      setBranding(metaData.branding)
      // accent colors (validated, MED-3) and the favicon
      const accentColor = applyBrandingTheme(metaData.branding)
      if (accentColor) setAccentColor(accentColor)
    }
  }, [metaData?.branding, setBranding, setAccentColor])

  // Document title: current page, enclosing breadcrumbs, then the app name
  const documentTitle = metaData
    ? buildDocumentTitle(
      buildBreadcrumbs(pathname, pathToLabelMap, ancestorAppMap),
      typeof pageHeader === 'string' ? pageHeader : undefined,
      metaData.branding?.appName || 'QQQ'
    )
    : undefined
  useDocumentTitle(documentTitle)

  // Application theme (MaterialDashboardThemeMetaData, QRun-IO/qqq#719): tokens, rules and its
  // customCss; removed again when the dashboard unmounts (sign-out)
  const { theme, setTheme } = useTheme()
  const applicationTheme = useMemo(() => readMaterialTheme(metaData), [metaData])
  useLayoutEffect(() => { setTheme(applicationTheme) }, [applicationTheme, setTheme])
  useEffect(() => () => setTheme(null), [setTheme])

  // Analytics (QRun-IO/qqq#730): off unless configured; one page view per screen
  useAnalytics(metaData, pathname, user?.email ?? user?.name)

  // Sync user ID to QContext
  useEffect(() => {
    setUserId(user?.id ?? user?.email)
  }, [user?.id, user?.email, setUserId])

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      const returnTo = encodeURIComponent(window.location.pathname + window.location.search)
      router.push(`/login?returnTo=${returnTo}`)
    }
  }, [isAuthenticated, authLoading, router])

  /**
   * Returns `true` when focus is in a text input, textarea, select, or contentEditable element.
   *
   * Used to suppress single-key shortcuts (`.`, `/`, `?`) while the user is typing.
   *
   * @returns Whether the currently focused element is a text-entry control.
   */
  const isInputFocused = useCallback(() => {
    const active = document.activeElement
    const tag = (active?.tagName ?? '').toLowerCase()
    const inputType = active instanceof HTMLInputElement ? active.type : ''
    const isEditable = active instanceof HTMLElement ? active.isContentEditable : false
    return tag === 'input' || tag === 'textarea' || tag === 'select' || inputType === 'search' || isEditable
  }, [])

  /**
   * Global `keydown` handler that drives the application-level keyboard shortcuts.
   *
   * - Cmd+K / Ctrl+K — toggles the search box.
   * - Cmd+J / Ctrl+J — toggles the assistant panel (when available; works in text fields too).
   * - Escape — closes all overlays (search box, shortcuts sheet, mobile sidebar).
   * - `/` — opens the search box (not in a text field; off with single-key shortcuts).
   * - `.` — the same, kept quietly for Material habits (off with single-key shortcuts).
   * - `?` — opens the keyboard shortcuts sheet (not in a text field; off with single-key shortcuts).
   *
   * @param e - The native DOM keyboard event.
   */
  const handleGlobalKeyDown = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault()
      setCommandHelpOnly(false)
      setCommandOpen((prev) => !prev)
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j' && assistantEnabled) {
      e.preventDefault()
      setCommandOpen(false)
      toggleAssistant()
    }
    if (e.key === 'Escape') {
      setCommandOpen(false)
      setHelpOpen(false)
      // The navigation drawer is a modal dialog and handles its own Escape
    }

    // Single-key shortcuts — only when not focused in a text field, and not turned off (WCAG 2.1.4)
    if (!isInputFocused() && !e.metaKey && !e.ctrlKey && !e.altKey && singleKeyShortcutsEnabled()) {
      if (e.key === '.') {
        e.preventDefault()
        recordAnalytics({ category: 'globalEvents', action: 'dotMenuKeyboardShortcut' })
        openSearch()
      }
      if (e.key === '/') {
        e.preventDefault()
        openSearch()
      }
      if (e.key === '?') {
        e.preventDefault()
        setHelpOpen(true)
      }
    }
  }, [isInputFocused, assistantEnabled, toggleAssistant, openSearch])

  useEffect(() => {
    document.addEventListener('keydown', handleGlobalKeyDown)
    return () => document.removeEventListener('keydown', handleGlobalKeyDown)
  }, [handleGlobalKeyDown])

  // Use the same neutral screen through authentication and metadata loading.
  if (authLoading) return <ApplicationLoading />

  // Auth loaded but not authenticated — redirect handled above
  if (!isAuthenticated) {
    return null
  }

  // Show error if metadata fails to load
  if (metaError) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <p role="alert" className="text-destructive">Unable to load your workspace.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {metaError instanceof Error ? metaError.message : 'Unknown error'}
          </p>
          <button type="button" className="mt-4 rounded-md border px-4 py-2" onClick={() => { void reloadMetaData() }}>Try again</button>
        </div>
      </div>
    )
  }

  if (!metaData) return <ApplicationLoading />

  // One scroll container: the shell is exactly the viewport and only <main> scrolls. Both are
  // positioned (`relative`) so they contain absolutely positioned descendants (`sr-only` text,
  // tooltips): otherwise such an element's containing block is the viewport, `overflow-hidden`
  // cannot clip it, and one near the end of a long page (the company footer's "opens in a new
  // tab") makes the document taller than the window, a second scrollbar beside main's.
  return (
    <HelpPanelProvider instance={metaData}>
    <SecuredDataProvider enabled={isAuthenticated}><AssistantProvider value={assistant}>
    <div
      className="relative flex h-screen flex-col overflow-hidden bg-background"
      data-qqq-id="app-shell"
      data-qqq-embed-mode={embedMode}
    >
      <SecuredDataBannerSlot />
      {/* Top-of-site banner spans the whole window, above the sidebar */}
      {!isEmbedded && (
        <BannerComponent banners={metaData?.branding?.banners} slot="QFMD_TOP_OF_SITE" className="border-x-0 border-t-0" />
      )}
      {!isEmbedded && <BrandedHeaderBar theme={theme} />}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Skip to main content — accessibility */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[9999] focus:inline-flex focus:items-center pointer-coarse:focus:min-h-11 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
          data-qqq-id="skip-to-content"
          onClick={(event) => { if (skipToFirstZone()) event.preventDefault() }}
        >
          Skip to main content
        </a>

        {!isEmbedded && (
          <>
            {/* Desktop Sidebar */}
            <Sidebar
              routes={sidebarRoutes}
              branding={metaData?.branding}
              homePath={homePath}
              showFavorites={isAuthenticated}
              data-qqq-id="sidebar-container"
            />

            {/* Mobile Sidebar Drawer */}
            <Sidebar
              routes={sidebarRoutes}
              branding={metaData?.branding}
              homePath={homePath}
              showFavorites={isAuthenticated}
              onSearchOpen={() => openSearch()}
              open={sidebarOpen}
              onClose={() => setSidebarOpen(false)}
              returnFocusRef={menuButtonRef}
              data-qqq-id="sidebar-mobile"
            />
          </>
        )}

        {/* Main content area (min-w-0: the docked assistant panel never pushes it wider than the window) */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Header — breadcrumbs + search in one row */}
          {!isEmbedded && (
            <Header
              appName={metaData?.branding?.appName}
              onMenuOpen={() => setSidebarOpen(true)}
              menuOpen={sidebarOpen}
              menuButtonRef={menuButtonRef}
              onSearchOpen={() => openSearch()}
              pathToLabelMap={pathToLabelMap}
              ancestorAppMap={ancestorAppMap}
              homePath={homePath}
              assistantButton={<AssistantHeaderButton />}
              notificationsButton={isAuthenticated && alertsInstalled ? <AlertsBell metaData={metaData} /> : null}
              helpMenu={<HelpMenu onSearchHelp={() => openSearch(true)} onShortcuts={() => setHelpOpen(true)} />}
              accountMenu={(
                <AccountMenu
                  userName={user?.name}
                  userEmail={user?.email}
                  logout={logout}
                  switchAccount={canSwitchAccount ? switchAccount : undefined}
                  compactItems={(close) => (
                    <>
                      {/* the compact header has no room for Help and Ask: they lead this menu (help stays in one place) */}
                      <HelpMenuItems close={close} onSearchHelp={() => openSearch(true)} onShortcuts={() => setHelpOpen(true)} />
                      {assistantEnabled && (
                        <button type="button" role="menuitem" className={HEADER_MENU_ITEM_CLASS} data-qqq-id="menu-item-ask"
                          onClick={() => close(toggleAssistant)}>
                          <Sparkles className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          Ask the assistant
                        </button>
                      )}
                    </>
                  )}
                />
              )}
            />
          )}

          {/* Page content */}
          <main
            className={
              isEmbedded
                ? 'relative flex-1 overflow-y-auto p-3 focus:outline-none'
                : 'relative flex-1 overflow-y-auto p-6 focus:outline-none'
            }
            id="main-content"
            tabIndex={-1}
            data-qqq-id="main-content"
          >
            {metaLoading ? (
              <div
                className="flex items-center justify-center py-12"
                role="status"
                aria-label="Loading content"
                aria-live="polite"
              >
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              </div>
            ) : (
              <>
                <BannerComponent banners={metaData?.branding?.banners} slot="QFMD_TOP_OF_BODY" className="mb-4 rounded-lg" />
                <NotificationBannerSlot metaData={metaData} enabled={isAuthenticated} />
                {children}
                {!isEmbedded && <CompanyFooter branding={metaData?.branding} />}
              </>
            )}
          </main>
        </div>

        {/* Assistant panel: docked beside the page from 1024 px, a sheet below; lazily loaded */}
        <AssistantMount />
      </div>

      {/* Command Palette */}
      <CommandMenu
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        navTargets={navTargets}
        metaData={metaData}
        helpOnly={commandHelpOnly}
        onAskAssistant={assistantEnabled ? (text) => assistant.openWith(text) : undefined}
      />

      {/* Keyboard Shortcuts Sheet */}
      <KeyboardShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} assistantEnabled={assistantEnabled} />
    </div>
    </AssistantProvider></SecuredDataProvider>
    </HelpPanelProvider>
  )
}

/**
 * Outer dashboard layout exported as the Next.js `(dashboard)` route group layout.
 *
 * Wraps the inner `DashboardLayoutContent` with `QContextProvider` so that all
 * authenticated pages share a single QContext instance.
 *
 * @param children - The page component rendered inside the authenticated shell.
 * @returns A `QContextProvider` wrapping the full dashboard layout.
 */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <QContextProvider>
      <DashboardLayoutContent>{children}</DashboardLayoutContent>
    </QContextProvider>
  )
}
