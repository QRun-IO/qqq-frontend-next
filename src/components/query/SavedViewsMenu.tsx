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
 * @file SavedViewsMenu — Material's saved views menu for the query screen: save, rename,
 * save as, delete and new view actions; "Your Saved Views" and "Views Shared with you"; and an
 * unsaved-changes indicator with save and reset links.
 */

'use client'

import { DIALOG_BOUNDS } from '@/components/ui/controls'
import React, { useRef, useState } from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import Link from 'next/link'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { BookmarkIcon, ChevronDown, X } from 'lucide-react'

import type { QTableMetaData } from '@/types'
import type { SavedView } from '@/lib/utils/saved-view-utils'
import type { SavedViewsResult } from '@/lib/hooks/use-saved-views'

/** Dialog shown by a view action. */
type DialogKind = 'saveAs' | 'rename' | 'update' | 'delete'

/**
 * Props for the SavedViewsMenu component.
 */
interface SavedViewsMenuCommonProps {
  builtInViews?: QTableMetaData['builtInViews']
  onBuiltInView?: (view: NonNullable<QTableMetaData['builtInViews']>[number]) => void
  /** Saved view lists and actions. */
  savedViews: SavedViewsResult
  /** The view the screen was loaded from, or null for a new view. */
  currentView: SavedView | null
  /** Differences between the screen and the current (or default) view. */
  viewDiffs: string[]
  /** Opens a saved view. */
  onSelectView: (view: SavedView) => void
  /** Material-compatible create URL with the current filter and columns as presets. */
  reportHref?: string
}

type SavedViewsMenuProps = SavedViewsMenuCommonProps & ({
  /** Report editors may select a view without managing saved views. */
  selectionOnly: true
  onNewView?: never
  onStore?: never
  onDelete?: never
} | {
  selectionOnly?: false
  onNewView: () => void
  onStore: (input: { id?: number; label: string }) => Promise<void>
  onDelete: (view: SavedView) => Promise<void>
})

/**
 * Saved views dropdown and dialogs.
 *
 * @param props - Component properties.
 * @returns The menu, or null when the backend has no saved views.
 */
export function SavedViewsMenu({ builtInViews, onBuiltInView, savedViews, currentView, viewDiffs, onSelectView, onNewView, onStore, onDelete, reportHref, selectionOnly = false }: SavedViewsMenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const returnFocusRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<DialogKind | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  if (!savedViews.isAvailable && !builtInViews?.length) return null

  const isOwner = currentView ? savedViews.isOwner(currentView) : true
  const notOwnerText = 'You may not save changes to this view, because you are not its owner.'
  const modified = !selectionOnly && viewDiffs.length > 0

  const openDialog = (kind: DialogKind, opener?: HTMLButtonElement) => {
    returnFocusRef.current = opener ?? triggerRef.current
    setOpen(false)
    setError(null)
    setName(kind === 'rename' && currentView ? currentView.label : '')
    setDialog(kind)
  }

  const submit = async () => {
    if (!onStore || !onDelete) return
    setSubmitting(true)
    setError(null)
    try {
      if (dialog === 'delete' && currentView) await onDelete(currentView)
      else if (dialog === 'update' && currentView) await onStore({ id: currentView.id, label: currentView.label })
      else if (dialog === 'rename' && currentView) await onStore({ id: currentView.id, label: name.trim() })
      else await onStore({ label: name.trim() })
      setDialog(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSubmitting(false)
    }
  }

  const needsName = dialog === 'saveAs' || dialog === 'rename'
  const title = dialog === 'delete' ? 'Delete View' : dialog === 'rename' ? 'Rename View' : dialog === 'update' ? 'Update Existing View' : 'Save View As'
  const menuItem = 'flex w-full items-center px-4 py-2 text-left text-sm text-popover-foreground hover:bg-accent focus:bg-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50'
  const viewItem = (view: SavedView, group: 'your' | 'shared') => (
    <DropdownMenuPrimitive.Item asChild key={view.id}>
      <button type="button" role="menuitem" className={`${menuItem} ${currentView?.id === view.id ? 'font-semibold text-primary' : ''}`}
        onClick={() => { setOpen(false); onSelectView(view) }} data-qqq-id={`saved-view-${group}-${view.id}`}>
        {view.label}
      </button>
    </DropdownMenuPrimitive.Item>
  )

  return (
    <DropdownMenuPrimitive.Root open={open} onOpenChange={setOpen} modal={false}>
      <div className="contents" data-qqq-id="saved-views-menu">
        {/* Material's button-views hook (QRun-IO/qqq#731); the wrapper is layout-neutral */}
        <span className="contents" data-qqq-id="button-views">
          <DropdownMenuPrimitive.Trigger asChild ref={triggerRef}>
            <button
              type="button"
              className="flex items-center gap-1.5 rounded border border-input bg-background px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring"
              aria-label={currentView ? `Saved views (current view: ${currentView.label})` : 'Saved views'}
              aria-haspopup="menu"
              aria-expanded={open}
              data-qqq-id="button-saved-views"
            >
              <BookmarkIcon className="h-4 w-4" aria-hidden="true" />
              <span className="max-w-[12rem] truncate">{currentView ? currentView.label : 'Views'}</span>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </DropdownMenuPrimitive.Trigger>
        </span>

        {modified && (
          <span className="order-last flex basis-full md:basis-auto flex-wrap items-center gap-x-3 gap-y-1 text-xs" data-qqq-id="saved-view-unsaved">
            <span className="font-semibold text-foreground" title={viewDiffs.join('\n')}>
              {currentView ? `${viewDiffs.length} Unsaved Change${viewDiffs.length === 1 ? '' : 's'}` : 'Unsaved Changes'}
            </span>
            {savedViews.canStore && (!currentView || isOwner) && (
              <button type="button" className="text-primary underline hover:text-primary/80 focus:outline-none focus:ring-1 focus:ring-ring"
                onClick={(event) => openDialog(currentView ? 'update' : 'saveAs', event.currentTarget)} data-qqq-id="saved-view-save-changes">
                {currentView ? 'Save...' : 'Save View As...'}
              </button>
            )}
            <button type="button" className="text-muted-foreground underline hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              onClick={() => (currentView ? onSelectView(currentView) : onNewView?.())} data-qqq-id="saved-view-reset">
              Reset All Changes
            </button>
          </span>
        )}

        <DropdownMenuPrimitive.Portal>
          <DropdownMenuPrimitive.Content align="start" sideOffset={4} collisionPadding={8}
            aria-label="Saved views" aria-labelledby={undefined}
            onInteractOutside={event => {
              // A touch can return focus/click to the trigger after pointer-down opens the menu.
              const target = event.detail.originalEvent.target
              if (target instanceof Node && triggerRef.current?.contains(target)) event.preventDefault()
            }}
            onCloseAutoFocus={(event) => { if (dialog) event.preventDefault() }}
            className="z-[160] w-80 max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-border bg-popover py-1 shadow-sm"
            style={{ maxHeight: 'min(24rem, var(--radix-dropdown-menu-content-available-height))' }}>
            {builtInViews?.map((view) => <DropdownMenuPrimitive.Item asChild key={view.name}><button type="button" className={menuItem} onClick={() => { setOpen(false); onBuiltInView?.(view) }} data-qqq-id={`built-in-view-${view.name}`}>{view.label}</button></DropdownMenuPrimitive.Item>)}
            {!selectionOnly && <>
            <p className="px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">View Actions</p>
            {savedViews.canStore && (
              <DropdownMenuPrimitive.Item asChild disabled={Boolean(currentView) && !isOwner}>
                <button type="button" role="menuitem" className={menuItem} disabled={Boolean(currentView) && !isOwner}
                  title={currentView && !isOwner ? notOwnerText : undefined}
                  onClick={() => openDialog(currentView ? 'update' : 'saveAs')} data-qqq-id="saved-view-action-save">
                  {currentView ? 'Save...' : 'Save As...'}
                </button>
              </DropdownMenuPrimitive.Item>
            )}
            {savedViews.canStore && currentView && (
              <DropdownMenuPrimitive.Item asChild disabled={!isOwner}>
                <button type="button" role="menuitem" className={menuItem} disabled={!isOwner} title={!isOwner ? notOwnerText : undefined}
                  onClick={() => openDialog('rename')} data-qqq-id="saved-view-action-rename">Rename...</button>
              </DropdownMenuPrimitive.Item>
            )}
            {savedViews.canStore && currentView && (
              <DropdownMenuPrimitive.Item asChild>
                <button type="button" role="menuitem" className={menuItem} onClick={() => openDialog('saveAs')} data-qqq-id="saved-view-action-save-as">Save As...</button>
              </DropdownMenuPrimitive.Item>
            )}
            {savedViews.canDelete && currentView && (
              <DropdownMenuPrimitive.Item asChild disabled={!isOwner}>
                <button type="button" role="menuitem" className={menuItem} disabled={!isOwner} title={!isOwner ? notOwnerText : undefined}
                  onClick={() => openDialog('delete')} data-qqq-id="saved-view-action-delete">Delete...</button>
              </DropdownMenuPrimitive.Item>
            )}
            <DropdownMenuPrimitive.Item asChild>
              <button type="button" role="menuitem" className={menuItem} onClick={() => { setOpen(false); onNewView?.() }} data-qqq-id="saved-view-action-new">New View</button>
            </DropdownMenuPrimitive.Item>
            {reportHref && (
              <DropdownMenuPrimitive.Item asChild>
                <Link role="menuitem" className={menuItem} href={reportHref} onClick={() => setOpen(false)}
                  data-qqq-id="saved-view-action-create-report">Create Report from Current View</Link>
              </DropdownMenuPrimitive.Item>
            )}

            <div role="separator" className="my-1 border-t border-border" />
            </>}
            <p className="px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground" id="your-saved-views">Your Saved Views</p>
            <div role="group" aria-labelledby="your-saved-views" data-qqq-id="saved-views-yours">
              {savedViews.isLoading ? (
                <p className="px-4 py-2 text-sm text-muted-foreground">Loading...</p>
              ) : savedViews.error ? (
                <p role="alert" className="px-4 py-2 text-sm text-destructive">Saved views could not be loaded.</p>
              ) : savedViews.yourViews.length ? savedViews.yourViews.map((v) => viewItem(v, 'your')) : (
                <p className="px-4 py-2 text-sm italic text-muted-foreground">You do not have any saved views for this table.</p>
              )}
            </div>
            <p className="px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground" id="shared-saved-views">Views Shared with you</p>
            <div role="group" aria-labelledby="shared-saved-views" data-qqq-id="saved-views-shared">
              {!savedViews.isLoading && !savedViews.error && (savedViews.sharedViews.length ? savedViews.sharedViews.map((v) => viewItem(v, 'shared')) : (
                <p className="px-4 py-2 text-sm italic text-muted-foreground">You do not have any views shared with you for this table.</p>
              ))}
            </div>
          </DropdownMenuPrimitive.Content>
        </DropdownMenuPrimitive.Portal>

        <DialogPrimitive.Root open={dialog !== null} onOpenChange={(o) => { if (!o) setDialog(null) }}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <DialogPrimitive.Content aria-describedby={undefined} data-qqq-id="dialog-saved-view"
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                const target = returnFocusRef.current
                if (target?.isConnected) target.focus()
                else triggerRef.current?.focus()
              }}
              className={`${DIALOG_BOUNDS} fixed left-1/2 top-1/2 z-50 max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-card p-4 sm:p-6 shadow-lg focus:outline-none`}>
              <div className="mb-4 flex items-center justify-between">
                <DialogPrimitive.Title className="text-lg font-semibold text-foreground">{title}</DialogPrimitive.Title>
                <DialogPrimitive.Close className="rounded p-1 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring" aria-label="Close">
                  <X className="h-4 w-4" aria-hidden="true" />
                </DialogPrimitive.Close>
              </div>
              <form onSubmit={(e) => { e.preventDefault(); if (!needsName || name.trim()) void submit() }}>
                {needsName ? (
                  <>
                    <label htmlFor="saved-view-name" className="mb-1 block text-sm text-foreground">
                      {dialog === 'rename' ? 'Enter a new name for this view' : 'Enter a name for this view'}
                    </label>
                    <input id="saved-view-name" type="text" value={name} autoFocus onChange={(e) => setName(e.target.value)}
                      className="w-full rounded border border-input bg-background px-2 py-1.5 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
                      aria-required="true" aria-invalid={Boolean(error)} data-qqq-id="saved-views-name-input" />
                  </>
                ) : (
                  <p className="text-sm text-foreground">
                    {dialog === 'delete'
                      ? `Are you sure you want to delete the view '${currentView?.label}'?`
                      : `Are you sure you want to update the view '${currentView?.label}'?`}
                  </p>
                )}
                {error && <p role="alert" className="mt-2 text-sm text-destructive" data-qqq-id="saved-view-error">{error}</p>}
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <DialogPrimitive.Close className="rounded border border-input px-3 py-1.5 text-sm hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring">Cancel</DialogPrimitive.Close>
                  <button type="submit" disabled={submitting || (needsName && !name.trim())} data-qqq-id="saved-views-confirm-save"
                    className={`rounded px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 disabled:opacity-50 ${dialog === 'delete' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90 focus:ring-destructive' : 'bg-primary text-primary-foreground hover:bg-primary/90 focus:ring-ring'}`}>
                    {dialog === 'delete' ? 'Delete' : 'Save'}
                  </button>
                </div>
              </form>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </div>
    </DropdownMenuPrimitive.Root>
  )
}
