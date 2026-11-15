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
 * @file use-record-query — manages all state for the Record Query page including filters,
 * pagination, sorting, column config, selection, joins, variants and data fetching.
 */

'use client'

import { authorizationFilteredPagination } from '@/lib/utils/query-pagination'
import { isRestricted, sanitizeAccessFilter } from '@/lib/utils/secured-data'
import { toast } from 'sonner'
import { useCallback, useMemo, useReducer, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams, usePathname } from 'next/navigation'

import type {
  QTableMetaData,
  QRecord,
  QQueryFilter,
  QFilterOrderBy,
  QueryJoin,
  QFieldMetaData,
} from '@/types'
import { queryRecords, countRecords, type TableVariant } from '@/lib/api/tables'
import { recordAnalytics } from '@/lib/analytics'
import { queryKeys } from '@/lib/query-client'
import {
  emptyFilter,
  applyPagination,
  serializeFilter,
  deserializeFilter,
  isFilterEmpty,
  buildQuickFilter,
  combineWithQuickFilter,
  prepFilterForBackend,
  hasFilterVariables,
  referencedFieldNames,
  resolveField,
} from '@/lib/utils/filter-utils'
import { isColumnVisible, type ViewState } from '@/lib/utils/saved-view-utils'
import { getDefaultQuickFilterFieldNames, reconcileBasicMode } from '@/lib/utils/quick-filter-utils'
import { defaultColumnVisibility, hasCapability, withReadableExposedJoins, type ColumnPins } from '@/lib/utils/query-columns'
import { DENSITY_STORAGE_KEY, readLegacyColumnState } from '@/lib/utils/query-view-storage'
import { tableDefaultSort } from '@/lib/utils/query-default-sort'
import { useLocalStorage } from '@/lib/hooks/use-local-storage'
import { useColumnConfig } from '@/lib/hooks/use-column-config'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/constants'

// ------------------------------------------------------------------
// Types
// ------------------------------------------------------------------

/** Row density preference for the data grid. */
export type Density = 'compact' | 'standard' | 'comfortable'
export { PAGE_SIZE_OPTIONS }
/** Union of all valid page-size values drawn from the shared constant array. */
export type PageSize = (typeof PAGE_SIZE_OPTIONS)[number]

export type { SavedView } from '@/lib/utils/saved-view-utils'
export { hasCapability }

/**
 * What the selection covers, as in Material's selection menu: the checked rows, every
 * record matching the query, or the first N records matching the query.
 */
export type SelectionMode = 'rows' | 'all' | 'subset'

/**
 * Full reducer state for the Record Query page.
 */
export interface RecordQueryState {
  /** Current 1-based page number. */
  pageNum: number
  /** Number of records per page. */
  pageSize: PageSize
  /** Advanced filter (criteria, sub-filters, boolean operator). */
  userFilter: QQueryFilter
  /** Quick-search text; ANDed with the advanced filter. */
  quickSearchTerm: string
  /** Filter panel mode, persisted in saved views. */
  filterMode: 'basic' | 'advanced'
  /** Quick filters added beyond the table's defaults (basic mode), persisted in saved views. */
  quickFilterFieldNames: string[]
  /** Active sort order. */
  sortOrder: QFilterOrderBy[]
  /** Explicit column visibility (join columns default hidden, base columns default shown). */
  columnVisibility: Record<string, boolean>
  /** Ordered column names; empty means metadata-default order. */
  columnOrder: string[]
  /** Column pixel widths. */
  columnWidths: Record<string, number>
  /** Pinned columns; null pins the first column (Material pins the primary key by default). */
  columnPins: ColumnPins | null
  /** Row selection keyed by primary key string. */
  rowSelection: Record<string, boolean>
  /** Which records the selection covers. */
  selectionMode: SelectionMode
  /** Size of a "first N" subset selection. */
  subsetSize: number | null
  /** Whether the column-configuration panel is open. */
  columnConfigOpen: boolean
  /** Whether the filter panel is open. */
  filterPanelOpen: boolean
}

/**
 * Discriminated union of all actions the record query reducer accepts.
 */
export type RecordQueryAction =
  | { type: 'SET_PAGE'; pageNum: number }
  | { type: 'SET_PAGE_SIZE'; pageSize: PageSize }
  | { type: 'SET_USER_FILTER'; filter: QQueryFilter }
  | { type: 'SET_QUICK_SEARCH'; term: string }
  | { type: 'SET_FILTER_MODE'; mode: 'basic' | 'advanced' }
  | { type: 'SET_QUICK_FILTER_FIELDS'; fieldNames: string[] }
  | { type: 'SET_SORT'; sortOrder: QFilterOrderBy[] }
  | { type: 'SET_COLUMN_VISIBILITY'; visibility: Record<string, boolean> }
  | { type: 'TOGGLE_COLUMN'; fieldName: string }
  | { type: 'SET_COLUMN_ORDER'; order: string[] }
  | { type: 'SET_COLUMN_WIDTH'; fieldName: string; width: number }
  | { type: 'SET_COLUMN_PINS'; pins: ColumnPins | null }
  | { type: 'SET_ROW_SELECTION'; selection: Record<string, boolean> }
  | { type: 'SET_SELECTION_MODE'; mode: SelectionMode; subsetSize?: number | null }
  | { type: 'CLEAR_ROW_SELECTION' }
  | { type: 'TOGGLE_COLUMN_CONFIG' }
  | { type: 'SET_COLUMN_CONFIG_OPEN'; open: boolean }
  | { type: 'TOGGLE_FILTER_PANEL' }
  | { type: 'RESET_FILTER' }
  | { type: 'APPLY_VIEW'; view: ViewState }
  | { type: 'RESTORE_URL'; url: UrlQueryState }

/** The part of the query state the address carries: `page`, `pageSize`, `filter` (with a non-default sort) and `q`. */
export interface UrlQueryState {
  pageNum: number
  pageSize: PageSize
  userFilter: QQueryFilter
  sortOrder: QFilterOrderBy[]
  quickSearchTerm: string
}

/**
 * Reads the query state an address carries, the inverse of the hook's URL sync.
 *
 * @param params - The address' query parameters.
 * @param fallbackPageSize - Page size when the address names none (the sync omits the default).
 * @param defaultSort - Sort when the filter carries none (the sync omits the default).
 * @param fallbackFilter - Filter when the address carries none; an empty filter by default.
 * @returns The state.
 */
export function readUrlQueryState(params: URLSearchParams, fallbackPageSize: PageSize, defaultSort: QFilterOrderBy[], fallbackFilter?: QQueryFilter | null): UrlQueryState {
  const pageSizeParam = Number(params.get('pageSize'))
  const pageSize: PageSize = (PAGE_SIZE_OPTIONS as readonly unknown[]).includes(pageSizeParam) ? pageSizeParam as PageSize : fallbackPageSize
  const filterParam = params.get('filter')
  const filter = filterParam ? deserializeFilter(filterParam, pageSize) : fallbackFilter ?? emptyFilter(pageSize)
  const pageParam = parseInt(params.get('page') ?? '', 10)
  return {
    pageNum: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    pageSize,
    userFilter: { ...filter, orderBys: [] },
    sortOrder: filter.orderBys?.length ? filter.orderBys : defaultSort,
    quickSearchTerm: params.get('q') ?? '',
  }
}

/**
 * Pure reducer for `RecordQueryState`. Any change to the result set returns to page 1.
 *
 * @param state - Current state snapshot.
 * @param action - Dispatched action describing the transition.
 * @returns New state.
 */
function recordQueryReducer(state: RecordQueryState, action: RecordQueryAction): RecordQueryState {
  switch (action.type) {
    case 'SET_PAGE':
      return { ...state, pageNum: action.pageNum }
    case 'SET_PAGE_SIZE':
      return { ...state, pageSize: action.pageSize, pageNum: 1 }
    case 'SET_USER_FILTER':
      return { ...state, userFilter: action.filter, pageNum: 1 }
    case 'SET_QUICK_SEARCH':
      return { ...state, quickSearchTerm: action.term, pageNum: 1 }
    case 'SET_FILTER_MODE':
      return { ...state, filterMode: action.mode }
    case 'SET_QUICK_FILTER_FIELDS':
      return { ...state, quickFilterFieldNames: action.fieldNames }
    case 'SET_SORT':
      return { ...state, sortOrder: action.sortOrder, pageNum: 1 }
    case 'SET_COLUMN_VISIBILITY':
      return { ...state, columnVisibility: action.visibility }
    case 'TOGGLE_COLUMN':
      return {
        ...state,
        columnVisibility: { ...state.columnVisibility, [action.fieldName]: !isColumnVisible(action.fieldName, state.columnVisibility) },
      }
    case 'SET_COLUMN_ORDER':
      return { ...state, columnOrder: action.order }
    case 'SET_COLUMN_WIDTH':
      return { ...state, columnWidths: { ...state.columnWidths, [action.fieldName]: action.width } }
    case 'SET_COLUMN_PINS':
      return { ...state, columnPins: action.pins }
    case 'SET_ROW_SELECTION':
      return { ...state, rowSelection: action.selection, selectionMode: 'rows', subsetSize: null }
    case 'SET_SELECTION_MODE':
      return { ...state, selectionMode: action.mode, subsetSize: action.mode === 'subset' ? action.subsetSize ?? null : null }
    case 'CLEAR_ROW_SELECTION':
      return { ...state, rowSelection: {}, selectionMode: 'rows', subsetSize: null }
    case 'TOGGLE_COLUMN_CONFIG':
      return { ...state, columnConfigOpen: !state.columnConfigOpen }
    case 'SET_COLUMN_CONFIG_OPEN':
      return { ...state, columnConfigOpen: action.open }
    case 'TOGGLE_FILTER_PANEL':
      return { ...state, filterPanelOpen: !state.filterPanelOpen }
    case 'RESET_FILTER':
      return { ...state, userFilter: emptyFilter(state.pageSize), quickSearchTerm: '', pageNum: 1 }
    case 'APPLY_VIEW':
      return {
        ...state,
        userFilter: { ...action.view.userFilter, skip: 0, limit: action.view.pageSize as PageSize },
        sortOrder: action.view.sortOrder,
        columnVisibility: action.view.columnVisibility,
        columnOrder: action.view.columnOrder,
        columnWidths: action.view.columnWidths,
        columnPins: action.view.columnPins ?? null,
        pageSize: action.view.pageSize as PageSize,
        filterMode: action.view.filterMode,
        quickFilterFieldNames: action.view.quickFilterFieldNames ?? [],
        pageNum: 1,
        quickSearchTerm: '',
        rowSelection: {},
        selectionMode: 'rows',
        subsetSize: null,
      }
    case 'RESTORE_URL': {
      // The address is the source here (a history step), so the page is kept, not reset.
      const { url } = action
      const unchanged = state.pageNum === url.pageNum && state.pageSize === url.pageSize && state.quickSearchTerm === url.quickSearchTerm
        && JSON.stringify(state.userFilter) === JSON.stringify(url.userFilter) && JSON.stringify(state.sortOrder) === JSON.stringify(url.sortOrder)
      return unchanged ? state : { ...state, ...url }
    }
    default:
      return state
  }
}

/** Actions after which basic mode is checked against the filter again. */
const BASIC_MODE_ACTIONS: ReadonlySet<RecordQueryAction['type']> = new Set(['SET_USER_FILTER', 'SET_FILTER_MODE', 'APPLY_VIEW', 'RESET_FILTER', 'RESTORE_URL'])

/**
 * Keeps basic mode consistent with the filter (Material's
 * `ensureAllFilterCriteriaAreActiveQuickFilters`): a filter basic mode cannot show switches to
 * advanced (so choosing basic for it does nothing), and in basic mode every field with a
 * condition is a quick filter.
 *
 * @param state - A state.
 * @param table - Table metadata.
 * @param defaults - The table's default quick-filter fields.
 * @returns The state, adjusted when needed.
 */
export function reconcileState(state: RecordQueryState, table: QTableMetaData | undefined, defaults: readonly string[]): RecordQueryState {
  if (!table) return state
  const reconciled = reconcileBasicMode(table, state.userFilter, { mode: state.filterMode, quickFilterFieldNames: state.quickFilterFieldNames }, defaults)
  if (reconciled.mode === state.filterMode && reconciled.quickFilterFieldNames === state.quickFilterFieldNames) return state
  return { ...state, filterMode: reconciled.mode, quickFilterFieldNames: reconciled.quickFilterFieldNames }
}

/**
 * The record query reducer with basic mode kept consistent after filter and mode changes.
 *
 * @param table - Table metadata.
 * @param defaults - The table's default quick-filter fields.
 * @returns The reducer.
 */
export function basicModeReducer(table: QTableMetaData | undefined, defaults: readonly string[]) {
  return (state: RecordQueryState, action: RecordQueryAction): RecordQueryState => {
    const next = recordQueryReducer(state, action)
    return BASIC_MODE_ACTIONS.has(action.type) ? reconcileState(next, table, defaults) : next
  }
}

/**
 * Reads a stored value, tolerating missing storage and bad JSON.
 *
 * @param key - The localStorage key.
 * @param accept - Validates the parsed value.
 * @returns The value, or undefined.
 */
function readStored<T>(key: string, accept: (value: unknown) => value is T): T | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    const item = localStorage.getItem(key)
    const parsed: unknown = item === null ? undefined : JSON.parse(item)
    return accept(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

// ------------------------------------------------------------------
// Hook
// ------------------------------------------------------------------

/**
 * Configuration options for `useRecordQuery`.
 */
interface UseRecordQueryOptions {
  /** Backend table name used for API calls and localStorage keys. */
  tableName: string
  /** Table metadata from the backend; the hook is disabled until this is defined. */
  tableMetaData: QTableMetaData | undefined
  /** All-table metadata used to check read permissions along exposed join paths. */
  allTables: Record<string, QTableMetaData> | undefined
  /** Default number of rows per page (Material: 50). */
  initialPageSize?: PageSize
  /**
   * The view to start from (a remembered or saved view). The URL's filter, search and paging
   * still win over it; its columns apply either way, as Material keeps them for a filter link.
   */
  initialView?: ViewState | null
  /** Selected backend variant (tables whose backend uses variants); queries wait for one. */
  tableVariant?: TableVariant | null
  /** Hold all queries (for example while a saved view is loading). */
  paused?: boolean
}

/**
 * Manages all state for the Record Query page. State is hydrated from URL search params on
 * mount and synced back to the URL on every change so queries are shareable. Column state is
 * persisted to localStorage per table.
 *
 * @param options - Configuration including table name, metadata, page size and variant.
 * @returns Grouped state and actions: `pagination`, `filter`, `columns`, `selection`, `data`,
 *   `joins`, `density`, `viewState`/`applyView` for saved views, and `restoreFromUrl` for history steps.
 */
export function useRecordQuery({
  tableName,
  tableMetaData,
  allTables,
  initialPageSize = DEFAULT_PAGE_SIZE,
  initialView = null,
  tableVariant = null,
  paused = false,
}: UseRecordQueryOptions) {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // Material keeps one density for every table
  const [storedDensity, setDensity] = useLocalStorage<Density>(DENSITY_STORAGE_KEY, 'standard')
  const density: Density = (['compact', 'standard', 'comfortable'] as const).includes(storedDensity) ? storedDensity : 'standard'

  /**
   * The sort the list opens with and resets to: the one the table's metadata declares
   * (`supplementalMetaData.nextUi.defaultSort`), else Material's default, primary key descending.
   * Keyed by its content, so reloaded metadata that declares the same sort changes nothing.
   */
  const defaultSortKey = JSON.stringify(tableDefaultSort(tableMetaData))
  const defaultSort = useMemo<QFilterOrderBy[]>(() => JSON.parse(defaultSortKey) as QFilterOrderBy[], [defaultSortKey])
  /** Quick filters every user sees in basic mode (Material defaultQuickFilterFieldNames, else T1 fields). */
  const defaultQuickFilterFieldNames = useMemo(() => (tableMetaData ? getDefaultQuickFilterFieldNames(tableMetaData) : []), [tableMetaData])
  const filterModeKey = `qqq-${tableName}-filter-mode`
  const quickFilterFieldsKey = `qqq-${tableName}-quick-filter-fields`

  // ------------------------------------------------------------------
  // Initial state — hydrate from URL params (read once on mount via ref)
  // ------------------------------------------------------------------
  const initialStateRef = useRef<RecordQueryState | null>(null)
  if (!initialStateRef.current) {
    const isPageSize = (value: unknown): value is PageSize => (PAGE_SIZE_OPTIONS as readonly unknown[]).includes(value)
    const viewPageSize: PageSize = isPageSize(initialView?.pageSize) ? initialView.pageSize : initialPageSize
    const pageSize: PageSize = isPageSize(Number(searchParams.get('pageSize'))) ? Number(searchParams.get('pageSize')) as PageSize : viewPageSize
    const viewFilter = initialView ? { ...initialView.userFilter, orderBys: initialView.sortOrder, skip: 0, limit: pageSize } : null
    const fromUrl = readUrlQueryState(new URLSearchParams(searchParams.toString()), viewPageSize, defaultSort, viewFilter)
    // the mode and added quick filters are remembered per table (Material keeps them in the stored view)
    const storedMode = readStored(filterModeKey, (v): v is 'basic' | 'advanced' => v === 'basic' || v === 'advanced')
    const storedQuickFilters = readStored(quickFilterFieldsKey, (v): v is string[] => Array.isArray(v) && v.every((name) => typeof name === 'string'))
    // Columns: the view's, else what earlier versions stored per table
    const legacy = initialView ? null : readLegacyColumnState(tableName)
    initialStateRef.current = reconcileState({
      ...fromUrl,
      filterMode: initialView?.filterMode ?? storedMode ?? 'basic',
      quickFilterFieldNames: (initialView?.quickFilterFieldNames ?? storedQuickFilters ?? []).filter((name) => Boolean(tableMetaData && resolveField(tableMetaData, name))),
      columnVisibility: initialView?.columnVisibility ?? legacy?.columnVisibility ?? (tableMetaData ? defaultColumnVisibility(tableMetaData) : {}),
      columnOrder: initialView?.columnOrder ?? legacy?.columnOrder ?? [],
      columnWidths: initialView?.columnWidths ?? legacy?.columnWidths ?? {},
      columnPins: initialView?.columnPins ?? null,
      rowSelection: {},
      selectionMode: 'rows',
      subsetSize: null,
      columnConfigOpen: false,
      filterPanelOpen: false,
    }, tableMetaData, defaultQuickFilterFieldNames)
  }

  const reducer = useMemo(() => basicModeReducer(tableMetaData, defaultQuickFilterFieldNames), [tableMetaData, defaultQuickFilterFieldNames])
  const [state, dispatch] = useReducer(reducer, initialStateRef.current)
  const columns = useColumnConfig(state, dispatch)

  // remember the mode and added quick filters for this table
  useEffect(() => {
    try {
      localStorage.setItem(filterModeKey, JSON.stringify(state.filterMode))
      localStorage.setItem(quickFilterFieldsKey, JSON.stringify(state.quickFilterFieldNames))
    } catch {
      // persistence is best-effort
    }
  }, [filterModeKey, quickFilterFieldsKey, state.filterMode, state.quickFilterFieldNames])

  // ------------------------------------------------------------------
  // Sync state to URL params (filter includes a non-default sort)
  // ------------------------------------------------------------------
  const sortIsDefault = JSON.stringify(state.sortOrder) === JSON.stringify(defaultSort)
  useEffect(() => {
    // Keep parameters this hook does not manage (for example the `from` back link)
    const params = new URLSearchParams(window.location.search)
    for (const key of ['page', 'pageSize', 'filter', 'q']) params.delete(key)
    if (state.pageNum > 1) params.set('page', String(state.pageNum))
    if (state.pageSize !== initialPageSize) params.set('pageSize', String(state.pageSize))
    if (!isFilterEmpty(state.userFilter) || !sortIsDefault) {
      params.set('filter', serializeFilter({ ...state.userFilter, orderBys: sortIsDefault ? [] : state.sortOrder }))
    }
    if (state.quickSearchTerm) params.set('q', state.quickSearchTerm)
    const newSearch = params.toString()
    if (newSearch !== window.location.search.slice(1)) {
      // Next preserves its history state and syncs useSearchParams without an RSC navigation.
      // The address bar must be current before reload can interrupt an in-flight query.
      window.history.replaceState(null, '', `${pathname}${newSearch ? `?${newSearch}` : ''}${window.location.hash}`)
    }
  }, [state.pageNum, state.pageSize, state.userFilter, state.sortOrder, state.quickSearchTerm, sortIsDefault, pathname, initialPageSize])

  // ------------------------------------------------------------------
  // Joins: only the exposed joins the visible columns, criteria or sort use
  // ------------------------------------------------------------------
  const readableExposedJoins = useMemo(() => tableMetaData && allTables
    ? withReadableExposedJoins(tableMetaData, allTables).exposedJoins ?? []
    : [], [tableMetaData, allTables])

  const visibleJoinColumns = useMemo(() => Object.entries(state.columnVisibility).filter(([name, visible]) => visible && name.includes('.')).map(([name]) => name), [state.columnVisibility])

  const activeJoinTables = useMemo(() => {
    const used = new Set<string>()
    for (const name of [...visibleJoinColumns, ...referencedFieldNames({ ...state.userFilter, orderBys: state.sortOrder })]) {
      const dot = name.indexOf('.')
      if (dot > 0) used.add(name.slice(0, dot))
    }
    return used
  }, [visibleJoinColumns, state.userFilter, state.sortOrder])

  const activeExposedJoins = useMemo(() => readableExposedJoins.filter((j) => activeJoinTables.has(j.joinTable!.name)), [readableExposedJoins, activeJoinTables])

  const joins: QueryJoin[] | undefined = activeExposedJoins.length
    ? activeExposedJoins.map((exposedJoin): QueryJoin => ({
        joinTable: exposedJoin.joinTable!.name,
        select: true,
        type: 'LEFT',
        ...(exposedJoin.joinPath?.length === 1 && exposedJoin.joinPath[0].name ? { joinName: exposedJoin.joinPath[0].name } : {}),
      }))
    : undefined
  /** A many-side join can repeat base records, so the count also asks for the distinct count. */
  const includeDistinct = activeExposedJoins.some((j) => j.isMany)

  // ------------------------------------------------------------------
  // Filters sent to the backend
  // ------------------------------------------------------------------
  const fieldFor = useCallback((fieldName: string): QFieldMetaData | undefined => (tableMetaData ? resolveField(tableMetaData, fieldName)?.field : undefined), [tableMetaData])

  const accessFilter = useMemo(() => tableMetaData ? sanitizeAccessFilter({ ...state.userFilter, orderBys: state.sortOrder }, fieldFor) : { ...state.userFilter, orderBys: state.sortOrder }, [tableMetaData, state.userFilter, state.sortOrder, fieldFor])
  const removedAccessCriteria = JSON.stringify(accessFilter) !== JSON.stringify({ ...state.userFilter, orderBys: state.sortOrder })
  useEffect(() => {
    if (!removedAccessCriteria) return
    toast.info('Some filters or sorts were removed because your field access has changed.', { id: 'secured-data-filter-cleanup' })
    dispatch({ type: 'SET_USER_FILTER', filter: { ...accessFilter, orderBys: [] } })
    dispatch({ type: 'SET_SORT', sortOrder: accessFilter.orderBys ?? [] })
  }, [removedAccessCriteria, accessFilter])

  const quickFilter = useMemo<QQueryFilter | null>(() => {
    if (!state.quickSearchTerm.trim() || !tableMetaData) return null
    const visible = Object.values(tableMetaData.fields).filter((f) => !f.isHidden && !isRestricted(f) && isColumnVisible(f.name, state.columnVisibility)).map((f) => f.name)
    const types = Object.fromEntries(Object.values(tableMetaData.fields).map((f) => [f.name, f.type]))
    const quick = buildQuickFilter(state.quickSearchTerm, visible, types, state.pageSize)
    return quick.criteria.length ? quick : null
  }, [state.quickSearchTerm, tableMetaData, state.columnVisibility, state.pageSize])

  /** Criteria, quick search and sort, prepared for the backend, without paging. */
  const baseFilter = useMemo<QQueryFilter>(() => {
    const combined = combineWithQuickFilter(accessFilter, quickFilter)
    return prepFilterForBackend(combined, fieldFor)
  }, [accessFilter, quickFilter, fieldFor])

  const effectiveFilter = useMemo<QQueryFilter>(() => applyPagination(baseFilter, state.pageNum, state.pageSize), [baseFilter, state.pageNum, state.pageSize])
  const countFilter = useMemo<QQueryFilter>(() => ({ ...baseFilter, skip: 0, limit: 0, orderBys: [] }), [baseFilter])

  // ------------------------------------------------------------------
  // Queries
  // ------------------------------------------------------------------
  const canQuery = hasCapability(tableMetaData, 'TABLE_QUERY')
  const authorizationFiltered = authorizationFilteredPagination(tableMetaData)
  const canCount = !authorizationFiltered && hasCapability(tableMetaData, 'TABLE_COUNT')
  const needsVariant = Boolean(tableMetaData?.usesVariants) && !tableVariant
  const hasVariables = hasFilterVariables(state.userFilter)
  const enabled = Boolean(tableMetaData && allTables) && canQuery && !needsVariant && !paused && !hasVariables
  const variantKey = tableVariant ? `${tableVariant.type}:${tableVariant.id}` : null

  const recordsQuery = useQuery({
    queryKey: [
      ...queryKeys.tableRecords(tableName),
      'query',
      JSON.stringify(effectiveFilter),
      JSON.stringify(joins ?? null),
      variantKey,
    ],
    queryFn: () => {
      // Material records every query run (QRun-IO/qqq#730)
      recordAnalytics({ category: 'tableEvents', action: 'query', label: tableMetaData?.label })
      return queryRecords(tableName, {
        filter: effectiveFilter,
        joins,
        ...(tableVariant ? { tableVariant } : {}),
      })
    },
    // Revalidate on every mount: other users may have changed the rows (cached rows show meanwhile).
    staleTime: 0,
    placeholderData: (prev) => prev,
    enabled,
  })

  const countQuery = useQuery({
    queryKey: [
      ...queryKeys.tableRecords(tableName),
      'count',
      JSON.stringify(countFilter),
      JSON.stringify(joins ?? null),
      variantKey,
      includeDistinct,
    ],
    queryFn: () =>
      countRecords(
        tableName,
        {
          filter: countFilter,
          joins,
          ...(tableVariant ? { tableVariant } : {}),
        },
        includeDistinct
      ),
    // Revalidate on every mount: other users may have changed the rows (cached rows show meanwhile).
    staleTime: 0,
    placeholderData: (prev) => prev,
    enabled: enabled && canCount,
  })

  const records = useMemo<QRecord[]>(() => hasVariables ? [] : recordsQuery.data?.records ?? [], [hasVariables, recordsQuery.data?.records])
  /** Total matching rows, or null when the table cannot count. */
  const totalCount: number | null = canCount ? hasVariables ? 0 : countQuery.data?.count ?? 0 : null
  const distinctCount: number | null = canCount && includeDistinct && !hasVariables ? countQuery.data?.distinctCount ?? null : null
  const totalPages = totalCount === null
    ? state.pageNum + (authorizationFiltered || records.length >= state.pageSize ? 1 : 0)
    : Math.max(1, Math.ceil(totalCount / state.pageSize))
  const isLoading = enabled && (recordsQuery.isLoading || (canCount && countQuery.isLoading))
  // A failed count keeps the rows (Material shows its own "count" alert)
  const isError = !hasVariables && recordsQuery.isError
  /** Whether the count for the current query is still being computed (Material "Counting..."). */
  const isCounting = enabled && canCount && (countQuery.isLoading || countQuery.isPlaceholderData)

  // ------------------------------------------------------------------
  // Selection
  // ------------------------------------------------------------------
  // Row ids are primary keys; a repeated key (many-side join) carries a "#n" suffix
  const selectedRecordIds = useMemo<(string | number)[]>(() => [...new Set(Object.entries(state.rowSelection)
    .filter(([id, selected]) => selected && !id.startsWith('row-'))
    .map(([id]) => id.replace(/#\d+$/, '')))]
    .map((id): string | number => {
      const numId = Number(id)
      return Number.isFinite(numId) && String(numId) === id ? numId : id
    }), [state.rowSelection])
  const matchingCount = distinctCount ?? totalCount
  const selectionCount = state.selectionMode === 'all'
    ? matchingCount ?? 0
    : state.selectionMode === 'subset'
      ? Math.min(state.subsetSize ?? 0, matchingCount ?? state.subsetSize ?? 0)
      : selectedRecordIds.length
  /** Filter describing the selection when it is "all" or "first N" (no page skip; subset limit). */
  const selectionFilter = useMemo<QQueryFilter | null>(() => {
    if (state.selectionMode === 'rows') return null
    const { skip: _skip, limit: _limit, ...rest } = baseFilter
    void _skip
    void _limit
    return (state.selectionMode === 'subset' ? { ...rest, skip: 0, limit: state.subsetSize ?? 0 } : { ...rest, skip: 0 }) as QQueryFilter
  }, [state.selectionMode, state.subsetSize, baseFilter])

  // ------------------------------------------------------------------
  // Action dispatchers
  // ------------------------------------------------------------------
  const setPage = useCallback((pageNum: number) => dispatch({ type: 'SET_PAGE', pageNum }), [])
  const setPageSize = useCallback((pageSize: PageSize) => dispatch({ type: 'SET_PAGE_SIZE', pageSize }), [])
  const setUserFilter = useCallback((filter: QQueryFilter) => dispatch({ type: 'SET_USER_FILTER', filter }), [])
  const setQuickSearch = useCallback((term: string) => dispatch({ type: 'SET_QUICK_SEARCH', term }), [])
  const setFilterMode = useCallback((mode: 'basic' | 'advanced') => dispatch({ type: 'SET_FILTER_MODE', mode }), [])
  const setQuickFilterFieldNames = useCallback((fieldNames: string[]) => dispatch({ type: 'SET_QUICK_FILTER_FIELDS', fieldNames }), [])
  const setSort = useCallback((sortOrder: QFilterOrderBy[]) => dispatch({ type: 'SET_SORT', sortOrder: sortOrder.length ? sortOrder : defaultSort }), [defaultSort])
  const setRowSelection = useCallback((selection: Record<string, boolean>) => dispatch({ type: 'SET_ROW_SELECTION', selection }), [])
  const setSelectionMode = useCallback((mode: SelectionMode, subsetSize?: number | null) => dispatch({ type: 'SET_SELECTION_MODE', mode, subsetSize }), [])
  const clearRowSelection = useCallback(() => dispatch({ type: 'CLEAR_ROW_SELECTION' }), [])
  const toggleFilterPanel = useCallback(() => dispatch({ type: 'TOGGLE_FILTER_PANEL' }), [])
  const resetFilter = useCallback(() => dispatch({ type: 'RESET_FILTER' }), [])
  const applyView = useCallback((view: ViewState) => dispatch({ type: 'APPLY_VIEW', view }), [])
  /**
   * Takes the filter, sort, quick search, page and page size from an address the browser moved to
   * (Back or Forward). Only a history step calls it: the hook's own changes go the other way.
   */
  const restoreFromUrl = useCallback(
    (search: string) => dispatch({ type: 'RESTORE_URL', url: readUrlQueryState(new URLSearchParams(search), initialPageSize, defaultSort) }),
    [initialPageSize, defaultSort]
  )

  const viewState = useMemo<ViewState>(() => ({
    userFilter: state.userFilter,
    sortOrder: state.sortOrder,
    columnVisibility: state.columnVisibility,
    columnOrder: state.columnOrder,
    columnWidths: state.columnWidths,
    columnPins: state.columnPins,
    pageSize: state.pageSize,
    filterMode: state.filterMode,
    quickFilterFieldNames: state.quickFilterFieldNames,
  }), [state.userFilter, state.sortOrder, state.columnVisibility, state.columnOrder, state.columnWidths, state.columnPins, state.pageSize, state.filterMode, state.quickFilterFieldNames])

  return {
    pagination: {
      pageNum: state.pageNum,
      pageSize: state.pageSize,
      totalCount,
      distinctCount,
      totalPages,
      isCounting,
      setPage,
      setPageSize,
    },
    filter: {
      userFilter: state.userFilter,
      quickSearchTerm: state.quickSearchTerm,
      filterMode: state.filterMode,
      quickFilterFieldNames: state.quickFilterFieldNames,
      defaultQuickFilterFieldNames,
      filterPanelOpen: state.filterPanelOpen,
      sortOrder: state.sortOrder,
      defaultSort,
      effectiveFilter,
      baseFilter,
      hasVariables,
      setUserFilter,
      setQuickSearch,
      setFilterMode,
      setQuickFilterFieldNames,
      setSort,
      resetFilter,
      toggleFilterPanel,
    },
    columns,
    selection: {
      rowSelection: state.rowSelection,
      selectedRecordIds,
      selectionMode: state.selectionMode,
      subsetSize: state.subsetSize,
      selectionCount,
      selectionFilter,
      setRowSelection,
      setSelectionMode,
      clearRowSelection,
    },
    data: {
      records,
      isLoading,
      isFetching: !hasVariables && recordsQuery.isFetching,
      isError,
      error: hasVariables ? null : recordsQuery.error,
      countError: canCount && !hasVariables && !recordsQuery.isError ? countQuery.error : null,
      canQuery,
      canCount,
      needsVariant,
    },
    joins,
    density,
    setDensity,
    viewState,
    applyView,
    restoreFromUrl,
  }
}
