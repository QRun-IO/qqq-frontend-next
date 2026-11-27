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

// Tests for app tree route generation

import { describe, it, expect } from 'vitest'
import { renderHook } from '@testing-library/react'

import type { QInstance, QAppTreeNode } from '@/types'
import { buildRouteMap, buildSidebarSections, sectionRole, useAppTreeRoutes } from './use-routes'

function makeMetaData(appTree: QAppTreeNode[]): QInstance {
  return {
    apps: {},
    appTree,
    tables: {},
    processes: {},
    reports: {},
    widgets: {},
    branding: {
      companyName: 'Test',
      companyUrl: 'https://test.com',
      appName: 'Test App',
    },
    helpContents: {},
    environmentValues: {},
  }
}

describe('useAppTreeRoutes', () => {
  it('should return empty routes for undefined metadata', () => {
    const { result } = renderHook(() => useAppTreeRoutes(undefined))

    expect(result.current.sidebarRoutes).toEqual([])
    expect(result.current.pathToLabelMap).toEqual({})
    expect(result.current.defaultRoute).toBe('/no-apps')
  })

  it('keeps only the Dashboard entry when the user may access no apps', () => {
    const { result } = renderHook(() => useAppTreeRoutes(makeMetaData([])))

    // Regression: an empty tree used to return no routes, leaving the sidebar skeleton up forever
    expect(result.current.sidebarRoutes.map((route) => route.key)).toEqual(['dashboard'])
    expect(result.current.navTargets).toEqual([])
    expect(result.current.defaultRoute).toBe('/no-apps')
  })

  it('should generate sidebar routes for APP nodes', () => {
    const appTree: QAppTreeNode[] = [
      {
        name: 'myApp',
        label: 'My App',
        type: 'APP',
        children: [],
      },
    ]

    const { result } = renderHook(() => useAppTreeRoutes(makeMetaData(appTree)))

    // First route is the Dashboard, second is the app
    const appRoute = result.current.sidebarRoutes.find((r) => r.path === '/app/myApp')
    expect(appRoute).toBeDefined()
    expect(appRoute).toMatchObject({
      name: 'My App',
      path: '/app/myApp',
      type: 'collapse',
    })
  })

  it('should set defaultRoute to first APP node', () => {
    const appTree: QAppTreeNode[] = [
      { name: 'firstApp', label: 'First App', type: 'APP', children: [] },
      { name: 'secondApp', label: 'Second App', type: 'APP', children: [] },
    ]

    const { result } = renderHook(() => useAppTreeRoutes(makeMetaData(appTree)))

    expect(result.current.defaultRoute).toBe('/app/firstApp')
  })

  it('should generate routes in pathToLabelMap for TABLE nodes using flat /app/{name} paths', () => {
    const appTree: QAppTreeNode[] = [
      {
        name: 'myApp',
        label: 'My App',
        type: 'APP',
        children: [
          { name: 'myTable', label: 'My Table', type: 'TABLE' },
        ],
      },
    ]

    const { result } = renderHook(() => useAppTreeRoutes(makeMetaData(appTree)))

    // TABLE nodes use flat /app/{tableName} paths (not nested under app)
    const tableKeys = Object.keys(result.current.pathToLabelMap).filter((k) =>
      k.startsWith('/app/myTable')
    )

    expect(tableKeys.sort()).toEqual(['/app/myTable', '/app/myTable/create', '/app/myTable/dev', '/app/myTable/key'])
  })

  it('should add TABLE nodes to pathToLabelMap with flat /app/{name} paths', () => {
    const appTree: QAppTreeNode[] = [
      {
        name: 'hrApp',
        label: 'HR',
        type: 'APP',
        children: [
          { name: 'employee', label: 'Employees', type: 'TABLE' },
        ],
      },
    ]

    const { result } = renderHook(() => useAppTreeRoutes(makeMetaData(appTree)))

    expect(result.current.pathToLabelMap['/app/employee']).toBe('Employees')
    expect(result.current.pathToLabelMap['/app/employee/create']).toBe('Create Employees')
    expect(result.current.pathToLabelMap['/app/hrApp']).toBe('HR')
  })

  it('should add PROCESS nodes to pathToLabelMap with flat /app/{name} paths', () => {
    const appTree: QAppTreeNode[] = [
      {
        name: 'adminApp',
        label: 'Admin',
        type: 'APP',
        children: [
          { name: 'bulkImport', label: 'Bulk Import', type: 'PROCESS' },
        ],
      },
    ]

    const { result } = renderHook(() => useAppTreeRoutes(makeMetaData(appTree)))

    expect(result.current.pathToLabelMap['/app/bulkImport']).toBe('Bulk Import')
  })

  it('uses flat app URLs and preserves descendant table routes and breadcrumbs', () => {
    const appTree: QAppTreeNode[] = [
      {
        name: 'mainApp',
        label: 'Main App',
        type: 'APP',
        children: [
          {
            name: 'subApp',
            label: 'Sub App',
            type: 'APP',
            // two children: an app with one child is shown as a leaf
            children: [{ name: 'employee', label: 'Employees', type: 'TABLE' }, { name: 'department', label: 'Departments', type: 'TABLE' }],
          },
        ],
      },
    ]

    const { result } = renderHook(() => useAppTreeRoutes(makeMetaData(appTree)))

    // Dashboard + at least one app
    expect(result.current.sidebarRoutes.length).toBeGreaterThanOrEqual(2)

    const mainApp = result.current.sidebarRoutes.find((r) => r.path === '/app/mainApp')
    expect(mainApp).toBeDefined()

    expect(mainApp?.children).toBeDefined()
    expect(mainApp?.children?.some((c) => c.path === '/app/subApp')).toBe(true)
    // Regression: nested apps appear only under their parent, never also at the top level
    expect(result.current.sidebarRoutes.map((r) => r.path)).toEqual(['/app', '/app/mainApp'])
    expect(result.current.pathToLabelMap['/app/subApp']).toBe('Sub App')
    expect(result.current.pathToLabelMap['/app/mainApp/subApp']).toBeUndefined()
    expect(result.current.pathToLabelMap['/app/employee/create']).toBe('Create Employees')
    expect(result.current.ancestorAppMap['/app/employee']).toEqual([
      { label: 'Main App', path: '/app/mainApp' },
      { label: 'Sub App', path: '/app/subApp' },
    ])
  })

  it('nests apps to any depth and records the full ancestry of every node', () => {
    const appTree: QAppTreeNode[] = [{
      name: 'one', label: 'One', type: 'APP', icon: { path: '/one.png' },
      children: [{
        name: 'two', label: 'Two', type: 'APP',
        children: [{
          name: 'three', label: 'Three', type: 'APP', icon: { name: 'layers' },
          children: [{ name: 'deep', label: 'Deep', type: 'TABLE', icon: { name: 'inventory_2' } }, { name: 'other', label: 'Other', type: 'TABLE' }],
        }],
      }],
    }]
    const { sidebarRoutes, ancestorAppMap, navTargets } = buildRouteMap(makeMetaData(appTree))
    const deep = sidebarRoutes[1].children?.[0].children?.[0].children?.[0]
    expect(deep).toMatchObject({ key: 'deep', name: 'Deep', path: '/app/deep', type: 'item', nodeType: 'TABLE', icon: { name: 'inventory_2' } })
    expect(sidebarRoutes[1].icon).toEqual({ path: '/one.png' })
    expect(ancestorAppMap['/app/deep'].map((a) => a.label)).toEqual(['One', 'Two', 'Three'])
    expect(navTargets.map((t) => t.key)).toEqual(['one', 'two', 'three', 'deep', 'other'])
  })

  it('accepts the legacy iconName when no structured icon is declared', () => {
    const { sidebarRoutes } = buildRouteMap(makeMetaData([{ name: 'a', label: 'A', type: 'APP', iconName: 'star', children: [] }]))
    expect(sidebarRoutes[1].icon).toEqual({ name: 'star' })
  })

  it('omits hidden tables, processes and reports from navigation but keeps their labels and ancestry', () => {
    const metaData = makeMetaData([{
      name: 'app', label: 'App', type: 'APP',
      children: [
        { name: 'shown', label: 'Shown', type: 'TABLE' },
        { name: 'hiddenTable', label: 'Hidden Table', type: 'TABLE' },
        { name: 'hiddenProcess', label: 'Hidden Process', type: 'PROCESS' },
        { name: 'hiddenReport', label: 'Hidden Report', type: 'REPORT' },
      ],
    }])
    metaData.tables = {
      shown: { name: 'shown', label: 'Shown', isHidden: false } as QInstance['tables'][string],
      hiddenTable: { name: 'hiddenTable', label: 'Hidden Table', isHidden: true } as QInstance['tables'][string],
    }
    metaData.processes = { hiddenProcess: { name: 'hiddenProcess', label: 'Hidden Process', isHidden: true } as QInstance['processes'][string] }
    metaData.reports = { hiddenReport: { name: 'hiddenReport', label: 'Hidden Report', isHidden: true, hasPermission: true } }

    const { sidebarRoutes, navTargets, pathToLabelMap, ancestorAppMap } = buildRouteMap(metaData)
    expect(sidebarRoutes[1].children?.map((c) => c.key)).toEqual(['shown'])
    expect(navTargets.map((t) => t.key)).toEqual(['app', 'shown'])
    expect(pathToLabelMap['/app/hiddenTable']).toBe('Hidden Table')
    expect(ancestorAppMap['/app/hiddenTable']).toEqual([{ label: 'App', path: '/app/app' }])
  })

  it('labels tables, processes and reports that are outside the app tree', () => {
    const metaData = makeMetaData([{ name: 'app', label: 'App', type: 'APP', children: [{ name: 'shown', label: 'Shown In App', type: 'TABLE' }] }])
    metaData.tables = {
      shown: { name: 'shown', label: 'Shown Table Label' } as QInstance['tables'][string],
      scheduledReport: { name: 'scheduledReport', label: 'Scheduled Report' } as QInstance['tables'][string],
    }
    metaData.processes = { renderSavedReport: { name: 'renderSavedReport', label: 'Render Report' } as QInstance['processes'][string] }
    metaData.reports = { orphanReport: { name: 'orphanReport', label: 'Orphan Report', isHidden: false, hasPermission: true } }

    const { pathToLabelMap, navTargets } = buildRouteMap(metaData)
    expect(pathToLabelMap['/app/scheduledReport']).toBe('Scheduled Report')
    expect(pathToLabelMap['/app/scheduledReport/create']).toBe('Create Scheduled Report')
    expect(pathToLabelMap['/app/renderSavedReport']).toBe('Render Report')
    expect(pathToLabelMap['/app/orphanReport']).toBe('Orphan Report')
    // the app tree's label wins, and nothing outside the tree is added to navigation
    expect(pathToLabelMap['/app/shown']).toBe('Shown In App')
    expect(navTargets.map((target) => target.key)).toEqual(['app', 'shown'])
  })

  it('labels an app that is outside the app tree, so a phone header never shows its name (QRun-IO/qqq#779)', () => {
    const metaData = makeMetaData([{ name: 'a', label: 'A', type: 'APP', children: [] }])
    metaData.apps = { a: { name: 'a', label: 'A' } as QInstance['apps'][string], hiddenApp: { name: 'hiddenApp', label: 'Hidden App' } as QInstance['apps'][string] }
    const { pathToLabelMap, navTargets } = buildRouteMap(metaData)
    expect(pathToLabelMap['/app/hiddenApp']).toBe('Hidden App')
    expect(navTargets.map((target) => target.key)).toEqual(['a'])
  })

  it('labels the fixed dashboard pages', () => {
    const { pathToLabelMap } = buildRouteMap(makeMetaData([{ name: 'a', label: 'A', type: 'APP', children: [] }]))
    expect(pathToLabelMap['/app']).toBe('Dashboard')
    expect(pathToLabelMap['/app/developer']).toBe('Developer')
    expect(pathToLabelMap['/app/search']).toBe('Search')
  })

  it('labels tables, processes and reports that are outside the app tree, keeping app-tree labels', () => {
    const metaData = makeMetaData([{ name: 'a', label: 'A', type: 'APP', children: [{ name: 'person', label: 'People', type: 'TABLE' }] }])
    metaData.tables = {
      person: { name: 'person', label: 'Person' } as QInstance['tables'][string],
      qryItem: { name: 'qryItem', label: 'Query Item' } as QInstance['tables'][string],
    }
    metaData.processes = { orphanProcess: { name: 'orphanProcess', label: 'Orphan Process' } as QInstance['processes'][string] }
    metaData.reports = { orphanReport: { name: 'orphanReport', label: 'Orphan Report' } as QInstance['reports'][string] }
    const { pathToLabelMap, sidebarRoutes, navTargets } = buildRouteMap(metaData)
    expect(pathToLabelMap['/app/qryItem']).toBe('Query Item')
    expect(pathToLabelMap['/app/qryItem/create']).toBe('Create Query Item')
    expect(pathToLabelMap['/app/orphanProcess']).toBe('Orphan Process')
    expect(pathToLabelMap['/app/orphanReport']).toBe('Orphan Report')
    // the app tree's own label wins, and objects outside the tree stay out of navigation
    expect(pathToLabelMap['/app/person']).toBe('People')
    expect(navTargets.map((target) => target.key)).toEqual(['a', 'person'])
    expect(JSON.stringify(sidebarRoutes)).not.toContain('qryItem')
  })
})

describe('buildRouteMap home app', () => {
  const tree: QAppTreeNode[] = [
    { name: 'home', label: 'Home', type: 'APP', children: [] },
    { name: 'cms', label: 'CMS', type: 'APP', children: [] },
  ]

  /**
   * Metadata with the tree's apps, optionally designating a home app.
   *
   * @param homeAppName - The instance's home app.
   * @returns The metadata.
   */
  function withHome(homeAppName?: string): QInstance {
    const metaData = makeMetaData(tree)
    metaData.apps = { home: { name: 'home', label: 'Home' }, cms: { name: 'cms', label: 'CMS' } } as unknown as QInstance['apps']
    return homeAppName === undefined ? metaData : { ...metaData, homeAppName }
  }

  it('keeps the Dashboard overview as home when the instance designates no home app', () => {
    const routes = buildRouteMap(withHome())
    expect(routes.homePath).toBe('/app')
    expect(routes.sidebarRoutes.map((route) => route.path)).toEqual(['/app', '/app/home', '/app/cms'])
  })

  it('makes the home app the home page and drops the separate Dashboard entry', () => {
    const routes = buildRouteMap(withHome('home'))
    expect(routes.homePath).toBe('/app/home')
    expect(routes.sidebarRoutes.map((route) => route.path)).toEqual(['/app/home', '/app/cms'])
  })

  it('ignores a home app that is not among the apps the user may open', () => {
    const routes = buildRouteMap(withHome('secret'))
    expect(routes.homePath).toBe('/app')
    expect(routes.sidebarRoutes[0].path).toBe('/app')
    expect(buildRouteMap(undefined).homePath).toBe('/app')
  })
})

describe('buildRouteMap single landing page', () => {
  it('has no duplicate landing entry when homeAppName is set: the home app is the single top entry', () => {
    // kof22 labels its home app "Dashboard", and the backend may order it after other apps
    const metaData = makeMetaData([
      { name: 'cms', label: 'CMS', type: 'APP', children: [] },
      { name: 'home', label: 'Dashboard', type: 'APP', children: [] },
    ])
    metaData.apps = { home: { name: 'home', label: 'Dashboard' }, cms: { name: 'cms', label: 'CMS' } } as unknown as QInstance['apps']
    const routes = buildRouteMap({ ...metaData, homeAppName: 'home' })
    expect(routes.homePath).toBe('/app/home')
    expect(routes.sidebarRoutes.map((route) => route.path)).toEqual(['/app/home', '/app/cms'])
    expect(routes.sidebarRoutes.filter((route) => route.name === 'Dashboard')).toHaveLength(1)
    expect(routes.sidebarRoutes.some((route) => route.key === 'dashboard' || route.path === '/app')).toBe(false)

    // without homeAppName the built-in Dashboard overview entry stays first, as before
    expect(buildRouteMap(metaData).sidebarRoutes.map((route) => route.path)).toEqual(['/app', '/app/cms', '/app/home'])
  })
})

// ─── Sections, leaves, aliases (UI API 1.7.0; IA review 2026-10-15) ─────────────

describe('sections', () => {
  const tree: QAppTreeNode[] = [{
    name: 'admin', label: 'Admin', type: 'APP', keywords: ['system'],
    children: [
      { name: 'alerts', label: 'Alerts', type: 'APP', children: [
        { name: 'alert', label: 'Alerts', type: 'TABLE' },
        { name: 'notification', label: 'Notifications', type: 'TABLE' },
        { name: 'channel', label: 'Delivery Channels', type: 'TABLE', keywords: ['channels'] },
      ] },
      { name: 'esb', label: 'Message Bus', type: 'APP', keywords: ['ESB'], children: [] },
      { name: 'sessions', label: 'Sessions', type: 'APP', children: [{ name: 'userSession', label: 'Sessions', type: 'TABLE' }] },
      { name: 'help', label: 'Help', type: 'APP', children: [{ name: 'helpContent', label: 'Articles', type: 'TABLE' }] },
    ],
  }]
  function metaData(): QInstance {
    const instance = makeMetaData(tree)
    instance.apps = {
      admin: { name: 'admin', label: 'Admin', sections: [
        { name: 'adminOperations', label: 'Operations', apps: ['alerts', 'esb'], role: 'GROUP' },
        { name: 'adminSecurity', label: 'Users & Security', apps: ['sessions', 'help'] },
      ] },
      alerts: { name: 'alerts', label: 'Alerts', sections: [
        { name: 'main', label: 'Alerts', tables: ['alert'] },
        { name: 'history', label: 'History', tables: ['notification'] },
        { name: 'settings', label: 'Settings', tables: ['channel'] },
      ] },
      sessions: { name: 'sessions', label: 'Sessions', widgets: ['sessionsByUser'] },
      help: { name: 'help', label: 'Help' },
    }
    return instance
  }

  it('splits children into sections with explicit or inferred roles, Settings collapsed', () => {
    const admin = buildRouteMap(metaData()).sidebarRoutes.find((route) => route.key === 'admin')!
    expect(admin.sections?.map((section) => [section.key, section.role, section.routes.map((route) => route.key)])).toEqual([
      ['adminOperations', 'GROUP', ['alerts', 'esb']],
      ['adminSecurity', 'GROUP', ['sessions', 'help']],
    ])
    const alerts = admin.children!.find((route) => route.key === 'alerts')!
    expect(alerts.sections?.map((section) => [section.role, section.collapsedByDefault, section.routes.map((route) => route.key)])).toEqual([
      ['PRIMARY', false, ['alert']],
      ['HISTORY', false, ['notification']],
      ['SETTINGS', true, ['channel']],
    ])
  })

  it('shows a single-child app as one leaf: its home when it has widgets, else its only child', () => {
    const admin = buildRouteMap(metaData()).sidebarRoutes.find((route) => route.key === 'admin')!
    const sessions = admin.children!.find((route) => route.key === 'sessions')!
    expect(sessions).toMatchObject({ type: 'item', path: '/app/sessions', alsoActivePaths: ['/app/userSession'] })
    const help = admin.children!.find((route) => route.key === 'help')!
    expect(help).toMatchObject({ type: 'item', path: '/app/helpContent', alsoActivePaths: ['/app/help'] })
  })

  it('carries search aliases on nav targets and sends a group section path to its app', () => {
    const map = buildRouteMap(metaData())
    expect(map.navTargets.find((target) => target.key === 'esb')?.keywords).toEqual(['ESB'])
    expect(map.navTargets.find((target) => target.key === 'channel')?.keywords).toEqual(['channels'])
    expect(map.sectionRedirects).toEqual({ '/app/adminOperations': '/app/admin#adminOperations', '/app/adminSecurity': '/app/admin#adminSecurity' })
  })

  it('treats a lone primary section as a plain list and unknown roles as primary', () => {
    expect(buildSidebarSections([{ name: 'main', label: 'X', tables: ['a'] }], [{ name: 'A', key: 'a', path: '/app/a', type: 'item' }])).toBeUndefined()
    expect(sectionRole({ name: 'x', label: 'X', role: 'SOMETHING_NEW' })).toBe('PRIMARY')
    expect(sectionRole({ name: 'cfg', label: 'Settings', tables: ['a'] })).toBe('SETTINGS')
  })
})
