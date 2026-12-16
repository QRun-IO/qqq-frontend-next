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

// Tests for Breadcrumbs component and its trail/title builders

import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'

let currentPathname = '/app/person'
let currentSearch = ''
vi.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
  useSearchParams: () => new URLSearchParams(currentSearch),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

import Breadcrumbs, { buildBreadcrumbs, buildDocumentTitle, humanizeSegment } from './Breadcrumbs'
import type { ParentAppInfo } from '@/lib/hooks/use-routes'
import { TABLE_SUB_VIEWS } from '@/lib/utils/table-sub-views'

beforeEach(() => vi.stubGlobal('ResizeObserver', class {
  observe() {}
  disconnect() {}
}))
afterEach(() => vi.unstubAllGlobals())

const pathToLabelMap: Record<string, string> = {
  '/app': 'Dashboard',
  '/app/peopleApp': 'People App',
  '/app/greetingsApp': 'Greetings App',
  '/app/person': 'Person',
  '/app/person/create': 'Create Person',
}
const ancestorAppMap: Record<string, ParentAppInfo[]> = {
  '/app/peopleApp': [],
  '/app/greetingsApp': [{ label: 'People App', path: '/app/peopleApp' }],
  '/app/person': [
    { label: 'People App', path: '/app/peopleApp' },
    { label: 'Greetings App', path: '/app/greetingsApp' },
  ],
}

describe('buildBreadcrumbs', () => {
  it('prefixes a flat node path with every enclosing app, outermost first', () => {
    expect(buildBreadcrumbs('/app/person', pathToLabelMap, ancestorAppMap)).toEqual([
      { path: '/app/peopleApp', label: 'People App' },
      { path: '/app/greetingsApp', label: 'Greetings App' },
      { path: '/app/person', label: 'Person' },
    ])
  })

  it('labels record and action segments below a table', () => {
    const crumbs = buildBreadcrumbs('/app/person/7/edit/', pathToLabelMap, ancestorAppMap)
    expect(crumbs.map((crumb) => crumb.label)).toEqual(['People App', 'Greetings App', 'Person', '7', 'Edit'])
    expect(crumbs[3].path).toBe('/app/person/7')
  })

  it('uses the registered create label', () => {
    expect(buildBreadcrumbs('/app/person/create', pathToLabelMap, ancestorAppMap).at(-1)).toEqual({
      path: '/app/person/create',
      label: 'Create Person',
    })
  })

  it('collapses a saved view to a single crumb', () => {
    expect(buildBreadcrumbs('/app/person/savedView/3', pathToLabelMap, ancestorAppMap).slice(-2)).toEqual([
      { path: '/app/person', label: 'Person' },
      { path: '/app/person/savedView/3', label: 'Saved View' },
    ])
  })

  it('returns no crumbs for the dashboard root and for paths outside /app', () => {
    expect(buildBreadcrumbs('/app', pathToLabelMap, ancestorAppMap)).toEqual([])
    expect(buildBreadcrumbs('/login', pathToLabelMap, ancestorAppMap)).toEqual([])
  })

  it('humanizes unknown names the way Material does', () => {
    expect(buildBreadcrumbs('/app/no%20such', {}, {})).toEqual([{ path: '/app/no%20such', label: 'No such' }])
    expect(buildBreadcrumbs('/app/navNoSuchThing', {}, {})[0].label).toBe('Nav No Such Thing')
    expect(humanizeSegment('personUSA')).toBe('Person USA')
    expect(humanizeSegment('USAPerson')).toBe('USA Person')
    expect(humanizeSegment('person.bulk_edit-now')).toBe('Person bulk edit now')
  })

  it('names a table-scoped process or report by its label, keeps record ids and humanizes other segments', () => {
    const map = { ...pathToLabelMap, '/app/person.bulkEdit': 'Person Bulk Edit', '/app/personReport': 'Person Report' }
    expect(buildBreadcrumbs('/app/person/person.bulkEdit', map, ancestorAppMap).at(-1)).toEqual({ path: '/app/person/person.bulkEdit', label: 'Person Bulk Edit' })
    expect(buildBreadcrumbs('/app/person/personReport', map, ancestorAppMap).at(-1)?.label).toBe('Person Report')
    expect(buildBreadcrumbs('/app/person/7/person.bulkEdit', map, ancestorAppMap).slice(-2).map((crumb) => crumb.label)).toEqual(['7', 'Person Bulk Edit'])
    expect(buildBreadcrumbs('/app/person/ab-cd/unknownAction', map, ancestorAppMap).slice(-2).map((crumb) => crumb.label)).toEqual(['ab-cd', 'Unknown Action'])
  })
})

describe('buildBreadcrumbs with a sub-view in the query string', () => {
  const list = 'page=3&filter=abc&q=smith'

  it.each(Object.values(TABLE_SUB_VIEWS))('$name is the last crumb and the table links back to the list as it was', (view) => {
    const search = `${list}&view=${view.name}&${view.params.map((name) => `${name}=layout`).join('&')}`
    const crumbs = buildBreadcrumbs('/app/person', pathToLabelMap, ancestorAppMap, search)
    expect(crumbs.map((crumb) => crumb.label)).toEqual(['People App', 'Greetings App', 'Person', view.label])
    expect(crumbs.at(-2)).toEqual({ path: '/app/person', label: 'Person', href: `/app/person?${list}` })
  })

  it('links back to a saved view with its own path, and to a bare list without a query string', () => {
    const saved = buildBreadcrumbs('/app/person/savedView/3', pathToLabelMap, ancestorAppMap, new URLSearchParams('view=pivot&pivot=x'))
    expect(saved.slice(-2).map((crumb) => crumb.label)).toEqual(['Saved View', 'Pivot'])
    expect(saved.at(-2)?.href).toBe('/app/person/savedView/3')
  })

  it('leaves the trail alone for the list, an unknown view, and a record page that has its own view parameter', () => {
    const plain = buildBreadcrumbs('/app/person', pathToLabelMap, ancestorAppMap)
    expect(buildBreadcrumbs('/app/person', pathToLabelMap, ancestorAppMap, 'page=3&filter=abc')).toEqual(plain)
    expect(buildBreadcrumbs('/app/person', pathToLabelMap, ancestorAppMap, 'view=nope')).toEqual(plain)
    expect(buildBreadcrumbs('/app/person/7', pathToLabelMap, ancestorAppMap, 'view=pivot').map((crumb) => crumb.label)).toEqual(['People App', 'Greetings App', 'Person', '7'])
  })
})

describe('buildDocumentTitle', () => {
  const crumbs = buildBreadcrumbs('/app/person/1', pathToLabelMap, ancestorAppMap)

  it('orders the page title, then enclosing crumbs nearest first, then the app name', () => {
    expect(buildDocumentTitle(crumbs, 'Avery Sample', 'QQQ Sample')).toBe('Avery Sample | Person | Greetings App | People App | QQQ Sample')
  })

  it('uses the last crumb when the page sets no title', () => {
    expect(buildDocumentTitle(crumbs.slice(0, 3), '', 'QQQ Sample')).toBe('Person | Greetings App | People App | QQQ Sample')
  })

  it('is just the page and app name on the dashboard', () => {
    expect(buildDocumentTitle([], 'Dashboard', 'QQQ Sample')).toBe('Dashboard | QQQ Sample')
  })
})

describe('Breadcrumbs', () => {
  beforeEach(() => {
    currentPathname = '/app/person'
    currentSearch = ''
  })

  it.each(Object.values(TABLE_SUB_VIEWS))('inside $name the view is the current page and the table is a link back to the list', (view) => {
    currentSearch = `page=2&filter=abc&view=${view.name}`
    render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} />)
    expect(screen.getByText(view.label)).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Person' })).toHaveAttribute('href', '/app/person?page=2&filter=abc')
  })

  it('renders the app hierarchy as links and the current page as text', () => {
    render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} />)
    const nav = screen.getByRole('navigation', { name: /breadcrumb/i })
    expect(nav).toHaveAttribute('data-qqq-id', 'breadcrumbs')
    expect(screen.getByRole('link', { name: 'People App' })).toHaveAttribute('href', '/app/peopleApp')
    expect(screen.getByRole('link', { name: 'Greetings App' })).toHaveAttribute('href', '/app/greetingsApp')
    expect(screen.getByText('Person')).toHaveAttribute('aria-current', 'page')
    // Material's home crumb leads the trail
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/app')
    expect(nav.querySelector('a')).toHaveAttribute('data-qqq-id', 'breadcrumb-home')
  })

  it('renders nothing until metadata supplies labels (no flash of raw URL segments)', () => {
    const { container } = render(<Breadcrumbs pathToLabelMap={{}} ancestorAppMap={{}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('keeps every crumb a link in order, truncating long labels and wrapping instead of scrolling', () => {
    currentPathname = '/app/person/7/edit'
    render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} />)
    const nav = screen.getByRole('navigation', { name: /breadcrumb/i })
    expect(nav).toHaveClass('min-w-0', 'flex-wrap')
    expect(nav.className).not.toMatch(/overflow|nowrap/)
    const links = screen.getAllByRole('link').filter((link) => link.getAttribute('aria-label') !== 'Home')
    expect(links.map((link) => link.textContent)).toEqual(['People App', 'Greetings App', 'Person', '7'])
    expect(links[0]).toHaveAttribute('title', 'People App')
    expect(links[0]).toHaveClass('min-w-0', 'truncate', 'pointer-coarse:py-3', 'pointer-coarse:min-w-11')
    expect(screen.getByText('Edit')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Edit')).toHaveClass('truncate')
    expect(screen.queryByRole('button', { name: /hidden breadcrumbs/i })).not.toBeInTheDocument()
  })

  // The layout itself (nothing overlaps the search box at any width) is measured in a browser:
  // tests/e2e/breadcrumb-long-segment.spec.ts. These pin what that layout is built from.
  const LONG_ID = 'a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086'

  it('cuts a long unbroken current page with an ellipsis, and keeps its whole text and a tooltip', () => {
    currentPathname = `/app/person/${LONG_ID}`
    render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} />)
    const current = screen.getByText(LONG_ID)
    expect(current).toHaveAttribute('aria-current', 'page')
    // the ellipsis is drawn by CSS: the text a screen reader gets is whole, and so is the tooltip
    expect(current).toHaveTextContent(LONG_ID)
    expect(current).toHaveAttribute('title', LONG_ID)
    // one line that shrinks below its text (`min-w-0`) and is never wider than it (`max-w-max`);
    // it asks for 12rem of the line of the crumbs before it and takes what is left of that line
    expect(current).toHaveClass('truncate', 'min-w-0', 'max-w-max', 'flex-[1_1_12rem]')
    expect(current.className).not.toMatch(/break-|whitespace-normal|shrink-0/)
    const nav = screen.getByRole('navigation', { name: /breadcrumb/i })
    expect(nav).toHaveClass('min-w-0', 'flex-1', 'flex-wrap')
    expect(nav.lastElementChild).toBe(current)
  })

  it('cuts a long segment before the current page at 10rem, with its text, tooltip and link', () => {
    currentPathname = `/app/person/${LONG_ID}/edit`
    render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} />)
    const link = screen.getByRole('link', { name: LONG_ID })
    expect(link).toHaveAttribute('href', `/app/person/${LONG_ID}`)
    expect(link).toHaveAttribute('title', LONG_ID)
    expect(link).toHaveClass('truncate', 'min-w-0', 'max-w-[10rem]')
    // an earlier crumb never grows into the room of the current page
    expect(link.className).not.toMatch(/grow|flex-\[|flex-1/)
    expect(screen.getByText('Edit')).toHaveAttribute('aria-current', 'page')
  })

  it('gives a short current page no more room than its text', () => {
    currentPathname = '/app/person/7'
    render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} />)
    expect(screen.getByText('7')).toHaveClass('max-w-max')
    expect(screen.getByText('7')).toHaveAttribute('title', '7')
  })

  it('renders nothing on the dashboard root', () => {
    currentPathname = '/app'
    const { container } = render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the crumbs once metadata labels arrive after the route', () => {
    currentPathname = '/app/person'
    const { rerender } = render(<Breadcrumbs pathToLabelMap={{}} />)
    rerender(<Breadcrumbs pathToLabelMap={pathToLabelMap} />)
    expect(screen.getByText('Person')).toHaveAttribute('aria-current', 'page')
  })
})

describe('Breadcrumbs home crumb', () => {
  it('links to the instance home app when there is one, and to the overview otherwise', () => {
    currentPathname = '/app/person'
    const { unmount } = render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} homePath="/app/home" />)
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/app/home')
    unmount()
    render(<Breadcrumbs pathToLabelMap={pathToLabelMap} ancestorAppMap={ancestorAppMap} />)
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/app')
  })
})

it('links a personal dashboard back to the library without claiming an app slug', () => {
  const crumbs = buildBreadcrumbs('/my-dashboards', {}, {}, 'id=42')
  expect(crumbs.map(crumb => crumb.label)).toEqual(['My Dashboards', 'Dashboard'])
  expect(crumbs[0].path).toBe('/my-dashboards')
  const gallery = buildBreadcrumbs('/my-dashboards', {}, {}, 'id=42&scope=West&view=gallery')
  expect(gallery.map(crumb => crumb.label)).toEqual(['My Dashboards', 'Dashboard', 'Widget gallery'])
  expect(gallery[1].path).toBe('/my-dashboards?id=42&scope=West')
  expect(buildBreadcrumbs('/app/dashboards', {'/app/dashboards':'Reports'})).toEqual([{path:'/app/dashboards',label:'Reports'}])
})
