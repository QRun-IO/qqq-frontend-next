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

import React, { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { Check, PencilLine, Plus, Trash2, X } from 'lucide-react'

import type { AssistantPendingAction, AssistantPendingActionRecord, AssistantPendingActionRender } from '@/types/assistant'
import { confirmAssistantAction, getAssistantAction, rejectAssistantAction } from '@/lib/api/assistant'
import { internalAppHref } from '@/lib/utils/assistant-links'
import { publishedMetadataChanged } from '@/lib/hooks/use-published-metadata'
import { getErrorMessage } from '@/lib/utils/error-utils'

/** What a card's write is, by the verb its confirm button shows. */
type ActionVerb = 'create' | 'save' | 'delete' | 'run' | 'draft' | 'publish' | 'script' | 'release' | 'batch' | 'archive'

/**
 * What a card says with each verb: on its confirm button, while the write runs, once it is done
 * and when it failed.
 *
 * A failed write to one record changed nothing, and says so (`notDone`). A failed run over a set
 * may have changed part of the set, so its text (`failed`) says only that it failed.
 */
const VERB_TEXT: Record<ActionVerb, { label: string; running: string; done: string; notDone: string; failed: string }> = {
  create: { label: 'Create', running: 'Creating…', done: 'Created', notDone: 'Not created', failed: 'Create failed' },
  save: { label: 'Save', running: 'Saving…', done: 'Saved', notDone: 'Not saved', failed: 'Save failed' },
  draft: { label: 'Save draft', running: 'Saving draft…', done: 'Draft saved', notDone: 'Draft not saved', failed: 'Draft not saved' },
  publish: { label: 'Publish', running: 'Publishing…', done: 'Published', notDone: 'Not published', failed: 'Not published' },
  release: { label: 'Save and publish', running: 'Saving and publishing…', done: 'Saved and published', notDone: 'Not published', failed: 'Not published' },
  batch: { label: 'Create all records', running: 'Creating records…', done: 'Records created', notDone: 'Records not created', failed: 'Records not created' },
  archive: { label: 'Archive app', running: 'Archiving…', done: 'App archived', notDone: 'App not archived', failed: 'App not archived' },
  script: { label: 'Confirm script action', running: 'Applying script action…', done: 'Script action completed', notDone: 'Script action failed', failed: 'Script action failed' },
  delete: { label: 'Delete', running: 'Deleting…', done: 'Deleted', notDone: 'Not deleted', failed: 'Delete failed' },
  run: { label: 'Run', running: 'Running…', done: 'Run finished', notDone: 'Not run', failed: 'Run failed' },
}

/**
 * What the card says of its action, in the words of the verb on its confirm button.
 *
 * @param status - The action's state on the server.
 * @param verb - The verb the confirm button shows.
 * @param isSet - Whether the card acts on a set of records.
 * @returns The status text.
 */
function statusText(status: AssistantPendingAction['status'], verb: ActionVerb, isSet: boolean): string {
  const text = VERB_TEXT[verb]
  switch (status) {
    case 'PREPARING':
      return 'Preparing proposal…'
    case 'RUNNING':
      return text.running
    case 'EXECUTED':
      return text.done
    case 'FAILED':
      return isSet ? text.failed : text.notDone
    case 'REJECTED':
      return 'Cancelled, nothing changed'
    case 'EXPIRED':
      return 'Expired, nothing changed'
    default:
      return 'Waiting for your confirmation'
  }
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
 * Only the current action can provide a review. Cached renders may predate a
 * change of revision or permissions.
 *
 * @param current - The response from the signed-in action endpoint.
 * @param render - Identity and summary of the card in the conversation.
 * @returns The verified plain-text review or an empty string.
 */
function reviewText(current: AssistantPendingAction, render: Pick<AssistantPendingActionRender, 'actionId' | 'actionKind' | 'summary'>): string {
  if (current.id !== render.actionId || current.toolName !== render.actionKind ||
    current.status !== 'PENDING' || current.summary !== render.summary) return ''
  const value = current.changes?.find(item => item.field === 'Review')?.value
  return typeof value === 'string' && value.trim() ? value : ''
}

/**
 * Request a review each time the reader opens it. Closing the panel discards
 * the result, including any script source that was authorized for this request.
 *
 * @param props - The proposal identified by the current message.
 * @param props.render - The card whose details are being requested.
 * @param props.onAvailability - Keep only the eligibility flag when the review closes.
 * @returns A scrollable plain-text review, or a safe fallback.
 */
function ProposalDetails({ render, onAvailability }: { render: AssistantPendingActionRender; onAvailability: (available: boolean) => void }) {
  const [detail, setDetail] = useState<string | null>(null)
  const { actionId, actionKind, summary } = render
  useEffect(() => {
    let live = true
    getAssistantAction(actionId)
      .then((current) => {
        if (!live) return
        const value = reviewText(current, { actionId, actionKind, summary })
        setDetail(value)
        onAvailability(Boolean(value))
      })
      .catch(() => {
        if (!live) return
        setDetail('')
        onAvailability(false)
      })
    return () => { live = false }
  }, [actionId, actionKind, summary, onAvailability])

  if (detail === null) return <p role="status">Loading details…</p>
  if (!detail) return <p role="status">Details unavailable. Check your access or request a fresh proposal.</p>
  return (
    <pre
      role="region"
      aria-label="Proposal details"
      tabIndex={0}
      className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap rounded border border-border bg-muted/40 p-2 [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring"
      data-qqq-id="assistant-proposal-details"
    >{detail}</pre>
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
  return <ActionCard key={render.actionId} render={render} />
}

/**
 * An action id owns its own pending requests, decision and private review state.
 *
 * @param props - Component properties.
 * @param props.render - The proposed action from the Assistant turn.
 * @returns The status and available controls for this action.
 */
function ActionCard({ render }: { render: AssistantPendingActionRender }) {
  const [action, setAction] = useState<AssistantPendingAction | null>(null)
  const dashboard = render.actionKind === 'save_dashboard'
  const [refresh, setRefresh] = useState(0)
  const [retry, setRetry] = useState(false)
  const [reviewId, setReviewId] = useState<number | null>(null)
  const [canReview, setCanReview] = useState(false)
  const { actionId, actionKind, summary } = render
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const publishes = ['studio_publish', 'studio_save_publish', 'studio_archive'].includes(render.actionKind ?? '')
  const waitingForPublication = useRef(false)

  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = 300
    const deadline = Date.now() + 120_000
    // A streamed card can arrive before the Assistant finishes redacting and storing the turn.
    // Refresh status only. Decisions always require a fresh, explicit user action.
    /** Keep only pending Dashboard changes. Studio review details live in the open panel. */
    async function load() {
      try {
        const loaded = await getAssistantAction(actionId)
        if (!live) return
        if (publishes && waitingForPublication.current && loaded.status === 'EXECUTED') {
          waitingForPublication.current = false
          await publishedMetadataChanged(queryClient)
          if (!live) return
        }
        if (loaded.id !== actionId) {
          setRetry(true)
          return
        }
        setCanReview(Boolean(reviewText(loaded, { actionId, actionKind, summary })))
        setAction(dashboard && loaded.status === 'PENDING' ? loaded : { ...loaded, changes: undefined })
        if (loaded.status === 'PREPARING' || (publishes && loaded.status === 'RUNNING')) {
          waitingForPublication.current = true
          if (Date.now() >= deadline) {
            setRetry(true)
            return
          }
          timer = setTimeout(load, delay)
          delay = Math.min(delay * 2, 3000)
        }
      } catch (e) {
        if (!live) return
        setError(getErrorMessage(e, 'Could not load this action.'))
        setRetry(true)
      }
    }
    void load()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [actionId, actionKind, summary, refresh, publishes, dashboard, queryClient])

  const current = action?.id === render.actionId ? action : null
  const status = current?.status ?? 'PREPARING'
  const pending = status === 'PENDING' || (dashboard && !current)
  // a card for a set: the server sent how many records it acts on, or the records themselves
  const records = render.records ?? []
  const total = render.recordCount ?? records.length
  const isSet = total > 0 || records.length > 0
  const noun = `${render.tableLabel ? `${render.tableLabel} ` : ''}${total === 1 ? 'record' : 'records'}`
  // a run over a set arrives as an update; a table's own bulk delete is still a delete
  const deletes = render.toolName === 'delete_record' || (isSet && (render.processName ?? '').endsWith(BULK_DELETE_SUFFIX))
  const Icon = deletes ? Trash2 : render.toolName === 'create_record' ? Plus : PencilLine
  const runsOther = isSet && render.actionKind === 'process_run' && !deletes && !(render.processName ?? '').endsWith(BULK_EDIT_SUFFIX)
  // one verb for the button and for every status text, so a delete never reads as a save
  let verb: ActionVerb = deletes ? 'delete' : runsOther ? 'run' : render.toolName === 'create_record' ? 'create' : 'save'
  if (!isSet && render.toolName === 'update_record') {
    if (render.actionKind === 'studio_save_draft') verb = 'draft'
    else if (render.actionKind === 'studio_publish') verb = 'publish'
    else if (render.actionKind === 'studio_script') verb = 'script'
    else if (render.actionKind === 'studio_save_publish') verb = 'release'
    else if (render.actionKind === 'studio_create_records') verb = 'batch'
    else if (render.actionKind === 'studio_archive') verb = 'archive'
  }
  const verbText = VERB_TEXT[verb]
  // the number being confirmed is on the control itself
  const confirmText = dashboard ? 'Save draft' : !isSet ? verbText.label : verb === 'run' ? `Run on ${total}` : `${verbText.label} ${total}`
  const resultHref = internalAppHref(current?.href ?? render.href)
  const resultLink = status !== 'REJECTED' && status !== 'EXPIRED' ? resultHref : null
  // Transcript previews can outlive access to a source or the revision being edited.
  const draftChanges = dashboard && pending && current && current.toolName === render.actionKind &&
    current.tableName === render.tableName && current.summary === render.summary &&
    Array.isArray(current.changes) && current.changes[0]?.field === 'name' &&
    current.changes.every(line => typeof line?.label === 'string' && line.label && typeof line.value === 'string' && line.value.trim())
    ? current.changes : []
  const reviewable = ['draft', 'publish', 'script', 'release', 'batch', 'archive'].includes(verb)
  const reviewing = reviewId === render.actionId
  const unavailable = pending && ((dashboard && !draftChanges.length) || (reviewable && !canReview))
  const reviewMessage = unavailable && action && !reviewing ? 'Details unavailable. Check your access or request a fresh proposal.' : null
  const message = status !== 'EXECUTED' ? error || current?.message || reviewMessage : null
  const hasFooter = pending || Boolean(resultLink)
  // A stored preview can outlive its authorization, even on older servers.
  const changes = dashboard ? draftChanges : reviewable ? [] : render.changes
  const hasBody = changes.length > 0 || isSet || Boolean(message) || hasFooter
  const tone = status === 'EXECUTED' ? 'text-emerald-700 dark:text-emerald-400' : status === 'FAILED' ? 'text-destructive' : 'text-muted-foreground'

  /**
   * Confirms or cancels.
   *
   * @param confirm - True to run the write.
   */
  async function decide(confirm: boolean) {
    if (confirm && unavailable) return
    setReviewId(null)
    setBusy(true)
    setError(null)
    try {
      const decided = confirm ? await confirmAssistantAction(render.actionId) : await rejectAssistantAction(render.actionId)
      if (publishes && decided.status === 'EXECUTED') await publishedMetadataChanged(queryClient)
      setAction({ ...decided, changes: undefined })
      if (publishes && decided.status === 'RUNNING') {
        waitingForPublication.current = true
        setRefresh(n => n + 1)
      }
      if (!publishes && decided.status === 'EXECUTED') await queryClient.invalidateQueries()
    } catch (e) {
      setError(getErrorMessage(e, confirm ? 'The action could not be completed.' : 'The action could not be cancelled.'))
      // The server may have accepted the decision. Reload state before offering a retry.
      setAction(null)
      waitingForPublication.current = publishes
      setRefresh(n => n + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card" data-qqq-id="assistant-pending-action" role="group" aria-label={`Proposed change: ${render.summary}`}>
      <div className={`flex items-start gap-2 ${hasBody ? 'border-b border-border ' : ''}px-3 py-2`}>
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground break-words">{render.summary}</p>
          <p className={`text-xs ${tone}`} aria-live="polite" data-qqq-id="assistant-pending-action-status">
            {statusText(status, verb, isSet)}
            {current?.resultSummary && status !== 'PENDING' ? ` · ${current.resultSummary}` : ''}
          </p>
        </div>
      </div>
      {changes.length > 0 && (
        <dl
          {...(reviewable ? { tabIndex: 0, 'aria-label': 'Proposed changes' } : {})}
          className={`grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 px-3 py-2 text-xs${reviewable ? ' max-h-72 overflow-y-auto [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring' : ''}`}
        >
          {changes.map((change, index) => (
            <React.Fragment key={`${index}-${change.field}`}>
              <dt className={reviewable ? 'max-w-24 text-muted-foreground' : 'truncate text-muted-foreground'}>{change.label}</dt>
              <dd className="break-words text-foreground">
                {change.value ?? <span className="text-muted-foreground">(empty)</span>}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {reviewable && pending && !busy && (
        <div className="min-w-0 px-3 py-2 text-xs">
          <button
            type="button"
            aria-expanded={reviewing}
            onClick={() => {
              if (!reviewing) setCanReview(false)
              setReviewId(reviewing ? null : render.actionId)
            }}
            className="rounded font-medium text-primary hover:underline pointer-coarse:min-h-11 focus-visible:ring-2 focus-visible:ring-ring"
            data-qqq-id="assistant-proposal-review"
          >
            {reviewing ? 'Hide details' : 'Review details'}
          </button>
          {reviewing && <ProposalDetails key={render.actionId} render={render} onAvailability={setCanReview} />}
        </div>
      )}
      {isSet && <RecordSet records={records} total={total} noun={noun} />}
      {message && (
        <p className="px-3 pb-2 text-xs text-destructive" role="alert">{message}</p>
      )}
      {retry && (
        <button
          type="button"
          className="mx-3 mb-2 min-h-11 text-sm underline"
          onClick={() => {
            setRetry(false)
            setError(null)
            setRefresh((current) => current + 1)
          }}
        >
          Check proposal status
        </button>
      )}
      {hasFooter && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
          {pending ? (
            <>
              <button
                type="button"
                disabled={busy || unavailable}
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
                disabled={busy || !current}
                onClick={() => decide(false)}
                className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                data-qqq-id="assistant-pending-action-cancel"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Cancel
              </button>
            </>
          ) : null}
          {resultLink && (
            <Link href={resultLink} className="ml-auto inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Open {render.tableLabel}
            </Link>
          )}
        </div>
      )}
    </div>
  )
}
