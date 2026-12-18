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

/** @file Common confirmation for actions that require an explicit decision. */
'use client'

import React from 'react'
import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog'
import { cn } from '@/lib/utils/cn'
import { useRestoreFocus } from '@/lib/hooks/use-restore-focus'
import { DIALOG_ACTIONS, DIALOG_BOUNDS } from '@/components/ui/controls'

/**
 * A confirmation dialog: nothing runs until the confirm button is pressed.
 *
 * @param props - Component props.
 * @param props.scope - Identifier prefix for test and automation hooks.
 * @param props.open - Whether the dialog is shown.
 * @param props.title - Heading, also the dialog's accessible name.
 * @param props.children - The question, naming what the action affects.
 * @param props.body - Optional inputs shown under the question.
 * @param props.confirmLabel - Text of the confirm button.
 * @param props.destructive - Whether to style the confirm button as destructive (default true).
 * @param props.confirmDisabled - Whether the confirm button is disabled, e.g. until an input is valid.
 * @param props.pending - Whether the action is running.
 * @param props.onConfirm - Runs the action.
 * @param props.onCancel - Closes the dialog without running anything.
 * @returns The dialog.
 */
export function ConfirmDialog({
  scope,
  open,
  title,
  children,
  body,
  confirmLabel,
  destructive = true,
  confirmDisabled = false,
  pending,
  onConfirm,
  onCancel,
}: {
  scope: string
  open: boolean
  title: string
  children: React.ReactNode
  body?: React.ReactNode
  confirmLabel: string
  destructive?: boolean
  confirmDisabled?: boolean
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const restoreFocus = useRestoreFocus(open)
  return (
    <AlertDialogPrimitive.Root
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onCancel()
      }}
    >
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <AlertDialogPrimitive.Content
          data-qqq-id={`${scope}-confirm-dialog`}
          onCloseAutoFocus={restoreFocus}
          className={`${DIALOG_BOUNDS} fixed left-1/2 top-1/2 z-50 max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card shadow-lg focus:outline-none`}
        >
          <div className="p-6">
            <AlertDialogPrimitive.Title className="text-lg font-semibold text-foreground">
              {title}
            </AlertDialogPrimitive.Title>
            <AlertDialogPrimitive.Description className="mt-2 text-sm text-muted-foreground">
              {children}
            </AlertDialogPrimitive.Description>
            {body}
          </div>
          <div className={`${DIALOG_ACTIONS} rounded-b-xl`}>
            <AlertDialogPrimitive.Cancel
              data-qqq-id={`button-${scope}-confirm-cancel`}
              className="inline-flex items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
            >
              Cancel
            </AlertDialogPrimitive.Cancel>
            <button
              type="button"
              onClick={onConfirm}
              disabled={confirmDisabled || pending}
              data-qqq-id={`button-${scope}-confirm`}
              className={cn(
                'inline-flex items-center rounded-md px-4 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
                destructive
                  ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90 focus:ring-destructive'
                  : 'bg-primary text-primary-foreground hover:bg-primary/90 focus:ring-ring'
              )}
            >
              {confirmLabel}
            </button>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  )
}
