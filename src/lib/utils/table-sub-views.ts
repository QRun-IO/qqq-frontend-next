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
 * @file table-sub-views — the views of a table's record list that are selected by the query
 * string (`?view=pivot`, `?view=correlation`, `?view=saved&saved=7`) instead of a path.
 *
 * A sub-view replaces the list on the same route, so nothing in the path says it is open. This
 * registry is the one place that does: the record list opens a view only through it, the
 * breadcrumb reads it to show the view as the current page and the table as a link back, and the
 * tests walk it, so a view cannot be added without a label and a way back.
 */

import { EXPLORE_LABELS, EXPLORE_VIEWS } from './data-analysis-explore'

/** The query parameter that names the open sub-view. */
export const TABLE_SUB_VIEW_PARAM = 'view'

/** Name of a sub-view: every explore view, and the saved analysis viewer. */
export type TableSubViewName = (typeof EXPLORE_VIEWS)[number] | 'saved'

/** One sub-view of a table's record list. */
export interface TableSubView {
  /** Value of the `view` parameter. */
  name: TableSubViewName
  /** The breadcrumb's label for the view. */
  label: string
  /** Query parameters that belong to the view (its layout or id), dropped with it on the way back. */
  params: readonly string[]
  /** `data-qqq-id` of the control inside the view that returns to the list. */
  backId: string
}

/**
 * Every sub-view, by name. The key type makes a new explore view a compile error until it is
 * registered here.
 */
export const TABLE_SUB_VIEWS: Record<TableSubViewName, TableSubView> = {
  pivot: { name: 'pivot', label: EXPLORE_LABELS.pivot, params: ['pivot'], backId: 'pivot-back' },
  compare: { name: 'compare', label: EXPLORE_LABELS.compare, params: ['compare'], backId: 'explore-back' },
  correlation: { name: 'correlation', label: EXPLORE_LABELS.correlation, params: ['correlation'], backId: 'explore-back' },
  crosstab: { name: 'crosstab', label: EXPLORE_LABELS.crosstab, params: ['crosstab'], backId: 'explore-back' },
  shift: { name: 'shift', label: EXPLORE_LABELS.shift, params: ['shift'], backId: 'explore-back' },
  saved: { name: 'saved', label: 'Saved analysis', params: ['saved'], backId: 'saved-back' },
}

/** Every parameter a sub-view can own, including `view` itself. */
const SUB_VIEW_PARAMS = [TABLE_SUB_VIEW_PARAM, ...new Set(Object.values(TABLE_SUB_VIEWS).flatMap((view) => view.params))]

/**
 * The sub-view a query string opens, if any. An unknown `view` value opens none (a record page
 * uses `view=tabs` for its own layout).
 *
 * @param search - The query string or its parameters.
 * @returns The sub-view, or undefined when the list itself is shown.
 */
export function tableSubView(search: URLSearchParams | string | null | undefined): TableSubView | undefined {
  const name = new URLSearchParams(search ?? '').get(TABLE_SUB_VIEW_PARAM)
  return name !== null && Object.prototype.hasOwnProperty.call(TABLE_SUB_VIEWS, name) ? TABLE_SUB_VIEWS[name as TableSubViewName] : undefined
}

/**
 * The query string of the list behind a sub-view: the same parameters (filter, sort, page, page
 * size, quick search and anything else) without the view's own.
 *
 * @param search - The current query string or its parameters.
 * @returns The list's query string, with a leading `?` unless it is empty.
 */
export function listSearch(search: URLSearchParams | string | null | undefined): string {
  const params = new URLSearchParams(search ?? '')
  for (const name of SUB_VIEW_PARAMS) params.delete(name)
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}
