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
 * @file Breadcrumbs — breadcrumb trail for the current page, including the full app hierarchy.
 */

'use client'

import React, { Suspense } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Home } from 'lucide-react'

import type { ParentAppInfo } from '@/lib/hooks/use-routes'
import { listSearch, tableSubView } from '@/lib/utils/table-sub-views'

/**
 * Props for the Breadcrumbs component.
 */
export interface BreadcrumbsProps {
  /** Maps route paths to their display labels (e.g. `/app/person` → `"Person"`). */
  pathToLabelMap: Record<string, string>
  /** Maps node paths to their enclosing apps, outermost first. */
  ancestorAppMap?: Record<string, ParentAppInfo[]>
  /** Where the home crumb links: the instance's home app, or the `/app` overview (default). */
  homePath?: string
}

/**
 * A single breadcrumb entry with its navigable path and display label.
 */
export interface Breadcrumb {
  /** Absolute URL path for this breadcrumb link. */
  path: string
  /** Human-readable label. */
  label: string
  /** Where the crumb links when that is more than its path: the list behind a sub-view keeps its query string. */
  href?: string
}

/** Labels for the fixed sub-page segments under a table or record. */
const SEGMENT_LABELS: Record<string, string> = {
  edit: 'Edit',
  copy: 'Copy',
  dev: 'Developer',
  create: 'Create',
  key: 'View by Key',
}

/**
 * Decodes one URL segment, tolerating malformed escapes.
 *
 * @param segment - Raw path segment.
 * @returns The decoded segment.
 */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/**
 * Turns a URL segment without a metadata label into a readable one, as Material's
 * `routeToLabel` does: the first `.`, `-` and `_` become spaces, camelCase words are split
 * (`personUSA` becomes `person USA`, `USAPerson` becomes `USA Person`) and the first letter
 * is capitalized.
 *
 * @param segment - A decoded URL segment.
 * @returns The humanized label.
 */
export function humanizeSegment(segment: string): string {
  const label = segment
    .replace('.', ' ')
    .replace('-', ' ')
    .replace('_', ' ')
    .replace(/([a-z])([A-Z]+)/g, '$1 $2')
    .replace(/^([A-Z]+)([A-Z])([a-z])/, '$1 $2$3')
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : label
}

/**
 * Builds the breadcrumb trail for a dashboard path.
 *
 * URLs are flat (`/app/{name}/...`), so the enclosing apps of `{name}` come from
 * `ancestorAppMap` and are placed first, followed by the node itself and any
 * sub-page segments (record id, `edit`, `create`, ...). The `/app` root yields
 * no crumbs. A saved-view path ends with a single "Saved View" crumb. A segment
 * naming a process or report under a table (Material's `/app/{table}/{process}`
 * and `/app/{table}/{id}/{process}` URLs) takes that object's label; other
 * segments without a label are humanized, except a record id, which stays as is.
 *
 * A sub-view of a record list lives in the query string, not the path (`?view=correlation`, see
 * `table-sub-views`). With `search`, an open sub-view becomes the last crumb, and the list's own
 * crumb before it links back to the list with the rest of the query string (filter, sort, page).
 *
 * @param pathname - Current browser path.
 * @param pathToLabelMap - Route path → label.
 * @param ancestorAppMap - Node path → enclosing apps.
 * @param search - Current query string; omit to build the trail from the path alone.
 * @returns Breadcrumbs from the outermost app to the current page.
 */
export function buildBreadcrumbs(
  pathname: string,
  pathToLabelMap: Record<string, string>,
  ancestorAppMap: Record<string, ParentAppInfo[]> = {},
  search?: URLSearchParams | string | null
): Breadcrumb[] {
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 1 && segments[0] === 'my-dashboards') {
    const library = { path: '/my-dashboards', label: 'My Dashboards' }
    const params = new URLSearchParams(search ?? '')
    const id = params.get('id')
    if (!id) return [library]
    const board = new URLSearchParams({ id })
    const scope = params.get('scope')
    if (scope) board.set('scope',scope)
    const trail = [library, { path: library.path + '?' + board, label: 'Dashboard' }]
    const view = params.get('detail') ? 'Matching records' : params.get('view') === 'gallery' ? 'Widget gallery' : ''
    if (view) trail.push({ path: library.path + '?' + params, label: view })
    return trail
  }
  if (segments[0] !== 'app' || segments.length < 2) return []

  const nodePath = `/app/${segments[1]}`
  const crumbs: Breadcrumb[] = (ancestorAppMap[nodePath] ?? []).map(({ label, path }) => ({ label, path }))
  crumbs.push({ path: nodePath, label: pathToLabelMap[nodePath] ?? humanizeSegment(decodeSegment(segments[1])) })

  let path = nodePath
  const rest = segments.slice(2)
  for (let index = 0; index < rest.length; index++) {
    const segment = rest[index]
    if (segment === 'savedView' && rest[index + 1]) {
      crumbs.push({ path: `${path}/savedView/${rest[index + 1]}`, label: 'Saved View' })
      break
    }
    path = `${path}/${segment}`
    const decoded = decodeSegment(segment)
    const label = pathToLabelMap[path] ?? SEGMENT_LABELS[segment] ?? pathToLabelMap[`/app/${encodeURIComponent(decoded)}`]
      ?? (index === 0 ? decoded : humanizeSegment(decoded))
    crumbs.push({ path, label })
  }

  // Only a record list hosts sub-views: the table itself, or one of its saved views.
  const subView = rest.length === 0 || rest[0] === 'savedView' ? tableSubView(search) : undefined
  if (subView) {
    const list = crumbs[crumbs.length - 1]
    crumbs[crumbs.length - 1] = { ...list, href: `${list.path}${listSearch(search)}` }
    crumbs.push({ path: `${list.path}?view=${subView.name}`, label: subView.label })
  }
  return crumbs
}

/**
 * Builds the document title for the current page, Material Dashboard style:
 * the page title, then each enclosing breadcrumb from nearest to outermost,
 * then the application name, separated by ` | `.
 *
 * @param crumbs - Breadcrumbs for the current page.
 * @param pageTitle - Page header set by the page, used for the current page when present.
 * @param appName - Application name from branding.
 * @returns The document title.
 */
export function buildDocumentTitle(crumbs: Breadcrumb[], pageTitle: string | undefined, appName: string): string {
  const current = pageTitle?.trim() || crumbs[crumbs.length - 1]?.label
  const enclosing = crumbs.slice(0, -1).map((crumb) => crumb.label).reverse()
  return [current, ...enclosing, appName].filter((part): part is string => Boolean(part)).join(' | ')
}

/**
 * Renders a horizontal breadcrumb trail for the current page.
 *
 * The trail follows the query string as well as the path, so a sub-view of a record list shows as
 * the current page with the list as a link back. The query string is read inside a Suspense
 * boundary (a static export cannot prerender it); until it is known the trail is built from the
 * path alone.
 *
 * @param props - Component properties.
 * @returns A `<nav aria-label="Breadcrumb">` element with slash-separated
 *   `<Link>` crumbs (ancestor pages) followed by a `<span aria-current="page">`
 *   for the current page, or `null` on the dashboard root and before labels load.
 */
export default function Breadcrumbs(props: BreadcrumbsProps) {
  return (
    <Suspense fallback={<BreadcrumbTrail {...props} search={null} />}>
      <BreadcrumbsForLocation {...props} />
    </Suspense>
  )
}

/**
 * Reads the query string for {@link Breadcrumbs}.
 *
 * @param props - Component properties.
 * @returns The trail for the current path and query string.
 */
function BreadcrumbsForLocation(props: BreadcrumbsProps) {
  return <BreadcrumbTrail {...props} search={useSearchParams()} />
}

/**
 * The trail itself.
 *
 * @param props - Component properties, and the query string when it is known.
 * @returns The `<nav>`, or `null`.
 */
function BreadcrumbTrail({ pathToLabelMap, ancestorAppMap = {}, homePath = '/app', search }: BreadcrumbsProps & { search: URLSearchParams | null }) {
  const pathname = usePathname()
  const breadcrumbs = buildBreadcrumbs(pathname, pathToLabelMap, ancestorAppMap, search)
  const hasLabels = Object.keys(pathToLabelMap).length > 0

  // Until metadata supplies labels, raw URL segments would flash in place of labels
  if (breadcrumbs.length === 0 || !hasLabels) {
    return null
  }

  return (
    <nav
      className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 text-sm"
      aria-label="Breadcrumb"
      data-qqq-id="breadcrumbs"
    >
      {/* Home crumb (Material's home icon), back to the home page (the home app, or the overview) */}
      <Link
        href={homePath}
        aria-label="Home"
        className="inline-flex shrink-0 items-center justify-center text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        data-qqq-id="breadcrumb-home"
      >
        <Home className="h-4 w-4" aria-hidden="true" />
      </Link>
      {/* Every crumb stays a link, in order. A long label truncates with an ellipsis (full text in the title) and the
          trail wraps onto another line instead of scrolling or hiding crumbs. Earlier crumbs give way first: each
          is cut at 10rem, while the current page takes the rest of its line. It stays on the line of the crumbs
          before it while 12rem of it fit there, and otherwise has a line to itself, so a long unbroken label (a
          64 character identifier) is cut where the trail's own box ends and never reaches the controls beside it.
          Accessibility: the last crumb is text with aria-current="page"; every crumb before it, including the list
          behind an open sub-view, is a link. A cut label keeps its whole text for assistive technology (the
          ellipsis is drawn by CSS) and shows it in its title. */}
      {breadcrumbs.map((crumb, index) => (
        <React.Fragment key={crumb.path + index}>
          <span className="shrink-0 text-muted-foreground/60" aria-hidden="true">/</span>
          {index === breadcrumbs.length - 1 ? (
            <span
              className="min-w-0 max-w-max flex-[1_1_12rem] truncate font-semibold text-foreground"
              title={crumb.label}
              aria-current="page"
              data-qqq-id={`breadcrumb-current-${index}`}
            >
              {crumb.label}
            </span>
          ) : (
            <Link
              title={crumb.label}
              href={crumb.href ?? crumb.path}
              className="min-w-0 max-w-[10rem] truncate text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-w-11 pointer-coarse:py-3 pointer-coarse:text-center"
              data-qqq-id={`breadcrumb-link-${index}`}
            >
              {crumb.label}
            </Link>
          )}
        </React.Fragment>
      ))}
    </nav>
  )
}
