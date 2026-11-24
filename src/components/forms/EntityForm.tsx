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
 * @file EntityForm — full create/edit/copy form for a QQQ record with validation, mutations,
 * unsaved-changes guard, form adjusters, field rules and editable widget sections.
 */

'use client'

import { isRestricted, writableValues } from '@/lib/utils/secured-data'
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import type { FieldErrors, Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Loader2, Save, X } from 'lucide-react'

import type { QFieldMetaData, QTableMetaData, QTableSection, QRecord, QWidgetMetaData } from '@/types'
import type { PossibleValueContext } from '@/lib/hooks/use-possible-values'
import { insertRecord, updateRecord } from '@/lib/api/tables'
import { loadTableMetaData } from '@/lib/api/metadata'
import { runFormAdjuster } from '@/lib/api/form-adjuster'
import type { FormAdjusterOutput } from '@/lib/api/form-adjuster'
import { recordAnalytics } from '@/lib/analytics'
import { HANDLES_OWN_ERRORS, queryKeys } from '@/lib/query-client'
import {
  zodSchemaFromFields, zodSchemaFromTableMetadata, defaultValuesFromRecord, defaultValuesForCopy, defaultValuesForCreate, zodFieldFromMetadata,
  validateCopyPasswords, wireValuesFromForm, formValueFromRecordValue, metadataDefaultValue,
} from '@/lib/utils/zod-from-metadata'
import { createRefusal, fieldsAre, isBlankValue, isNotEditable, sendableValues, unsavableFields } from '@/lib/utils/record-write-values'
import type { SendableRecordInput, WriteTable } from '@/lib/utils/record-write-values'
import { applyAdjustedDefinitions, fieldFormAdjusters, hasTableOnLoadAdjuster, tableFieldRules } from '@/lib/utils/form-adjuster-utils'
import { associationChildFields } from '@/lib/utils/association-utils'
import { cn } from '@/lib/utils/cn'
import { getErrorMessage, recordWriteMessages, serverFieldErrors, uncoveredByFieldErrors } from '@/lib/utils/error-utils'
import { badInputMessage, mapServerErrors } from '@/lib/utils/field-validation'
import { anyOffScreen, fieldElement, inPageOrder, revealField } from '@/lib/utils/form-focus'
import { MATERIAL_BUTTON_VARIANTS, sanitizeQqqId } from '@/lib/utils/qqq-id'
import { EDIT_SCREEN_HELP_ROLES, INSERT_SCREEN_HELP_ROLES } from '@/lib/utils/help-utils'
import { isImplicitSubmitKey } from '@/lib/utils/form-layout'
import { firstRecordWarning, isWarningMessage, rememberSaveWarning } from '@/lib/utils/save-warning'
import { toast } from '@/lib/hooks/use-toast'

import { HelpIcon } from '@/components/help/HelpIcon'
import { HoverTooltip } from '@/components/widgets/HoverTooltip'
import type { WidgetFormHost } from '@/components/widgets/widget-form-host'
import { DynamicForm } from './DynamicForm'
import { LazyCollaborationEdit } from '@/components/collaboration/LazyRecordCollaboration'
import { FormPresenceContext } from '@/components/collaboration/FormPresenceContext'
import type { PresenceViewer } from '@/types/collaboration'
import { recordVersionForEdit as recordVersion } from './entity-form-version'
import { getErrorStatusCode } from '@/lib/utils/error-utils'
import { FormErrorSummary } from './FormErrorSummary'
import { FormWidgetSection, isEditableFormWidget } from './FormWidgetSection'
import { UnsavedChangesDialog } from './UnsavedChangesDialog'

/** How long a save's warning stays on screen when it is shown as a toast. */
const WARNING_TOAST_MILLIS = 10_000

/**
 * Props for the {@link EntityForm} component.
 */
export interface EntityFormProps {
  /** Table metadata that drives field rendering, schema generation, and API calls. */
  tableMetaData: QTableMetaData

  /** Existing record values; when provided the form operates in edit mode. */
  record?: QRecord

  /** When `true`, the enclosing dialog supplies the heading. */
  isModal?: boolean
  /** When `true`, copy base values into a new record with a blank key; an editable manual key may be supplied. */
  isCopy?: boolean
  /** Full-copy descendants are validated again immediately before the one insert. */
  copyAssociations?: {
    getRecords: (rootValues: Record<string, unknown>) => Record<string, SendableRecordInput[]>
    validateResult?: (record: QRecord) => void
    error?: string
    dirty?: boolean
  }
  /** Draft editors rendered inside the single root form, without child form tags. */
  children?: React.ReactNode
  /** When `true`, all form inputs are rendered in a disabled, read-only state. */
  disabled?: boolean

  /** Overrides the auto-generated "Create / Edit / Copy {label}" heading. */
  overrideHeading?: string
  /** Label for the primary submit button; defaults to `"Save"`. */
  saveButtonLabel?: string

  /**
   * Called with the saved record after a successful insert or update.
   * If not provided, the component auto-navigates to the record detail page
   * (edit/copy mode) or the table list page (create mode) after save.
   */
  onSuccess?: (record: QRecord) => void
  /**
   * When given, a valid submission is handed to this callback instead of being saved
   * (Material's `onSubmitCallback`): a child record edited inside its parent's form.
   */
  onSubmitValues?: (values: Record<string, unknown>) => void
  /**
   * Called when the user clicks Cancel.
   * If not provided, the component auto-navigates back to the record detail page
   * (edit mode) or the table list page (create/copy mode).
   * When `isDirty` is `true`, an unsaved-changes confirmation dialog is shown
   * before any navigation occurs (whether via this callback or the default).
   */
  onCancel?: () => void

  /** Default field values that override values derived from `record`. */
  defaultValues?: Record<string, unknown>

  /** Declared relationship fields merged after ordinary input validation on insert. */
  fixedValues?: Record<string, string | number | boolean>

  /** Fields shown disabled with their default value (Material link `disabledFields`). */
  disabledFieldNames?: string[]

  /**
   * Fields of `defaultValues` whose values the server sets itself or already holds, so the form
   * shows them and nothing has to carry them: the fields that join a child row to the parent it
   * is saved with, and the stored values of a child row edited inside its parent's form.
   */
  serverHeldFieldNames?: string[]

  /** Restricts the form to only these fields; when omitted all editable non-hidden fields are shown. */
  fieldNamesToInclude?: string[]

  /** Context used to fetch possible values (table, process, or standalone). */
  possibleValueContext?: PossibleValueContext

  /**
   * Widget metadata by name: widget sections shown on edit screens (child record lists that
   * manage an association, filter and column, pivot table and dynamic form setups, row
   * builders, cron schedules) render as editable parts of the form.
   */
  widgets?: Record<string, QWidgetMetaData>

  /** Additional CSS classes applied to the `<form>` element. */
  className?: string
}

/** What put a value in the form for a field a person may not set, when the form itself did. */
type FormSource = 'adjuster' | 'rule' | 'widget'

/** What the form starts from: values, field and section definitions, labels and lock state. */
interface PreparedForm {
  table: QTableMetaData
  values: Record<string, unknown>
  /** On an edit, the stored values of the fields a person may not set, as the form would hold them. */
  startValues: Record<string, unknown>
  /** The fields an on-load adjuster set or cleared. */
  formSet: Record<string, FormSource>
  error: string | null
  displayValues: Record<string, string>
  disabledMessage: string | null
}

/**
 * Full create/edit/copy form for a QQQ record.
 *
 * Wraps {@link DynamicForm} with React Hook Form + Zod schema validation,
 * TanStack Query mutations (insert/update), a browser-level `beforeunload`
 * guard, and a client-side unsaved-changes dialog.
 *
 * - In **create** mode (`record` is undefined and `isCopy` is false) the form
 *   calls `insertRecord` on submit.
 * - In **edit** mode (`record` is provided and `isCopy` is false) the form
 *   calls `updateRecord` on submit.
 * - In **copy** mode (`isCopy` is true) the form pre-fills from `record` but
 *   calls `insertRecord`, producing a new record.
 *
 * When the table declares a Material dashboard on-load form adjuster, it runs before the
 * form renders (Material's EntityForm): it may change field and section definitions, values
 * and labels, or lock the form.
 *
 * @param props - See {@link EntityFormProps}.
 * @returns The rendered form with action buttons and unsaved-changes dialog.
 */
export function EntityForm(props: EntityFormProps) {
  const { tableMetaData, record, isCopy = false, defaultValues: propDefaultValues } = props
  const isEdit = Boolean(record) && !isCopy

  // Build default values (memoized to keep a stable reference for useForm)
  const base = useMemo(() => {
    try {
      const computedDefaults: Record<string, unknown> = record
        ? (isCopy ? defaultValuesForCopy : defaultValuesFromRecord)(tableMetaData, record.values)
        : defaultValuesForCreate(tableMetaData)
      return { values: { ...computedDefaults, ...propDefaultValues }, start: record && !isCopy ? storedHeldValues(tableMetaData, record.values) : NO_VALUES, error: null }
    } catch (error) {
      return { values: {}, start: NO_VALUES, error: error instanceof Error ? error.message : 'Source values are unavailable.' }
    }
  }, [tableMetaData, record, propDefaultValues, isCopy])

  const runsOnLoad = hasTableOnLoadAdjuster(tableMetaData) && !base.error
  const primaryKey = record?.values[tableMetaData.primaryKeyField]
  const adjusted = useQuery({
    queryKey: ['qqq', 'formAdjuster', 'table', tableMetaData.name, isEdit ? 'edit' : isCopy ? 'copy' : 'create', primaryKey ?? null, JSON.stringify(base.values)],
    queryFn: () => runFormAdjuster(tableMetaData.name, `table:${tableMetaData.name}`, 'onLoad', { allValues: { ...(record?.values ?? {}), ...base.values } }),
    enabled: runsOnLoad,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    meta: HANDLES_OWN_ERRORS,
  })

  const prepared = useMemo<PreparedForm | null>(() => {
    const start: PreparedForm = { table: tableMetaData, values: base.values, startValues: base.start, formSet: NOTHING_SET, error: base.error, displayValues: {}, disabledMessage: null }
    if (!runsOnLoad) return start
    if (!adjusted.data) return null
    return prepareFromOnLoad(start, adjusted.data, isEdit)
  }, [tableMetaData, base, runsOnLoad, adjusted.data, isEdit])

  if (runsOnLoad && adjusted.isError) {
    return (
      <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive" data-qqq-id={`entity-form-error-${tableMetaData.name}`}>
        <strong>Error: </strong>{`The form could not be prepared: ${getErrorMessage(adjusted.error)}`}
      </div>
    )
  }
  if (!prepared) {
    return (
      <div className="flex items-center justify-center py-16" role="status" aria-busy="true" aria-live="polite" data-qqq-id={`entity-form-loading-${tableMetaData.name}`}>
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" aria-hidden="true" />
        <span className="sr-only">Loading form...</span>
      </div>
    )
  }
  return <EntityFormBody {...props} prepared={prepared} />
}

/**
 * Applies a table on-load adjuster's output to the form's starting point, as Material's
 * `runOnLoadFormAdjuster` does before the form renders.
 *
 * @param start - Values and definitions before the adjuster.
 * @param output - The adjuster's output.
 * @param isEdit - Whether the form edits an existing record (for the default lock message).
 * @returns The adjusted starting point.
 */
function prepareFromOnLoad(start: PreparedForm, output: FormAdjusterOutput, isEdit: boolean): PreparedForm {
  const table = applyAdjustedDefinitions(start.table, output, start.table)
  const values = { ...start.values }
  for (const [name, value] of Object.entries(output.updatedFieldValues ?? {})) {
    const field = table.fields[name]
    values[name] = field ? formValueFromRecordValue(field, value) : value
  }
  for (const name of output.fieldsToClear ?? []) {
    const field = table.fields[name]
    values[name] = field ? formValueFromRecordValue(field, null) : null
  }
  const disabledMessage = output.isFormDisabled
    ? (output.formDisabledMessage || (isEdit ? 'You are not allowed to edit this record.' : 'You are not allowed to create a new record.'))
    : null
  const formSet = Object.fromEntries([...Object.keys(output.updatedFieldValues ?? {}), ...(output.fieldsToClear ?? [])].map((name) => [name, 'adjuster' as const]))
  return { table, values, startValues: start.startValues, formSet, error: start.error, displayValues: { ...(output.updatedFieldDisplayValues ?? {}) }, disabledMessage }
}

/** No field set by the form (one object, so a form without an on-load adjuster keeps its state). */
const NOTHING_SET: Record<string, FormSource> = {}

/** No stored values: a record that is being created. */
const NO_VALUES: Record<string, unknown> = {}

/**
 * The stored values of the fields a person may not set, as the form would hold them: what a value
 * the form is handed for such a field is compared with on an edit.
 *
 * @param table - The server's table metadata.
 * @param recordValues - The stored record's values.
 * @returns Form values by field name.
 */
function storedHeldValues(table: QTableMetaData, recordValues: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.values(table.fields).filter((field) => isNotEditable(field) && !isRestricted(field))
    .map((field) => [field.name, formValueFromRecordValue(field, recordValues[field.name])]))
}

/**
 * Whether two form values are the same value: both blank, or equal as the form holds them.
 *
 * @param left - A form value.
 * @param right - Another.
 * @returns `true` when nothing would change by putting one in place of the other.
 */
function sameFormValue(left: unknown, right: unknown): boolean {
  if (isBlankValue(left) || isBlankValue(right)) return isBlankValue(left) && isBlankValue(right)
  return String(left) === String(right) || JSON.stringify(left) === JSON.stringify(right)
}

/**
 * The value a cleared field holds in the form (null for a boolean, empty otherwise).
 *
 * @param table - The form's table definition.
 * @param name - Field name.
 * @returns The cleared value.
 */
function clearedValue(table: QTableMetaData, name: string): unknown {
  const field = table.fields[name]
  return field ? formValueFromRecordValue(field, null) : null
}

/**
 * The body of {@link EntityForm}, once any on-load adjuster has prepared it.
 *
 * @param props - Entity form properties with prepared field definitions and values.
 * @returns The editable form and its actions.
 */
function EntityFormBody(props: EntityFormProps & { prepared: PreparedForm }) {
  const {
    tableMetaData,
    record,
    isModal = false,
    isCopy = false,
    copyAssociations,
    children,
    disabled = false,
    overrideHeading,
    saveButtonLabel = 'Save',
    onSuccess,
    onSubmitValues,
    onCancel,
    defaultValues: propDefaultValues,
    fixedValues,
    disabledFieldNames,
    serverHeldFieldNames,
    fieldNamesToInclude,
    possibleValueContext,
    widgets,
    className,
    prepared,
  } = props
  const router = useRouter()
  const queryClient = useQueryClient()
  const isEdit = Boolean(record) && !isCopy
  const expectedVersion = useRef(recordVersion(tableMetaData, record))
  const [focusedField, setFocusedField] = useState<string>()
  const [viewers, setViewers] = useState<PresenceViewer[]>([])
  const fieldEditors = useMemo(() => {
    const editors: Record<string, string[]> = {}
    for (const viewer of viewers) {
      if (viewer.mode === 'EDITING' && viewer.fieldName) {
        ;(editors[viewer.fieldName] ??= []).push(viewer.displayName)
      }
    }
    return editors
  }, [viewers])
  const mergedDefaults = prepared.values
  // What a new record is opened with (a link's presets, a parent's key, values copied from a
  // parent) has to be stored with it. A value for a field the table marks not editable cannot be:
  // nothing is sent for such a field, and the record saved without it would belong to nothing.
  // One decision, the same one the places that offer the create ask: the form says why and saves
  // nothing, however it was opened.
  const carried = useMemo(() => (isEdit ? {} : { ...propDefaultValues, ...fixedValues }), [isEdit, propDefaultValues, fixedValues])
  const refusedPresets = useMemo(() => unsavableFields(tableMetaData, carried, { serverSets: serverHeldFieldNames }), [tableMetaData, carried, serverHeldFieldNames])
  const createRefused = createRefusal(tableMetaData, carried, { serverSets: serverHeldFieldNames })
  const defaultsError = prepared.error ?? createRefused

  // Field and section definitions, which form adjusters may replace while the user edits.
  const [formTable, setFormTable] = useState<QTableMetaData>(prepared.table)
  // Possible-value labels given by adjusters for values they set.
  const [displayOverrides, setDisplayOverrides] = useState<Record<string, string>>(prepared.displayValues)
  // Fields read-only while a field adjuster call runs (fieldsToDisableWhileRunningAdjusters).
  const [adjustingFields, setAdjustingFields] = useState<string[]>([])
  // Parameters a field rule added to a widget's request (RELOAD_WIDGET), by widget name.
  const [widgetReloads, setWidgetReloads] = useState<Record<string, { params: Record<string, string | number | boolean>; count: number }>>({})
  // Child records widgets manage for associations of this table, saved with the record.
  const [associations, setAssociations] = useState<Record<string, { records: Array<Record<string, unknown>>; table?: WriteTable }>>({})
  // A dynamicForm's fields join the record form's validation, then its JSON output is saved
  // under the table field named by the widget rather than as undeclared record fields.
  const [widgetFields, setWidgetFields] = useState<Record<string, QFieldMetaData[]>>({})
  const widgetOnlyNames = useMemo(() => new Set(Object.values(widgetFields).flat()
    .map((field) => field.name).filter((name) => !tableMetaData.fields[name])), [widgetFields, tableMetaData.fields])
  const recordWireValues = (values: Record<string, unknown>) => wireValuesFromForm(tableMetaData,
    Object.fromEntries(Object.entries(values).filter(([name]) => !widgetOnlyNames.has(name))), record?.values)
  // Checks widgets registered to run before saving (Material addSubValidations).
  const validatorsRef = useRef(new Map<string, () => string[]>())
  const [widgetErrors, setWidgetErrors] = useState<string[]>([])

  useEffect(() => {
    setFormTable(prepared.table)
    setDisplayOverrides(prepared.displayValues)
  }, [prepared])

  // The values the form's fields started from, as of the last time the form was filled (a
  // realtime refetch of the record does not refill it), and the fields the form itself has set
  // since: a form adjuster, a field rule or a widget.
  const [startValues, setStartValues] = useState(prepared.startValues)
  const [formSet, setFormSet] = useState(prepared.formSet)
  const markFormSet = useCallback((names: readonly string[], source: FormSource) => {
    const held = names.filter((name) => isNotEditable(tableMetaData.fields[name]))
    if (held.length > 0) setFormSet((current) => ({ ...current, ...Object.fromEntries(held.map((name) => [name, source])) }))
  }, [tableMetaData])

  // Unsaved changes dialog state
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false)
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null)

  // Build Zod schema from metadata (memoized to avoid expensive recomputation). Values that
  // widgets write (e.g. a saved report's filter JSON, a hidden field) pass through unchanged.
  const schema = useMemo(() => {
    const tableSchema = zodSchemaFromTableMetadata(formTable, fieldNamesToInclude, isCopy)
    const added = Object.values(widgetFields).flat().filter((field) =>
      field.isEditable !== false && !field.isHidden && !formTable.fields[field.name])
    return tableSchema.merge(zodSchemaFromFields(added)).passthrough()
  }, [formTable, fieldNamesToInclude, isCopy, widgetFields])
  // Adjusters may change field definitions after the form mounts: validate with the latest schema.
  const schemaRef = useRef(schema)
  schemaRef.current = schema
  // The schema plus what the browser itself could not read (a half-typed date, letters in a number),
  // which never reaches the value, so the check looks at the input element.
  const formTableForResolver = useRef(formTable)
  formTableForResolver.current = formTable
  const resolver = useCallback<Resolver<Record<string, unknown>>>(
    async (values, context, options) => {
      const result = await zodResolver(schemaRef.current)(values, context, options)
      const unreadable: FieldErrors<Record<string, unknown>> = {}
      for (const [name, config] of Object.entries(options.fields ?? {})) {
        const input = config?.ref
        if (input instanceof HTMLInputElement && input.validity?.badInput && !input.disabled) {
          unreadable[name] = { type: 'badInput', message: badInputMessage(formTableForResolver.current.fields[name], input), ref: input }
        }
      }
      return Object.keys(unreadable).length > 0 ? { values: {}, errors: { ...result.errors, ...unreadable } } : result
    },
    []
  )

  // Quiet by default: a field is checked when the user leaves it (or on save), then live while it
  // shows an error, so fixing it clears the message at once.
  const form = useForm<Record<string, unknown>>({
    resolver,
    defaultValues: mergedDefaults,
    mode: 'onBlur',
    shouldFocusError: false,
  })
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isDirty, isSubmitting, dirtyFields },
    reset,
    setValue,
    getValues,
    watch,
    setError,
    setFocus,
    trigger,
  } = form
  const formElementRef = useRef<HTMLFormElement>(null)

  // Fields the form shows as text and never sends. On an edit their stored values are shown. A
  // new record has no stored value: what is shown is the value the form was opened with (a
  // link's or a parent's preset) or the field's own default, and a field with neither stays out.
  const readOnlyNames = useMemo(() => isEdit ? [] : Object.values(formTable.fields)
    .filter((field) => !field.isEditable || isNotEditable(tableMetaData.fields[field.name])).map((field) => field.name), [formTable, tableMetaData, isEdit])
  const readOnlyHeld = useWatch({ control, name: readOnlyNames })
  const readOnlyValues = useMemo(() => {
    const shown: Record<string, unknown> = {}
    readOnlyNames.forEach((name, index) => {
      if (formTable.fields[name].isHidden) return
      const held = fixedValues?.[name] ?? readOnlyHeld[index]
      const value = isBlankValue(held) ? metadataDefaultValue(formTable.fields[name]) : held
      if (!isBlankValue(value)) shown[name] = value
    })
    return shown
  }, [readOnlyNames, readOnlyHeld, fixedValues, formTable])
  // A value the form holds for a field the table marks not editable is not sent, so it is not
  // saved. That is never left unsaid, on a create, an edit, a copy or a child row handed back to
  // its parent's form, for a hidden field too. What the form compares with: the stored value on
  // an edit (the form holds nothing for such a field until something puts a value there); the
  // value a child row was handed with, for a field the server holds; otherwise nothing or the
  // field's own default, which the server applies.
  // - A value a form adjuster, a field rule or a widget put there was put there to be stored:
  //   the save is refused, with the field named, rather than reported as a success without it.
  // - Any other value (one the form was handed on an edit, say) is named in a line above the
  //   fields and the rest is saved.
  const heldNames = useMemo(() => Object.keys(tableMetaData.fields).filter((name) =>
    isNotEditable(tableMetaData.fields[name]) && name !== tableMetaData.primaryKeyField && !isRestricted(tableMetaData.fields[name])), [tableMetaData])
  const heldValues = useWatch({ control, name: heldNames })
  const notSaved = heldNames.filter((name, index) => {
    const held = heldValues[index]
    if (refusedPresets.includes(name)) return false
    if (isEdit) return held !== undefined && !sameFormValue(held, startValues[name])
    if (serverHeldFieldNames?.includes(name)) return !sameFormValue(held, propDefaultValues?.[name])
    return unsavableFields(tableMetaData, { [name]: held }).length > 0
  })
  const formChanged = notSaved.filter((name) => formSet[name] !== undefined)
  const heldUnsaved = notSaved.filter((name) => formSet[name] === undefined)
  const changeRefusal = formChanged.length > 0
    ? `${tableMetaData.label} cannot be saved: ${fieldsAre(tableMetaData, formChanged)} not editable, and this form changed ${formChanged.length === 1 ? 'it' : 'them'}.`
    : null
  // After a failed save the summary shows only when some invalid fields are out of sight.
  const [summaryOpen, setSummaryOpen] = useState(false)
  // Fields to move to once the form is unlocked again (its inputs are disabled while a save runs).
  const [focusRequest, setFocusRequest] = useState<string[] | null>(null)
  // Server messages that name no field (shown as the form's general error); null when none or not a field-mapped failure.
  const [serverUnmatched, setServerUnmatched] = useState<string[] | null>(null)

  useEffect(() => {
    const subscription = form.watch((_values, { name }) => {
      if (name && form.getFieldState(name).error) void trigger(name)
    })
    return () => subscription.unsubscribe()
  }, [form, trigger])

  /**
   * Takes the user to the first field that needs attention, and opens the summary when others are out of sight.
   * @param names - Names of the invalid fields.
   */
  const focusInvalid = useCallback((names: string[]) => {
    const root = formElementRef.current
    if (!root) return
    const elements = inPageOrder(root, names).map((name) => fieldElement(root, name)).filter((element): element is HTMLElement => element !== null)
    // A control the form does not render itself (the schedule editor) takes focus through its own ref.
    if (elements.length === 0) {
      if (names.length > 0) setFocus(names[0])
      return
    }
    setSummaryOpen(anyOffScreen(elements[0], elements.slice(1)))
    revealField(elements[0])
  }, [setFocus])

  /**
   * Puts the backend's refusal beside the fields it names, keeping what the user typed.
   * @param error - The failed write.
   * @returns The text still to report as a general error, or `null` when every message found its field.
   */
  function placeServerErrors(error: Error): string | null {
    const messages = recordWriteMessages(error)
    const named = serverFieldErrors(error)
    const whole = getErrorMessage(error)
    if ((!messages && named.length === 0) || isWarningMessage(whole)) {
      setServerUnmatched(null)
      return whole
    }
    const root = formElementRef.current
    const onForm = (name: string) => root !== null && fieldElement(root, name) !== null
    const candidates = Object.values(formTableRef.current.fields).filter((field) => !field.isHidden && (field.isEditable || onForm(field.name)))
    const { fieldErrors, unmatched } = mapServerErrors(messages ?? [], candidates)
    // A bad request that names its fields (UI API `fieldErrors`): each message goes by its field.
    // A field the form does not show has nowhere to put it, so it is reported above the fields
    // with the field's label; whatever else the refusal said is reported there in full.
    for (const { field: name, message } of named) {
      if (name in fieldErrors) continue
      const field = formTableRef.current.fields[name] ?? tableMetaData.fields[name]
      if (field && !field.isHidden && onForm(name)) fieldErrors[name] = message
      else unmatched.push(!field || message.toLowerCase().includes(field.label.toLowerCase()) ? message : `${field.label}: ${message}`)
    }
    if (named.length > 0 && uncoveredByFieldErrors(whole, named)) unmatched.push(whole)
    for (const [name, message] of Object.entries(fieldErrors)) setError(name, { type: 'server', message })
    setServerUnmatched(unmatched)
    setFocusRequest(Object.keys(fieldErrors))
    return unmatched.length > 0 ? unmatched.join('; ') : null
  }

  // Latest dirty-field map for the update mutation (values that cannot round-trip are sent only when changed).
  const dirtyFieldsRef = useRef<Record<string, unknown>>({})
  // Staying on the form after the unsaved-changes prompt returns focus to Cancel
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  dirtyFieldsRef.current = dirtyFields as Record<string, unknown>

  // Realtime refetches must never replace the snapshot being edited.
  const loadedIdentity = useRef<string | undefined>(undefined)
  useEffect(() => {
    const identity = `${tableMetaData.name}/${String(record?.values[tableMetaData.primaryKeyField])}`
    if (record && loadedIdentity.current !== identity) {
      loadedIdentity.current = identity
      expectedVersion.current = recordVersion(tableMetaData, record)
      reset(mergedDefaults)
      setStartValues(prepared.startValues)
      setFormSet(prepared.formSet)
    }
  }, [record, mergedDefaults, reset, tableMetaData, prepared])

  const hasChanges = isDirty || Boolean(copyAssociations?.dirty) || Object.keys(associations).length > 0

  // Material's form-opened events (QRun-IO/qqq#730); the record label only with record data allowed
  const openedEventSent = useRef(false)
  useEffect(() => {
    if (openedEventSent.current || (!record && (isEdit || isCopy))) return
    openedEventSent.current = true
    recordAnalytics(record
      ? { category: 'tableEvents', action: isCopy ? 'copy' : 'edit', label: tableMetaData.label, recordLabel: record.recordLabel }
      : { category: 'tableEvents', action: 'new', label: tableMetaData.label })
  }, [record, isEdit, isCopy, tableMetaData.label])

  // Browser-level navigation guard (tab close, URL change, refresh)
  // Both e.preventDefault() and e.returnValue are required for cross-browser support:
  // Chrome/Edge require returnValue to be set, Firefox/Safari rely on preventDefault().
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasChanges) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasChanges])

  // ---------------------------------------------------------------------------------------
  // Form adjusters (Material DynamicForm): field adjusters run when a field loads, after a
  // possible value, boolean or file changes, and when a text input loses focus.
  // ---------------------------------------------------------------------------------------
  const formTableRef = useRef(formTable)
  formTableRef.current = formTable

  /**
   * Applies a field adjuster's output to the running form (Material DynamicForm): field and
   * section definitions, values and their labels, and cleared fields.
   *
   * @param output - The adjuster's output.
   */
  const applyFieldAdjusterOutput = useCallback((output: FormAdjusterOutput) => {
    if (output.updatedFieldMetaData || output.updatedSectionMetaData) {
      setFormTable((table) => applyAdjustedDefinitions(table, output, tableMetaData))
    }
    const table = applyAdjustedDefinitions(formTableRef.current, output, tableMetaData)
    markFormSet([...Object.keys(output.updatedFieldValues ?? {}), ...(output.fieldsToClear ?? [])], 'adjuster')
    for (const [name, value] of Object.entries(output.updatedFieldValues ?? {})) {
      const field = table.fields[name]
      setValue(name, field ? formValueFromRecordValue(field, value) : value, { shouldDirty: true })
    }
    if (output.updatedFieldDisplayValues) {
      setDisplayOverrides((current) => ({ ...current, ...output.updatedFieldDisplayValues }))
    }
    for (const name of output.fieldsToClear ?? []) {
      setValue(name, clearedValue(table, name), { shouldDirty: true })
    }
  }, [setValue, tableMetaData, markFormSet])

  /**
   * Runs a field's adjuster for an event, keeping its fieldsToDisableWhileRunningAdjusters
   * read-only until the answer is applied.
   *
   * @param fieldName - The field the event is for.
   * @param event - `onLoad` or `onChange`.
   * @param newValue - The field's (new) value.
   */
  const runFieldAdjuster = useCallback(async (fieldName: string, event: 'onLoad' | 'onChange', newValue: unknown) => {
    const adjusters = fieldFormAdjusters(formTableRef.current.fields[fieldName])
    if (!adjusters || !(event === 'onLoad' ? adjusters.onLoad : adjusters.onChange)) return
    const disable = adjusters.fieldsToDisableWhileRunning
    if (disable.length > 0) setAdjustingFields((current) => [...current, ...disable])
    try {
      const output = await runFormAdjuster(tableMetaData.name, adjusters.identifier, event, { fieldName, newValue, allValues: { ...(record?.values ?? {}), ...getValues() } })
      applyFieldAdjusterOutput(output)
    } catch (error) {
      toast.error(`Could not update the form: ${getErrorMessage(error)}`)
    } finally {
      if (disable.length > 0) {
        setAdjustingFields((current) => {
          const remaining = [...current]
          for (const name of disable) remaining.splice(remaining.indexOf(name), 1)
          return remaining
        })
      }
    }
  }, [applyFieldAdjusterOutput, getValues, record])

  // Field on-load adjusters run once, when the form mounts (for the fields it shows).
  const ranOnLoad = useRef(false)
  useEffect(() => {
    if (ranOnLoad.current) return
    ranOnLoad.current = true
    void (async () => {
      for (const field of Object.values(formTableRef.current.fields)) {
        if (field.isHidden || (fieldNamesToInclude && !fieldNamesToInclude.includes(field.name))) continue
        if (fieldFormAdjusters(field)?.onLoad) await runFieldAdjuster(field.name, 'onLoad', getValues(field.name))
      }
    })()
  }, [fieldNamesToInclude, getValues, runFieldAdjuster])

  // Text-like inputs run their on-change adjuster when they lose focus (Material's blur handler).
  const onFieldBlur = useCallback((fieldName: string, value: unknown) => {
    void runFieldAdjuster(fieldName, 'onChange', value)
  }, [runFieldAdjuster])

  // User changes: field rules (Material handleChangedFieldValue) and the on-change adjusters of
  // possible value, boolean and file fields. Values set by code (adjusters, rules) do not trigger them.
  const fieldRules = useMemo(() => tableFieldRules(tableMetaData), [tableMetaData])
  useEffect(() => {
    const subscription = watch((values, { name, type }) => {
      if (type !== 'change' || !name) return
      const newValue = values[name]
      for (const rule of fieldRules) {
        if (rule.trigger !== 'ON_CHANGE' || rule.sourceField !== name) continue
        if (rule.action === 'CLEAR_TARGET_FIELD' && rule.targetField) {
          markFormSet([rule.targetField], 'rule')
          setValue(rule.targetField, clearedValue(formTableRef.current, rule.targetField), { shouldDirty: true })
        } else if (rule.action === 'RELOAD_WIDGET' && rule.targetWidget) {
          const params: Record<string, string | number | boolean> = {}
          if (newValue !== null && newValue !== undefined && newValue !== '' && (typeof newValue === 'string' || typeof newValue === 'number' || typeof newValue === 'boolean')) {
            params[rule.sourceField] = newValue
          }
          const target = rule.targetWidget
          setWidgetReloads((current) => ({ ...current, [target]: { params, count: (current[target]?.count ?? 0) + 1 } }))
        }
      }
      const field = formTableRef.current.fields[name]
      if (field && (field.possibleValueSourceName || field.inlinePossibleValueSource || field.type === 'BOOLEAN' || field.type === 'BLOB' ||
        field.adornments?.some((adornment) => adornment.type === 'FILE_UPLOAD'))) {
        void runFieldAdjuster(name, 'onChange', newValue)
      }
    })
    return () => subscription.unsubscribe()
  }, [watch, fieldRules, setValue, runFieldAdjuster, markFormSet])

  /**
   * Runs a navigation function only after confirming no unsaved changes exist.
   *
   * When the form is dirty the unsaved-changes dialog is displayed and the
   * navigation function is deferred until the user confirms.  When the form is
   * clean the function is called immediately.
   *
   * @param navigateFn - The navigation action to perform after the guard passes.
   */
  const guardedNavigate = useCallback(
    (navigateFn: () => void) => {
      if (hasChanges) {
        setPendingNavigation(() => navigateFn)
        setShowUnsavedDialog(true)
      } else {
        navigateFn()
      }
    },
    [hasChanges]
  )

  /**
   * Confirms navigation away from the form, executing the deferred navigation
   * function and closing the unsaved-changes dialog.
   */
  const handleConfirmLeave = useCallback(() => {
    setShowUnsavedDialog(false)
    if (pendingNavigation) {
      pendingNavigation()
      setPendingNavigation(null)
    }
  }, [pendingNavigation])

  /**
   * Cancels the pending navigation, keeping the user on the current form and
   * closing the unsaved-changes dialog.
   */
  const handleCancelLeave = useCallback(() => {
    setShowUnsavedDialog(false)
    setPendingNavigation(null)
  }, [])

  /**
   * Check the table's identifier before reporting success or navigating.
   * @param savedRecord - The API adapter's validated record.
   * @returns The record with a usable metadata-defined primary key.
   */
  function validateSavedRecord(savedRecord: QRecord): QRecord {
    const primaryKey = savedRecord.values[tableMetaData.primaryKeyField]
    if ((typeof primaryKey !== 'string' || primaryKey.length === 0) &&
      (typeof primaryKey !== 'number' || !Number.isFinite(primaryKey))) {
      throw new Error('The server did not return a valid record identifier.')
    }
    return savedRecord
  }

  /**
   * The associations widgets changed, as the record write sends them: each child record with its
   * key (which names it) and without any field its own table marks not editable, whatever the
   * widget handed over. The child table is read from the server's metadata when this table
   * declares the association; what the widget knows of it is used otherwise. A row without a key
   * is a new record of the child table and is held to the decision every create is held to: the
   * save is refused when the row would have to carry a value for a field that is not editable
   * (the fields that join it to this record apart: the server sets those).
   * @returns Named child records, or undefined when no widget changed any.
   */
  async function widgetAssociations(): Promise<Record<string, SendableRecordInput[]> | undefined> {
    const names = Object.keys(associations)
    if (names.length === 0) return undefined
    return Object.fromEntries(await Promise.all(names.map(async (name) => {
      const { records, table: known } = associations[name]
      const childName = tableMetaData.associations?.find((association) => association.name === name)?.associatedTableName
      const child = childName === undefined ? undefined : await queryClient.fetchQuery({
        queryKey: queryKeys.tableMetadata(childName), queryFn: () => loadTableMetaData(childName), staleTime: 1000 * 60 * 30,
      }).catch(() => undefined)
      const rule: WriteTable = { label: child?.label ?? known?.label ?? name, fields: { ...known?.fields, ...child?.fields }, primaryKeyField: child?.primaryKeyField ?? known?.primaryKeyField }
      const serverSets = [...associationChildFields(tableMetaData, name), ...(known?.joinFields ?? [])]
      for (const values of records) {
        // a row without a key is a new record of the child table: the same decision as any create
        const refusal = rule.primaryKeyField !== undefined && isBlankValue(values[rule.primaryKeyField]) ? createRefusal(rule, values, { serverSets }) : null
        if (refusal) throw new Error(refusal)
      }
      // the server refuses a name the child table does not have: a row carries its own fields only
      const own = (values: Record<string, unknown>) => (child ? Object.fromEntries(Object.entries(values).filter(([field]) => field in child.fields)) : values)
      return [name, records.map((values) => ({ values: sendableValues(rule, own(values), { keepPrimaryKey: true }) }))] as const
    })))
  }

  /**
   * What this form sends of its own record: form values as the record routes store them,
   * without anything the table's metadata marks not editable or restricted, wherever it came from.
   * @param values - Values about to be saved.
   * @param keepPrimaryKey - Keep the key (a create whose key is its declared link to a parent).
   * @returns The values to send.
   */
  function sent(values: Record<string, unknown>, keepPrimaryKey = false) {
    return sendableValues(tableMetaData, recordWireValues(writableValues(values, formTableRef.current.fields)), { keepPrimaryKey })
  }

  // --- Mutations ---
  const insertMutation = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      recordAnalytics({ category: 'tableEvents', action: isCopy ? 'saveCopy' : 'saveNew', label: tableMetaData.label })
      const relationshipValues: Record<string, unknown> = {}
      for (const [name, value] of Object.entries(fixedValues ?? {})) {
        const field = tableMetaData.fields[name]
        if (!field) throw new Error(`Relationship field ${name} is unavailable`)
        relationshipValues[name] = zodFieldFromMetadata(field).parse(value)
      }
      const insertValues = { ...values, ...relationshipValues }
      // the decision the form showed when it opened, asked again where the record is sent
      const refusal = createRefusal(tableMetaData, { ...propDefaultValues, ...relationshipValues }, { serverSets: serverHeldFieldNames })
      if (refusal) throw new Error(refusal)
      const key = tableMetaData.primaryKeyField
      if (isCopy && (insertValues[key] === '' || insertValues[key] == null)) {
        delete insertValues[key]
      }
      if (isCopy) validateCopyPasswords(tableMetaData, insertValues, fieldNamesToInclude)
      if (copyAssociations?.error) throw new Error(copyAssociations.error)
      const associationGroups = copyAssociations ? copyAssociations.getRecords(insertValues) : await widgetAssociations()
      // a record opened with its key (a link, or a parent whose key it shares) is created with it
      const saved = validateSavedRecord(await insertRecord(tableMetaData.name, sent(insertValues, !isCopy && !isBlankValue(insertValues[key])), associationGroups))
      copyAssociations?.validateResult?.(saved)
      return saved
    },
    meta: HANDLES_OWN_ERRORS,
    onSuccess: (savedRecord) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.tableRecords(tableMetaData.name) })
      toast.success(`${tableMetaData.label} created successfully.`)
      const warning = firstRecordWarning(savedRecord)
      if (onSuccess) {
        if (warning) toast.warning(warning, { duration: WARNING_TOAST_MILLIS })
        onSuccess(savedRecord)
      } else {
        const pk = savedRecord.values[tableMetaData.primaryKeyField] as string | number
        // the record view shows the save's warning once, after this redirect (Material: navigation state)
        if (warning) rememberSaveWarning(tableMetaData.name, pk, warning)
        router.push(`/app/${encodeURIComponent(tableMetaData.name)}/${encodeURIComponent(String(pk))}`)
      }
    },
    onError: (err: Error) => {
      const message = placeServerErrors(err)
      if (message === null) return
      // a "warning..." refusal is reported as a warning on the form, not as a failure
      if (isWarningMessage(message)) toast.warning(message, { duration: WARNING_TOAST_MILLIS })
      else toast.error(`Failed to create ${tableMetaData.label}: ${message}`)
    },
  })

  const updateMutation = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      recordAnalytics({ category: 'tableEvents', action: 'saveEdit', label: tableMetaData.label })
      const pk = record!.values[tableMetaData.primaryKeyField] as string | number
      // Versioned edits send only dirty fields so unrelated changes remain intact.
      // Unversioned backends keep Material's round-trip rules for ordinary values.
      const submitted = Object.fromEntries(Object.entries(values).filter(([name]) =>
        Boolean(dirtyFieldsRef.current[name]) || (expectedVersion.current === undefined && !onlyWhenChanged(tableMetaData.fields[name]))))
      return validateSavedRecord(await updateRecord(tableMetaData.name, pk, sent(submitted), await widgetAssociations(), expectedVersion.current))
    },
    meta: HANDLES_OWN_ERRORS,
    onSuccess: (savedRecord) => {
      const pk = savedRecord.values[tableMetaData.primaryKeyField] as string | number
      finishUpdate(pk, firstRecordWarning(savedRecord), () => onSuccess?.(savedRecord))
    },
    onError: (err: Error) => {
      if (getErrorStatusCode(err) === 409) return
      const message = placeServerErrors(err)
      if (message === null) return
      // Material: a save error starting with "warning" is a success with that warning, back on the view
      if (isWarningMessage(message) && record && !onSuccess) {
        finishUpdate(record.values[tableMetaData.primaryKeyField] as string | number, message)
        return
      }
      if (isWarningMessage(message)) toast.warning(message, { duration: WARNING_TOAST_MILLIS })
      else toast.error(`Failed to save ${tableMetaData.label}: ${message}`)
    },
  })

  /**
   * Reports a finished update and returns to the record view, carrying the save's warning.
   *
   * @param pk - The record's primary key.
   * @param warning - The save's warning, if any.
   * @param callback - The caller's success handler, when it handles the navigation.
   */
  function finishUpdate(pk: string | number, warning: string | undefined, callback?: () => void) {
    queryClient.invalidateQueries({ queryKey: queryKeys.tableRecord(tableMetaData.name, pk) })
    queryClient.invalidateQueries({ queryKey: queryKeys.tableRecords(tableMetaData.name) })
    toast.success(`${tableMetaData.label} saved successfully.`)
    if (onSuccess && callback) {
      if (warning) toast.warning(warning, { duration: WARNING_TOAST_MILLIS })
      callback()
    } else {
      if (warning) rememberSaveWarning(tableMetaData.name, pk, warning)
      router.push(`/app/${encodeURIComponent(tableMetaData.name)}/${encodeURIComponent(String(pk))}`)
    }
  }

  const activeMutation = isEdit ? updateMutation : insertMutation
  const failure = isEdit && getErrorStatusCode(activeMutation.error) === 409 ? null : activeMutation.error as Error | null
  const failureMessage = serverUnmatched !== null
    ? (serverUnmatched.length > 0 ? serverUnmatched.join('; ') : null)
    : failure ? getErrorMessage(failure, 'An error occurred while saving.') : null
  // a "warning..." refusal that did not return to the view is shown as a warning, not an error
  const mutationWarning = failureMessage && isWarningMessage(failureMessage) ? failureMessage : null
  const mutationError = mutationWarning ? null : failureMessage
  const isSaving = isSubmitting || activeMutation.isPending
  useEffect(() => {
    if (!focusRequest || isSaving) return
    setFocusRequest(null)
    focusInvalid(focusRequest)
  }, [focusRequest, isSaving, focusInvalid])
  const formDisabledMessage = prepared.disabledMessage
  const summaryItems = (() => {
    const root = formElementRef.current
    const names = Object.keys(errors)
    return (root ? inPageOrder(root, names) : names).map((name) => ({ name, label: formTable.fields[name]?.label ?? name }))
  })()

  /**
   * React Hook Form submit handler — runs the widgets' checks, then delegates to the
   * appropriate mutation (insert or update), or hands the values to `onSubmitValues`.
   *
   * @param values - The validated form field values.
   */
  const onSubmit = useCallback(
    (values: Record<string, unknown>) => {
      const problems = [...validatorsRef.current.values()].flatMap((validate) => validate())
      setWidgetErrors(problems)
      setServerUnmatched(null)
      if (problems.length > 0) return
      if (onSubmitValues) {
        onSubmitValues(values)
        return
      }
      activeMutation.mutate(values)
    },
    [activeMutation, onSubmitValues]
  )

  /**
   * Validates on save: a field with a problem gets its message, and the first one is scrolled into view and focused.
   * @param event - The form submission event.
   * @returns The validation promise.
   */
  function onFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    // A form in a dialog over another form (a child record) must not submit its parent too.
    event.stopPropagation()
    if (defaultsError || changeRefusal || copyAssociations?.error || formDisabledMessage) {
      event.preventDefault()
      return
    }
    // Full copy drafts keep their own inputs outside this form's resolver: the browser reports those.
    const unreadableDraft = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('fieldset[data-qqq-id^="copy-node-"] input[type="number"]'))
      .find((input) => !input.matches(':disabled') && input.validity.badInput)
    if (unreadableDraft) {
      event.preventDefault()
      unreadableDraft.reportValidity()
      return
    }
    return handleSubmit(onSubmit, (invalid) => setFocusRequest(Object.keys(invalid)))(event)
  }

  /**
   * Handles the Cancel button click.
   *
   * Runs the navigation target through {@link guardedNavigate} so unsaved
   * changes trigger a confirmation dialog.  Navigation target priority:
   * 1. `onCancel` prop callback.
   * 2. Record detail page (edit mode).
   * 3. Table list page (create/copy mode).
   */
  const handleCancel = () => {
    const doCancel = () => {
      if (onCancel) {
        onCancel()
      } else if (isEdit && record) {
        const pk = record.values[tableMetaData.primaryKeyField]
        router.push(`/app/${encodeURIComponent(tableMetaData.name)}/${encodeURIComponent(String(pk))}`)
      } else {
        router.push(`/app/${encodeURIComponent(tableMetaData.name)}`)
      }
    }

    guardedNavigate(doCancel)
  }

  // Keep the earlier Next UI heading compact while retaining the record label for screen readers.
  const recordLabel = record ? (record.recordLabel || String(record.values[tableMetaData.primaryKeyField] ?? '')) : ''
  const heading = overrideHeading ?? (
    isEdit
      ? `Edit ${tableMetaData.label}`
      : isCopy
        ? `Copy ${tableMetaData.label}`
        : `Create ${tableMetaData.label}`
  )

  // Material CSS hooks (QRun-IO/qqq#731): record-{mode}-{part}-{table}
  const formMode = isCopy ? 'copy' : isEdit ? 'edit' : 'create'
  const tableNameForId = sanitizeQqqId(tableMetaData.name)

  // Possible value context — default to table context
  const pvContext: PossibleValueContext = possibleValueContext ?? {
    type: 'table',
    tableName: tableMetaData.name,
  }

  // ---------------------------------------------------------------------------------------
  // Widget sections (Material getWidgetSection): shown on create and edit screens.
  // ---------------------------------------------------------------------------------------
  const setAssociation = useCallback((name: string, records: Array<Record<string, unknown>>, table?: WriteTable) => {
    setAssociations((current) => ({ ...current, [name]: { records, table } }))
  }, [])
  const setFormValues = useCallback((values: Record<string, unknown>) => {
    markFormSet(Object.keys(values), 'widget')
    // Widgets clear fields with null; keep the same form representation as field adjusters.
    for (const [name, value] of Object.entries(values)) {
      setValue(name, value === null ? clearedValue(formTableRef.current, name) : value, { shouldDirty: true })
    }
  }, [setValue, markFormSet])
  const registerValidator = useCallback((key: string, validate: (() => string[]) | null) => {
    if (validate) validatorsRef.current.set(key, validate)
    else validatorsRef.current.delete(key)
  }, [])
  const registerWidgetFields = useCallback((owner: string, fields: QFieldMetaData[]) => {
    setWidgetFields((current) => {
      if (JSON.stringify(current[owner] ?? []) === JSON.stringify(fields)) return current
      const next = { ...current }
      if (fields.length > 0) next[owner] = fields
      else delete next[owner]
      return next
    })
  }, [])
  const widgetParams = useMemo(() => {
    const params: Record<string, string | number | boolean> = {}
    const pk = record?.values[tableMetaData.primaryKeyField]
    if (isEdit && pk !== null && pk !== undefined && pk !== '') params[tableMetaData.primaryKeyField] = String(pk)
    for (const [name, value] of Object.entries(propDefaultValues ?? {})) {
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') params[name] = value
    }
    return params
  }, [record, isEdit, tableMetaData.primaryKeyField, propDefaultValues])
  const formLocked = disabled || isSaving || Boolean(defaultsError) || Boolean(formDisabledMessage)
  const widgetFormHost = useMemo<WidgetFormHost>(() => ({
    form, disabled: formLocked, editableByDefault: true, registerFields: registerWidgetFields,
  }), [form, formLocked, registerWidgetFields])
  const renderWidgetSection = useCallback((section: QTableSection) => {
    if (isCopy || !section.widgetName) return undefined
    const widget = widgets?.[section.widgetName]
    if (!widget || widget.hasPermission === false || !isEditableFormWidget(widget)) return undefined
    const reload = widgetReloads[widget.name]
    return (
      <FormWidgetSection
        widgetMetaData={widget}
        params={reload ? { ...widgetParams, ...reload.params } : widgetParams}
        reloadCount={reload?.count ?? 0}
        control={control}
        screen={isEdit ? 'recordEdit' : 'recordCreate'}
        record={record}
        tableMetaData={formTable}
        setValues={setFormValues}
        setAssociation={setAssociation}
        registerValidator={registerValidator}
        host={widgetFormHost}
        disabled={formLocked}
      />
    )
  }, [isCopy, widgets, widgetReloads, widgetParams, control, isEdit, record, formTable, setFormValues, setAssociation, registerValidator, widgetFormHost, formLocked])

  const disabledNames = useMemo(
    () => [...(disabledFieldNames ?? []), ...adjustingFields],
    [disabledFieldNames, adjustingFields]
  )

  const saveDisabled = formLocked || Boolean(changeRefusal) || Boolean(copyAssociations?.error) || (!hasChanges && isEdit)
  const saveButton = (
    <button
      type="submit"
      disabled={saveDisabled}
      data-qqq-id="button-save"
      data-button-variant={MATERIAL_BUTTON_VARIANTS.save}
      className={cn(
        'inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium',
        'text-primary-foreground bg-primary hover:bg-primary/90',
        'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'transition-colors duration-150'
      )}
    >
      {isSaving ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <Save className="h-4 w-4" aria-hidden="true" />
      )}
      {isSaving ? 'Saving...' : saveButtonLabel}
    </button>
  )

  const formContent = (
    <form
      ref={formElementRef}
      onFocusCapture={(event) => {
        const element = event.target as HTMLElement
        const input = element.closest('[name]') ?? element
        const name = input.getAttribute('name') ?? input.closest('[data-presence-field]')?.getAttribute('data-presence-field')
        setFocusedField(name && tableMetaData.fields[name] ? name : undefined)
      }}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedField(undefined) }}
      onSubmit={onFormSubmit}
      onKeyDown={(event) => {
        // Enter in a single-line input does not save the record (Material): only the Save button does
        if (isImplicitSubmitKey(event.nativeEvent)) event.preventDefault()
      }}
      noValidate
      className={cn('flex min-w-0 flex-col gap-6', className)}
      data-qqq-id={`entity-form-${tableMetaData.name}`}
    >
      {isEdit && record && (
        <LazyCollaborationEdit
          table={tableMetaData}
          pk={String(record.values[tableMetaData.primaryKeyField])}
          fieldName={focusedField}
          error={updateMutation.error}
          getValues={getValues}
          onViewers={setViewers}
          pending={isSaving}
          onOverwrite={(version) => {
            expectedVersion.current = version
            void handleSubmit(onSubmit)()
          }}
          onReload={(current) => {
            expectedVersion.current = recordVersion(tableMetaData, current)
            reset(defaultValuesFromRecord(tableMetaData, current.values))
            setStartValues(storedHeldValues(tableMetaData, current.values))
            setFormSet(NOTHING_SET)
            updateMutation.reset()
          }}
        />
      )}
      {/* Compact page heading; sections stay together in the form below. */}
      {!isModal && (
        <div className="contents" data-qqq-id={`record-${formMode}-header-${tableNameForId}`}>
          <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4" data-qqq-id={`form-header-${formMode}`}>
            <h2 className="text-xl font-semibold text-foreground" aria-label={recordLabel && (isEdit || isCopy) ? `${heading}: ${recordLabel}` : undefined}
              data-qqq-id={`record-${formMode}-title-${tableNameForId}`}>
              {heading}
            </h2>
            <HelpIcon label={tableMetaData.label} helpContents={tableMetaData.helpContents?.help} roles={isEdit ? EDIT_SCREEN_HELP_ROLES : INSERT_SCREEN_HELP_ROLES} helpKey={`table:${tableMetaData.name};slot:help`} data-qqq-id={`table-help-${tableMetaData.name}`} />
          </div>
        </div>
      )}

      {/* A form an adjuster disabled: the alert cannot be dismissed (Material) */}
      {formDisabledMessage && (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          data-qqq-id={`entity-form-disabled-${tableMetaData.name}`}
        >
          {formDisabledMessage}
        </div>
      )}

      {/* Mutation error alert */}
      {(defaultsError || changeRefusal || copyAssociations?.error || mutationError) && (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          data-qqq-id={!prepared.error && (createRefused || changeRefusal) ? `entity-form-refused-${tableMetaData.name}` : undefined}
        >
          <strong>Error: </strong>
          {defaultsError || changeRefusal || copyAssociations?.error || mutationError || 'An error occurred while saving.'}
        </div>
      )}
      {mutationWarning && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-md border border-yellow-300 bg-yellow-50 px-4 py-3 text-sm text-yellow-800 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-300"
          data-qqq-id="entity-form-warning"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{mutationWarning}</span>
        </div>
      )}

      {widgetErrors.length > 0 && (
        <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive" data-qqq-id={`entity-form-widget-errors-${tableMetaData.name}`}>
          {widgetErrors.length === 1 ? widgetErrors[0] : (
            <ul className="list-disc pl-5">{widgetErrors.map((problem, index) => <li key={index}>{problem}</li>)}</ul>
          )}
        </div>
      )}

      {heldUnsaved.length > 0 && !defaultsError && (
        <p role="status" className="rounded-md border border-border bg-muted px-4 py-3 text-sm text-foreground" data-qqq-id={`entity-form-not-saved-${tableMetaData.name}`}>
          {`${fieldsAre(tableMetaData, heldUnsaved)} not editable: the value this form holds for ${heldUnsaved.length === 1 ? 'it' : 'them'} is not saved with the record.`}
        </p>
      )}

      {isCopy && Object.values(tableMetaData.fields).some(field => field.type === 'PASSWORD' && field.isEditable && !field.isHidden && !field.adornments?.some(item => item.type === 'REVEAL')) &&
        <p className="text-sm text-muted-foreground">Unreadable passwords are not copied. Enter new values before saving.</p>}

      {summaryOpen && (
        <FormErrorSummary
          items={summaryItems}
          onSelect={(name) => {
            const root = formElementRef.current
            const element = root && fieldElement(root, name)
            if (element) revealField(element)
          }}
        />
      )}

      {/* Fields */}
      <FormPresenceContext.Provider value={fieldEditors}>
      <DynamicForm
        formMethods={form}
        register={register}
        control={control}
        errors={errors}
        tableMetaData={formTable}
        fieldNamesToInclude={fieldNamesToInclude}
        possibleValueContext={pvContext}
        disabled={formLocked}
        disabledFieldNames={disabledNames}
        dirtyFields={dirtyFields as Record<string, boolean>}
        record={record}
        showReadOnlyFields={isEdit}
        readOnlyValues={isEdit ? undefined : readOnlyValues}
        helpRoles={isEdit ? EDIT_SCREEN_HELP_ROLES : INSERT_SCREEN_HELP_ROLES}
        helpKeyPrefix={`table:${tableMetaData.name};`}
        enforceMaxLength={false}
        widgets={widgets}
        renderWidgetSection={renderWidgetSection}
        onFieldBlur={onFieldBlur}
        displayValueOverrides={displayOverrides}
      />
      </FormPresenceContext.Provider>

      {children && <fieldset disabled={disabled || isSaving} className="min-w-0">{children}</fieldset>}

      {/* Actions — sticky on mobile, static on desktop */}
      <div
        className={cn(
          isModal ? 'modalBottomButtonBar' : 'stickyBottomButtonBar',
          'sticky bottom-0 z-10 bg-background border-t border-border py-3 mt-4 -mx-6 px-6',
          'flex items-center justify-end gap-3',
          'md:static md:border-t md:mt-6 md:mx-0 md:px-0'
        )}
        data-qqq-id={`record-${formMode}-button-bar-${tableNameForId}`}
      >
        <button
          ref={cancelButtonRef}
          type="button"
          onClick={handleCancel}
          disabled={isSaving}
          data-qqq-id="button-cancel"
          data-button-variant={MATERIAL_BUTTON_VARIANTS.cancel}
          className={cn(
            'inline-flex items-center gap-2 rounded-md border border-input px-4 py-2 text-sm font-medium',
            'text-foreground bg-background hover:bg-accent',
            'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-50',
            'transition-colors duration-150'
          )}
        >
          <X className="h-4 w-4" aria-hidden="true" />
          Cancel
        </button>
        {formDisabledMessage
          ? <HoverTooltip content={formDisabledMessage} qqqId="button-save-tooltip">{saveButton}</HoverTooltip>
          : saveButton}
      </div>
    </form>
  )

  return (
    <>
      {isModal ? (
        <div data-qqq-id={`entity-form-modal-${tableMetaData.name}`}>
          <div className="entityForm p-6" data-qqq-id={`record-${formMode}-${tableNameForId}`}>{formContent}</div>
        </div>
      ) : (
        <div className="entityForm mx-auto w-full max-w-4xl" data-qqq-id={`record-${formMode}-${tableNameForId}`}>
          {formContent}
        </div>
      )}

      {/* Unsaved changes confirmation dialog */}
      <UnsavedChangesDialog
        open={showUnsavedDialog}
        onStay={handleCancelLeave}
        onLeave={handleConfirmLeave}
        returnFocusRef={cancelButtonRef}
      />
    </>
  )
}

/**
 * Whether an edit form submits a field only after the user changed it.
 *
 * @param field - Field metadata (undefined for values without metadata).
 * @returns `true` for passwords without REVEAL, LONG, DATE_TIME and file fields.
 */
function onlyWhenChanged(field: QTableMetaData['fields'][string] | undefined): boolean {
  if (!field) return true
  if (field.type === 'LONG' || field.type === 'DATE_TIME' || field.type === 'BLOB') return true
  if (field.adornments?.some((adornment) => adornment.type === 'FILE_UPLOAD')) return true
  return field.type === 'PASSWORD' && !field.adornments?.some((adornment) => adornment.type === 'REVEAL')
}
