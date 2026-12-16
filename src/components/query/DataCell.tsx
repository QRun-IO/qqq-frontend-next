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
 * @file DataCell — dispatches to the correct cell renderer based on QQQ field type and adornments. Handles FILE_PREVIEW, LINK, CHIP, ERROR, RENDER_HTML, REVEAL, FILE_DOWNLOAD, TOOLTIP adornments (backend value keys) and type-based fallbacks.
 */

'use client'

// DataCell — dispatches to the correct renderer based on field type and adornments

import { isRestricted } from '@/lib/utils/secured-data'
import { RestrictedValue } from '@/components/secured-data/RestrictedValue'
import { SECURE_VALUE_ATTRIBUTES } from '@/lib/qa-capture/secure-attributes'
import React, { useState } from 'react'
import Link from 'next/link'
import { sanitizeHtml } from '@/lib/utils/sanitize-html'
import type { QFieldMetaData, QRecord, QTableMetaData } from '@/types'
import { chipStyle, CHIP_COLOR_CLASSES, fileDownload, linkTarget, tooltipText } from '@/lib/utils/adornment-utils'
import { DateTimeText } from '@/components/ui/DateTimeText'
import { filePreview } from '@/lib/utils/file-preview'
import { FileThumbnail } from '@/components/preview/FileThumbnail'
import { MetadataIcon } from '@/components/layout/MetadataIcon'

/**
 * Props for the DataCell component.
 */
interface DataCellProps {
  /** Encoded return route for internal record links only. */
  recordLinkSearch?: string
  /** Metadata for the field this cell represents, including type and adornments. */
  tableMetaData?: QTableMetaData
  field: QFieldMetaData
  /** Raw value from the record for this field (may be any JSON-compatible type). */
  value: unknown
  /** Pre-formatted display string from the server; takes precedence over raw value formatting. */
  displayValue: string | undefined
  /** The full parent record, used by adornments such as ERROR to access `record.errors`. */
  record: QRecord
  /** Set for a cell of an exposed-join column, whose values are keyed `joinTable.field`. */
  joinTableName?: string
}

/**
 * Renders a single table cell for the DataGrid.
 *
 * Adornments are evaluated first (in array order); the first matching adornment
 * short-circuits the render. If no adornment matches, a type-appropriate renderer
 * is chosen based on `field.type`. HTML values are sanitized with DOMPurify before
 * being injected via `dangerouslySetInnerHTML`.
 *
 * @param props - Component properties.
 * @returns The rendered cell element.
 */
export function DataCell({ field, value, displayValue, record, tableMetaData, joinTableName, recordLinkSearch = '' }: DataCellProps) {
  if (isRestricted(field)) return <RestrictedValue field={field} record={{ ...record, values: { ...record.values, [field.name]: value }, displayValues: { ...record.displayValues, [field.name]: displayValue ?? String(value ?? '') } }} table={tableMetaData} />
  const display = displayValue ?? (value != null ? String(value) : '')

  // FILE_PREVIEW wins over the other adornments: a thumbnail that opens the preview
  const preview = filePreview(field, record)
  if (preview) return <FileThumbnail field={field} record={record} item={preview} dataQqqId={`grid-cell-${field.name}`} />

  // Check adornments for special rendering
  for (const adornment of field.adornments ?? []) {
    switch (adornment.type) {
      case 'LINK': {
        const target = linkTarget(field, record, joinTableName)
        if (target?.kind === 'record') {
          return (
            <Link
              href={`/app/${encodeURIComponent(target.tableName)}/${encodeURIComponent(target.primaryKey)}${recordLinkSearch}`}
              className="text-primary underline hover:text-primary/90"
              data-qqq-id={`grid-cell-link-${field.name}`}
              onClick={(e) => e.stopPropagation()}
            >
              {display}
            </Link>
          )
        }
        if (target?.kind === 'url') {
          return (
            <a
              href={target.href}
              className="text-primary underline hover:text-primary/90"
              target={target.target}
              rel={target.target === '_blank' ? 'noopener noreferrer' : undefined}
              data-qqq-id={`grid-cell-${field.name}`}
              onClick={(e) => e.stopPropagation()}
            >
              {display}
            </a>
          )
        }
        break
      }

      case 'CHIP': {
        if (!display) break
        const { color, icon } = chipStyle(field, value)
        return (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${CHIP_COLOR_CLASSES[color]}`}
            data-qqq-id={`grid-cell-${field.name}`}
            data-chip-color={color}
            data-chip-icon={icon}
          >
            {icon && <MetadataIcon iconName={icon} className="h-3.5 w-3.5" />}
            {display}
          </span>
        )
      }

      case 'ERROR': {
        const errors = record.errors ?? []
        if (errors.length > 0) {
          return (
            <span
              className="text-red-600 text-sm"
              title={errors.join('\n')}
              data-qqq-id={`grid-cell-${field.name}`}
            >
              {display}
            </span>
          )
        }
        break
      }

      case 'RENDER_HTML': {
        return (
          <span
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(display) }}
            data-qqq-id={`grid-cell-${field.name}`}
            className="text-sm"
          />
        )
      }

      case 'REVEAL': {
        return <RevealCell value={display} fieldName={field.name} />
      }

      case 'FILE_DOWNLOAD': {
        const file = fileDownload(field, record)
        if (file) {
          return (
            <a
              href={file.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline hover:text-primary/90 text-sm"
              data-qqq-id={`grid-cell-${field.name}`}
              onClick={(e) => e.stopPropagation()}
            >
              {file.fileName}
            </a>
          )
        }
        break
      }

      case 'TOOLTIP': {
        const tooltip = tooltipText(field, record)
        return (
          <span
            title={tooltip ?? display}
            className="cursor-help border-b border-dashed border-border text-sm"
            data-qqq-id={`grid-cell-${field.name}`}
          >
            {display}
          </span>
        )
      }

      default:
        break
    }
  }

  // Type-based rendering (when no matching adornment)
  switch (field.type) {
    case 'BOOLEAN': {
      if (value == null || value === '') return <EmptyCell fieldName={field.name} />
      const boolVal = value === true || value === 'true' || value === 1
      return (
        <span
          className={`text-sm font-medium ${boolVal ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground'}`}
          data-qqq-id={`grid-cell-${field.name}`}
        >
          {boolVal ? 'Yes' : 'No'}
        </span>
      )
    }

    case 'DATE':
    case 'DATE_TIME': {
      if (!value) return <EmptyCell fieldName={field.name} />
      return <DateTimeText type={field.type} value={value} displayValue={displayValue} dataQqqId={`grid-cell-${field.name}`} />
    }

    case 'PASSWORD': {
      return (
        <span className="text-sm text-muted-foreground" data-qqq-id={`grid-cell-${field.name}`} {...SECURE_VALUE_ATTRIBUTES}>
          ••••••••
        </span>
      )
    }

    case 'BLOB': {
      if (!value) return <EmptyCell fieldName={field.name} />
      return (
        <span className="text-sm text-muted-foreground" data-qqq-id={`grid-cell-${field.name}`}>
          [Binary data]
        </span>
      )
    }

    case 'HTML': {
      return (
        <span
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(display) }}
          data-qqq-id={`grid-cell-${field.name}`}
          className="text-sm"
        />
      )
    }

    case 'INTEGER':
    case 'LONG':
    case 'DECIMAL': {
      if (value == null || value === '') return <EmptyCell fieldName={field.name} />
      return (
        <span
          className="text-sm text-foreground tabular-nums"
          data-qqq-id={`grid-cell-${field.name}`}
        >
          {display || String(value)}
        </span>
      )
    }

    default: {
      // STRING, TEXT, TIME, and anything else
      if (value == null || value === '') return <EmptyCell fieldName={field.name} />
      return (
        <span
          className="text-sm text-foreground truncate block max-w-xs"
          title={display}
          data-qqq-id={`grid-cell-${field.name}`}
        >
          {display}
        </span>
      )
    }
  }
}

// ------------------------------------------------------------------
// Sub-components
// ------------------------------------------------------------------

/**
 * Renders an em-dash placeholder for null or empty field values.
 *
 * @param props - Component properties.
 * @returns The rendered empty cell span.
 */
function EmptyCell({ fieldName }: { fieldName: string }) {
  return (
    <span className="text-sm text-muted-foreground" data-qqq-id={`grid-cell-${fieldName}`}>
      —
    </span>
  )
}

/**
 * Renders a toggle button that hides a sensitive value behind dots until the user clicks to reveal it.
 *
 * Used for fields with the `REVEAL` adornment (e.g., API keys, tokens).
 *
 * @param props - Component properties.
 * @returns The rendered reveal toggle button.
 */
function RevealCell({ value, fieldName }: { value: string; fieldName: string }) {
  const [revealed, setRevealed] = useState(false)
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        setRevealed((r) => !r)
      }}
      className="text-sm text-muted-foreground underline cursor-pointer focus:outline-none focus:ring-1 focus:ring-ring"
      aria-label={revealed ? `Hide ${fieldName}` : `Reveal ${fieldName}`}
      data-qqq-id={`grid-cell-${fieldName}`}
      {...SECURE_VALUE_ATTRIBUTES}
    >
      {revealed ? value : '••••••••'}
    </button>
  )
}
