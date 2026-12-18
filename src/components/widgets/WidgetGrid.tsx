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
 * @file WidgetGrid — Responsive CSS grid container for dashboard widget cards.
 */
/**
 * WidgetGrid — Responsive CSS grid container for dashboard widget cards.
 *
 * Stacks to a single column on mobile, expanding to the configured column count
 * on medium and large breakpoints. Each item can span 1, 2, 3, or the full
 * grid width based on its WidgetSpan value.
 */
'use client'

import React from 'react'
import type { QWidgetMetaData } from '@/types'
import { WidgetHeadingLevelContext } from './widget-context'
import { WIDGET_ANCHOR, widgetColumnClasses } from './widget-utils'
import { cn } from '@/lib/utils/cn'

/**
 * Number of grid columns a widget item occupies at the medium+ breakpoint.
 * 'full' spans all available columns regardless of the configured column count.
 */
export type WidgetSpan = 1 | 2 | 3 | 'full'

/** Descriptor for a single item placed inside a WidgetGrid. */
export interface WidgetGridItem {
  /** Stable React key and data-qqq-id suffix for this grid item. */
  key: string
  /** Number of grid columns this item spans at the medium+ breakpoint (default: 1). */
  span?: WidgetSpan
  /** The widget component to render inside this grid cell. */
  children: React.ReactNode
}

/** Props accepted by the WidgetGrid layout component. */
interface WidgetGridProps {
  /** Ordered list of widget items to place in the grid. */
  items: WidgetGridItem[]
  /** Max columns in the grid (default: 3) */
  columns?: 2 | 3 | 4
  /** Optional extra Tailwind classes applied to the grid container. */
  className?: string
}

/**
 * Static lookup table mapping WidgetSpan values to responsive Tailwind col-span classes.
 *
 * All spans collapse to col-span-1 on mobile and expand at the md breakpoint.
 */
const SPAN_CLASSES: Record<WidgetSpan, string> = {
  1: 'col-span-1',
  2: 'col-span-1 md:col-span-2',
  3: 'col-span-1 md:col-span-3',
  full: 'col-span-1 md:col-span-full',
}

/** Maps the `columns` prop value to the corresponding Tailwind responsive grid-cols class string. */
const GRID_COLS_CLASS: Record<number, string> = {
  2: 'grid-cols-1 md:grid-cols-2',
  3: 'grid-cols-1 md:grid-cols-3',
  4: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4',
}

/**
 * Renders a responsive CSS grid that lays out dashboard widget cards.
 *
 * Each WidgetGridItem is placed in a grid cell whose column span is controlled
 * by the item's `span` property. The overall column count defaults to 3 and
 * can be overridden via the `columns` prop.
 *
 * @param props - Component properties.
 * @returns The rendered responsive widget grid.
 */
export function WidgetGrid({ items, columns = 3, className }: WidgetGridProps) {
  const gridClass = GRID_COLS_CLASS[columns] ?? GRID_COLS_CLASS[3]

  return (
    <div
      className={cn('grid gap-5', gridClass, className)}
      data-qqq-id="widget-grid"
    >
      {items.map(({ key, span = 1, children }) => (
        <div
          key={key}
          className={cn(SPAN_CLASSES[span])}
          data-qqq-id={`widget-grid-item-${key}`}
        >
          {children}
        </div>
      ))}
    </div>
  )
}

/**
 * App homes and personal dashboards use the same twelve-column QQQ widget layout.
 * @param props - Ordered metadata and the host's authorized content renderer.
 * @returns Responsive widget cells below the page heading.
 */
export function AppWidgetGrid({ items, render }: {
  items: QWidgetMetaData[]
  render: (metadata: QWidgetMetaData, index: number) => React.ReactNode
}) {
  if (!items.length) return null
  return (
    <section aria-label="Dashboard widgets" className="@container grid grid-cols-12 gap-5" data-qqq-id="widget-grid">
      {items.map((meta, index) => (
        <div key={meta.name} id={meta.name} className={`${widgetColumnClasses(meta.gridColumns, meta.defaultValues, meta.type)} ${WIDGET_ANCHOR}`} data-qqq-id={`widget-grid-item-${meta.name}`}>
          {/* Widget titles are h2: directly under the page's h1 */}
          <WidgetHeadingLevelContext.Provider value={2}>
            {render(meta, index)}
          </WidgetHeadingLevelContext.Provider>
        </div>
      ))}
    </section>
  )
}
