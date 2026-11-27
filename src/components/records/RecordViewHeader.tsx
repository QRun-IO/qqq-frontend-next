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
 * @file RecordViewHeader — record avatar, title, T1 field grid, and action controls.
 */

'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

import { LayoutGrid, List, MoreVertical, Pencil, Copy, Trash2, Play, X, Check, ClipboardCopy, History } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'

import type { QTableMetaData, QRecord, QProcessMetaData, QFieldMetaData, QWidgetMetaData, QTableMenu, QTableSection } from '@/types'
import type { AuditSource } from '@/lib/api/audits'
import type { RecordViewActionsPlacement } from '@/lib/utils/record-layout-utils'

import { selectHelpContent, VIEW_SCREEN_HELP_ROLES } from '@/lib/utils/help-utils'
import { cn } from '@/lib/utils/cn'
import { sanitizeQqqId } from '@/lib/utils/qqq-id'
import { canDeleteRecords, canEditRecords, canInsertRecords, canReadRecords } from '@/lib/auth/permissions'
import { OpenMapperAction } from '@/components/edi-mapper/OpenMapperAction'
import { useRecordRecentView } from '@/lib/hooks/use-collaboration-core'
import { usePageShortcuts } from '@/lib/hooks/use-page-shortcuts'
import { useLocationHash } from '@/lib/hooks/use-location-hash'
import { queryKeys } from '@/lib/query-client'
import { processRunHref, recordHashAction, type HashFormPresets } from '@/lib/utils/material-links'
import { getRecordActionProcesses, launchTableName } from '@/lib/utils/process-utils'
import { recordActionsMenu, recordAdditionalMenus, resolveRecordMenu, hasMenuItems, tidyDividers, type RecordMenuAction, type RecordMenuEntry, type RecordMenuContext } from '@/lib/utils/record-menu-utils'
import { recordFieldFile, deliverRecordFieldFile } from '@/lib/utils/record-download'
import { HEADER_THUMBNAIL_SIZE } from '@/lib/utils/file-preview'

import { LazyRecordTags, LazyRecordFollow, LazyCollaborationHeader } from '@/components/collaboration/LazyRecordCollaboration'
import { LazyFavoriteToggle } from '@/components/collaboration/LazyFavoriteToggle'

import { HelpIcon } from '@/components/help/HelpIcon'
import { ProcessActionHelp } from '@/components/help/ProcessActionHelp'
import { RecordActions } from './RecordActions'
import { RecordMenuIcon } from './RecordMenuIcon'
import { FieldLabel } from './FieldLabel'
import { FieldValue } from './FieldValue'
import { DeleteConfirmDialog } from './DeleteConfirmDialog'
import { AuditHistoryDialog } from './AuditHistoryDialog'
import { ShareButton } from '@/components/sharing/ShareDialog'
import { CreateChildFromLinkDialog } from './CreateChildFromLinkDialog'
import { GotoRecordButton } from './GotoRecordDialog'

/**
 * Abbreviate the record label for the compact Next UI avatar.
 * @param label - The record's display label.
 * @returns One or two initials, or a placeholder for an empty label.
 */
function getInitials(label: string): string {
  const words = label.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase()
  return words[0]?.slice(0, 2).toUpperCase() || '?'
}

/**
 * The default phone sheet already offers CRUD and process shortcuts; keep the remaining
 * metadata actions without showing those shortcuts a second time.
 *
 * @param entries - Resolved menu entries.
 * @returns New, developer, audit and custom download entries, with usable dividers.
 */
function defaultPhoneMenuExtras(entries: RecordMenuEntry[]): RecordMenuEntry[] {
  return tidyDividers(entries.flatMap((entry): RecordMenuEntry[] => {
    if (entry.kind === 'divider') return [entry]
    if (entry.kind === 'submenu') {
      const nested = defaultPhoneMenuExtras(entry.entries)
      return hasMenuItems(nested) ? [{ ...entry, entries: nested }] : []
    }
    return ['new', 'developerMode', 'audit', 'downloadFile'].includes(entry.action.type) ? [entry] : []
  }))
}

/**
 * Renders metadata actions inside the phone dialog, including nested table menus.
 *
 * @param props - Resolved entries and the shared action callback.
 * @returns Focusable menu actions for the phone sheet.
 */
function PhoneRecordMenuItems({ entries, onAction }: { entries: RecordMenuEntry[]; onAction: (action: RecordMenuAction) => void }) {
  return <>
    {entries.map((entry) => {
      if (entry.kind === 'divider') return <div key={entry.key} className="my-1 h-px bg-border" role="separator" />
      if (entry.kind === 'submenu') return (
        <div key={entry.key} role="group" aria-label={entry.label}>
          <p className="px-6 py-1.5 text-xs font-semibold text-muted-foreground">{entry.label}</p>
          <PhoneRecordMenuItems entries={entry.entries} onAction={onAction} />
        </div>
      )
      return <div key={entry.key} className="flex items-center"><button type="button" disabled={entry.disabled} onClick={() => onAction(entry.action)}
        className="flex min-h-11 w-full items-center gap-3 px-6 py-3 text-left text-sm text-foreground hover:bg-accent focus:bg-accent focus:outline-none disabled:opacity-50"
        data-qqq-id={`mobile-action-${entry.id}`}>
        <RecordMenuIcon entry={entry} />{entry.label}
      </button>{entry.action.type === 'runProcess' && <ProcessActionHelp process={entry.action.process} />}</div>
    })}
  </>
}

/**
 * Props for the {@link RecordViewHeader} component.
 */
interface RecordViewHeaderProps {
  /** Places desktop record actions beside the title or in the identity controls. */
  actionsPlacement?: RecordViewActionsPlacement
  /** Table metadata used for label, primary key field, and field lookups. */
  tableMetaData: QTableMetaData
  /** The record being displayed. */
  record: QRecord
  /** Ordered T1 fields to render as compact key/value pairs under the title. */
  t1Fields: QFieldMetaData[]
  /**
   * The primary (T1 or untiered) sections whose fields are flattened into the header: the header
   * is where their section help shows in the tabs view (QRun-IO/qqq#681).
   */
  t1Sections?: QTableSection[]
  /** Current view mode controlling which toggle button appears active. */
  viewMode: 'tabs' | 'list'
  /** Callback to switch the view mode. */
  setViewMode: (mode: 'tabs' | 'list') => void
  /** When true, the RecordActions bar is not rendered. */
  hideActions: boolean
  /** Processes available for this table (passed through to RecordActions). */
  processes?: QProcessMetaData[]
  /** Every process in instance metadata, for a menu's named RUN_PROCESS item. */
  allProcesses?: Record<string, QProcessMetaData>
  /** Full table metadata map for rendering possibleValueSource fields as hover links. */
  allTables?: Record<string, QTableMetaData>
  /** Navigation context used to build outgoing record links with a back reference. */
  navigateFrom: { path: string; label: string }
  /** How the current user can read audits; `null` hides the Audit action. */
  auditSource?: AuditSource
  /** Widget metadata, for WIDGET-adorned T1 fields. */
  widgetMetaDataMap?: Record<string, QWidgetMetaData>
  /** Reloads the record and its children (after a child is created from a link). */
  onRecordChanged?: () => void
  /** Shows the card/list view-mode toggle (default true; screens without sections hide it). */
  showViewModeToggle?: boolean
}

/**
 * Renders the header block of the record detail page.
 *
 * Displays a 56 × 56 px initials avatar, the record label as an `<h1>`,
 * a compact T1 field grid with hover-card links for possibleValueSource fields,
 * a card/list view-mode radio toggle, and the action bar (desktop) or bottom-
 * sheet trigger (mobile). The mobile bottom sheet mounts a
 * {@link DeleteConfirmDialog} when the Delete action is tapped.
 *
 * @param props - See {@link RecordViewHeaderProps}.
 * @returns The full record header block: avatar + title + T1 grid + view-mode
 *   toggle + action controls. On mobile, also conditionally renders the
 *   bottom-sheet overlay and delete dialog.
 */
export function RecordViewHeader({
  actionsPlacement = 'IN_IDENTITY_SECTION',
  tableMetaData,
  record,
  t1Fields,
  t1Sections,
  viewMode,
  setViewMode,
  hideActions,
  processes,
  allProcesses,
  allTables,
  navigateFrom,
  auditSource = null,
  widgetMetaDataMap,
  onRecordChanged,
  showViewModeToggle = true,
}: RecordViewHeaderProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [auditOpen, setAuditOpen] = useState(false)
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false)
  const [showMobileDeleteDialog, setShowMobileDeleteDialog] = useState(false)
  const [idCopied, setIdCopied] = useState(false)
  const mobileActionsTrigger = useRef<HTMLButtonElement>(null)
  const mobileActionsClose = useRef<HTMLButtonElement>(null)
  const auditTrigger = useRef<HTMLButtonElement>(null)

  /**
   * Closes the phone action sheet and returns focus to its trigger. The sheet's items unmount
   * when it closes, so a dialog opened from one would otherwise restore focus to the body
   * (QRun-IO/qqq#694); focusing the stable trigger first makes it the dialog's return target.
   */
  const closeMobileActions = () => {
    mobileActionsTrigger.current?.focus()
    setMobileActionsOpen(false)
  }

  /**
   * Keeps Tab and Shift+Tab inside the open action sheet (a modal dialog), wrapping at either end.
   *
   * @param event - The keydown event of a Tab press inside the sheet.
   */
  const trapTab = (event: React.KeyboardEvent<HTMLElement>) => {
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]'))
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  // Move focus into the action sheet when it opens, so keyboard and screen-reader users land in it.
  useEffect(() => {
    if (mobileActionsOpen) mobileActionsClose.current?.focus()
  }, [mobileActionsOpen])

  const primaryKey = record.values[tableMetaData.primaryKeyField] as string | number
  useRecordRecentView({ targetType: 'RECORD', targetName: tableMetaData.name, recordId: String(primaryKey) })

  /**
   * Copies the record's primary key value to the clipboard.
   * Shows a {@link Check} icon for 2 seconds, then reverts to the copy icon.
   */
  function handleCopyId() {
    void navigator.clipboard.writeText(String(primaryKey)).then(() => {
      setIdCopied(true)
      setTimeout(() => setIdCopied(false), 2000)
    })
  }
  const canEdit = canEditRecords(tableMetaData)
  const canInsert = canInsertRecords(tableMetaData)
  const canDelete = canDeleteRecords(tableMetaData)

  const availableProcesses = getRecordActionProcesses(processes, tableMetaData.name)

  // Material record-view shortcuts: n new, e edit, c copy, d delete, a audit (same permission rules as the buttons).
  const tablePath = `/app/${encodeURIComponent(tableMetaData.name)}`
  const recordPath = `${tablePath}/${encodeURIComponent(String(primaryKey))}`
  const menuContext: RecordMenuContext = {
    tableMetaData, record, canInsert, canEdit, canDelete, canAudit: Boolean(auditSource),
    processes: availableProcesses, allProcesses,
  }
  const actionEntries = resolveRecordMenu(recordActionsMenu(tableMetaData).items, menuContext)
  const resolveMenu = (menu: QTableMenu) => resolveRecordMenu(menu.items, menuContext)
  const additionalMenus = recordAdditionalMenus(tableMetaData).map((menu) => ({ menu, entries: resolveMenu(menu) }))
  const hasCustomActionsMenu = (tableMetaData.menus ?? []).some((menu) => menu.slot === 'VIEW_SCREEN_ACTIONS')
  const phoneActionEntries = hasCustomActionsMenu ? actionEntries : defaultPhoneMenuExtras(actionEntries)
  const hasMetadataActions = (tableMetaData.menus ?? []).some((menu) =>
    (menu.slot === 'VIEW_SCREEN_ACTIONS' || menu.slot === 'VIEW_SCREEN_ADDITIONAL') && hasMenuItems(resolveMenu(menu)))
  // Show the Actions controls whenever the resolved menu has something to offer. The default menu
  // always resolves Developer Mode (and Audit when the user can read audits), so a table without
  // processes or a custom menu, or a read-only table, still reaches them, as Material did (#45).
  const hasRecordActions = hasMenuItems(actionEntries) || canEdit || canInsert || canDelete
    || availableProcesses.length > 0 || hasMetadataActions

  /**
   * Runs a resolved menu action from either the desktop dropdown or the phone sheet.
   *
   * @param action - The selected metadata or default menu action.
   */
  const onAction = (action: RecordMenuAction) => {
    if (mobileActionsOpen) closeMobileActions()
    switch (action.type) {
      case 'new': router.push(`${tablePath}/create`); break
      case 'copy': router.push(`${recordPath}/copy`); break
      case 'edit': router.push(`${recordPath}/edit`); break
      case 'delete': setShowMobileDeleteDialog(true); break
      case 'developerMode': router.push(`${recordPath}/dev`); break
      case 'audit': setAuditOpen(true); break
      case 'runProcess':
        router.push(processRunHref(action.process.name, { recordId: primaryKey, returnTo: recordPath, tableName: launchTableName(action.process, tableMetaData.name) }))
        break
      case 'downloadFile': {
        const file = recordFieldFile(tableMetaData, record, action.fieldName)
        if (file) deliverRecordFieldFile(file)
        break
      }
    }
  }
  // Material hash links on a record view: #audit, #/launchProcess={process}, #/createChild={table}/defaultValues=...
  const [hash, clearHash] = useLocationHash()
  const hashAction = useMemo(() => recordHashAction(hash), [hash])
  const [createChild, setCreateChild] = useState<(HashFormPresets & { tableName: string }) | null>(null)
  // a hash-launched process that is not this table's own (one added to every screen) reads this record's table;
  // those are always in this screen's list, so a process missing from it (a hidden table process) names no table
  const hashProcess = hashAction?.type === 'launchProcess' ? processes?.find((process) => process.name === hashAction.processName) : undefined
  const hashLaunchTable = hashProcess ? launchTableName(hashProcess, tableMetaData.name) : undefined
  useEffect(() => {
    if (!hashAction) return
    if (hashAction.type === 'audit' && auditSource) setAuditOpen(true)
    else if (hashAction.type === 'launchProcess') router.replace(processRunHref(hashAction.processName, { recordId: primaryKey, returnTo: recordPath, tableName: hashLaunchTable }))
    else if (hashAction.type === 'createChild') setCreateChild(hashAction)
  }, [hashAction, auditSource, router, primaryKey, recordPath, hashLaunchTable])

  usePageShortcuts({
    n: !hideActions && canInsert && (() => router.push(`${tablePath}/create`)),
    e: !hideActions && canEdit && (() => router.push(`${recordPath}/edit`)),
    c: !hideActions && canInsert && (() => router.push(`${recordPath}/copy`)),
    // Shift+D, not d: a destructive action needs more than one stray key press (it still asks to confirm)
    D: !hideActions && canDelete && (() => setShowMobileDeleteDialog(true)),
    a: Boolean(auditSource) && (() => setAuditOpen(true)),
  })

  const desktopActions = !hideActions && (
    <div className="hidden md:flex md:flex-wrap md:items-center md:gap-2" data-qqq-id="record-view-desktop-actions">
      {tableMetaData.shareableTableMetaData && <ShareButton tableMetaData={tableMetaData} record={record} />}
      {hasRecordActions && <RecordActions className="flex-wrap" tableMetaData={tableMetaData} record={record}
        actionEntries={actionEntries} resolveMenu={resolveMenu} onAction={onAction} />}
    </div>
  )

  return (
    <div data-qqq-id={`record-view-header-${sanitizeQqqId(tableMetaData.name)}`}>
    <div className="flex flex-wrap items-start gap-4" data-qqq-id="record-view-header">
      <div
        className="mt-1 flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-full bg-muted text-lg font-semibold text-muted-foreground"
        aria-hidden="true"
        data-qqq-id={`record-view-avatar-${sanitizeQqqId(tableMetaData.name)}`}
      >
        {getInitials(record.recordLabel || `${tableMetaData.label} ${record.values[tableMetaData.primaryKeyField]}`)}
      </div>
      {/* The title keeps at least 14rem; when the controls do not fit beside it (phones, tablets
          with the sidebar open) they wrap onto their own row instead of squeezing the title. */}
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight text-foreground md:text-3xl" data-qqq-id={`record-view-title-${sanitizeQqqId(tableMetaData.name)}`}>
            {record.recordLabel || `${tableMetaData.label} #${record.values[tableMetaData.primaryKeyField]}`}
          </h1>
          <LazyFavoriteToggle target={{ targetType: 'RECORD', targetName: tableMetaData.name, recordId: String(primaryKey) }} label={record.recordLabel || tableMetaData.label} href={recordPath} />
          <HelpIcon label={tableMetaData.label} helpContents={tableMetaData.helpContents?.help} roles={VIEW_SCREEN_HELP_ROLES} helpKey={`table:${tableMetaData.name};slot:help`} data-qqq-id={`table-help-${tableMetaData.name}`} />
          <LazyRecordFollow table={tableMetaData} pk={String(primaryKey)} />
          {/* D-V-5: Copy record ID to clipboard */}
          <button
            type="button"
            onClick={handleCopyId}
            title="Copy record ID"
            aria-label="Copy record ID"
            data-qqq-id="button-copy-record-id"
            className={cn(
              'mt-1 flex-shrink-0 rounded-md p-1 text-muted-foreground',
              'hover:bg-accent hover:text-foreground',
              'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1',
              'transition-colors duration-150'
            )}
          >
            {idCopied
              ? <Check className="h-4 w-4 text-green-500" aria-hidden="true" />
              : <ClipboardCopy className="h-4 w-4" aria-hidden="true" />
            }
          </button>
          {actionsPlacement === 'INLINE_WITH_PAGE_TITLE' && desktopActions}
          {/* Presence, owner/assignee and Share take their own full-width row, so they never strand
              the copy button (or the inline actions) on a line of its own */}
          <LazyCollaborationHeader table={tableMetaData} record={record} />
        </div>
        <LazyRecordTags table={tableMetaData} pk={String(primaryKey)} />
        {viewMode === 'tabs' && (t1Sections ?? []).filter((section) => !section.widgetName && selectHelpContent(section.helpContents, VIEW_SCREEN_HELP_ROLES)).map((section) => (
          <div key={section.name} className="mt-1 flex items-center gap-1 text-xs text-muted-foreground" data-qqq-id={`record-header-section-${section.name}`}>
            {section.label && <span>{section.label}</span>}
            <HelpIcon label={section.label || tableMetaData.label} helpContents={section.helpContents} roles={VIEW_SCREEN_HELP_ROLES} helpKey={`table:${tableMetaData.name};section:${section.name}`} data-qqq-id={`section-help-${section.name}`} />
          </div>
        ))}
        {/* T1 fields in a row under the name, each as wide as its value (up to 32rem), wrapping as the header narrows */}
        {t1Fields.length > 0 && (
          <dl
            className="mt-2 flex flex-wrap gap-x-8 gap-y-2"
            data-qqq-id="record-primary-sections"
          >
            {t1Fields.map((field) => (
              <div key={field.name} className="flex min-w-[8rem] max-w-[32rem] flex-col" data-qqq-id={`record-field-${field.name}`}>
                <dt className="text-xs text-muted-foreground">
                  <FieldLabel field={field} data-qqq-id={`field-label-${field.name}`} helpKey={`table:${tableMetaData.name};field:${field.name}`} />
                </dt>
                <dd className="min-w-0 text-sm [overflow-wrap:anywhere]">
                  <FieldValue field={field} record={record} allTables={allTables} navigateFrom={navigateFrom} widgetMetaDataMap={widgetMetaDataMap} tableMetaData={tableMetaData} thumbnailSize={HEADER_THUMBNAIL_SIZE} />
                </dd>
              </div>
            ))}
            {/* One-to-one join fields */}

          </dl>
        )}
      </div>
      <div className="flex w-full flex-wrap items-center gap-2 md:w-auto" data-qqq-id="record-view-controls">
        {/* View mode toggle */}
        {showViewModeToggle && <div
          className="flex rounded-lg border border-border bg-muted/50 p-0.5"
          role="radiogroup"
          aria-label="View mode"
          data-qqq-id="record-view-mode-toggle"
        >
          <button
            role="radio"
            aria-checked={viewMode === 'tabs'}
            aria-label="Card view"
            onClick={() => setViewMode('tabs')}
            className={cn(
              'rounded-md p-1.5 transition-colors',
              viewMode === 'tabs'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <LayoutGrid className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            role="radio"
            aria-checked={viewMode === 'list'}
            aria-label="List view"
            onClick={() => setViewMode('list')}
            className={cn(
              'rounded-md p-1.5 transition-colors',
              viewMode === 'list'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <List className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>}

        {/* Go To another record of this table by its key (tables with Material gotoFieldNames) */}
        <GotoRecordButton
          tableMetaData={tableMetaData}
          className={cn(
            'inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-input px-3 py-2 text-sm font-medium',
            'text-foreground bg-card hover:bg-accent',
            'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
            'transition-colors duration-150'
          )}
        />

        {auditSource && (
          <button
            ref={auditTrigger}
            type="button"
            onClick={() => setAuditOpen(true)}
            data-qqq-id="button-audit"
            aria-label={`Audit history for ${record.recordLabel || tableMetaData.label}`}
            className={cn(
              'inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm font-medium',
              'text-foreground bg-card hover:bg-accent',
              'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
              'transition-colors duration-150'
            )}
          >
            <History className="h-4 w-4" aria-hidden="true" />
            Audit
          </button>
        )}

        {!hideActions && (
          <>
            {/* Desktop: Radix DropdownMenu (already has focus trap via Radix) — MED-17 */}
            {actionsPlacement === 'IN_IDENTITY_SECTION' && desktopActions}

            {/* Mobile: bottom-sheet trigger button — MED-17 */}
            <div className="flex items-center gap-2 md:hidden">
              {tableMetaData.shareableTableMetaData && <ShareButton tableMetaData={tableMetaData} record={record} />}
              {hasRecordActions && <button
                type="button"
                ref={mobileActionsTrigger}
                onClick={() => setMobileActionsOpen(true)}
                aria-label="Record actions"
                aria-haspopup="dialog"
                aria-expanded={mobileActionsOpen}
                data-qqq-id="button-mobile-actions"
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-2 text-sm font-medium',
                  'text-foreground bg-card hover:bg-accent',
                  'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
                  'transition-colors duration-150'
                )}
              >
                Actions
                <MoreVertical className="h-4 w-4" aria-hidden="true" />
              </button>}
            </div>
          </>
        )}
      </div>

      {/* Mobile actions bottom-sheet — MED-17 */}
      {mobileActionsOpen && hasRecordActions && (
        <div className="md:hidden" data-qqq-id="mobile-actions-sheet">
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/40"
            onClick={closeMobileActions}
            aria-hidden="true"
          />
          {/* Bottom sheet panel */}
          <div
            className="fixed bottom-0 left-0 right-0 z-50 flex max-h-[85vh] flex-col rounded-t-xl border-t border-border bg-card shadow-lg"
            role="dialog"
            aria-modal="true"
            aria-label="Record actions"
            data-qqq-id="mobile-actions-panel"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation()
                closeMobileActions()
              } else if (event.key === 'Tab') {
                trapTab(event)
              }
            }}
          >
            {/* Drag handle */}
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <span className="text-base font-semibold text-foreground">Actions</span>
              <button
                ref={mobileActionsClose}
                type="button"
                onClick={closeMobileActions}
                aria-label="Close actions menu"
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full',
                  'text-muted-foreground hover:bg-accent hover:text-foreground',
                  'focus:outline-none focus:ring-2 focus:ring-ring'
                )}
                data-qqq-id="mobile-actions-close"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex min-h-0 flex-col overflow-y-auto overscroll-contain py-2" data-qqq-id="mobile-actions-list">
              {tableMetaData.name === 'edi_map' && canReadRecords(tableMetaData) && <OpenMapperAction mapId={primaryKey} />}
              {/* Edit */}
              {!hasCustomActionsMenu && canEdit && (
                <button
                  type="button"
                  onClick={() => onAction({ type: 'edit' })}
                  className={cn(
                    'flex items-center gap-3 px-6 py-3.5 text-sm text-foreground',
                    'hover:bg-accent focus:outline-none focus:bg-accent',
                    'transition-colors duration-100'
                  )}
                  data-qqq-id="mobile-action-edit"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Edit {tableMetaData.label}
                </button>
              )}

              {/* Copy */}
              {!hasCustomActionsMenu && canInsert && (
                <button
                  type="button"
                  onClick={() => onAction({ type: 'copy' })}
                  className={cn(
                    'flex items-center gap-3 px-6 py-3.5 text-sm text-foreground',
                    'hover:bg-accent focus:outline-none focus:bg-accent',
                    'transition-colors duration-100'
                  )}
                  data-qqq-id="mobile-action-copy"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  Copy {tableMetaData.label}
                </button>
              )}

              {/* Processes */}
              {!hasCustomActionsMenu && availableProcesses.map((process) => (
                <div key={process.name} className="flex items-center"><button
                  key={process.name}
                  type="button"
                  onClick={() => onAction({ type: 'runProcess', process })}
                  className={cn(
                    'flex items-center gap-3 px-6 py-3.5 text-sm text-foreground',
                    'hover:bg-accent focus:outline-none focus:bg-accent',
                    'transition-colors duration-100'
                  )}
                  data-qqq-id={`mobile-action-${process.name}`}
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {process.label}
                </button><ProcessActionHelp process={process} /></div>
              ))}

              {hasMenuItems(phoneActionEntries) && <PhoneRecordMenuItems entries={phoneActionEntries} onAction={onAction} />}
              {additionalMenus.filter(({ entries }) => hasMenuItems(entries)).map(({ menu, entries }, index) => (
                <div key={`${menu.label}-${index}`} role="group" aria-label={menu.label || 'Additional actions'}>
                  <p className="px-6 py-1.5 text-xs font-semibold text-muted-foreground">{menu.label || 'Additional actions'}</p>
                  <PhoneRecordMenuItems entries={entries} onAction={onAction} />
                </div>
              ))}

              {/* Separator before delete */}
              {!hasCustomActionsMenu && canDelete && (canEdit || canInsert || availableProcesses.length > 0 || hasMenuItems(phoneActionEntries) || additionalMenus.some(({ entries }) => hasMenuItems(entries))) && (
                <div className="my-1 h-px bg-border" role="separator" />
              )}

              {/* Delete */}
              {!hasCustomActionsMenu && canDelete && (
                <button
                  type="button"
                  onClick={() => onAction({ type: 'delete' })}
                  className={cn(
                    'flex items-center gap-3 px-6 py-3.5 text-sm text-destructive',
                    'hover:bg-destructive/10 focus:outline-none focus:bg-destructive/10',
                    'transition-colors duration-100'
                  )}
                  data-qqq-id="mobile-action-delete"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Delete {tableMetaData.label}
                </button>
              )}
            </div>

            {/* Safe area spacer for mobile browsers */}
            <div className="h-safe-area-inset-bottom pb-4" />
          </div>
        </div>
      )}

      {/*
       * Delete dialog triggered from mobile actions sheet.
       * HIGH-4: DeleteConfirmDialog uses @radix-ui/react-dialog (DialogPrimitive.Content) which
       * provides a built-in focus trap, Escape-key dismissal, and focus restoration on close.
       * No additional focus-trap logic is needed — Radix handles it automatically.
       */}
      {auditSource && (
        <AuditHistoryDialog
          open={auditOpen}
          onOpenChange={(open) => {
            setAuditOpen(open)
            if (!open && hashAction?.type === 'audit') clearHash()
          }}
          source={auditSource}
          tableMetaData={tableMetaData}
          primaryKey={primaryKey}
          recordLabel={record.recordLabel || String(primaryKey)}
          returnFocusRef={auditTrigger}
        />
      )}

      {createChild && (
        <CreateChildFromLinkDialog
          tableName={createChild.tableName}
          presets={createChild}
          onClose={() => {
            setCreateChild(null)
            clearHash()
          }}
          onCreated={() => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.widgets() })
            onRecordChanged?.()
          }}
        />
      )}

      {showMobileDeleteDialog && (
        <DeleteConfirmDialog
          tableMetaData={tableMetaData}
          record={record}
          onClose={() => setShowMobileDeleteDialog(false)}
          onDeleted={() => {
            router.push(`/app/${tableMetaData.name}`)
          }}
        />
      )}
      </div>
    </div>
  )
}
