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
 * @file AboutDialog — which build of the application is running (account menu > About): its
 * environment, release, commit, build and start times as the server reports them, and the
 * versions of this frontend, QQQ and the UI API. A fact that is not known is left out.
 */

'use client'

import { DIALOG_ACTIONS, DIALOG_BOUNDS } from '@/components/ui/controls'
import React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

import { aboutDetailsText, aboutRows, type ApplicationBuildInfo } from '@/lib/about/build-info'
import { useUiApiVersion } from '@/lib/api/ui-api-extensions'
import { useRestoreFocus } from '@/lib/hooks/use-restore-focus'
import { cn } from '@/lib/utils/cn'
import { CopyButton } from '@/components/developer/DeveloperSection'

/** The dialog's title for an application without a name. */
export const ABOUT_FALLBACK_NAME = 'this application'

/** Shown when the server reports neither a release, a commit nor a build time. */
export const ABOUT_NO_BUILD_FACTS = 'This server does not report its release.'

/** Props for {@link AboutDialog}. */
export interface AboutDialogProps {
  /** Whether the dialog is open. */
  open: boolean
  /** Called when the dialog should close. */
  onClose: () => void
  /** The application's name (branding `appName`). */
  appName?: string
  /** The build facts the server reported (see `readBuildInfo`). */
  build: ApplicationBuildInfo
  /** Focus returns here on close when nothing had focus when the dialog opened. */
  returnFocusRef?: React.RefObject<HTMLElement | null>
}

/**
 * The About dialog: a labelled list of what is known about the running build, a copy button for
 * the commit id, and one for the whole list. Escape, the close button or a click outside closes
 * it, and focus returns to the account button.
 *
 * @param props - Component properties.
 * @returns The dialog.
 */
export function AboutDialog({ open, onClose, appName, build, returnFocusRef }: AboutDialogProps) {
  const name = appName?.trim() || ABOUT_FALLBACK_NAME
  const uiApiVersion = useUiApiVersion(open)
  const rows = aboutRows(build, { frontendVersion: process.env.NEXT_PUBLIC_APP_VERSION, uiApiVersion })
  const reportsBuild = Boolean(build.release || build.commit || build.builtAt)
  const restoreFocus = useRestoreFocus(open)
  /**
   * Returns focus to where it was, or else to the account button.
   *
   * @param event - Radix's close auto-focus event (prevented when focus is placed here).
   */
  const handleCloseAutoFocus = (event: Event) => {
    restoreFocus(event)
    const fallback = returnFocusRef?.current
    if (event.defaultPrevented || !fallback?.isConnected) return
    event.preventDefault()
    fallback.focus()
  }
  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[2000] bg-black/40 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          data-qqq-id="about-overlay"
        />
        <Dialog.Content
          onCloseAutoFocus={handleCloseAutoFocus}
          className={cn(
            DIALOG_BOUNDS,
            'fixed left-1/2 top-1/2 z-[2001] flex max-w-md -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-xl border border-border bg-card shadow-lg',
            'focus:outline-none'
          )}
          data-qqq-id="about-dialog"
          aria-describedby={undefined}
        >
          <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
            <Dialog.Title className="min-w-0 truncate text-base font-semibold text-foreground">
              About {name}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded p-1 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                aria-label="Close about"
                data-qqq-id="button-about-close"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <div className="min-h-0 max-h-[60dvh] overflow-y-auto px-4 py-4 sm:px-6">
            {!reportsBuild && (
              <p className="mb-3 text-sm text-muted-foreground" data-qqq-id="about-no-build-facts">{ABOUT_NO_BUILD_FACTS}</p>
            )}
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-6 gap-y-2 text-sm" data-qqq-id="about-facts">
              {rows.map((row) => (
                <React.Fragment key={row.key}>
                  <dt className="whitespace-nowrap text-muted-foreground">{row.label}</dt>
                  <dd className="flex min-w-0 items-center gap-2 text-foreground" data-qqq-id={`about-${row.key}`}>
                    {row.dateTime
                      ? <time dateTime={row.dateTime} className="tabular-nums">{row.value}</time>
                      : <span className={cn('min-w-0 break-all', row.copyValue && 'font-mono')} title={row.copyValue}>{row.value}</span>}
                    {row.copyValue && <CopyButton text={row.copyValue} label="Copy build id" qqqId="button-about-copy-build" />}
                  </dd>
                </React.Fragment>
              ))}
            </dl>
          </div>

          <div className={`${DIALOG_ACTIONS} rounded-b-xl`}>
            <CopyButton text={aboutDetailsText(appName, rows)} label="Copy details" caption="Copy details" qqqId="button-about-copy-details" />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
