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

/** @file Basic-mode quick filters for a metadata-driven record query. */

'use client'

import { allowedOperators } from '@/lib/utils/secured-data'
import { useState } from 'react'

import type { QFilterCriteria, QQueryFilter } from '@/types'
import { useFilterSettings } from '@/lib/context/filter-settings-context'
import { filterDependencyValues } from '@/lib/utils/contingent-fields'
import { changeCriterionOperator, getOperatorOptions, newCriterionForField, selectedOperatorOption, validateCriterion } from '@/lib/utils/filter-utils'
import { chipHidesOperator, criterionOperatorLabel, criterionValuesString } from '@/lib/utils/filter-display-utils'
import { defaultQuickFilterOperator, quickFilterCriterion, removeQuickFilterCriterion, setQuickFilterCriteria } from '@/lib/utils/quick-filter-utils'

import { DateModeInputs, IncludeTimeToggle, UseDatePickerButton, describeDateCriteria, isDateField, useDateRow } from './DateCriterionControls'
import { FilterValueInput, useSelectedLabels, type FilterField } from './FilterBuilder'
import { HintTooltip } from './HintTooltip'

interface QuickFilterBarProps {
  fields: FilterField[]
  allFields: FilterField[]
  defaultFieldNames: string[]
  customFieldNames: string[]
  filter: QQueryFilter
  onChange: (filter: QQueryFilter) => void
  onCustomFieldsChange: (fields: string[]) => void
  onOpenAdvanced: () => void
}

/**
 * Basic-mode filters share the advanced builder's operator catalog and typed value controls.
 *
 * @param props - Metadata, filter state, and update callbacks.
 * @returns The quick-filter chips and active editor.
 */
export function QuickFilterBar(props: QuickFilterBarProps) {
  const { fields, allFields, defaultFieldNames, customFieldNames, filter, onChange, onCustomFieldsChange, onOpenAdvanced } = props
  const { weekday } = useFilterSettings()
  const [openField, setOpenField] = useState<string | null>(null)
  const current = fields.find((field) => field.name === openField)
  const available = allFields.filter((field) => allowedOperators(field)?.length !== 0 && !fields.some((visible) => visible.name === field.name))

  return (
    <div className="space-y-2" data-qqq-id="quick-filter-bar">
      <div className="flex flex-wrap items-center gap-2">
        {fields.filter((field) => allowedOperators(field)?.length !== 0).map((field) => (
          <QuickFilterChip key={field.name} field={field} filter={filter} weekday={weekday}
            isDefault={defaultFieldNames.includes(field.name)} isOpen={openField === field.name}
            onToggle={() => setOpenField(openField === field.name ? null : field.name)}
            onDismiss={() => {
              onChange(removeQuickFilterCriterion(filter, field.name))
              if (!defaultFieldNames.includes(field.name)) onCustomFieldsChange(customFieldNames.filter((name) => name !== field.name))
              if (openField === field.name) setOpenField(null)
            }} />
        ))}
        {available.length > 0 && (
          <select aria-label="Add quick filter" value=""
            onChange={(event) => {
              const fieldName = event.target.value
              if (!fieldName) return
              onCustomFieldsChange([...customFieldNames, fieldName])
              setOpenField(fieldName)
            }}
            className="min-h-11 rounded border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            data-qqq-id="quick-filter-add">
            <option value="">Add quick filter</option>
            {available.map((field) => <option key={field.name} value={field.name}>{field.label}</option>)}
          </select>
        )}
      </div>
      {current && (
        <QuickFilterEditor key={current.name} field={current} filter={filter}
          onApply={(criteria) => { onChange(setQuickFilterCriteria(filter, current.name, criteria)); setOpenField(null) }}
          onClear={() => { onChange(removeQuickFilterCriterion(filter, current.name)); setOpenField(null) }}
          onRemove={!defaultFieldNames.includes(current.name) ? () => {
            onChange(removeQuickFilterCriterion(filter, current.name))
            onCustomFieldsChange(customFieldNames.filter((name) => name !== current.name))
            setOpenField(null)
          } : undefined}
          onOpenAdvanced={onOpenAdvanced}
          onClose={() => setOpenField(null)} />
      )}
    </div>
  )
}

interface QuickFilterChipProps {
  field: FilterField
  filter: QQueryFilter
  weekday: ReturnType<typeof useFilterSettings>['weekday']
  isDefault: boolean
  isOpen: boolean
  onToggle: () => void
  onDismiss: () => void
}

/**
 * One quick-filter chip. A possible-value condition reads its values by label ("Owner: Casey"),
 * resolved from the possible-value source, not by id ("Owner: 2") (QRun-IO/qqq#684).
 *
 * @param props - The field, the current filter and the chip callbacks.
 * @returns The chip with its dismiss button.
 */
function QuickFilterChip(props: QuickFilterChipProps) {
  const { field, filter, weekday } = props
  const state = quickFilterCriterion(filter, field.name, field, { weekday })
  const ids = field.possibleValueSourceName && state.kind === 'criterion'
    ? (Array.isArray(state.criterion.values) ? state.criterion.values : []).filter((value): value is string | number => typeof value === 'string' || typeof value === 'number').map(String)
    : []
  // only a chip with possible-value ids looks anything up
  return ids.length > 0 ? <LabelledQuickFilterChip {...props} ids={ids} /> : <QuickFilterChipView {...props} />
}

/**
 * A quick-filter chip whose possible values are read by label.
 *
 * @param props - The chip props and the selected ids.
 * @param props.ids - The selected possible-value ids.
 * @returns The chip.
 */
function LabelledQuickFilterChip({ ids, ...props }: QuickFilterChipProps & { ids: string[] }) {
  const { field, filter } = props
  const formValues = field.dependencyField ? filterDependencyValues(field.dependencyField, filter) : undefined
  const labels = useSelectedLabels(field.tableName, field.tableFieldName, ids, formValues)
  return <QuickFilterChipView {...props} labels={labels} />
}

/**
 * The chip itself.
 *
 * @param props - The chip props and the possible-value labels, when known.
 * @param props.labels - Possible-value labels by id.
 * @returns The chip with its dismiss button.
 */
function QuickFilterChipView({ field, filter, weekday, isDefault, isOpen, onToggle, onDismiss, labels }: QuickFilterChipProps & { labels?: Record<string, string> }) {
  const state = quickFilterCriterion(filter, field.name, field, { weekday })
  // a date condition reads in plain language ("Oct 1 – Oct 12, 2026", "Last 7 days"); exact times keep their date-time text
  const dates = state.kind === 'criterion' && isDateField(field)
    ? describeDateCriteria([state.criterion, ...(state.companion ? [state.companion] : [])], field.type) : null
  const values = state.kind === 'criterion' ? criterionValuesString(field, state.criterion, labels, 1, '+N') : ''
  const operator = state.kind === 'criterion' && !chipHidesOperator(state.criterion)
    ? criterionOperatorLabel(field, state.criterion, { weekday }) : ''
  const summary = dates ? dates.text : [operator, values].filter(Boolean).join(' ')
  const canDismiss = state.kind === 'criterion' || !isDefault
  return (
    <HintTooltip content={state.kind === 'tooComplex' ? 'This condition needs Advanced mode.' : dates?.tooltip ?? ''}
      data-qqq-id={`quick-filter-hint-${field.name}`}>
      <span className="group inline-flex min-h-11 items-center rounded-full border border-input text-sm text-foreground hover:bg-accent focus-within:ring-2 focus-within:ring-ring">
        <button type="button" aria-expanded={isOpen}
          onClick={onToggle}
          className="min-h-11 rounded-full px-3 py-1.5 focus:outline-none"
          data-qqq-id={`quick-filter-${field.name}`}>
          {field.label}{summary ? `: ${summary}` : ''}
        </button>
        {canDismiss && (
          <button type="button" aria-label={isDefault ? `Clear ${field.label} quick filter` : `Remove ${field.label} quick filter`}
            onClick={onDismiss}
            className="mr-1.5 flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus:opacity-100 focus:outline-none group-hover:opacity-100"
            data-qqq-id={`quick-filter-dismiss-${field.name}`}>
            <span aria-hidden="true">×</span>
          </button>
        )}
      </span>
    </HintTooltip>
  )
}

interface QuickFilterEditorProps {
  field: FilterField
  filter: QQueryFilter
  onApply: (criteria: QFilterCriteria[]) => void
  onClear: () => void
  onRemove?: () => void
  onOpenAdvanced: () => void
  onClose: () => void
}

/**
 * Edits one quick filter before applying its complete criterion.
 *
 * @param props - Field metadata, current filter, and editor actions.
 * @returns The editor controls.
 */
function QuickFilterEditor(props: QuickFilterEditorProps) {
  const { field, filter, onApply, onClear, onRemove, onOpenAdvanced, onClose } = props
  const { weekday } = useFilterSettings()
  const existing = quickFilterCriterion(filter, field.name, field, { weekday })
  // the draft is one criterion, or a `>=` and a `<` bound when it is a date range
  const [drafts, setDrafts] = useState<QFilterCriteria[]>(() => {
    if (existing.kind === 'criterion') return [existing.criterion, ...(existing.companion ? [existing.companion] : [])]
    // a new date quick filter starts as "between", the most common date question
    if (isDateField(field)) return [{ fieldName: field.name, operator: 'BETWEEN', values: [] }]
    const first = newCriterionForField(field.name, field)
    const preferred = defaultQuickFilterOperator(field, { weekday })
    return [preferred ? changeCriterionOperator(first, undefined, preferred) : first]
  })
  const draft = drafts[0]
  const setDraft = (criterion: QFilterCriteria) => (dateRow.isDate ? dateRow.commitExact([criterion]) : setDrafts([criterion]))
  const dateRow = useDateRow({ field, criteria: drafts, onChange: setDrafts })
  const [booleanChosen, setBooleanChosen] = useState(field.type !== 'BOOLEAN' || existing.kind === 'criterion')
  const options = getOperatorOptions(field, { weekday })
  const selected = selectedOperatorOption(options, draft)
  const valid = dateRow.dateMode
    ? { valid: dateRow.complete }
    : validateCriterion(draft)

  if (existing.kind === 'tooComplex') return (
    <div className="rounded-lg border border-border bg-card p-3 text-sm" data-qqq-id={`quick-filter-editor-${field.name}`}>
      This condition needs Advanced mode.
      <button type="button" onClick={onOpenAdvanced} className="ml-2 underline">Open Advanced</button>
    </div>
  )

  return (
    <div role="group" aria-label={`${field.label} quick filter`} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3"
      data-qqq-id={`quick-filter-editor-${field.name}`}>
      <span className="text-sm font-medium">{field.label}</span>
      {field.accessTier === 'REVEALABLE' && <p className="w-full text-sm text-muted-foreground">Exact match only. Searches are audited.</p>}
      {dateRow.dateMode ? (
        <DateModeInputs field={field} row={dateRow} pairAllowed settings={{ weekday }} criterion={draft} dataId={`quick-filter-${field.name}`} touch operatorLabel={`Operator for ${field.label}`} />
      ) : (
        <>
          <select aria-label={`Operator for ${field.label}`} value={booleanChosen ? selected.id : ''}
            onChange={(event) => {
              const next = options.find((option) => option.id === event.target.value)
              if (next) {
                setDraft(changeCriterionOperator(draft, booleanChosen ? selected : undefined, next))
                setBooleanChosen(true)
              }
            }}
            className="min-h-11 rounded border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            data-qqq-id={`quick-filter-operator-${field.name}`}>
            {field.type === 'BOOLEAN' && <option value="" disabled>Select condition</option>}
            {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
          {selected.valueMode !== 'none' && !selected.implicitValues && (
            <FilterValueInput field={field} valueMode={selected.valueMode} values={draft.values}
              onChange={(values) => setDraft({ ...draft, values })} depth={3} index={0} />
          )}
        </>
      )}
      {dateRow.canIncludeTime && (
        <IncludeTimeToggle fieldLabel={field.label} checked={dateRow.includeTime} onChange={dateRow.setIncludeTime} dataId={`quick-filter-include-time-${field.name}`} touch />
      )}
      {dateRow.canUseDatePicker && <UseDatePickerButton onClick={dateRow.useDatePicker} dataId={`quick-filter-use-date-picker-${field.name}`} />}
      <button type="button" disabled={!valid.valid || !booleanChosen} onClick={() => onApply(drafts)}
        className="min-h-11 rounded bg-primary px-3 text-sm text-primary-foreground disabled:opacity-50"
        data-qqq-id={`quick-filter-apply-${field.name}`}>Apply quick filter</button>
      {existing.kind === 'criterion' && <button type="button" onClick={onClear} className="min-h-11 px-2 text-sm underline">Clear filter</button>}
      {onRemove && <button type="button" onClick={onRemove} className="min-h-11 px-2 text-sm underline">Remove quick filter</button>}
      <button type="button" onClick={onClose} className="min-h-11 px-2 text-sm underline">Cancel</button>
    </div>
  )
}
