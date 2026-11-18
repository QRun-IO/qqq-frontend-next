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
 * @file AssistantPendingActionCard — a write the assistant proposed (create, update or delete a
 * record). Nothing changes until the user confirms; the server then runs the write through the
 * UI API with the user's own session, so the same permissions, record locks and validation apply.
 * The card loads the action's current state, so a reloaded conversation shows the outcome.
 *
 * A card for a set of records (one run over many) states how many records it acts on and how
 * many of them it names, carries that count on its confirm button, and lists every record of
 * the set on request. The count and the list stay on the card after it is decided.
 */

'use client'

import React, { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { Check, PencilLine, Plus, Trash2, X } from 'lucide-react'

import type { AssistantPendingAction, AssistantPendingActionRecord, AssistantPendingActionRender } from '@/types/assistant'
import { confirmAssistantAction, getAssistantAction, rejectAssistantAction } from '@/lib/api/assistant'
import { internalAppHref } from '@/lib/utils/assistant-links'
import { getErrorMessage } from '@/lib/utils/error-utils'

/** What a finished action says, by status. */
const STATUS_TEXT: Record<AssistantPendingAction['status'], string> = {
  PENDING: 'Waiting for your confirmation',
  RUNNING: 'Saving…',
  EXECUTED: 'Done',
  FAILED: 'Not saved',
  REJECTED: 'Cancelled, nothing changed',
  EXPIRED: 'Expired, nothing changed',
}

/** How many names of a set a card shows before the person asks for all of them. */
const NAMES_IN_VIEW = 5

/** How a table's own bulk delete and bulk edit processes are named (`<table>.bulkDelete`). */
const BULK_DELETE_SUFFIX = '.bulkDelete'
const BULK_EDIT_SUFFIX = '.bulkEdit'

/**
 * How many of a set's names are in view, in words. When the list does not hold as many names as
 * the count says, the words never read as if it did.
 *
 * @param shown - Names drawn now.
 * @param listed - Names the list holds.
 * @param total - Records the card acts on.
 * @returns The words that follow the count.
 */
function showingText(shown: number, listed: number, total: number): string {
  if (listed === 0) return 'no names listed'
  if (listed === total) return shown === total && total > 1 ? `showing all ${total}` : `showing ${shown}`
  return listed < total ? `showing ${shown} of ${total} names` : `showing ${shown} names`
}

/**
 * One record of a set by its name: a link into the application when its href passes the
 * internal-link check, plain text otherwise.
 *
 * @param props - Component properties.
 * @param props.record - The record.
 * @returns The link or the name.
 */
function RecordName({ record }: { record: AssistantPendingActionRecord }) {
  const name = record.label || String(record.id)
  const href = internalAppHref(record.href)
  if (!href) return <span className="break-words text-foreground" data-qqq-id="assistant-pending-action-record">{name}</span>
  // not prefetched: scrolling a list of hundreds of names must not request hundreds of pages
  return (
    <Link href={href} prefetch={false} className="rounded break-words font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-qqq-id="assistant-pending-action-record">
      {name}
    </Link>
  )
}

/**
 * The records a card for a set acts on: how many, how many of them are named in view, the first
 * few by name, and on request every one of them in a scroll area of bounded height. The rest of
 * the list is not drawn until it is asked for.
 *
 * @param props - Component properties.
 * @param props.records - Every record the server listed.
 * @param props.total - How many records the card acts on (the server's count).
 * @param props.noun - What the records are called, e.g. "Printer records".
 * @returns The block.
 */
function RecordSet({ records, total, noun }: { records: AssistantPendingActionRecord[]; total: number; noun: string }) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const listed = records.length
  const visible = expanded ? records : records.slice(0, NAMES_IN_VIEW)

  return (
    <div className="border-t border-border px-3 py-2 text-xs" data-qqq-id="assistant-pending-action-records">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="font-medium text-foreground" data-qqq-id="assistant-pending-action-record-count">
          {total} {noun} · {showingText(visible.length, listed, total)}
        </p>
        {listed > NAMES_IN_VIEW && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((open) => !open)}
            className="rounded text-xs font-medium text-primary hover:underline pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-qqq-id="assistant-pending-action-records-toggle"
          >
            {expanded ? 'Show fewer' : `See all ${listed}`}
          </button>
        )}
      </div>
      {listed > 0 && listed !== total && (
        <p className="mt-0.5 text-amber-800 dark:text-amber-300" data-qqq-id="assistant-pending-action-record-mismatch">
          The list holds {listed} {listed === 1 ? 'name' : 'names'}, not {total}.
        </p>
      )}
      {listed > 0 && (
        <div
          id={listId}
          {...(expanded ? { role: 'group', 'aria-label': `All ${listed} names`, tabIndex: 0 } : {})}
          className={expanded ? 'mt-1.5 max-h-48 overflow-y-auto rounded-md border border-border px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring' : 'mt-1.5'}
        >
          <ul className="space-y-0.5">
            {visible.map((record, index) => (
              <li key={`${index}:${record.id}`} className="min-w-0 pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                <RecordName record={record} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * The confirmation card of one proposed write.
 *
 * @param props - Component properties.
 * @param props.render - The `pending_action` payload of the tool result.
 * @returns The card.
 */
export default function AssistantPendingActionCard({ render }: { render: AssistantPendingActionRender }) {
  const [action, setAction] = useState<AssistantPendingAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const queryClient = useQueryClient()

  useEffect(() => {
    let live = true
    getAssistantAction(render.actionId)
      .then((loaded) => {
        if (live) setAction(loaded)
      })
      .catch((e: unknown) => {
        if (live) setError(getErrorMessage(e, 'Could not load this action.'))
      })
    return () => {
      live = false
    }
  }, [render.actionId])

  const status = action?.status ?? 'PENDING'
  const pending = status === 'PENDING'
  // a card for a set: the server sent how many records it acts on, or the records themselves
  const records = render.records ?? []
  const total = render.recordCount ?? records.length
  const isSet = total > 0 || records.length > 0
  const noun = `${render.tableLabel ? `${render.tableLabel} ` : ''}${total === 1 ? 'record' : 'records'}`
  // a run over a set arrives as an update; a table's own bulk delete is still a delete
  const deletes = render.toolName === 'delete_record' || (isSet && (render.processName ?? '').endsWith(BULK_DELETE_SUFFIX))
  const Icon = deletes ? Trash2 : render.toolName === 'create_record' ? Plus : PencilLine
  const verb = deletes ? 'Delete' : render.toolName === 'create_record' ? 'Create' : 'Save'
  const runsOther = isSet && render.actionKind === 'process_run' && !deletes && !(render.processName ?? '').endsWith(BULK_EDIT_SUFFIX)
  // the number being confirmed is on the control itself
  const confirmText = !isSet ? verb : runsOther ? `Run on ${total}` : `${verb} ${total}`
  const resultHref = internalAppHref(action?.href ?? render.href)
  const tone = status === 'EXECUTED' ? 'text-emerald-700 dark:text-emerald-400' : status === 'FAILED' ? 'text-destructive' : 'text-muted-foreground'

  /**
   * Confirms or cancels.
   *
   * @param confirm - True to run the write.
   */
  async function decide(confirm: boolean) {
    setBusy(true)
    setError(null)
    try {
      const decided = confirm ? await confirmAssistantAction(render.actionId) : await rejectAssistantAction(render.actionId)
      setAction(decided)
      // the record screens on the page show the saved values without a reload
      if (decided.status === 'EXECUTED') await queryClient.invalidateQueries()
    } catch (e) {
      setError(getErrorMessage(e, confirm ? 'The change could not be saved.' : 'The action could not be cancelled.'))
      getAssistantAction(render.actionId).then(setAction).catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card" data-qqq-id="assistant-pending-action" role="group" aria-label={`Proposed change: ${render.summary}`}>
      <div className="flex items-start gap-2 border-b border-border px-3 py-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground break-words">{render.summary}</p>
          <p className={`text-xs ${tone}`} aria-live="polite" data-qqq-id="assistant-pending-action-status">
            {STATUS_TEXT[status]}
            {action?.resultSummary && status !== 'PENDING' ? ` · ${action.resultSummary}` : ''}
          </p>
        </div>
      </div>
      {render.changes.length > 0 && (
        <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 px-3 py-2 text-xs">
          {render.changes.map((change) => (
            <React.Fragment key={change.field}>
              <dt className="truncate text-muted-foreground">{change.label}</dt>
              <dd className="break-words text-foreground">{change.value ?? <span className="text-muted-foreground">(empty)</span>}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {isSet && <RecordSet records={records} total={total} noun={noun} />}
      {(error || action?.message) && status !== 'EXECUTED' && (
        <p className="px-3 pb-2 text-xs text-destructive" role="alert">{error ?? action?.message}</p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
        {pending ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => decide(true)}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${deletes ? 'bg-destructive text-white hover:bg-destructive/90' : 'bg-primary text-primary-foreground hover:bg-primary/90'}`}
              data-qqq-id="assistant-pending-action-confirm"
              {...(isSet && !busy ? { 'aria-label': `${confirmText} ${noun}` } : {})}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {busy ? 'Working…' : confirmText}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => decide(false)}
              className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              data-qqq-id="assistant-pending-action-cancel"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel
            </button>
          </>
        ) : null}
        {resultHref && status !== 'REJECTED' && status !== 'EXPIRED' && (
          <Link href={resultHref} className="ml-auto inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Open {render.tableLabel}
          </Link>
        )}
      </div>
    </div>
  )
}
