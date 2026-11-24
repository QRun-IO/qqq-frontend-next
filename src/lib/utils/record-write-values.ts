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
 * @file record-write-values — the one place that decides which values of a record this client
 * sends. A field the table's metadata marks not editable (`isEditable: false`) is never sent,
 * whatever put a value for it in a form: a preset, a link, a form adjuster, a field rule, a
 * widget, or the form library itself. The record write functions (`insertRecord`,
 * `updateRecord`) and the association records sent with them take only {@link SendableValues},
 * which only this module makes, so a write cannot be built around it
 * (`record-write-contract.test.ts` checks the rest).
 */

import type { QFieldMetaData } from '@/types'
import { isRestricted } from './secured-data'

/** What the rule reads of a field (a widget's description of a child field may leave any of it out). */
type WriteField = Partial<Pick<QFieldMetaData, 'isEditable' | 'accessTier' | 'label' | 'defaultValue'>>

/** What the rule reads of a table: the server's field metadata and the name of its key. */
export interface WriteTable {
  /** The table's label, for a message that names it. */
  label?: string
  /** The table's fields as the server describes them (not as a form adjuster changed them). */
  fields: Record<string, WriteField | undefined>
  /** The primary key field, kept only where {@link SendableOptions.keepPrimaryKey} asks. */
  primaryKeyField?: string
  /**
   * For the records of an association, the fields that join a record to the parent it is sent
   * with, as far as the widget that manages them knows: the server sets those itself.
   */
  joinFields?: readonly string[]
}

declare const SENDABLE: unique symbol

/** Record values that passed {@link sendableValues}; the record write functions take nothing else. */
export type SendableValues = Record<string, unknown> & { readonly [SENDABLE]: true }

/** A record sent with its parent, and the records sent with it in turn. */
export interface SendableRecordInput {
  /** The record's values, already held to the rule. */
  values: SendableValues
  /** Child records by association name. */
  associatedRecords?: Record<string, SendableRecordInput[]>
}

/** Options of {@link sendableValues}. */
export interface SendableOptions {
  /**
   * Keep the primary key although it is not editable: a child record sent with its parent names
   * itself by its key, and a record whose key is its declared link to a parent is created with
   * it. The server does not hold the primary key to the rule.
   */
  keepPrimaryKey?: boolean
}

/**
 * Whether the table's metadata marks a field not editable.
 *
 * @param field - Field metadata; a name the table does not describe is not held to the rule.
 * @returns `true` only for a described field with `isEditable: false`.
 */
export function isNotEditable(field: Partial<Pick<QFieldMetaData, 'isEditable'>> | undefined): boolean {
  return field !== undefined && field.isEditable === false
}

/**
 * The values of a record that may be sent: every field the table marks not editable is left
 * out, and so is every restricted (masked or revealable) field. Names the table does not
 * describe pass, as before.
 *
 * @param table - The server's metadata of the table the values belong to.
 * @param values - Values by field name, from wherever they came.
 * @param options - See {@link SendableOptions}.
 * @returns The values to send.
 */
export function sendableValues(table: WriteTable, values: Record<string, unknown>, options: SendableOptions = {}): SendableValues {
  return Object.fromEntries(Object.entries(values).filter(([name]) => {
    const field = table.fields[name]
    if (isRestricted(field)) return false
    if (options.keepPrimaryKey && name === table.primaryKeyField) return true
    return !isNotEditable(field)
  })) as SendableValues
}

/**
 * Whether a value is no value: unset, or the empty text of an untouched input. The server takes
 * such a value for a field that is not editable; it stores nothing for it.
 *
 * @param value - A form or record value.
 * @returns `true` for undefined, null and empty text.
 */
export function isBlankValue(value: unknown): boolean {
  return value === undefined || value === null || value === ''
}

/** Options of {@link unsavableFields} and {@link createRefusal}. */
export interface CarriedOptions {
  /**
   * Fields the server sets itself for this record whatever is sent, so nothing has to carry them:
   * the fields that join a child to the parent it is sent with.
   */
  serverSets?: readonly string[]
}

/**
 * The fields for which a new record would have to carry a value that a person may not set: the
 * table marks them not editable and the value is neither blank nor the field's own default (the
 * two a server accepts for such a field). The primary key is never one of them: the server does
 * not hold it to the rule, and a record opened with its key is created with it.
 *
 * @param table - The server's metadata of the table the record is created in.
 * @param carried - The values the record is to be created with, by field name.
 * @param options - See {@link CarriedOptions}.
 * @returns The names of those fields, in the order of `carried`.
 */
export function unsavableFields(table: WriteTable, carried: Record<string, unknown>, options: CarriedOptions = {}): string[] {
  return Object.keys(carried).filter((name) => {
    const field = table.fields[name]
    if (!isNotEditable(field) || name === table.primaryKeyField || options.serverSets?.includes(name)) return false
    const value = carried[name]
    return !isBlankValue(value) && String(value) !== String(field?.defaultValue ?? '')
  })
}

/**
 * Field labels as a subject and its verb: `Order is`, `Order and Client are`.
 *
 * @param table - The table the fields belong to.
 * @param names - Field names.
 * @returns The labels (the name where a field has none) and `is` or `are`.
 */
export function fieldsAre(table: WriteTable, names: readonly string[]): string {
  const labels = names.map((name) => table.fields[name]?.label || name)
  const list = labels.length <= 2 ? labels.join(' and ') : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
  return `${list} ${labels.length === 1 ? 'is' : 'are'}`
}

/**
 * The one decision every way of creating a record asks before it offers the create and again
 * before it sends it: a link with `defaultValues`, "Add new" on a child list, "+ Add" on an
 * association panel, a row added to a list edited inside its parent's form, quick create and
 * copy. A create that would have to carry a value for a field that is not editable is refused
 * with the reason; it is never sent without that value (the record would belong to nothing) and
 * never with it (the server refuses it).
 *
 * @param table - The server's metadata of the table the record is created in, with its label.
 * @param carried - The values the record is to be created with (presets, a parent's key, values
 *   copied from a parent), by field name.
 * @param options - See {@link CarriedOptions}.
 * @returns Why the create is refused (`Order Line cannot be created from here: Order is not
 *   editable.`), or `null` when it may go ahead.
 */
export function createRefusal(table: WriteTable, carried: Record<string, unknown>, options: CarriedOptions = {}): string | null {
  const names = unsavableFields(table, carried, options)
  return names.length === 0 ? null : `${table.label || 'This record'} cannot be created from here: ${fieldsAre(table, names)} not editable.`
}

/**
 * Values for a write whose list of fields is written in this client's own code (a saved
 * analysis, a watch, a mapping rule), not taken from a form. Nothing is taken out: if the server
 * refuses one of those fields, the list in the code is what has to change, and dropping the
 * field here would hide that. The call sites are listed in `record-write-contract.test.ts`; a
 * form's values never come this way.
 *
 * @param values - The fixed list of fields and their values.
 * @returns The same values, marked as sendable.
 */
export function codeOwnedValues(values: Record<string, unknown>): SendableValues {
  return { ...values } as SendableValues
}
