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
 * @file query-default-sort — the sort a table's record list opens with.
 *
 * A table can declare it, beside its default columns, in the Next UI hint of its supplemental
 * metadata:
 *
 * ```json
 * "supplementalMetaData": { "nextUi": { "defaultSort": [{ "fieldName": "receivedAt", "isAscending": false }] } }
 * ```
 *
 * Each entry has the shape of an order-by in a query filter (`QFilterOrderBy`). Without a usable
 * declaration the list sorts by primary key, descending, as it always has.
 */

import type { QFilterOrderBy, QTableMetaData } from '@/types'

import { resolveField } from './filter-utils'
import { canSortField } from './secured-data'

/**
 * The sort a table's metadata declares for its record list, validated: an entry is kept when its
 * `fieldName` names a field of the table (or of an exposed join, as `joinTable.field`) that the
 * user may sort by, and its `isAscending` is a boolean or absent (ascending, as for an order-by).
 * A field named twice counts once. Anything else is dropped.
 *
 * @param table - Table metadata.
 * @returns The declared order-bys that can be used; empty when the table declares none.
 */
export function declaredDefaultSort(table: QTableMetaData): QFilterOrderBy[] {
  const hint = (table.supplementalMetaData?.nextUi ?? table.supplementalTableMetaData?.nextUi) as { defaultSort?: unknown } | null | undefined
  const declared = hint && typeof hint === 'object' ? hint.defaultSort : undefined
  if (!Array.isArray(declared)) return []
  const orderBys: QFilterOrderBy[] = []
  for (const entry of declared) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const { fieldName, isAscending } = entry as Record<string, unknown>
    if (typeof fieldName !== 'string' || (isAscending !== undefined && typeof isAscending !== 'boolean')) continue
    if (orderBys.some((orderBy) => orderBy.fieldName === fieldName)) continue
    const field = resolveField(table, fieldName)?.field
    if (!field || !canSortField(field)) continue
    orderBys.push({ fieldName, isAscending: isAscending ?? true })
  }
  return orderBys
}

/**
 * The sort a table's record list opens with, and returns to on a reset: the one the table
 * declares, else its primary key, descending (Material's default).
 *
 * A person's own choice always comes first: a sort in the address, the sort of a saved view, or
 * the sort the browser remembers for the table is used instead of this one.
 *
 * @param table - Table metadata, when loaded.
 * @returns The default order-bys; empty only for a table without a primary key.
 */
export function tableDefaultSort(table: QTableMetaData | undefined): QFilterOrderBy[] {
  if (!table) return []
  const declared = declaredDefaultSort(table)
  if (declared.length > 0) return declared
  return table.primaryKeyField ? [{ fieldName: table.primaryKeyField, isAscending: false }] : []
}
