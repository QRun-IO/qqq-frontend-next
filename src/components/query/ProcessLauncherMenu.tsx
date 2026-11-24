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
 * @file ProcessLauncherMenu — the query screen's Actions menu (Material's QueryScreenActionMenu):
 * Bulk Load/Edit/Edit With File/Delete when the table's capabilities, the user's permissions and
 * the `{table}.bulk*` processes allow them, then the table's own processes, then the processes
 * the instance adds to every query screen, then Developer Mode (the table's developer page). Each
 * item shows Material's icon (a process's own icon, else an arrow). Launching is delegated to the
 * caller, which passes the current selection to the process.
 */

'use client'

import React, { useState, useRef, useEffect } from 'react'
import Link from 'next/link'

import { Play, ChevronDown } from 'lucide-react'

import type { QIcon, QProcessMetaData, QTableMetaData } from '@/types'

import { hasCapability } from '@/lib/utils/query-columns'
import { menuItemQqqId } from '@/lib/utils/qqq-id'

import { ProcessActionHelp } from '@/components/help/ProcessActionHelp'
import { MetadataIcon } from '@/components/layout/MetadataIcon'

/** Bulk actions offered by the menu, in Material's order, with Material's icons. */
const BULK_ACTIONS = [
  { suffix: 'bulkInsert', label: 'Bulk Load', capability: 'TABLE_INSERT', permission: 'insertPermission', needsSelection: false, iconName: 'library_add' },
  { suffix: 'bulkEdit', label: 'Bulk Edit', capability: 'TABLE_UPDATE', permission: 'editPermission', needsSelection: true, iconName: 'edit' },
  { suffix: 'bulkEditWithFile', label: 'Bulk Edit With File', capability: 'TABLE_UPDATE', permission: 'editPermission', needsSelection: false, iconName: 'edit_note' },
  { suffix: 'bulkDelete', label: 'Bulk Delete', capability: 'TABLE_DELETE', permission: 'deletePermission', needsSelection: true, iconName: 'delete' },
] as const

/** Material's icon for a process that declares none. */
const DEFAULT_PROCESS_ICON = 'arrow_forward'

/**
 * Props for the ProcessLauncherMenu component.
 */
interface ProcessLauncherMenuProps {
  /** Table the query screen shows. */
  tableMetaData: QTableMetaData
  /** Every process in the instance (bulk processes are hidden, so they come from here). */
  allProcesses: Record<string, QProcessMetaData>
  /** The table's visible processes, then the processes added to every screen (other tables' or none). */
  processes: QProcessMetaData[]
  /** How many records the current selection covers. */
  selectionCount: number
  /** Launches a process with the current selection. */
  onLaunch: (process: QProcessMetaData) => void
  /** Reports why a process was not launched (for example, nothing selected). */
  onBlocked: (message: string) => void
}

/** One entry in the actions menu. */
interface MenuEntry {
  key: string
  label: string
  process: QProcessMetaData
  /** Material icon name shown before the label. */
  iconName: string
  /** The process's own icon (name or image path), which wins over `iconName`. */
  icon?: QIcon
  blockedMessage?: string
}

/**
 * Builds the menu entries: permitted bulk actions, then table processes sorted by label, then
 * (as in Material, after a divider and in their configured order) the processes added to every
 * screen, which may be hidden from navigation.
 *
 * @param props - The menu props.
 * @returns Bulk entries, table process entries and all-screens process entries.
 */
export function buildActionEntries({ tableMetaData, allProcesses, processes, selectionCount }: Omit<ProcessLauncherMenuProps, 'onLaunch' | 'onBlocked'>): { bulk: MenuEntry[]; table: MenuEntry[]; added: MenuEntry[] } {
  const bulk: MenuEntry[] = []
  for (const action of BULK_ACTIONS) {
    const capabilities = tableMetaData.clientCapabilities
    const declared = capabilities?.[action.suffix]
    const name = capabilities === undefined ? `${tableMetaData.name}.${action.suffix}` : declared?.available ? declared.processName : undefined
    if (!name) continue
    const process = allProcesses[name]
    if (!process || process.hasPermission === false) continue
    // The server's `available` says the process exists and this person may run it; it does not say
    // the table takes that write. A table without the capability refuses it, so it is not offered.
    if (!hasCapability(tableMetaData, action.capability)) continue
    if (capabilities === undefined && !tableMetaData[action.permission]) continue
    bulk.push({
      key: action.suffix,
      label: action.label,
      process,
      iconName: action.iconName,
      blockedMessage: action.needsSelection && selectionCount === 0 ? `No records were selected to ${action.label}.` : undefined,
    })
  }
  const processEntry = (process: QProcessMetaData): MenuEntry => {
    let blockedMessage: string | undefined
    const min = process.minInputRecords
    const max = process.maxInputRecords
    if (min != null && min > 0 && selectionCount === 0) blockedMessage = `No records were selected for the process: ${process.label}`
    else if (min != null && selectionCount < min) blockedMessage = `Too few records were selected for the process: ${process.label}.  A minimum of ${min} is required.`
    else if (max != null && selectionCount > max) blockedMessage = `Too many records were selected for the process: ${process.label}.  A maximum of ${max} is allowed.`
    return { key: process.name, label: process.label, process, iconName: process.iconName || DEFAULT_PROCESS_ICON, icon: process.icon, blockedMessage }
  }
  const table = processes
    .filter((p) => p.tableName === tableMetaData.name && !p.isHidden && p.hasPermission !== false)
    .sort((a, b) => a.label.localeCompare(b.label))
    .map(processEntry)
  const added = processes
    .filter((p) => p.tableName !== tableMetaData.name && p.hasPermission !== false && !bulk.some((entry) => entry.process.name === p.name))
    .map(processEntry)
  return { bulk, table, added }
}

/**
 * Dropdown "Actions" menu for the record query page.
 *
 * @param props - Component properties.
 * @returns The menu, or null when there is nothing to offer.
 */
export function ProcessLauncherMenu(props: ProcessLauncherMenuProps) {
  const { onLaunch, onBlocked } = props
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-help-surface]')) return
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [isOpen])

  const { bulk, table, added } = buildActionEntries(props)

  const choose = (entry: MenuEntry) => {
    setIsOpen(false)
    if (entry.blockedMessage) onBlocked(entry.blockedMessage)
    else onLaunch(entry.process)
  }

  // Material's menu-item-{label} hook sits on a layout-neutral wrapper (QRun-IO/qqq#731)
  const item = (entry: MenuEntry) => (
    <span key={entry.key} role="none" className="contents" data-qqq-id={menuItemQqqId(undefined, entry.label)}>
    <span role="none" className="flex items-center">
    <button
      type="button"
      role="menuitem"
      onClick={() => choose(entry)}
      className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-popover-foreground transition-colors hover:bg-accent focus:bg-accent focus:outline-none"
      data-qqq-id={`process-launcher-item-${entry.process.name}`}
    >
      <MetadataIcon icon={entry.icon} iconName={entry.iconName} kind="process" className="h-3.5 w-3.5 text-muted-foreground" />
      <span className="truncate">{entry.label}</span>
    </button>
    <ProcessActionHelp process={entry.process} />
    </span>
    </span>
  )

  return (
    <div ref={containerRef} className="relative" data-qqq-id="process-launcher-menu">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded border border-input bg-background px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring"
        aria-label="Actions"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        data-qqq-id="process-launcher-trigger"
      >
        <Play className="h-4 w-4" aria-hidden="true" />
        Actions
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="absolute right-0 z-20 mt-1 w-60 rounded-xl border border-border bg-popover shadow-sm" role="menu" aria-label="Actions">
          <div className="max-h-72 overflow-y-auto py-1">
            {bulk.map(item)}
            {bulk.length > 0 && table.length > 0 && <div role="separator" className="my-1 border-t border-border" />}
            {table.map(item)}
            {added.length > 0 && bulk.length + table.length > 0 && <div role="separator" className="my-1 border-t border-border" />}
            {added.map(item)}
            {/* Material always ends the menu with the table's developer page */}
            <Link
              href={`/app/${encodeURIComponent(props.tableMetaData.name)}/dev`}
              prefetch={false}
              role="menuitem"
              onClick={() => setIsOpen(false)}
              className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-popover-foreground transition-colors hover:bg-accent focus:bg-accent focus:outline-none"
              data-qqq-id="process-launcher-developer-mode"
            >
              <MetadataIcon iconName="code" className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="truncate">Developer Mode</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
