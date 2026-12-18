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
 * @file ProcessStepScreen — one process screen: its heading and help, every
 * declared component in order sharing one form, and a single action bar
 * (Cancel, Back when the backend allows it, Next or Submit; Return once there
 * are no more steps). Submission posts only the screen's values.
 */

'use client'

import React, { useCallback, useMemo, useRef, useState } from 'react'

import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft, Check, ChevronRight, Loader2, X } from 'lucide-react'

import type { QFieldMetaData, QFrontendStepMetaData, QInstance, QProcessMetaData, QTableMetaData } from '@/types'
import type { ProcessFiles } from '@/lib/api/processes'

import { PROCESS_SCREEN_HELP_ROLES } from '@/lib/utils/help-utils'
import { canAccessProcess } from '@/lib/auth/permissions'
import { zodFieldFromMetadata } from '@/lib/utils/zod-from-metadata'
import { cn } from '@/lib/utils/cn'
import { fromLocalDateTimeInput } from '@/lib/utils/datetime-utils'
import { MATERIAL_BUTTON_VARIANTS } from '@/lib/utils/qqq-id'

import { HelpIcon } from '@/components/help/HelpIcon'
import { WidgetFormHostContext, type WidgetFormHost } from '@/components/widgets/widget-form-host'
import { ProcessComponent } from './ProcessComponent'
import { ProcessCompositeHost, inputFieldsOfBlocks, readBlocks } from './ProcessBlocks'
import {
  ProcessStepContext,
  type ProcessStepContextValue,
  type ProcessSubmitContributor,
} from './ProcessStepContext'
import { initialFormValue, isFileField } from './process-values'

/** Props for {@link ProcessStepScreen}. */
export interface ProcessStepScreenProps {
  processName: string
  processMetaData: QProcessMetaData
  processUUID: string | null
  step: QFrontendStepMetaData
  steps: QFrontendStepMetaData[]
  values: Record<string, unknown>
  backStep: string | null
  isWorking: boolean
  /** JSON of the table variant the run uses, for record requests made by components. */
  tableVariant?: string
  tableMetaData?: QTableMetaData
  sourceTableMetaData?: QTableMetaData
  previewTableMetaData?: QTableMetaData
  instance?: QInstance
  /**
   * `true` when the run is embedded in a dashboard `process` widget (Material `isWidget`):
   * no Cancel, and Return (on the last screen) is whatever `onReturn` does in place.
   */
  isEmbedded?: boolean
  /** Compact presentation for a report process screen containing only report inputs. */
  compactReportInputs?: boolean
  onSubmit: (values: Record<string, unknown>, files?: ProcessFiles) => void
  /** Submit the same validated screen payload as a durable job. */
  onRunInBackground?: (values: Record<string, unknown>, files?: ProcessFiles) => void
  onBack: () => void
  onCancel: () => void
  onReturn: () => void
}

const buttonBase = 'inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50'
const secondaryButton = cn(buttonBase, 'border border-border bg-card text-foreground hover:bg-accent')
const primaryButton = cn(buttonBase, 'bg-primary text-primary-foreground hover:bg-primary/90')

/**
 * The fields a backend step listed in the `inputFieldList` process value (the basic
 * report process lists the report's input fields there). Material adds them to the
 * form of any screen; here they join a screen that has an EDIT_FORM to show them.
 * @param step - The screen.
 * @param values - Process values.
 * @returns The listed fields that have a name, or none.
 */
export function inputListFields(step: QFrontendStepMetaData, values: Record<string, unknown>): QFieldMetaData[] {
  if (!(step.components ?? []).some((component) => component.type === 'EDIT_FORM')) return []
  const list = values.inputFieldList
  if (!Array.isArray(list)) return []
  return list.filter((candidate): candidate is QFieldMetaData => Boolean(candidate) && typeof candidate === 'object' && typeof (candidate as QFieldMetaData).name === 'string')
    .map((candidate) => ({ ...candidate, label: candidate.label || candidate.name }))
}

/**
 * The screen's form fields as Material's `getFullFieldList` builds them: the step's
 * form fields, then `inputFieldList` fields it does not already declare.
 * @param step - The screen.
 * @param values - Process values.
 * @returns The form fields.
 */
export function stepFormFields(step: QFrontendStepMetaData, values: Record<string, unknown>): QFieldMetaData[] {
  const fields = [...(step.formFields ?? [])]
  for (const field of inputListFields(step, values)) {
    if (!fields.some((existing) => existing.name === field.name)) fields.push(field)
  }
  return fields
}

/**
 * Every field whose input lives in the screen form: declared form fields, report
 * input fields, plus input fields of ad hoc and seeded composite widgets.
 * @param step - The screen.
 * @param values - Process values (seeded widget data).
 * @returns Form fields.
 */
function screenFields(step: QFrontendStepMetaData, values: Record<string, unknown>): QFieldMetaData[] {
  const fields = stepFormFields(step, values)
  for (const component of step.components ?? []) {
    if (component.type !== 'WIDGET') continue
    const widgetName = typeof component.values?.widgetName === 'string' ? component.values.widgetName : ''
    const source = component.values?.isAdHocWidget === true ? component.values : widgetName ? values[widgetName] : undefined
    for (const field of inputFieldsOfBlocks(readBlocks(source))) {
      if (!fields.some((existing) => existing.name === field.name)) fields.push(field)
    }
  }
  return fields
}

/**
 * Whether two field lists would validate and submit alike (a widget re-registering the
 * same fields must not re-render the screen).
 * @param a - One list.
 * @param b - The other.
 * @returns `true` when they match.
 */
function sameFields(a: QFieldMetaData[], b: QFieldMetaData[]): boolean {
  const key = (fields: QFieldMetaData[]) => JSON.stringify(fields.map((field) => [field.name, field.type, field.label, field.isRequired, field.isEditable, field.possibleValueSourceName]))
  return key(a) === key(b)
}

/**
 * Step help text for process screens: the entry for the PROCESS_SCREEN or ALL_SCREENS role (or
 * one without roles), in its format; in help-authoring mode with the `process:{p};step:{s}` key.
 * @param props - Component properties.
 * @param props.step - The screen.
 * @param props.processName - The process, for the help key.
 * @returns The help element, or `null`.
 */
function StepHelp({ step, processName }: { step: QFrontendStepMetaData; processName: string }) {
  return <HelpIcon label={step.label} helpContents={step.helpContents} roles={PROCESS_SCREEN_HELP_ROLES} helpKey={`process:${processName};step:${step.name}`} data-qqq-id="process-step-help" />
}

/**
 * Render one process screen.
 * @param props - {@link ProcessStepScreenProps}
 * @returns The screen.
 */
export function ProcessStepScreen({
  processName, processMetaData, processUUID, step, steps, values, backStep, isWorking, tableVariant,
  tableMetaData, sourceTableMetaData, previewTableMetaData, instance, isEmbedded = false, compactReportInputs = false,
  onSubmit, onRunInBackground, onBack, onCancel, onReturn,
}: ProcessStepScreenProps) {
  const [overrideOnLastStep, setOverrideOnLastStep] = useState<boolean | null>(null)
  const [stepLabel, setStepLabel] = useState<string | null>(null)
  const [widgetFields, setWidgetFields] = useState<Record<string, QFieldMetaData[]>>({})
  const contributorsRef = useRef(new Map<string, ProcessSubmitContributor>())
  const extraValuesRef = useRef<Record<string, unknown>>({})

  const components = useMemo(() => step.components ?? [], [step.components])
  const hasComponent = useCallback((type: string) => components.some((component) => component.type === type), [components])
  const isBulkEdit = hasComponent('BULK_EDIT_FORM')
  const hasValidationReview = hasComponent('VALIDATION_REVIEW_SCREEN')
  ////////////////////////////////////////////////////////////////////////////
  // fields that widgets add to the form (a dynamicForm's report variables, //
  // a rowBuilder's cells) are validated and submitted with the screen      //
  ////////////////////////////////////////////////////////////////////////////
  const registerWidgetFields = useCallback((owner: string, list: QFieldMetaData[]) => {
    setWidgetFields((previous) => {
      if (sameFields(previous[owner] ?? [], list)) return previous
      const next = { ...previous }
      if (list.length > 0) next[owner] = list
      else delete next[owner]
      return next
    })
  }, [])
  const fields = useMemo(() => {
    const base = screenFields(step, values).filter((field) => !field.isHidden)
    for (const field of Object.values(widgetFields).flat()) {
      if (!field.isHidden && !base.some((existing) => existing.name === field.name)) base.push(field)
    }
    return base
  }, [step, values, widgetFields])
  const formFields = useMemo(() => stepFormFields(step, values), [step, values])
  const inputFieldNames = useMemo(() => new Set(inputListFields(step, values).map((field) => field.name)), [step, values])

  const defaultValues = useMemo(() => {
    const defaults: Record<string, unknown> = {}
    for (const field of fields) defaults[field.name] = initialFormValue(field, values[field.name])
    if (hasValidationReview) defaults.doFullValidation = 'true'
    return defaults
  }, [fields, hasValidationReview, values])

  const schema = useMemo(() => {
    const shape: Record<string, z.ZodTypeAny> = {}
    if (!isBulkEdit) {
      for (const field of fields) {
        if (field.isEditable === false) continue
        if (isFileField(field)) {
          shape[field.name] = field.isRequired
            ? z.custom<File>((value) => value instanceof File, `${field.label} is required`)
            : z.any()
          continue
        }
        shape[field.name] = z.preprocess((value) => (value === null || value === undefined ? (field.type === 'BOOLEAN' ? undefined : '') : value), zodFieldFromMetadata(field))
      }
    }
    return z.object(shape).passthrough()
  }, [fields, isBulkEdit])

  const form = useForm<Record<string, unknown>>({ resolver: zodResolver(schema), defaultValues })

  const registerContributor = useCallback((name: string, contributor: ProcessSubmitContributor) => {
    contributorsRef.current.set(name, contributor)
    return () => { contributorsRef.current.delete(name) }
  }, [])

  /**
   * Build the screen payload and submit it.
   * @param formValues - Validated form values.
   * @param background - Whether to submit as a durable job.
   */
  const submitValues = useCallback((formValues: Record<string, unknown>, background = false) => {
    const payload: Record<string, unknown> = {}
    const files: ProcessFiles = {}
    if (!isBulkEdit) {
      for (const field of fields) {
        if (field.isEditable === false) continue
        const value = formValues[field.name]
        if (isFileField(field)) {
          if (value instanceof File) files[field.name] = value
          continue
        }
        const original = values[field.name]
        const wasEmpty = original === undefined || original === null || original === ''
        if ((value === '' || value === undefined || value === null) && wasEmpty) continue
        payload[field.name] = value ?? ''
      }
    }
    if (hasValidationReview) payload.doFullValidation = formValues.doFullValidation ?? 'true'
    for (const contributor of contributorsRef.current.values()) {
      const contribution = contributor()
      if (!contribution.maySubmit) return
      Object.assign(payload, contribution.values ?? {})
      Object.assign(files, contribution.files ?? {})
    }
    Object.assign(payload, extraValuesRef.current)
    for (const field of fields) {
      const value = payload[field.name]
      if (field.type === 'DATE_TIME' && typeof value === 'string') payload[field.name] = fromLocalDateTimeInput(value, values[field.name])
    }
    extraValuesRef.current = {}
    const submit = background ? onRunInBackground : onSubmit
    submit?.(payload, Object.keys(files).length > 0 ? files : undefined)
  }, [fields, hasValidationReview, isBulkEdit, onSubmit, onRunInBackground, values])

  const requestSubmit = useCallback((extraValues?: Record<string, unknown>) => {
    if (isWorking) return
    extraValuesRef.current = extraValues ?? {}
    void form.handleSubmit((formValues) => submitValues(formValues))()
  }, [form, isWorking, submitValues])

  const widgetFormHost = useMemo<WidgetFormHost>(() => ({
    form, disabled: isWorking, editableByDefault: false, registerFields: registerWidgetFields,
    fieldsByName: Object.fromEntries(formFields.map((field) => [field.name, field])),
  }), [form, formFields, isWorking, registerWidgetFields])

  const context: ProcessStepContextValue = {
    processName, processUUID, processMetaData, tableMetaData, sourceTableMetaData, previewTableMetaData, instance,
    step, formFields, inputFieldNames, isEmbedded, compactReportInputs, values, form, isWorking, registerContributor, requestSubmit, setOverrideOnLastStep,
    setStepLabel, tableVariant,
  }

  const index = steps.findIndex((candidate) => candidate.name === step.name)
  const isLinear = (processMetaData.stepFlow ?? 'LINEAR') === 'LINEAR'
  const onLastStep = isLinear && index === steps.length - 2
  const noMoreSteps = (isLinear && index === steps.length - 1) || values.noMoreSteps === true || values.noMoreSteps === 'true'
  const isSubmitLabel = overrideOnLastStep ?? onLastStep
  //////////////////////////////////////////////////////////////////////////
  // scanner screens (hand-held stations) show only their components; the //
  // input blocks submit, as in the Material dashboard                    //
  //////////////////////////////////////////////////////////////////////////
  const isScanner = step.format?.toLowerCase() === 'scanner'

  const nextButton = (
    <button type="submit" disabled={isWorking} className={cn(primaryButton, compactReportInputs && 'px-5 pointer-coarse:min-h-11')} data-qqq-id={isSubmitLabel ? 'button-submit' : 'button-next'} data-button-variant={isSubmitLabel ? MATERIAL_BUTTON_VARIANTS.submit : MATERIAL_BUTTON_VARIANTS.next}>
      {isWorking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        : !compactReportInputs && (isSubmitLabel ? <Check className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />)}
      {compactReportInputs ? 'Generate Report' : isSubmitLabel ? 'Submit' : 'Next'}
    </button>
  )

  return (
    <ProcessStepContext.Provider value={context}>
     <WidgetFormHostContext.Provider value={widgetFormHost}>
      {/* no browser autofill on process screens (Material autoComplete="off") */}
      <form
        noValidate
        autoComplete="off"
        className={compactReportInputs ? 'space-y-4 p-6' : undefined}
        onSubmit={(event) => { event.preventDefault(); requestSubmit() }}
        aria-labelledby={`process-step-heading-${step.name}`}
        data-qqq-id={`process-step-${step.name}`}
      >
        <div className={isScanner || compactReportInputs ? 'sr-only' : 'border-b border-border px-6 py-4'}>
          <div className="flex flex-wrap items-center gap-2"><h3 id={`process-step-heading-${step.name}`} tabIndex={-1} className="text-base font-semibold text-foreground outline-none" data-qqq-id="process-step-heading">
            {stepLabel ?? step.label}
          </h3>{!isScanner && !compactReportInputs && <StepHelp step={step} processName={processName} />}</div>
          {!compactReportInputs && isLinear && steps.length > 1 && index >= 0 && (
            <p className="mt-0.5 text-sm text-muted-foreground">{`Step ${index + 1} of ${steps.length}`}</p>
          )}
        </div>
        <div className={compactReportInputs ? 'space-y-4' : 'space-y-6 p-6'}>
          {(isScanner || compactReportInputs) && <StepHelp step={step} processName={processName} />}
          <ProcessCompositeHost>
            {components.map((component, componentIndex) => (
              <div key={componentIndex} data-qqq-id={`process-component-${componentIndex}`} data-component-type={component.type}>
                <ProcessComponent component={component} index={componentIndex} />
              </div>
            ))}
          </ProcessCompositeHost>
        </div>
        {!isScanner && <div className={compactReportInputs ? 'flex flex-wrap items-center gap-3' : 'flex flex-wrap items-center justify-end gap-3 border-t border-border px-6 py-3'} data-qqq-id="process-actions">
          {noMoreSteps ? (
            <button type="button" onClick={onReturn} disabled={isWorking} className={secondaryButton} data-qqq-id="button-return" data-button-variant={MATERIAL_BUTTON_VARIANTS.return}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Return
            </button>
          ) : (
            <>
              {compactReportInputs && nextButton}
              {/* an embedded (widget) run has no Cancel: there is nowhere to leave to (Material isWidget) */}
              {!isEmbedded && (
                <button type="button" onClick={onCancel} disabled={isWorking} className={compactReportInputs ? cn(buttonBase, 'text-muted-foreground underline hover:text-foreground pointer-coarse:min-h-11') : secondaryButton} data-qqq-id="button-cancel" data-button-variant={MATERIAL_BUTTON_VARIANTS.cancel}>
                  {!compactReportInputs && <X className="h-4 w-4" aria-hidden="true" />}
                  Cancel
                </button>
              )}
              {backStep && (
                <button type="button" onClick={onBack} disabled={isWorking} className={secondaryButton} data-qqq-id="button-back" data-button-variant={MATERIAL_BUTTON_VARIANTS.back}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back
                </button>
              )}
              {!compactReportInputs && nextButton}
              {onRunInBackground && canAccessProcess(processMetaData) && (processMetaData.durableJobEligible || processMetaData.durableJobAlways) && typeof values.durableJobId !== 'number' && (
                <button
                  type="button"
                  disabled={isWorking}
                  className={secondaryButton}
                  data-qqq-id="button-run-in-background"
                  onClick={() => { if (!isWorking) void form.handleSubmit((formValues) => submitValues(formValues, true))() }}
                >
                  Run in background
                </button>
              )}
            </>
          )}
        </div>}
      </form>
     </WidgetFormHostContext.Provider>
    </ProcessStepContext.Provider>
  )
}
