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
 * @file account-menu-links — links an application declares for the account menu: a labelled
 * group of links to the tools that go with one environment (a mail capture inbox, an identity
 * provider's admin page, a message broker's console).
 *
 * The contract is a widget in the instance metadata, the same carrier the Tools shortcut uses,
 * because an application can declare a widget without any change to QQQ itself and the metadata
 * response already publishes a widget's `type`, `label`, `hasPermission` and `defaultValues`:
 *
 * ```json
 * "widgets": {
 *   "localTools": {
 *     "name": "localTools",
 *     "label": "Local tools",
 *     "type": "ACCOUNT_MENU_LINKS",
 *     "hasPermission": true,
 *     "defaultValues": {
 *       "links": [
 *         { "label": "Mail inbox", "url": "http://localhost:8025/", "icon": "mail" },
 *         { "label": "Identity provider", "url": "https://id.example.com/admin/" }
 *       ]
 *     }
 *   }
 * }
 * ```
 *
 * Everything that arrives is untrusted: a link that is not exactly a label and a safe URL is
 * dropped, never repaired and never rendered.
 */

import type { QInstance } from '@/types'

/** Widget `type` that declares a group of account menu links. */
export const ACCOUNT_MENU_LINKS_WIDGET_TYPE = 'ACCOUNT_MENU_LINKS'

/** Most links one group shows; the menu is a menu, not a directory. */
export const ACCOUNT_MENU_LINKS_MAX = 12

/** Longest label kept, in characters. */
const LABEL_MAX = 80

/** A Material icon name, as the menu's other metadata icons use. */
const ICON_NAME = /^[a-z0-9_]{1,40}$/

/** Hosts that are this machine. */
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]']

/** One link, ready to render. */
export interface AccountMenuLink {
  /** Text of the menu item. */
  label: string
  /** The normalized, safe URL. */
  href: string
  /** Material icon name, when the application named a well-formed one. */
  icon?: string
}

/** One labelled group of links. */
export interface AccountMenuLinkGroup {
  /** The declaring widget's name (a stable key and CSS hook). */
  name: string
  /** The group's heading. */
  label: string
  /** Its links, in declared order; never empty. */
  links: AccountMenuLink[]
}

/**
 * The house rule for a link an application supplies: `https:` anywhere, or `http:` to this
 * machine (`localhost`, `127.0.0.1`, `[::1]`), absolute, and without credentials. Everything else
 * (`javascript:`, `data:`, plain `http:` to another host, a relative path, a URL with a user name
 * or password) is refused.
 *
 * @param value - The declared URL.
 * @returns The normalized URL, or undefined when it is not allowed.
 */
export function accountMenuLinkHref(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const url = new URL(value.trim())
    const loopback = LOOPBACK_HOSTS.includes(url.hostname)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return undefined
    if (url.username || url.password) return undefined
    return url.href
  } catch {
    return undefined
  }
}

/**
 * Reads one declared link.
 *
 * @param value - An entry of `defaultValues.links`.
 * @returns The link, or undefined when it has no label or no allowed URL.
 */
function readLink(value: unknown): AccountMenuLink | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { label, url, icon } = value as Record<string, unknown>
  const text = typeof label === 'string' ? label.trim().slice(0, LABEL_MAX) : ''
  const href = accountMenuLinkHref(url)
  if (!text || !href) return undefined
  return { label: text, href, ...(typeof icon === 'string' && ICON_NAME.test(icon) ? { icon } : {}) }
}

/**
 * The link groups an instance declares for the account menu: every widget of type
 * {@link ACCOUNT_MENU_LINKS_WIDGET_TYPE} the user may see, in metadata order, with the links
 * that pass {@link accountMenuLinkHref}. A group left without links is not a group.
 *
 * @param metadata - Permission-filtered instance metadata, when loaded.
 * @returns The groups; empty when the application declares none.
 */
export function accountMenuLinkGroups(metadata: Pick<QInstance, 'widgets'> | undefined): AccountMenuLinkGroup[] {
  const groups: AccountMenuLinkGroup[] = []
  for (const [name, widget] of Object.entries(metadata?.widgets ?? {})) {
    if (widget?.type !== ACCOUNT_MENU_LINKS_WIDGET_TYPE || widget.hasPermission === false) continue
    const declared = widget.defaultValues?.links
    if (!Array.isArray(declared)) continue
    const links = declared.flatMap((entry) => readLink(entry) ?? []).slice(0, ACCOUNT_MENU_LINKS_MAX)
    if (links.length === 0) continue
    const label = typeof widget.label === 'string' && widget.label.trim() ? widget.label.trim().slice(0, LABEL_MAX) : 'Links'
    groups.push({ name, label, links })
  }
  return groups
}
