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

// Tests for DashboardLayout chrome rendering in normal ('none') vs embedded (?embed=) modes

import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const mocks = vi.hoisted(() => {
  const setTheme = vi.fn()
  return {
    applyBrandingTheme: vi.fn(() => '#0062ff'),
    setTheme,
    router: { push: vi.fn(), replace: vi.fn() },
    auth: {
      isAuthenticated: true,
      isLoading: false,
      user: { id: 'u-1', name: 'Nurse Joy', email: 'joy@example.com' },
      logout: vi.fn(),
    },
    routes: {
      sidebarRoutes: [],
      pathToLabelMap: { '/app/care-program': 'Care Program' },
      ancestorAppMap: {},
      navTargets: [],
      homePath: '/app',
      sectionRedirects: {},
    },
    theme: { theme: null, setTheme },
    assistant: { enabled: false, toggle: vi.fn(), openWith: vi.fn() },
    metaData: {
      branding: {
        companyName: 'Greater Goods',
        companyUrl: 'https://example.com',
        appName: 'ME.Health',
        banners: [],
      },
      apps: {},
      appTree: [],
      tables: {},
      processes: {},
      reports: {},
      widgets: {},
    },
  }
})

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/care-program',
  useRouter: () => mocks.router,
}))

vi.mock('@/lib/auth/use-auth', () => ({
  useAuth: () => mocks.auth,
}))

vi.mock('@/lib/api/metadata', () => ({
  loadMetaData: vi.fn(async () => mocks.metaData),
}))

vi.mock('@/lib/hooks/use-routes', () => ({
  useAppTreeRoutes: () => mocks.routes,
}))

vi.mock('@/lib/hooks/use-document-title', () => ({
  useDocumentTitle: vi.fn(),
}))

vi.mock('@/lib/theme/apply-branding', () => ({
  applyBrandingTheme: mocks.applyBrandingTheme,
}))

vi.mock('@/lib/theme/material-theme', () => ({
  readMaterialTheme: vi.fn(() => null),
}))

vi.mock('@/lib/theme/theme-provider', () => ({
  useTheme: () => mocks.theme,
}))

vi.mock('@/lib/analytics/use-analytics', () => ({
  useAnalytics: vi.fn(),
}))

vi.mock('@/lib/keyboard/use-single-key-shortcuts-sync', () => ({
  useSingleKeyShortcutsSync: vi.fn(),
}))

vi.mock('@/lib/utils/scroll-to-top', () => ({
  scrollPageToTop: vi.fn(),
}))

vi.mock('@/components/layout/Sidebar', () => ({
  default: (props: Record<string, unknown>) => (
    <aside data-testid={String(props['data-qqq-id'] ?? 'sidebar')}>Sidebar</aside>
  ),
}))

vi.mock('@/components/layout/Header', () => ({
  default: () => <header data-testid="dashboard-header">Header</header>,
}))

vi.mock('@/components/layout/Banner', () => ({
  default: ({ slot }: { slot: string }) => <div data-testid={`banner-${slot}`}>Banner {slot}</div>,
}))

vi.mock('@/components/layout/BrandedHeaderBar', () => ({
  default: () => <div data-testid="branded-header-bar">BrandedHeaderBar</div>,
}))

vi.mock('@/components/layout/CompanyFooter', () => ({
  default: () => <footer data-testid="company-footer">CompanyFooter</footer>,
}))

vi.mock('@/components/feedback/CommandMenu', () => ({
  CommandMenu: () => null,
}))

vi.mock('@/components/feedback/KeyboardShortcutsDialog', () => ({
  KeyboardShortcutsDialog: () => null,
}))

vi.mock('@/components/help/HelpPanelProvider', () => ({
  HelpPanelProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="help-panel-provider">{children}</div>
  ),
}))

vi.mock('@/components/secured-data/SecuredDataProvider', () => ({
  SecuredDataProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="secured-data-provider">{children}</div>
  ),
  SecuredDataBannerSlot: () => <div data-testid="secured-data-banner-slot" />,
}))

vi.mock('@/components/assistant/AssistantProvider', () => ({
  AssistantProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="assistant-provider">{children}</div>
  ),
  useAssistantController: () => mocks.assistant,
}))

vi.mock('@/components/assistant/AssistantHeaderButton', () => ({
  AssistantHeaderButton: () => null,
}))

vi.mock('@/components/assistant/AssistantMount', () => ({
  AssistantMount: () => null,
}))

vi.mock('@/components/alerts/AlertsBell', () => ({
  AlertsBell: () => null,
  useAlertsInstalled: () => false,
}))

vi.mock('@/components/alerts/NotificationBannerSlot', () => ({
  NotificationBannerSlot: () => null,
}))

import DashboardLayout from './layout'
import { useQContext } from '@/lib/context/q-context'

/** Child component that exposes live QContext embed state for layout assertions. */
function EmbeddedChild() {
  const { embedMode, isEmbedded, launchContext } = useQContext()
  return (
    <div data-testid="child-content">
      <span data-testid="child-embed-mode">{embedMode}</span>
      <span data-testid="child-is-embedded">{String(isEmbedded)}</span>
      <span data-testid="child-launch-context">{JSON.stringify(launchContext)}</span>
    </div>
  )
}

/** Renders DashboardLayout with a fresh QueryClient. */
function renderLayout() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <DashboardLayout>
        <EmbeddedChild />
      </DashboardLayout>
    </QueryClientProvider>
  )
}

describe('DashboardLayout embed mode', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/app/care-program')
    mocks.applyBrandingTheme.mockClear()
    mocks.setTheme.mockClear()
  })

  afterEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  it('renders full dashboard chrome when embedMode is none', async () => {
    renderLayout()

    await waitFor(() => expect(screen.getByTestId('child-content')).toBeInTheDocument())

    const shell = document.querySelector('[data-qqq-id="app-shell"]')
    expect(shell).toHaveAttribute('data-qqq-embed-mode', 'none')

    expect(screen.getByTestId('banner-QFMD_TOP_OF_SITE')).toBeInTheDocument()
    expect(screen.getByTestId('branded-header-bar')).toBeInTheDocument()
    expect(screen.getByTestId('sidebar-container')).toBeInTheDocument()
    expect(screen.getByTestId('sidebar-mobile')).toBeInTheDocument()
    expect(screen.getByTestId('dashboard-header')).toBeInTheDocument()
    expect(screen.getByTestId('company-footer')).toBeInTheDocument()
    expect(screen.getByTestId('banner-QFMD_TOP_OF_BODY')).toBeInTheDocument()

    const main = document.querySelector('[data-qqq-id="main-content"]')
    expect(main).toHaveClass('p-6')
    expect(main).not.toHaveClass('p-3')

    expect(screen.getByTestId('child-embed-mode')).toHaveTextContent('none')
    expect(screen.getByTestId('child-is-embedded')).toHaveTextContent('false')
  })

  it('suppresses navigation chrome and uses compact padding in embedded mode while preserving providers and launchContext', async () => {
    window.history.replaceState(
      {},
      '',
      '/app/care-patient?embed=epic-chart&tenantSlug=mercy&patientId=pat-77&encounterId=enc-5'
    )

    renderLayout()

    await waitFor(() => expect(screen.getByTestId('child-content')).toBeInTheDocument())

    const shell = document.querySelector('[data-qqq-id="app-shell"]')
    expect(shell).toHaveAttribute('data-qqq-embed-mode', 'epic-chart')

    // Suppressed chrome
    expect(screen.queryByTestId('banner-QFMD_TOP_OF_SITE')).not.toBeInTheDocument()
    expect(screen.queryByTestId('branded-header-bar')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sidebar-container')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sidebar-mobile')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dashboard-header')).not.toBeInTheDocument()
    expect(screen.queryByTestId('company-footer')).not.toBeInTheDocument()

    // Compact <main> padding
    const main = document.querySelector('[data-qqq-id="main-content"]')
    expect(main).toHaveClass('p-3')
    expect(main).not.toHaveClass('p-6')

    // Preserved providers, branding/theme hooks, and child context
    expect(screen.getByTestId('help-panel-provider')).toBeInTheDocument()
    expect(screen.getByTestId('secured-data-provider')).toBeInTheDocument()
    expect(screen.getByTestId('assistant-provider')).toBeInTheDocument()
    expect(mocks.applyBrandingTheme).toHaveBeenCalled()
    expect(mocks.setTheme).toHaveBeenCalled()

    expect(screen.getByTestId('child-embed-mode')).toHaveTextContent('epic-chart')
    expect(screen.getByTestId('child-is-embedded')).toHaveTextContent('true')
    expect(JSON.parse(screen.getByTestId('child-launch-context').textContent ?? '{}')).toEqual({
      tenantSlug: 'mercy',
      patientId: 'pat-77',
      encounterId: 'enc-5',
    })
  })
})
