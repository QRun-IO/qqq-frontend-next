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

/** @file My Dashboards extension, version 1. State is opaque and belongs to one screen. */
import type { AnalyticalResultData } from '@/components/widgets/AnalyticalResult'
import apiClient from './client'
import { UI_API_EXTENSION, isUiApiExtensionAtLeast } from './ui-api-extensions'

export interface DashboardAction {
  id: string
  label: string
  primary?: boolean
  destructive?: boolean
  confirm?: string
}

export interface DashboardCard extends AnalyticalResultData {
  subtitle?: string
  message?: string
  controlApplied?: boolean
  actions?: DashboardAction[]
}

export interface DashboardField {
  fieldType?: string
  key: string
  label: string
  type: string
  required?: boolean
  value?: string
  options?: { label: string; value: string }[]
}

export interface DashboardScreen {
  view?: string
  asOf?: string
  dashboardId?: string
  title: string
  subtitle?: string
  message?: string
  state: string
  fields?: DashboardField[]
  actions: DashboardAction[]
  cards?: DashboardCard[]
}

type DashboardObject = Record<string, unknown>

/** Check for a JSON object.
 * @param value - Decoded JSON.
 * @returns Whether properties may be read.
 */
function record(value: unknown): value is DashboardObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Check an exact row or column list.
 * @param value - Candidate cells.
 * @returns Whether all cells are strings.
 */
function strings(value: unknown): boolean {
  return Array.isArray(value) && value.every((cell) => typeof cell === 'string')
}

/** Check optional text fields.
 * @param item - Decoded object.
 * @param keys - Text properties.
 * @returns Whether every supplied property contains text.
 */
function optionalStrings(item: DashboardObject, ...keys: string[]): boolean {
  return keys.every((key) => item[key] === undefined || typeof item[key] === 'string')
}

/** Guard action identifiers, labels and confirmation metadata.
 * @param value - Decoded action list.
 * @returns Whether the client can present all actions safely.
 */
function actions(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (action) =>
        record(action) &&
        typeof action.id === 'string' &&
        action.id.length > 0 &&
        typeof action.label === 'string' &&
        optionalStrings(action, 'confirm') &&
        (action.primary === undefined || typeof action.primary === 'boolean') &&
        (action.destructive === undefined || typeof action.destructive === 'boolean')
    )
  )
}

/** Validate the entire screen before replacing the last usable screen or submitting its actions.
 * @param value - Decoded workspace response.
 * @returns Whether the response is safe to render.
 */
function validScreen(value: unknown): value is DashboardScreen {
  if (
    !record(value) ||
    typeof value.state !== 'string' ||
    typeof value.title !== 'string' ||
    !optionalStrings(value, 'subtitle', 'message', 'dashboardId', 'view', 'asOf') ||
    !actions(value.actions)
  )
    return false
  const fields = value.fields === undefined ? [] : value.fields
  const cards = value.cards === undefined ? [] : value.cards
  return (
    Array.isArray(fields) &&
    fields.every(
      (field) =>
        record(field) &&
        typeof field.key === 'string' &&
        typeof field.label === 'string' &&
        typeof field.type === 'string' &&
        optionalStrings(field, 'value', 'fieldType') &&
        (field.required === undefined || typeof field.required === 'boolean') &&
        (field.options === undefined
          ? field.type !== 'choice'
          : Array.isArray(field.options) &&
            field.options.every(
              (option: unknown) =>
                record(option) &&
                typeof option.value === 'string' &&
                typeof option.label === 'string'
            ))
    ) &&
    Array.isArray(cards) &&
    cards.every(
      (card) =>
        record(card) &&
        typeof card.title === 'string' &&
        typeof card.kind === 'string' &&
        optionalStrings(card, 'subtitle', 'message') &&
        (card.controlApplied === undefined || typeof card.controlApplied === 'boolean') &&
        (card.recordLinks === undefined ||
          (card.kind === 'table' &&
            record(card.recordLinks) &&
            typeof card.recordLinks.tableName === 'string' &&
            /^[A-Za-z][A-Za-z0-9_-]*$/.test(card.recordLinks.tableName) &&
            Array.isArray(card.recordLinks.primaryKeys) &&
            strings(card.recordLinks.primaryKeys) &&
            Array.isArray(card.rows) &&
            card.recordLinks.primaryKeys.length === card.rows.length)) &&
        (card.drill === undefined ||
          (record(card.drill) &&
            typeof card.drill.tableName === 'string' &&
            /^[A-Za-z][A-Za-z0-9_-]*$/.test(card.drill.tableName) &&
            (card.drill.rowField === undefined || typeof card.drill.rowField === 'string') &&
            (card.drill.columnField === undefined || typeof card.drill.columnField === 'string') &&
            record(card.drill.filter))) &&
        (card.width === undefined || Number.isInteger(card.width)) &&
        (card.actions === undefined || actions(card.actions)) &&
        (card.columns === undefined || strings(card.columns)) &&
        (card.rows === undefined || (Array.isArray(card.rows) && card.rows.every(strings)))
    )
  )
}

/** Sends one explicit action. Mutations are never automatically retried.
 * @param action - An advertised action identifier, or list to start.
 * @param state - State from the previous response.
 * @param values - Current form values.
 * @param signal - Cancellation when the route changes.
 * @returns The replacement screen.
 */
export async function dashboardStep(
  action: string,
  state: string,
  values: Record<string, string>,
  signal: AbortSignal
) {
  if (!(await isUiApiExtensionAtLeast(UI_API_EXTENSION.dashboards, '1.0.0')))
    throw new Error('My Dashboards is unavailable on this server.')
  const next = await apiClient.post<unknown>(
    '/qbit/dashboards/workspace',
    { action, state, values },
    { signal }
  )
  if (!validScreen(next)) throw new Error('Invalid My Dashboards response.')
  return next
}
