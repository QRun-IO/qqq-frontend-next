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
import apiClient from './client'
import { UI_API_EXTENSION, isUiApiExtensionAtLeast } from './ui-api-extensions'

export interface DashboardAction {
  id: string
  label: string
  primary?: boolean
  destructive?: boolean
  confirm?: string
}

export interface DashboardCard {
  title: string
  subtitle?: string
  message?: string
  kind: string
  width?: number
  rows?: string[][]
  columns?: string[]
  actions?: DashboardAction[]
}

interface DashboardField {
  key: string
  label: string
  type: string
  required?: boolean
  value?: string
  options?: { label: string; value: string }[]
}

export interface DashboardScreen {
  title: string
  subtitle?: string
  message?: string
  state: string
  fields?: DashboardField[]
  actions: DashboardAction[]
  cards?: DashboardCard[]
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
  return apiClient.post<DashboardScreen>(
    '/qbit/dashboards/workspace',
    { action, state, values },
    { signal }
  )
}
