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
 * @file ProcessRun — top-level process orchestrator component.
 *
 * Starts the run (after checking min/max input records it can count), shows the
 * working panel with job progress, the current screen (every declared component
 * in order), the error screen with Retry, or the completion screen, and returns
 * the user to the process's table or app when they cancel or finish.
 */
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { useQuery } from '@tanstack/react-query'

import type { QAppTreeNode, QInstance, QProcessMetaData } from '@/types'
import { processJob, type ProcessFiles, type ProcessInitRequest, type ProcessJobRequest } from '@/lib/api/processes'

import { PROCESS_SCREEN_HELP_ROLES } from '@/lib/utils/help-utils'
import { loadMetaData } from '@/lib/api/metadata'
import { canAccessProcess } from '@/lib/auth/permissions'
import { useTableMetaData } from '@/lib/hooks/use-metadata'
import { useProcess } from '@/lib/hooks/use-process'
import { queryKeys } from '@/lib/query-client'
import { cn } from '@/lib/utils/cn'
import { readStoredTableVariant } from '@/lib/utils/table-variant'
import { getErrorMessage } from '@/lib/utils/error-utils'
import { JobDetailView } from '@/components/jobs/JobDetailView'
import { InlineJobProgress } from '@/components/jobs/InlineJobProgress'

import { HelpIcon } from '@/components/help/HelpIcon'
import { StepWizard } from './StepWizard'
import { ProcessCancelDialog } from './ProcessCancelDialog'
import { ProcessErrorState } from './ProcessErrorState'
import { ProcessResultStep, ProcessSecretNotice } from './ProcessResultStep'
import { ProcessStepScreen } from './ProcessStepScreen'

const OneTimeSecretDialog = dynamic(
  () => import('@/components/preferences/PreferenceActions').then((module) => module.OneTimeSecretDialog),
  { ssr: false }
)

/**
 * Props for the {@link ProcessRun} component.
 */
export interface ProcessRunProps {
  /** Technical name of the process as declared in backend metadata. */
  processName: string
  /** Full process metadata including step definitions and input record constraints. */
  processMetaData: QProcessMetaData
  /** Default input values for the run (e.g. from `defaultProcessValues`). */
  initialValues?: Record<string, unknown>
  /** Record selection and other supported process initialization parameters. */
  initialRequest?: ProcessInitRequest
  /** In-app path to leave to (the record or query that launched the run); defaults to {@link processReturnPath}. */
  returnTo?: string
  /**
   * `true` when the run is embedded in a dashboard `process` widget (Material `isWidget`): no
   * stepper, no Cancel or Close, and Return starts a fresh run in place instead of leaving the page.
   */
  isEmbedded?: boolean
  /** Called once, with the process's final values, when the run completes (e.g. a picker selects an uploaded record). */
  onComplete?: (values: Record<string, unknown>) => void
  /** Additional CSS class names applied to the root container. */
  className?: string
}

/**
 * Count the records a request selects, when the selection is an explicit id list.
 * @param request - Init request.
 * @returns The count, or `null` when a filter selects the records.
 */
function selectedRecordCount(request: ProcessInitRequest): number | null {
  if (request.recordsParam === 'filterJSON') return null
  if (request.recordsParam === 'recordIds') return (request.recordIds ?? '').split(',').filter((id) => id.trim() !== '').length
  return 0
}

/**
 * Client-side check of the process's input record bounds (the backend enforces them too).
 * @param process - Process metadata.
 * @param request - Init request.
 * @returns A message when the selection is out of bounds, else `null`.
 */
export function inputRecordBoundsMessage(process: QProcessMetaData, request: ProcessInitRequest): string | null {
  const count = selectedRecordCount(request)
  if (count === null || !process.tableName) return null
  const min = process.minInputRecords ?? 0
  const max = process.maxInputRecords
  if (min > 0 && count < min) {
    return `This process requires at least ${min} record${min === 1 ? '' : 's'} to be selected, but ${count === 0 ? 'none were' : `only ${count} ${count === 1 ? 'was' : 'were'}`} selected.`
  }
  if (max !== undefined && max !== null && count > max) {
    return `This process allows at most ${max} record${max === 1 ? '' : 's'} to be selected, but ${count} were selected.`
  }
  return null
}

/**
 * The app that lists a process, searching the navigation tree.
 * @param nodes - App tree nodes.
 * @param processName - Process to find.
 * @returns The app name, or `null`.
 */
function appContaining(nodes: QAppTreeNode[] | undefined, processName: string): string | null {
  for (const node of nodes ?? []) {
    if (node.type !== 'APP') continue
    if ((node.children ?? []).some((child) => child.type === 'PROCESS' && child.name === processName)) return node.name
    const nested = appContaining(node.children, processName)
    if (nested) return nested
  }
  return null
}

/**
 * The variant stored for the process's table (the query screen's choice), as `{type, id}` JSON.
 * @param tableName - The process's table.
 * @returns The JSON, or undefined when the table has no stored variant.
 */
function storedVariantJson(tableName: string | undefined): string | undefined {
  const variant = tableName ? readStoredTableVariant(tableName) : null
  return variant ? JSON.stringify({ type: variant.type, id: variant.id }) : undefined
}

/**
 * Where the user returns to after a run: the process's table, else the app listing it.
 * @param process - Process metadata.
 * @param instance - Instance metadata.
 * @returns The route.
 */
export function processReturnPath(process: QProcessMetaData, instance: QInstance | undefined): string {
  if (process.tableName) return `/app/${encodeURIComponent(process.tableName)}`
  const app = appContaining(instance?.appTree, process.name)
  return app ? `/app/${encodeURIComponent(app)}` : '/app'
}

/**
 * Renders the complete process execution UI for a given process.
 *
 * @param props - {@link ProcessRunProps}
 * @returns The process run container in its current phase.
 */
export function ProcessRun({
  processName,
  processMetaData,
  initialValues,
  initialRequest,
  returnTo,
  isEmbedded = false,
  onComplete,
  className,
}: ProcessRunProps) {
  const router = useRouter()
  const { data: instance } = useQuery({ queryKey: queryKeys.metadataAll(), queryFn: loadMetaData, staleTime: 1000 * 60 * 30 })
  const request = useMemo<ProcessInitRequest>(() => ({
    ...(initialRequest ?? {}),
    ...(processMetaData.tableName ? { tableName: processMetaData.tableName } : {}),
    ...(storedVariantJson(processMetaData.tableName) ? { tableVariant: storedVariantJson(processMetaData.tableName) } : {}),
    ...(initialValues ? { values: { ...(initialRequest?.values ?? {}), ...initialValues } } : {}),
  }), [initialRequest, initialValues, processMetaData.tableName])
  const boundsMessage = useMemo(() => inputRecordBoundsMessage(processMetaData, request), [processMetaData, request])

  const { state, oneTimeSecrets, clearOneTimeSecrets, start, submit, back, cancel } = useProcess(processName, processMetaData, request)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [jobSubmitting, setJobSubmitting] = useState(false)
  const [jobError, setJobError] = useState<string | null>(null)
  const jobSubmittingRef = useRef(false)
  const startedRef = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const { data: tableMetaData } = useTableMetaData(processMetaData.tableName || undefined)
  const sourceTableName = typeof state.values.sourceTable === 'string' ? state.values.sourceTable : undefined
  const { data: sourceTableMetaData } = useTableMetaData(sourceTableName)
  const previewTableName = typeof state.values.formatPreviewRecordUsingTableLayout === 'string' ? state.values.formatPreviewRecordUsingTableLayout : undefined
  const { data: previewTableMetaData } = useTableMetaData(previewTableName)

  useEffect(() => {
    if (startedRef.current || boundsMessage) return
    startedRef.current = true
    start()
  }, [boundsMessage, start])

  const completedRef = useRef(false)
  useEffect(() => {
    if (state.phase !== 'complete' || completedRef.current) return
    completedRef.current = true
    onComplete?.(state.values)
  }, [state.phase, state.values, onComplete])

  //////////////////////////////////////////////////////////////////
  // move focus to the new screen's heading (WCAG 2.4.3), not on  //
  // the first screen                                             //
  //////////////////////////////////////////////////////////////////
  useEffect(() => {
    if (state.phase !== 'step' || state.screenInstance <= 1) return
    if (containerRef.current?.querySelector('[data-qqq-autofocus="true"]:focus-within')) return
    containerRef.current?.querySelector<HTMLElement>('[data-qqq-id="process-step-heading"]')?.focus()
  }, [state.phase, state.screenInstance])

  ///////////////////////////////////////////////////////////////////////
  // an embedded run stays on its dashboard: leaving starts it over     //
  ///////////////////////////////////////////////////////////////////////
  const leave = () => {
    if (isEmbedded) start()
    else router.push(returnTo ?? processReturnPath(processMetaData, instance))
  }
  const cancelAndLeave = async () => {
    await cancel()
    leave()
  }

  /**
   * Continue the current screen as a durable job, retaining its launch selection.
   * @param values - The validated payload the normal next action would send.
   * @param files - New files selected on this screen (not yet uploaded).
   */
  const runInBackground = async (values: Record<string, unknown>, files?: ProcessFiles) => {
    if (jobSubmittingRef.current || !state.currentStep || !canAccessProcess(processMetaData)) return
    setJobError(null)
    if (files && Object.keys(files).length > 0) {
      setJobError('Submit the upload step first, then run in background from the next screen.')
      return
    }
    jobSubmittingRef.current = true
    setJobSubmitting(true)
    try {
      const selection: Pick<ProcessJobRequest, 'filter' | 'recordIds'> = request.recordsParam === 'filterJSON'
        ? { filter: JSON.parse(request.filterJSON ?? '{}') }
        : request.recordsParam === 'recordIds'
          ? { recordIds: (request.recordIds ?? '').split(',').map((id) => id.trim()).filter(Boolean) }
          : {}
      const job = await processJob(processName, {
        values: { ...request.values, ...state.values, ...values, ...(request.tableVariant ? { tableVariant: request.tableVariant } : {}) },
        ...selection,
        startAfterStep: state.currentStep.name,
        label: processMetaData.label,
      })
      router.push(`/app/jobs/${job.jobId}`)
    } catch (error) {
      setJobError(getErrorMessage(error, 'Could not start the background job.'))
      jobSubmittingRef.current = false
      setJobSubmitting(false)
    }
  }

  const container = (children: React.ReactNode) => (
    <div
      ref={containerRef}
      className={cn(isEmbedded ? 'w-full' : 'mx-auto max-w-3xl', className)}
      data-qqq-id={`process-run-${processName}`}
      data-process-phase={boundsMessage ? 'error' : state.phase}
      data-embedded={isEmbedded || undefined}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2"><h1 className="text-xl font-semibold">{processMetaData.label}</h1><HelpIcon label={processMetaData.label} helpContents={processMetaData.helpContents?.help} roles={PROCESS_SCREEN_HELP_ROLES} helpKey={`process:${processName};slot:help`} data-qqq-id={`process-help-${processName}`} /></div>
      {/* The last input's choice menu can extend below a short step. */}
      <div className={isEmbedded ? '' : 'flow-root rounded-xl border border-border bg-card shadow-sm'}>
        {jobError && <p role="alert" className="p-4 text-sm text-destructive" data-qqq-id="process-job-error">{jobError}</p>}
        {children}
      </div>
      <ProcessCancelDialog open={confirmCancel} onOpenChange={setConfirmCancel} onConfirm={() => { void cancelAndLeave() }} />
      {(state.phase === 'complete' || state.phase === 'step') && oneTimeSecrets.length > 0 && (
        <OneTimeSecretDialog
          secrets={oneTimeSecrets}
          onClose={clearOneTimeSecrets}
          onReturnFocus={() => containerRef.current?.querySelector<HTMLElement>('[data-qqq-id="process-result-heading"], [data-qqq-id="process-step-heading"]')?.focus()}
        />
      )}
    </div>
  )

  if (boundsMessage) {
    return container(
      <ProcessErrorState error={boundsMessage} isUserFacing processName={processName} processLabel={processMetaData.label} onClose={isEmbedded ? undefined : leave} />
    )
  }

  const steps = state.steps
  const showWizard = !isEmbedded && (processMetaData.stepFlow ?? 'LINEAR') === 'LINEAR' && steps.length > 1

  if (typeof state.values.durableJobId === 'number') {
    return container(<JobDetailView key={state.values.durableJobId} jobId={state.values.durableJobId} onLeave={isEmbedded ? undefined : leave} autoBackground={!isEmbedded && processMetaData.durableJobAlways === true} />)
  }

  if (state.phase === 'error') {
    return container(
      <ProcessErrorState
        error={state.error?.message ?? null}
        isUserFacing={state.error?.isUserFacing ?? false}
        traceId={state.error?.traceId}
        processName={processName}
        processLabel={processMetaData.label}
        onRetry={start}
        onClose={isEmbedded ? undefined : leave}
      />
    )
  }

  if (state.phase === 'complete') {
    return container(
      <>
        {showWizard && (
          <div className="border-b border-border px-6 pt-6 pb-4">
            <StepWizard steps={steps} currentStepName={null} isComplete />
          </div>
        )}
        <div className="p-8">
          <ProcessResultStep
            processMetaData={processMetaData}
            resultValues={state.values}
            actions={isEmbedded ? (
              <button
                type="button"
                onClick={start}
                className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                data-qqq-id="button-return"
              >
                Return
              </button>
            ) : undefined}
          />
        </div>
      </>
    )
  }

  if (state.phase === 'cancelled') {
    return container(<p role="status" className="p-8 text-center text-sm text-muted-foreground">Process cancelled.</p>)
  }

  const working = <InlineJobProgress key={state.jobUUID ?? 'starting'} label={processMetaData.label} processName={processName}
    processUUID={state.processUUID} jobUUID={state.jobUUID} progress={state.progress}
    onLeave={leave} onCancel={() => { void cancelAndLeave() }} embedded={isEmbedded} />

  if (state.phase !== 'step' || !state.currentStep) {
    return container(
      <>
        {showWizard && state.currentStep && (
          <div className="border-b border-border px-6 pt-6 pb-4">
            <StepWizard steps={steps} currentStepName={state.currentStep.name} />
          </div>
        )}
        {working}
      </>
    )
  }

  return container(
    <>
      {showWizard && (
        <div className="border-b border-border px-6 pt-6 pb-4">
          <StepWizard steps={steps} currentStepName={state.currentStep.name} />
        </div>
      )}
      <ProcessStepScreen
        key={state.screenInstance}
        processName={processName}
        processMetaData={processMetaData}
        processUUID={state.processUUID}
        step={state.currentStep}
        steps={steps}
        values={state.values}
        backStep={state.backStep}
        isWorking={jobSubmitting}
        tableVariant={request.tableVariant}
        tableMetaData={tableMetaData}
        sourceTableMetaData={sourceTableMetaData}
        previewTableMetaData={previewTableMetaData}
        instance={instance}
        isEmbedded={isEmbedded}
        onSubmit={(values, files) => { setJobError(null); submit(values, files) }}
        onRunInBackground={(values, files) => { void runInBackground(values, files) }}
        onBack={() => { setJobError(null); back() }}
        onCancel={() => setConfirmCancel(true)}
        onReturn={leave}
      />
      <ProcessSecretNotice values={state.values} />
    </>
  )
}
