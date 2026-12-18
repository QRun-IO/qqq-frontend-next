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
 * @file FilterBuilder — advanced filter UI with recursive AND/OR group support. Offers base-table,
 * exposed-join and virtual fields, Material's per-type operator lists (including weekday
 * criteria), typed value inputs that follow field case behaviors, relative date expressions
 * with presets and live values, bulk-pasted values and async possible-value comboboxes. Each
 * condition shows whether it is complete, and what it still needs.
 */

'use client'

import { allowedOperators, isRestricted } from '@/lib/utils/secured-data'
import React, { useState, useCallback, useRef, useMemo, useId } from 'react'
import { Plus, Trash2, PlusCircle, Check, ChevronDown, Loader2, X, CalendarClock, CircleCheck, CircleDashed, Variable } from 'lucide-react'
import * as PopoverPrimitive from '@radix-ui/react-popover'
import { useQuery } from '@tanstack/react-query'

import type {
  QTableMetaData,
  QQueryFilter,
  QFilterCriteria,
  QFieldMetaData,
  QPossibleValue,
  ExpressionTimeUnit,
  FilterVariableExpression,
} from '@/types'
import {
  emptyFilter,
  getOperatorOptions,
  selectedOperatorOption,
  newCriterionForField,
  changeCriterionOperator,
  validateCriterion,
  caseBehaviorTransform,
  isFilterExpression,
  isFilterVariableExpression,
  describeExpression,
  describeVariable,
  utcToLocalDateTimeInput,
  weekdayOptions,
  type CriteriaValue,
  type FilterExpression,
  type OperatorOption,
} from '@/lib/utils/filter-utils'
import { criteriaToDateCondition, defaultDateContext } from '@/lib/utils/date-range-utils'
import { filterDependencyValues, getDependencies } from '@/lib/utils/contingent-fields'
import { fetchTablePossibleValues } from '@/lib/api/possible-values'
import { useAsyncCombobox } from '@/lib/hooks/use-async-combobox'
import { useFilterSettings } from '@/lib/context/filter-settings-context'
import { queryKeys } from '@/lib/query-client'
import { canReadRecords } from '@/lib/auth/permissions'

import { DateModeInputs, IncludeTimeToggle, UseDatePickerButton, isDateField, useDateRow } from './DateCriterionControls'
import { EvaluatedExpression } from './EvaluatedExpression'
import { FilterValuePaster, type PasterKind } from './FilterValuePaster'
import { HintTooltip } from './HintTooltip'
import { RelativeDateMenu } from './RelativeDateMenu'

// ------------------------------------------------------------------
// Types
// ------------------------------------------------------------------

/** A field offered in the filter's field selector (base table or exposed join). */
export interface FilterField {
  accessTier?: QFieldMetaData['accessTier']
  allowedFilterOperators?: string[]
  isSortable?: boolean
  /** Metadata for dependency resolution in the owning table's namespace. */
  dependencyField?: QFieldMetaData
  /** Name used in criteria: `field` or `joinTable.field`. */
  name: string
  /** Label shown in the selector; join fields read "Join: Field". */
  label: string
  /** Field type. */
  type: QFieldMetaData['type']
  /** Possible value source, when the field has one. */
  possibleValueSourceName?: string
  /** Explicit operator declarations on virtual fields. */
  supportedOperators?: QFieldMetaData['supportedOperators']
  /** Table that owns the field (for possible-value lookups). */
  tableName: string
  /** Field name within its owning table. */
  tableFieldName: string
  /** Group heading, "{Table} Fields". */
  group: string
  /** Field behaviors that shape typed values (`TO_UPPER_CASE`, `TO_LOWER_CASE`). */
  behaviors?: string[]
  /** Whether the field is a virtual (backend-computed) field. */
  isVirtual?: boolean
  /** False hides a field from new choices while retaining existing criteria metadata. */
  isSelectable?: boolean
}

/**
 * A table's filterable fields: visible stored fields plus virtual fields marked usable in
 * criteria (Material `includeVirtualFields="queryCriteria"`), sorted by label.
 *
 * @param table - The table.
 * @returns The fields, each flagged when virtual.
 */
function filterableFieldsOf(table: QTableMetaData): { field: QFieldMetaData; isVirtual: boolean }[] {
  const usable = (f: QFieldMetaData) => allowedOperators(f)?.length !== 0 && !f.isHidden && (!f.isHeavy || f.type === 'BLOB')
  const stored = Object.values(table.fields ?? {}).filter(usable).map((field) => ({ field, isVirtual: false }))
  const virtual = Object.values(table.virtualFields ?? {})
    .filter((f) => f.isQueryCriteria && usable(f) && !table.fields?.[f.name])
    .map((field) => ({ field: field as QFieldMetaData, isVirtual: true }))
  return [...stored, ...virtual].sort((a, b) => a.field.label.localeCompare(b.field.label))
}

/**
 * Lists the filterable fields for a table: visible base fields, then the fields of each
 * readable exposed join, as Material's field autocomplete offers them.
 *
 * @param tableMetaData - The base table.
 * @returns Filterable fields in display order.
 */
export function buildFilterFields(tableMetaData: QTableMetaData): FilterField[] {
  const fields: FilterField[] = filterableFieldsOf(tableMetaData).map(({ field: f, isVirtual }) => ({
    ...(getDependencies(f).length ? { dependencyField: f } : {}),
    name: f.name, label: f.label, type: f.type, accessTier: f.accessTier, allowedFilterOperators: f.allowedFilterOperators, isSortable: f.isSortable, possibleValueSourceName: f.possibleValueSourceName, ...(f.supportedOperators ? { supportedOperators: f.supportedOperators } : {}),
    tableName: tableMetaData.name, tableFieldName: f.name, group: `${tableMetaData.label} Fields`,
    ...(f.behaviors?.length ? { behaviors: f.behaviors } : {}), ...(isVirtual ? { isVirtual } : {}),
  }))
  for (const join of tableMetaData.exposedJoins ?? []) {
    const joinTable = join.joinTable
    if (!joinTable?.fields || !canReadRecords(joinTable)) continue
    const joinLabel = join.label || joinTable.label
    for (const { field: f, isVirtual } of filterableFieldsOf(joinTable)) {
      fields.push({
        ...(getDependencies(f).length ? { dependencyField: f } : {}),
        name: `${joinTable.name}.${f.name}`, label: `${joinLabel}: ${f.label}`, type: f.type, accessTier: f.accessTier, allowedFilterOperators: f.allowedFilterOperators, isSortable: f.isSortable,
        possibleValueSourceName: f.possibleValueSourceName, ...(f.supportedOperators ? { supportedOperators: f.supportedOperators } : {}), tableName: joinTable.name, tableFieldName: f.name,
        group: `${joinTable.label} Fields`, ...(f.behaviors?.length ? { behaviors: f.behaviors } : {}), ...(isVirtual ? { isVirtual } : {}),
      })
    }
  }
  return fields
}

/**
 * Props for the FilterBuilder component.
 */
interface FilterBuilderProps {
  /** Full table metadata providing the field list for filter field selectors. */
  tableMetaData: QTableMetaData
  /** The current filter state (criteria, sub-filters, boolean operator). */
  filter: QQueryFilter
  /** Callback invoked whenever the filter state changes. */
  onChange: (filter: QQueryFilter) => void
  /** Optional callback for the Apply button; when omitted the Apply button is hidden. */
  onClose?: () => void
  /** Opens the page's clear confirmation, when provided. */
  onClear?: () => void
  /**
   * When true a criterion's value can be a filter variable (`${VARIABLE}`) instead of a
   * literal, as in Material's report setup (`AssignFilterVariable`). Defaults to false.
   */
  allowVariables?: boolean
  /** Joined table names omitted from field choices, without discarding saved criteria. */
  omittedJoinTables?: string[]
}

// ------------------------------------------------------------------
// Main component
// ------------------------------------------------------------------

/**
 * Advanced filter builder panel for the QQQ Record Query page.
 *
 * @param props - Component properties.
 * @returns The rendered filter builder panel.
 */
export function FilterBuilder({ tableMetaData, filter, onChange, onClose, onClear, allowVariables = false, omittedJoinTables }: FilterBuilderProps) {
  const fields = useMemo(() => buildFilterFields(tableMetaData).map((field) => ({
    ...field, isSelectable: field.tableName === tableMetaData.name || !omittedJoinTables?.includes(field.tableName),
  })), [tableMetaData, omittedJoinTables])

  return (
    <div className="flex flex-col gap-3 p-4" data-qqq-id="filter-builder">
      <FilterGroup currentFilter={filter} filter={filter} fields={fields} onChange={onChange} depth={0} allowVariables={allowVariables} />

      <div className="flex items-center justify-between border-t border-border pt-3">
        <button
          type="button"
          onClick={() => onClear ? onClear() : onChange({ ...emptyFilter(filter.limit), orderBys: filter.orderBys })}
          className="text-sm text-muted-foreground underline hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          data-qqq-id="button-clear-filter"
        >
          Clear all
        </button>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring"
            data-qqq-id="button-apply-filter"
          >
            Apply
          </button>
        )}
      </div>
    </div>
  )
}

/** One row of a group: its first criterion's position and how many criteria it covers (1, or 2 for a date range). */
interface RowSpan {
  start: number
  count: 1 | 2
}

/**
 * Groups a list of criteria into rows. A `>=` criterion followed by a `<` criterion on the same
 * date field is one row (a whole-day range or a relative range) when the group is ANDed and
 * the pair reads back as dates; every other criterion is its own row.
 *
 * @param criteria - The group's criteria.
 * @param fields - The filterable fields.
 * @param pairAllowed - Whether the group is ANDed (two bounds mean "and").
 * @param context - Zone and week start.
 * @returns The rows, in order.
 */
export function buildRows(criteria: QFilterCriteria[], fields: Pick<FilterField, 'name' | 'type'>[], pairAllowed: boolean, context: ReturnType<typeof defaultDateContext>): RowSpan[] {
  const rows: RowSpan[] = []
  for (let i = 0; i < criteria.length; i++) {
    const first = criteria[i]
    const second = criteria[i + 1]
    const type = fields.find((f) => f.name === first.fieldName)?.type
    if (pairAllowed && second && type && isDateField({ type }) && second.fieldName === first.fieldName
      && first.operator === 'GREATER_THAN_OR_EQUALS' && second.operator === 'LESS_THAN'
      && criteriaToDateCondition([first, second], type, context)) {
      rows.push({ start: i, count: 2 })
      i++
    } else {
      rows.push({ start: i, count: 1 })
    }
  }
  return rows
}

// ------------------------------------------------------------------
// FilterGroup — handles one AND/OR group of criteria + sub-groups
// ------------------------------------------------------------------

/**
 * Props for the FilterGroup component.
 */
interface FilterGroupProps {
  /** Full current filter, including constraints in sibling groups. */
  currentFilter?: QQueryFilter
  /** The filter state for this group. */
  filter: QQueryFilter
  /** Available filterable fields. */
  fields: FilterField[]
  /** Callback invoked when this group's filter state changes. */
  onChange: (updated: QQueryFilter) => void
  /** Nesting depth (0 = root group). Sub-groups are capped at depth 2. */
  depth: number
  /** Whether criterion values may be filter variables. */
  allowVariables: boolean
}

/**
 * Renders one AND/OR group of filter criteria with nested sub-group support.
 */
const FilterGroup = React.memo(function FilterGroup({ currentFilter, filter, fields, onChange, depth, allowVariables }: FilterGroupProps) {
  const indent = depth > 0 ? 'ml-4 border-l-2 border-primary/20 pl-3' : ''

  const criteriaIdCounterRef = useRef(0)
  const criteriaIdMapRef = useRef(new WeakMap<QFilterCriteria, string>())
  /**
   * Stable React key per criterion object.
   *
   * @param criterion - The criterion.
   * @returns Its key.
   */
  const getCriterionKey = useCallback((criterion: QFilterCriteria): string => {
    const existing = criteriaIdMapRef.current.get(criterion)
    if (existing) return existing
    const id = `criterion-${depth}-${criteriaIdCounterRef.current++}`
    criteriaIdMapRef.current.set(criterion, id)
    return id
  }, [depth])

  const subFilterIdCounterRef = useRef(0)
  const subFilterIdMapRef = useRef(new WeakMap<QQueryFilter, string>())
  /**
   * Stable React key per sub-filter object.
   *
   * @param subFilter - The sub-filter.
   * @returns Its key.
   */
  const getSubFilterKey = useCallback((subFilter: QQueryFilter): string => {
    const existing = subFilterIdMapRef.current.get(subFilter)
    if (existing) return existing
    const id = `subfilter-${depth}-${subFilterIdCounterRef.current++}`
    subFilterIdMapRef.current.set(subFilter, id)
    return id
  }, [depth])

  const addCriterion = useCallback(() => {
    const firstField = fields.find((field) => field.isSelectable !== false)
    if (!firstField) return
    onChange({ ...filter, criteria: [...filter.criteria, newCriterionForField(firstField.name, firstField)] })
  }, [fields, filter, onChange])

  const addSubFilter = useCallback(() => {
    const sub: QQueryFilter = { criteria: [], orderBys: [], subFilters: [], booleanOperator: 'AND', skip: 0, limit: 0 }
    onChange({ ...filter, subFilters: [...(filter.subFilters ?? []), sub] })
  }, [filter, onChange])

  // A date range on a date field is two criteria (`>=` and `<`) that one row shows and edits together.
  const dateContext = useMemo(() => defaultDateContext(), [])
  const pairAllowed = filter.booleanOperator === 'AND'
  const rows = useMemo(() => buildRows(filter.criteria, fields, pairAllowed, dateContext), [filter.criteria, fields, pairAllowed, dateContext])

  const updateRow = useCallback((start: number, count: number, updated: QFilterCriteria[]) => {
    const criteria = [...filter.criteria]
    // keep the row's React key, so editing a value does not remount the row (and lose focus)
    if (updated[0]) criteriaIdMapRef.current.set(updated[0], getCriterionKey(criteria[start]))
    criteria.splice(start, count, ...updated)
    onChange({ ...filter, criteria })
  }, [filter, onChange, getCriterionKey])

  const removeRow = useCallback((start: number, count: number) => {
    onChange({ ...filter, criteria: filter.criteria.filter((_, i) => i < start || i >= start + count) })
  }, [filter, onChange])

  const updateSubFilter = useCallback((index: number, updated: QQueryFilter) => {
    const subFilters = [...(filter.subFilters ?? [])]
    subFilterIdMapRef.current.set(updated, getSubFilterKey(subFilters[index]))
    subFilters[index] = updated
    onChange({ ...filter, subFilters })
  }, [filter, onChange, getSubFilterKey])

  const removeSubFilter = useCallback((index: number) => {
    onChange({ ...filter, subFilters: (filter.subFilters ?? []).filter((_, i) => i !== index) })
  }, [filter, onChange])

  return (
    <div className={`flex flex-col gap-2 ${indent}`} data-qqq-id={`filter-group-${depth}`}>
      {(rows.length > 1 || (filter.subFilters ?? []).length > 0) && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Match</span>
          <select
            value={filter.booleanOperator}
            onChange={(e) => {
              const op = e.target.value
              if (op === 'AND' || op === 'OR') onChange({ ...filter, booleanOperator: op })
            }}
            className="rounded border border-input bg-background px-2 py-1 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            aria-label="Boolean operator"
            data-qqq-id={`filter-boolean-op-${depth}`}
          >
            <option value="AND">ALL conditions (AND)</option>
            <option value="OR">ANY condition (OR)</option>
          </select>
        </div>
      )}

      {rows.map((row, idx) => (
        <CriteriaRow
          currentFilter={currentFilter}
          key={getCriterionKey(filter.criteria[row.start])}
          index={idx}
          criteria={filter.criteria.slice(row.start, row.start + row.count)}
          fields={fields}
          onChange={(updated) => updateRow(row.start, row.count, updated)}
          onRemove={() => removeRow(row.start, row.count)}
          depth={depth}
          allowVariables={allowVariables}
          pairAllowed={pairAllowed}
        />
      ))}

      {(filter.subFilters ?? []).map((sub, idx) => (
        <div key={getSubFilterKey(sub)} className="relative">
          <FilterGroup currentFilter={currentFilter} filter={sub} fields={fields} onChange={(updated) => updateSubFilter(idx, updated)} depth={depth + 1} allowVariables={allowVariables} />
          <button
            type="button"
            onClick={() => removeSubFilter(idx)}
            className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-card text-muted-foreground shadow hover:text-destructive focus:outline-none focus:ring-1 focus:ring-destructive"
            aria-label="Remove filter group"
            data-qqq-id={`filter-remove-group-${idx}`}
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      ))}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={addCriterion}
          className="flex items-center gap-1 text-sm text-primary hover:text-primary/90 focus:outline-none focus:ring-1 focus:ring-ring"
          data-qqq-id={`filter-add-criterion-${depth}`}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add condition
        </button>
        {depth < 2 && (
          <button
            type="button"
            onClick={addSubFilter}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            data-qqq-id={`filter-add-group-${depth}`}
          >
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Add group
          </button>
        )}
      </div>
    </div>
  )
})

// ------------------------------------------------------------------
// CriteriaRow — single filter condition row
// ------------------------------------------------------------------

/**
 * Props for the CriteriaRow component.
 */
interface CriteriaRowProps {
  /** Full current filter, including constraints in sibling groups. */
  currentFilter?: QQueryFilter
  /** Display index of this row within its group. */
  index: number
  /** The criteria this row represents: one, or a `>=` and a `<` bound that make a date range. */
  criteria: QFilterCriteria[]
  /** Available filterable fields. */
  fields: FilterField[]
  /** Callback invoked with the row's new criteria. */
  onChange: (updated: QFilterCriteria[]) => void
  /** Callback invoked when the user removes the row. */
  onRemove: () => void
  /** Nesting depth, used in data-qqq-id attributes. */
  depth: number
  /** Whether the value may be a filter variable. */
  allowVariables?: boolean
  /** Whether a condition that is two bounds (a day, a range, a relative range) may be written: only in an ANDed group. */
  pairAllowed?: boolean
}

/**
 * A single filter condition row: field, operator, value input(s), a remove button and a status
 * icon that says whether the condition is complete (and what it still needs, as Material's does).
 * Changing to a field of a different type (or possible value source) resets the operator
 * and values, as in Material; otherwise the operator and values are kept.
 */
export const CriteriaRow = React.memo(function CriteriaRow({ currentFilter, index, criteria, fields, onChange, onRemove, depth, allowVariables = false, pairAllowed = true }: CriteriaRowProps) {
  const { weekday } = useFilterSettings()
  const criterion = criteria[0]
  const selectedField = fields.find((f) => f.name === criterion.fieldName)
  // a report setup lets a value be a filter variable, which a whole-day range cannot take: those rows keep exact values
  const dateRow = useDateRow({ field: selectedField, criteria, onChange, enabled: !allowVariables })
  const options = selectedField ? getOperatorOptions(selectedField, { weekday }) : []
  const selected = selectedOperatorOption(options, criterion)
  const allOptions = isRestricted(selectedField) ? options : options.some((o) => o.id === selected.id) ? options : [...options, selected]
  const status = dateRow.dateMode
    ? { valid: dateRow.complete, message: dateRow.complete ? 'This condition is fully defined and is part of your filter.' : 'You must pick a date to complete the definition of this condition.' }
    : validateCriterion(criterion)
  const groups = useMemo(() => {
    const byGroup = new Map<string, FilterField[]>()
    for (const f of fields) if (f.isSelectable !== false) byGroup.set(f.group, [...(byGroup.get(f.group) ?? []), f])
    return [...byGroup.entries()]
  }, [fields])
  // exact-value edits of a date field go through the date row, which keeps its state in step
  const commitCriterion = (updated: QFilterCriteria) => (dateRow.isDate ? dateRow.commitExact([updated]) : onChange([updated]))

  const handleFieldChange = (fieldName: string) => {
    const field = fields.find((f) => f.name === fieldName)
    if (!field || field.isSelectable === false) return
    const sameKind = selectedField && selectedField.type === field.type && selectedField.possibleValueSourceName === field.possibleValueSourceName
      && selectedField.tableName === field.tableName
    if (!sameKind || isRestricted(field) || isRestricted(selectedField)) {
      onChange([newCriterionForField(fieldName, field)])
      return
    }
    onChange(criteria.map((c) => ({ ...c, fieldName, ...(c.fieldFunction ? { fieldFunction: { ...c.fieldFunction, fieldName } } : {}) })))
  }

  const handleOperatorChange = (optionId: string) => {
    const next = allOptions.find((o) => o.id === optionId)
    if (!next) return
    commitCriterion(changeCriterionOperator(criterion, selected, next))
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" data-qqq-id={`filter-row-${depth}-${index}`}>
      {selectedField?.accessTier === 'REVEALABLE' && <p className="w-full text-sm text-muted-foreground">Exact match only. Searches are audited.</p>}
      <select
        value={selectedField ? criterion.fieldName : ''}
        onChange={(e) => handleFieldChange(e.target.value)}
        className="min-w-[140px] rounded border border-input bg-background px-2 py-1.5 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
        aria-label="Filter field"
        data-qqq-id={`filter-field-${depth}-${index}`}
      >
        {!selectedField && <option value="">{criterion.fieldName} (unavailable)</option>}
        {selectedField?.isSelectable === false && <option value={selectedField.name} disabled>{selectedField.label}</option>}
        {groups.length === 1
          ? groups[0][1].map((f) => <option key={f.name} value={f.name}>{f.label}</option>)
          : groups.map(([group, groupFields]) => (
            <optgroup key={group} label={group}>
              {groupFields.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
            </optgroup>
          ))}
      </select>

      {selectedField && dateRow.dateMode ? (
        <DateModeInputs field={selectedField} row={dateRow} pairAllowed={pairAllowed} settings={{ weekday }} criterion={criterion}
          dataId={`filter-${depth}-${index}`} />
      ) : (
        <>
          <select
            value={selected.id}
            onChange={(e) => handleOperatorChange(e.target.value)}
            className="min-w-[160px] rounded border border-input bg-background px-2 py-1.5 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
            aria-label="Filter operator"
            data-qqq-id={`filter-operator-${depth}-${index}`}
          >
            {allOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>

          {selectedField && selected.valueMode !== 'none' && !selected.implicitValues && (
            <FilterValueInput
              currentFilter={currentFilter}
              field={selectedField}
              valueMode={selected.valueMode}
              values={criterion.values}
              onChange={(values) => commitCriterion({ ...criterion, values })}
              depth={depth}
              index={index}
              allowVariables={allowVariables}
            />
          )}
        </>
      )}

      {selectedField && dateRow.canIncludeTime && (
        <IncludeTimeToggle fieldLabel={selectedField.label} checked={dateRow.includeTime} onChange={dateRow.setIncludeTime}
          dataId={`filter-include-time-${depth}-${index}`} />
      )}
      {dateRow.canUseDatePicker && <UseDatePickerButton onClick={dateRow.useDatePicker} dataId={`filter-use-date-picker-${depth}-${index}`} />}

      <button
        type="button"
        onClick={onRemove}
        className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus:outline-none focus:ring-1 focus:ring-destructive"
        aria-label={`Remove filter condition ${index + 1}`}
        data-qqq-id={`filter-remove-${depth}-${index}`}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>

      <HintTooltip content={status.message} data-qqq-id={`filter-status-tooltip-${depth}-${index}`}>
        <span role="img" tabIndex={0} aria-label={`Condition ${index + 1}: ${status.message}`}
          className={`flex h-7 w-7 items-center justify-center rounded focus:outline-none focus:ring-1 focus:ring-ring ${status.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}
          data-qqq-id={`filter-status-${depth}-${index}`} data-valid={String(status.valid)}>
          {status.valid ? <CircleCheck className="h-4 w-4" aria-hidden="true" /> : <CircleDashed className="h-4 w-4" aria-hidden="true" />}
        </span>
      </HintTooltip>
    </div>
  )
})

// ------------------------------------------------------------------
// FilterValueInput — type-appropriate value input
// ------------------------------------------------------------------

/**
 * Props for the FilterValueInput component.
 */
interface FilterValueInputProps {
  /** Full current filter, including constraints in sibling groups. */
  currentFilter?: QQueryFilter
  /** The field being filtered. */
  field: FilterField
  /** The operator option's value mode. */
  valueMode: OperatorOption['valueMode']
  /** Current values for this criterion. */
  values: CriteriaValue[]
  /** Callback invoked when the value(s) change. */
  onChange: (values: CriteriaValue[]) => void
  /** Nesting depth, used in data-qqq-id construction. */
  depth: number
  /** Row index within the group, used in data-qqq-id construction. */
  index: number
  /** Whether a (single or between) value may be a filter variable. */
  allowVariables?: boolean
}

/**
 * Adds pasted values to a list, without duplicates.
 *
 * @param values - The current values.
 * @param added - Values to add.
 * @returns The combined list.
 */
function withAddedValues(values: string[], added: string[]): string[] {
  const next = [...values]
  for (const value of added) if (!next.includes(value)) next.push(value)
  return next
}

/**
 * How pasted values are checked for a field: possible values by label, numbers as numbers.
 *
 * @param field - The field.
 * @returns The paster kind.
 */
function pasterKindFor(field: FilterField): PasterKind {
  if (field.possibleValueSourceName) return 'pvs'
  return field.type === 'INTEGER' || field.type === 'LONG' || field.type === 'DECIMAL' ? 'number' : 'text'
}

/**
 * Renders the value input widget(s) for a criterion.
 */
export const FilterValueInput = React.memo(function FilterValueInput({ currentFilter, field, valueMode, values, onChange, depth, index, allowVariables = false }: FilterValueInputProps) {
  // Joined criteria are qualified; the owning table's PV route expects unqualified inputs.
  const qualify = (filter: QQueryFilter): QQueryFilter => ({ ...filter,
    criteria: filter.criteria.map((criterion) => ({ ...criterion, fieldName: criterion.fieldName.startsWith(`${field.tableName}.`)
      ? criterion.fieldName.slice(field.tableName.length + 1) : `other.${criterion.fieldName}` })),
    subFilters: filter.subFilters?.map(qualify) ?? [],
  })
  const dependencyFilter = currentFilter && field.name !== field.tableFieldName ? qualify(currentFilter) : currentFilter
  const formValues = field.dependencyField ? filterDependencyValues(field.dependencyField, dependencyFilter) : undefined
  const hasPossibleValues = Boolean(field.possibleValueSourceName)
  const at = (i: number): CriteriaValue => values[i] ?? ''
  if (isRestricted(field)) return valueMode === 'multi'
    ? <div className="min-w-0 max-w-full"><TagInput values={values.map(String)} onChange={(next) => onChange(next.slice(0, 25))} placeholder="Add up to 25 exact values..." aria-label={`Filter values for ${field.label}`} data-qqq-id={`filter-value-${depth}-${index}`} /><p className="text-xs text-muted-foreground">{values.length}/25 values</p></div>
    : <input className="min-h-9 min-w-0 max-w-full rounded border border-input bg-background px-2 text-sm" aria-label={`Filter value for ${field.label}`} value={String(at(0))} onChange={(event) => onChange([event.target.value])} data-qqq-id={`filter-value-${depth}-${index}`} />

  if (valueMode === 'weekdays') {
    return (
      <WeekdayMultiSelect fieldLabel={field.label} values={values.map((v) => Number(v)).filter((v) => Number.isInteger(v))}
        onChange={onChange} data-qqq-id={`filter-value-${depth}-${index}`} />
    )
  }

  /**
   * One value slot: the literal input, or the slot's variable (see {@link VariableSlot}).
   *
   * @param valueIndex - Which value (0, or 1 for the second value of "is between").
   * @param dataId - data-qqq-id of the slot's input.
   * @param input - The literal value input.
   * @param setValue - Writes the slot's value.
   * @returns The slot.
   */
  const slot = (valueIndex: number, dataId: string, input: React.ReactNode, setValue: (value: CriteriaValue) => void) => (
    <VariableSlot field={field} value={at(valueIndex)} valueIndex={valueIndex} allowVariables={allowVariables} dataId={dataId} onChange={setValue}>
      {input}
    </VariableSlot>
  )

  if (valueMode === 'double') {
    const fromId = `filter-value-from-${depth}-${index}`
    const toId = `filter-value-to-${depth}-${index}`
    const setFrom = (v: CriteriaValue) => onChange([v, at(1)])
    const setTo = (v: CriteriaValue) => onChange([at(0), v])
    return (
      <div className="flex flex-wrap items-center gap-1">
        {slot(0, fromId, <SingleValueInput field={field} value={at(0)} onChange={setFrom} placeholder="From"
          ariaLabel={`Filter value from for ${field.label}`} dataId={fromId} />, setFrom)}
        <span className="text-sm text-muted-foreground">and</span>
        {slot(1, toId, <SingleValueInput field={field} value={at(1)} onChange={setTo} placeholder="To"
          ariaLabel={`Filter value to for ${field.label}`} dataId={toId} />, setTo)}
      </div>
    )
  }

  if (valueMode === 'multi') {
    const scalars = values.filter((v) => !isFilterExpression(v)).map((v) => String(v))
    const paster = (
      <FilterValuePaster formValues={formValues} kind={pasterKindFor(field)} fieldLabel={field.label} tableName={field.tableName} fieldName={field.tableFieldName}
        onAdd={(added) => onChange(withAddedValues(scalars, added))} dataId={`filter-value-${depth}-${index}`} />
    )
    if (hasPossibleValues) {
      return (
        <span className="flex items-center gap-1">
          <PossibleValueMultiSelect formValues={formValues} tableName={field.tableName} fieldName={field.tableFieldName} fieldLabel={field.label}
            values={scalars} onChange={onChange} data-qqq-id={`filter-value-${depth}-${index}`} />
          {paster}
        </span>
      )
    }
    return (
      <span className="flex items-center gap-1">
        <TagInput values={scalars} onChange={onChange} placeholder="Add values..."
          aria-label={`Filter values for ${field.label}`} data-qqq-id={`filter-value-${depth}-${index}`} />
        {paster}
      </span>
    )
  }

  if (values.some((value) => isFilterExpression(value) && value.type === 'CurrentUser')) return <span className="rounded border border-primary/30 bg-primary/5 px-2 py-1 text-sm" data-qqq-id={`filter-value-${depth}-${index}-expression`}>Me</span>

  const valueId = `filter-value-${depth}-${index}`
  const setValue = (v: CriteriaValue) => onChange([v])
  if (hasPossibleValues) {
    return slot(0, valueId, (
      <PossibleValueSingleSelect formValues={formValues} tableName={field.tableName} fieldName={field.tableFieldName} fieldLabel={field.label}
        value={String(at(0) ?? '')} onChange={setValue} data-qqq-id={valueId} />
    ), setValue)
  }

  return slot(0, valueId, (
    <SingleValueInput field={field} value={at(0)} onChange={setValue} placeholder="Value..."
      ariaLabel={`Filter value for ${field.label}`} dataId={valueId} />
  ), setValue)
})

// ------------------------------------------------------------------
// VariableSlot — a value that may be a filter variable (report setup)
// ------------------------------------------------------------------

/**
 * Props for {@link VariableSlot}.
 */
interface VariableSlotProps {
  /** The field being filtered. */
  field: FilterField
  /** The slot's current value. */
  value: CriteriaValue
  /** Which of the criterion's values the slot holds. */
  valueIndex: number
  /** Whether the value may be a filter variable. */
  allowVariables: boolean
  /** data-qqq-id of the slot's literal input; the variable controls extend it. */
  dataId: string
  /** Writes the slot's value. */
  onChange: (value: CriteriaValue) => void
  /** The literal value input. */
  children: React.ReactNode
}

/**
 * A criterion value slot. A slot holding a filter variable shows it (`${VARIABLE}`, or
 * `${NAME}` once the backend has named it) with a clear button; otherwise it shows the literal
 * input and, when variables are allowed, Material's button that makes the value a variable
 * (`AssignFilterVariable`: `{fieldName, valueIndex, type: "FilterVariableExpression"}`).
 *
 * @param props - Component properties.
 * @returns The slot.
 */
function VariableSlot({ field, value, valueIndex, allowVariables, dataId, onChange, children }: VariableSlotProps) {
  if (isFilterVariableExpression(value)) {
    const text = describeVariable(value)
    return (
      <span className="flex items-center gap-1 rounded border border-primary/30 bg-primary/5 px-2 py-1 text-sm text-primary" data-qqq-id={`${dataId}-variable`}>
        <span>{text}</span>
        <button type="button" onClick={() => onChange('')} aria-label={`Clear variable for ${field.label}`}
          className="rounded p-0.5 hover:text-destructive focus:outline-none focus:ring-1 focus:ring-ring" data-qqq-id={`${dataId}-variable-clear`}>
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      </span>
    )
  }
  if (!allowVariables) return <>{children}</>
  const label = `Use a variable as the value for the ${field.label} field`
  const assign = () => {
    const expression: FilterVariableExpression = { fieldName: field.tableFieldName, valueIndex, type: 'FilterVariableExpression' }
    onChange(expression)
  }
  return (
    <span className="flex items-center gap-1">
      {children}
      <button type="button" onClick={assign} aria-label={label} title={label}
        className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        data-qqq-id={`${dataId}-assign-variable`}>
        <Variable className="h-4 w-4" aria-hidden="true" />
      </button>
    </span>
  )
}

// ------------------------------------------------------------------
// SingleValueInput — typed input, with relative expressions for dates
// ------------------------------------------------------------------

/**
 * Props for SingleValueInput.
 */
interface SingleValueInputProps {
  /** The field being filtered. */
  field: FilterField
  /** Current value. */
  value: CriteriaValue
  /** Change callback. */
  onChange: (value: CriteriaValue) => void
  /** Placeholder text. */
  placeholder: string
  /** Accessible label. */
  ariaLabel: string
  /** data-qqq-id for the input. */
  dataId: string
}

/**
 * One typed value. DATE and DATE_TIME fields also accept a relative expression (Material's
 * "Custom Date Filter Condition"), shown as a chip that can be edited or cleared.
 *
 * @param root0 - Component properties.
 * @returns The value input.
 */
function SingleValueInput({ field, value, onChange, placeholder, ariaLabel, dataId }: SingleValueInputProps) {
  const isDate = field.type === 'DATE' || field.type === 'DATE_TIME'
  const [customOpen, setCustomOpen] = useState(false)
  const presets = isDate && (
    <RelativeDateMenu fieldType={field.type} fieldLabel={field.label} onSelect={onChange} onCustom={() => setCustomOpen(true)} dataId={dataId} />
  )
  if (isFilterExpression(value) && value.type === 'CurrentUser') return <span className="rounded border border-primary/30 bg-primary/5 px-2 py-1 text-sm" data-qqq-id={`${dataId}-expression`}>Me</span>
  if (isDate && isFilterExpression(value)) {
    return (
      <span className="flex items-center gap-1 rounded border border-primary/30 bg-primary/5 px-2 py-1 text-sm text-primary" data-qqq-id={`${dataId}-expression`}>
        {/* Material shows what the expression means right now in a tooltip on its value */}
        <HintTooltip content={<EvaluatedExpression expression={value} fieldType={field.type} />} data-qqq-id={`${dataId}-evaluated`}>
          <span tabIndex={0} className="cursor-help rounded underline decoration-dotted underline-offset-4 focus:outline-none focus:ring-1 focus:ring-ring">
            {describeExpression(value, field.type)}
          </span>
        </HintTooltip>
        <ExpressionEditor fieldType={field.type} fieldLabel={field.label} expression={value} onApply={onChange} dataId={dataId}
          open={customOpen} onOpenChange={setCustomOpen} />
        {presets}
        <button type="button" onClick={() => onChange('')} aria-label={`Clear relative value for ${field.label}`}
          className="rounded p-0.5 hover:text-destructive focus:outline-none focus:ring-1 focus:ring-ring" data-qqq-id={`${dataId}-expression-clear`}>
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      </span>
    )
  }
  const text = isFilterExpression(value) ? '' : String(value ?? '')
  return (
    <span className="flex items-center gap-1">
      <TypedInput
        fieldType={field.type}
        value={field.type === 'DATE_TIME' ? utcToLocalDateTimeInput(text) : text}
        onChange={onChange}
        transform={caseBehaviorTransform(field.behaviors)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        data-qqq-id={dataId}
      />
      {isDate && <ExpressionEditor fieldType={field.type} fieldLabel={field.label} onApply={onChange} dataId={dataId} open={customOpen} onOpenChange={setCustomOpen} />}
      {presets}
    </span>
  )
}

/** Expression kinds offered by the relative-date editor. */
type ExpressionKind = 'Now' | 'NowWithOffset' | 'ThisOrLastPeriod'

/**
 * Popover editor for relative date/date-time values: now (today), N units ago/from now,
 * or the start of this/last period. Units follow Material (hours and smaller only for date-times).
 *
 * @param root0 - Component properties.
 * @param root0.fieldType - Field type (DATE or DATE_TIME).
 * @param root0.fieldLabel - Field label.
 * @param root0.expression - Current expression, if any.
 * @param root0.onApply - Receives the chosen expression.
 * @param root0.dataId - data-qqq-id prefix.
 * @param root0.open - Controlled open state (the relative date menu's "Custom" opens it).
 * @param root0.onOpenChange - Controlled open state setter.
 * @returns The editor trigger and popover.
 */
function ExpressionEditor({ fieldType, fieldLabel, expression, onApply, dataId, open: controlledOpen, onOpenChange }: {
  fieldType: QFieldMetaData['type']
  fieldLabel: string
  expression?: FilterExpression
  onApply: (expression: FilterExpression) => void
  dataId: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = onOpenChange ?? setUncontrolledOpen
  const initialKind: ExpressionKind = expression && expression.type !== 'FilterVariableExpression' && expression.type !== 'StartOfPeriod' && expression.type !== 'CurrentUser' ? expression.type : 'NowWithOffset'
  const [kind, setKind] = useState<ExpressionKind>(initialKind)
  const [amount, setAmount] = useState(expression?.type === 'NowWithOffset' ? expression.amount : 1)
  const [offsetUnit, setOffsetUnit] = useState<ExpressionTimeUnit>(expression?.type === 'NowWithOffset' ? expression.timeUnit : 'DAYS')
  const [direction, setDirection] = useState<'MINUS' | 'PLUS'>(expression?.type === 'NowWithOffset' ? expression.operator : 'MINUS')
  const [period, setPeriod] = useState<'THIS' | 'LAST'>(expression?.type === 'ThisOrLastPeriod' ? expression.operator : 'THIS')
  const [periodUnit, setPeriodUnit] = useState<ExpressionTimeUnit>(expression?.type === 'ThisOrLastPeriod' ? expression.timeUnit : 'DAYS')
  const isDateTime = fieldType === 'DATE_TIME'
  const plural = amount === 1 ? '' : 's'
  const offsetUnits: ExpressionTimeUnit[] = [...(isDateTime ? ['SECONDS', 'MINUTES', 'HOURS'] as ExpressionTimeUnit[] : []), 'DAYS', 'WEEKS', 'MONTHS', 'YEARS']
  const periodUnits: ExpressionTimeUnit[] = [...(isDateTime ? ['HOURS'] as ExpressionTimeUnit[] : []), 'DAYS', 'WEEKS', 'MONTHS', 'YEARS']
  const unitLabel = (unit: ExpressionTimeUnit, suffix: string) => unit.charAt(0) + unit.slice(1, -1).toLowerCase() + suffix
  const selectClass = 'rounded border border-input bg-background px-2 py-1 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring'

  const apply = () => {
    if (kind === 'Now') onApply({ type: 'Now' })
    else if (kind === 'NowWithOffset') onApply({ type: 'NowWithOffset', operator: direction, amount: Math.max(0, Math.trunc(amount) || 0), timeUnit: offsetUnit })
    else onApply({ type: 'ThisOrLastPeriod', operator: period, timeUnit: periodUnit })
    setOpen(false)
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button type="button" aria-label={`Relative ${isDateTime ? 'date-time' : 'date'} for ${fieldLabel}`}
          className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          data-qqq-id={`${dataId}-relative`}>
          <CalendarClock className="h-4 w-4" aria-hidden="true" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content align="start" sideOffset={4} collisionPadding={8}
            className="z-[200] max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-4 text-sm shadow-md"
          role="dialog" aria-label="Custom date filter condition" data-qqq-id="filter-expression-editor">
          <p className="mb-3 font-semibold text-foreground">Custom {isDateTime ? 'date-time' : 'date'} condition</p>
          <fieldset className="space-y-3">
            <legend className="sr-only">Expression type</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name={`${dataId}-kind`} checked={kind === 'Now'} onChange={() => setKind('Now')} />
              {isDateTime ? 'Now' : 'Today'}
            </label>
            <div>
              <label className="flex items-center gap-2">
                <input type="radio" name={`${dataId}-kind`} checked={kind === 'NowWithOffset'} onChange={() => setKind('NowWithOffset')} />
                Relative expression
              </label>
              <div className="mt-1 flex flex-wrap items-center gap-1 pl-6">
                <input type="number" min={0} value={amount} onChange={(e) => { setAmount(Number(e.target.value)); setKind('NowWithOffset') }}
                  className={`${selectClass} w-16`} aria-label="Amount" />
                <select value={offsetUnit} onChange={(e) => { setOffsetUnit(e.target.value as ExpressionTimeUnit); setKind('NowWithOffset') }} className={selectClass} aria-label="Offset unit">
                  {offsetUnits.map((u) => <option key={u} value={u}>{unitLabel(u, plural)}</option>)}
                </select>
                <select value={direction} onChange={(e) => { setDirection(e.target.value as 'MINUS' | 'PLUS'); setKind('NowWithOffset') }} className={selectClass} aria-label="Direction">
                  <option value="MINUS">ago</option>
                  <option value="PLUS">from now</option>
                </select>
              </div>
            </div>
            <div>
              <label className="flex items-center gap-2">
                <input type="radio" name={`${dataId}-kind`} checked={kind === 'ThisOrLastPeriod'} onChange={() => setKind('ThisOrLastPeriod')} />
                {isDateTime ? 'Start of this or last...' : 'This or last...'}
              </label>
              <div className="mt-1 flex flex-wrap items-center gap-1 pl-6">
                <select value={period} onChange={(e) => { setPeriod(e.target.value as 'THIS' | 'LAST'); setKind('ThisOrLastPeriod') }} className={selectClass} aria-label="This or last">
                  <option value="THIS">This</option>
                  <option value="LAST">Last</option>
                </select>
                <select value={periodUnit} onChange={(e) => { setPeriodUnit(e.target.value as ExpressionTimeUnit); setKind('ThisOrLastPeriod') }} className={selectClass} aria-label="Period unit">
                  {periodUnits.map((u) => <option key={u} value={u}>{unitLabel(u, '')}</option>)}
                </select>
              </div>
            </div>
          </fieldset>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded border border-input px-3 py-1 hover:bg-accent focus:outline-none focus:ring-1 focus:ring-ring"
              data-qqq-id="filter-expression-cancel">Cancel</button>
            <button type="button" onClick={apply} className="rounded bg-primary px-3 py-1 font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring"
              data-qqq-id="filter-expression-apply">Apply</button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}

// ------------------------------------------------------------------
// Possible value comboboxes
// ------------------------------------------------------------------

/**
 * Resolves labels for already-selected possible value ids (from a URL or saved view).
 *
 * @param tableName - Table owning the field.
 * @param fieldName - Field with the possible value source.
 * @param ids - Selected ids.
 * @param formValues - Literal dependency inputs from the current filter.
 * @returns A map from id to label.
 */
export function useSelectedLabels(tableName: string, fieldName: string, ids: string[], formValues?: Record<string, unknown>): Record<string, string> {
  const key = ids.filter(Boolean).join(',')
  const { data } = useQuery({
    queryKey: [...queryKeys.tablePossibleValues(tableName, fieldName), 'ids', key, formValues],
    queryFn: () => fetchTablePossibleValues(tableName, fieldName, { ids: key, useCase: 'filter', ...(formValues ? { formValues } : {}) }),
    enabled: key.length > 0,
    staleTime: 5 * 60 * 1000,
  })
  return useMemo(() => Object.fromEntries((data ?? []).map((o) => [String(o.id), o.label])), [data])
}

/**
 * Props for the PossibleValueSingleSelect component.
 */
interface PossibleValueSingleSelectProps {
  /** Dependency inputs from the current query filter. */
  formValues?: Record<string, unknown>
  tableName: string
  fieldName: string
  fieldLabel: string
  value: string
  onChange: (value: string) => void
  'data-qqq-id'?: string
}

/**
 * Async searchable combobox for single-value criteria on possible-value fields.
 *
 * @param root0 - Component properties.
 * @returns The combobox.
 */
function PossibleValueSingleSelect({ formValues, tableName, fieldName, fieldLabel, value, onChange, 'data-qqq-id': dataId }: PossibleValueSingleSelectProps) {
  const [selectedLabel, setSelectedLabel] = useState<string>('')
  const listboxId = useId()
  const resolved = useSelectedLabels(tableName, fieldName, value ? [value] : [], formValues)
  const { isOpen, setIsOpen, searchTerm, setSearchTerm, options, isLoading, containerRef, inputRef, debouncedFetch } = useAsyncCombobox({ tableName, fieldName, formValues })

  const handleSelect = (option: QPossibleValue) => {
    onChange(String(option.id))
    setSelectedLabel(option.label)
    setIsOpen(false)
    setSearchTerm('')
  }

  const displayText = (value && (selectedLabel || resolved[value])) || (value ? String(value) : '')

  return (
    <div ref={containerRef} className="relative" data-qqq-id={dataId}>
      <div
        role="combobox"
        tabIndex={0}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={`Filter value for ${fieldLabel}`}
        aria-controls={listboxId}
        onClick={() => {
          setIsOpen((o) => !o)
          if (!isOpen) setTimeout(() => inputRef.current?.focus(), 50)
        }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIsOpen(true); setTimeout(() => inputRef.current?.focus(), 50) } }}
        className="flex min-w-[180px] cursor-pointer items-center justify-between rounded border border-input bg-background px-2 py-1.5 text-sm focus-within:border-primary focus-within:ring-1 focus-within:ring-ring focus:outline-none focus:ring-1 focus:ring-ring"
        data-qqq-id={dataId ? `${dataId}-combobox` : undefined}
      >
        <span className={`flex-1 truncate ${displayText ? 'text-foreground' : 'text-muted-foreground'}`}>{displayText || 'Select...'}</span>
        <div className="flex items-center gap-0.5">
          {displayText && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onChange(''); setSelectedLabel(''); setSearchTerm('') }}
              className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none" aria-label={`Clear ${fieldLabel} filter value`}>
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        </div>
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 min-w-[220px] rounded border border-border bg-popover shadow-sm">
          <div className="border-b border-border p-1.5">
            <input ref={inputRef} type="text" value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); debouncedFetch(e.target.value) }}
              placeholder="Search..."
              className="w-full rounded border border-border bg-muted px-2 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              aria-label={`Search ${fieldLabel} options`} />
          </div>
          <ul id={listboxId} role="listbox" aria-label={`${fieldLabel} options`} className="max-h-44 overflow-y-auto">
            {isLoading ? (
              <li className="flex items-center justify-center py-3 text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />Loading...</li>
            ) : options.length === 0 ? (
              <li className="py-3 text-center text-sm text-muted-foreground">No options found</li>
            ) : (
              options.map((option) => {
                const isSelected = String(value) === String(option.id)
                return (
                  <li key={String(option.id)} role="option" aria-selected={isSelected} onClick={() => handleSelect(option)}
                    className={`flex cursor-pointer items-center justify-between px-3 py-1.5 text-sm hover:bg-accent ${isSelected ? 'bg-primary/5 text-primary' : 'text-popover-foreground'}`}>
                    <span className="truncate">{option.label}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                  </li>
                )
              })
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * Props for the PossibleValueMultiSelect component.
 */
interface PossibleValueMultiSelectProps {
  /** Dependency inputs from the current query filter. */
  formValues?: Record<string, unknown>
  tableName: string
  fieldName: string
  fieldLabel: string
  values: string[]
  onChange: (values: string[]) => void
  'data-qqq-id'?: string
}

/**
 * Async searchable multi-select combobox for "is any of" / "is none of" on possible-value fields.
 *
 * @param root0 - Component properties.
 * @returns The combobox.
 */
function PossibleValueMultiSelect({ formValues, tableName, fieldName, fieldLabel, values, onChange, 'data-qqq-id': dataId }: PossibleValueMultiSelectProps) {
  const [labelMap, setLabelMap] = useState<Record<string, string>>({})
  const listboxId = useId()
  const resolved = useSelectedLabels(tableName, fieldName, values, formValues)
  const { isOpen, setIsOpen, searchTerm, setSearchTerm, options, isLoading, containerRef, inputRef, debouncedFetch } = useAsyncCombobox({
    formValues,
    tableName,
    fieldName,
    onOptionsFetched: (results) => {
      setLabelMap((prev) => {
        const next = { ...prev }
        for (const opt of results) next[String(opt.id)] = opt.label
        return next
      })
    },
  })
  const labelOf = (id: string) => labelMap[id] ?? resolved[id] ?? id

  const handleToggleValue = (option: QPossibleValue) => {
    const id = String(option.id)
    setLabelMap((prev) => ({ ...prev, [id]: option.label }))
    onChange(values.includes(id) ? values.filter((v) => v !== id) : [...values, id])
  }

  return (
    <div ref={containerRef} className="relative" data-qqq-id={dataId}>
      <div
        className="flex min-w-[200px] cursor-pointer flex-wrap items-center gap-1 rounded border border-input bg-background p-1 focus-within:border-primary focus-within:ring-1 focus-within:ring-ring focus:outline-none focus:ring-1 focus:ring-ring"
        onClick={() => { setIsOpen((o) => !o); if (!isOpen) setTimeout(() => inputRef.current?.focus(), 50) }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIsOpen(true); setTimeout(() => inputRef.current?.focus(), 50) } }}
        role="combobox"
        tabIndex={0}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={`Filter values for ${fieldLabel}`}
        aria-controls={listboxId}
      >
        {values.map((val) => (
          <span key={val} className="flex max-w-full items-center gap-1 break-all rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary" data-qqq-id="filter-value-chip">
            {labelOf(val)}
            <button type="button" onClick={(e) => { e.stopPropagation(); onChange(values.filter((v) => v !== val)) }}
              className="text-primary hover:text-primary/70 focus:outline-none" aria-label={`Remove ${labelOf(val)}`}>
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        {values.length === 0 && <span className="px-1 text-sm text-muted-foreground">Select values...</span>}
        <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 min-w-[220px] rounded border border-border bg-popover shadow-sm">
          <div className="border-b border-border p-1.5">
            <input ref={inputRef} type="text" value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); debouncedFetch(e.target.value) }}
              placeholder="Search..."
              className="w-full rounded border border-border bg-muted px-2 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              aria-label={`Search ${fieldLabel} options`} onClick={(e) => e.stopPropagation()} />
          </div>
          <ul id={listboxId} role="listbox" aria-label={`${fieldLabel} options`} aria-multiselectable="true" className="max-h-44 overflow-y-auto">
            {isLoading ? (
              <li className="flex items-center justify-center py-3 text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />Loading...</li>
            ) : options.length === 0 ? (
              <li className="py-3 text-center text-sm text-muted-foreground">No options found</li>
            ) : (
              options.map((option) => {
                const isSelected = values.includes(String(option.id))
                return (
                  <li key={String(option.id)} role="option" aria-selected={isSelected}
                    onClick={(e) => { e.stopPropagation(); handleToggleValue(option) }}
                    className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent ${isSelected ? 'bg-primary/5' : ''}`}>
                    <div className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${isSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'}`}>
                      {isSelected && <Check className="h-3 w-3" aria-hidden="true" />}
                    </div>
                    <span className="truncate text-popover-foreground">{option.label}</span>
                  </li>
                )
              })
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * Props for WeekdayMultiSelect.
 */
interface WeekdayMultiSelectProps {
  fieldLabel: string
  values: number[]
  onChange: (values: number[]) => void
  'data-qqq-id'?: string
}

/**
 * Multi-select of weekdays for "day is any of" / "day is none of" (Material's inline weekday
 * possible values, starting on the locale's first day of the week). Values are ISO day numbers.
 *
 * @param root0 - Component properties.
 * @returns The combobox.
 */
function WeekdayMultiSelect({ fieldLabel, values, onChange, 'data-qqq-id': dataId }: WeekdayMultiSelectProps) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()
  const days = useMemo(() => weekdayOptions(), [])
  const labelOf = (id: number) => days.find((day) => day.id === id)?.label ?? String(id)

  React.useEffect(() => {
    if (!isOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [isOpen])

  const toggle = (id: number) => onChange(values.includes(id) ? values.filter((v) => v !== id) : [...values, id])

  return (
    <div ref={containerRef} className="relative" data-qqq-id={dataId}>
      <div
        className="flex min-w-[200px] cursor-pointer flex-wrap items-center gap-1 rounded border border-input bg-background p-1 focus:outline-none focus:ring-1 focus:ring-ring"
        onClick={() => setIsOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); setIsOpen(true) }
          else if (e.key === 'Escape' && isOpen) { e.stopPropagation(); setIsOpen(false) }
        }}
        role="combobox"
        tabIndex={0}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={`Filter weekdays for ${fieldLabel}`}
        aria-controls={listboxId}
        data-qqq-id={dataId ? `${dataId}-combobox` : undefined}
      >
        {values.map((id) => (
          <span key={id} className="flex max-w-full items-center gap-1 break-all rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary" data-qqq-id="filter-value-chip">
            {labelOf(id)}
            <button type="button" onClick={(e) => { e.stopPropagation(); onChange(values.filter((v) => v !== id)) }}
              className="text-primary hover:text-primary/70 focus:outline-none" aria-label={`Remove ${labelOf(id)}`}>
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        {values.length === 0 && <span className="px-1 text-sm text-muted-foreground">Select days...</span>}
        <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </div>
      {isOpen && (
        <ul id={listboxId} role="listbox" aria-label={`${fieldLabel} weekdays`} aria-multiselectable="true"
          className="absolute left-0 right-0 top-full z-50 mt-1 min-w-[180px] rounded border border-border bg-popover py-1 shadow-sm">
          {days.map((day) => {
            const isSelected = values.includes(day.id)
            return (
              <li key={day.id} role="option" aria-selected={isSelected} onClick={(e) => { e.stopPropagation(); toggle(day.id) }}
                className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent pointer-coarse:min-h-[44px] ${isSelected ? 'bg-primary/5' : ''}`}>
                <div className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${isSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'}`}>
                  {isSelected && <Check className="h-3 w-3" aria-hidden="true" />}
                </div>
                <span className="text-popover-foreground">{day.label}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ------------------------------------------------------------------
// TypedInput — renders appropriate <input> based on field type
// ------------------------------------------------------------------

/**
 * Props for the TypedInput component.
 */
interface TypedInputProps {
  fieldType: QFieldMetaData['type']
  value: string
  onChange: (value: string) => void
  /** Live transform for typed text (the field's TO_UPPER_CASE / TO_LOWER_CASE behavior). */
  transform?: (value: string) => string
  placeholder?: string
  'aria-label'?: string
  'data-qqq-id'?: string
}

/**
 * Renders the HTML input for a QQQ field type (date, datetime-local, time, number or text).
 * A text input applies the field's case behavior as the user types, keeping the cursor in
 * place (Material `makeTextField`).
 *
 * @param root0 - Component properties.
 * @returns The input.
 */
function TypedInput({ fieldType, value, onChange, transform, placeholder, 'aria-label': ariaLabel, 'data-qqq-id': dataId }: TypedInputProps) {
  const baseClass = 'rounded border border-input bg-background px-2 py-1.5 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring'
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    if (!transform || input.type !== 'text') {
      onChange(input.value)
      return
    }
    const { selectionStart, selectionEnd } = input
    const next = transform(input.value)
    if (next !== input.value) {
      input.value = next
      if (selectionStart !== null && selectionEnd !== null) input.setSelectionRange(selectionStart, selectionEnd)
    }
    onChange(next)
  }
  const common = { value, onChange: handleChange, placeholder, 'aria-label': ariaLabel, 'data-qqq-id': dataId }
  if (fieldType === 'DATE') return <input type="date" {...common} className={`${baseClass} w-36`} />
  // a value with seconds and milliseconds (the end of a day) needs the room to show them
  if (fieldType === 'DATE_TIME') return <input type="datetime-local" {...common} className={`${baseClass} ${value.includes('.') ? 'w-60' : 'w-48'}`} />
  if (fieldType === 'TIME') return <input type="time" {...common} className={`${baseClass} w-28`} />
  if (fieldType === 'INTEGER' || fieldType === 'LONG' || fieldType === 'DECIMAL') {
    return <input type="number" step={fieldType === 'DECIMAL' ? 'any' : 1} {...common} className={`${baseClass} w-32`} />
  }
  return <input type="text" {...common} className={`${baseClass} min-w-[160px]`} />
}

// ------------------------------------------------------------------
// TagInput — comma-separated multi-value input
// ------------------------------------------------------------------

/**
 * Props for the TagInput component.
 */
interface TagInputProps {
  values: string[]
  onChange: (values: string[]) => void
  placeholder?: string
  'aria-label'?: string
  'data-qqq-id'?: string
}

/**
 * Inline tag input for multi-value criteria without a possible value source. Enter or comma
 * adds a value; pasting several lines or comma-separated values adds each one.
 *
 * @param root0 - Component properties.
 * @returns The tag input.
 */
function TagInput({ values, onChange, placeholder, 'aria-label': ariaLabel, 'data-qqq-id': dataId }: TagInputProps) {
  const [inputValue, setInputValue] = useState('')

  const addTags = (raw: string) => {
    const next = [...values]
    for (const piece of raw.split(/[\n,]/)) {
      const trimmed = piece.trim()
      if (trimmed && !next.includes(trimmed)) next.push(trimmed)
    }
    if (next.length !== values.length) onChange(next)
    setInputValue('')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addTags(inputValue)
    } else if (e.key === 'Backspace' && !inputValue && values.length > 0) {
      onChange(values.slice(0, -1))
    }
  }

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1 rounded border border-input bg-background p-1 focus-within:border-primary focus-within:ring-1 focus-within:ring-ring" data-qqq-id={dataId}>
      {values.map((tag, i) => (
        <span key={`${tag}-${i}`} className="flex max-w-full items-center gap-1 break-all rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary" data-qqq-id="filter-value-chip">
          {tag}
          <button type="button" onClick={() => onChange(values.filter((_, idx) => idx !== i))} className="text-primary hover:text-primary/70 focus:outline-none" aria-label={`Remove ${tag}`}>
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={inputValue}
        onChange={(e) => setInputValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text')
          if (/[\n,]/.test(text)) { e.preventDefault(); addTags(text) }
        }}
        onBlur={() => inputValue && addTags(inputValue)}
        placeholder={values.length === 0 ? placeholder : 'Add more...'}
        className="min-w-[80px] flex-1 bg-transparent text-sm outline-none"
        aria-label={ariaLabel}
      />
    </div>
  )
}
