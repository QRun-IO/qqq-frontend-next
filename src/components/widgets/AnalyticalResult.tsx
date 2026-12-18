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

/** @file Native charts with an equivalent labelled table. */
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts'
import RelationshipChart from '@/components/data-analysis/RelationshipChart'
import ProfileChart from '@/components/data-analysis/ProfileChart'
import { PIVOT_OPERATORS } from '@/lib/utils/data-analysis-pivot'
import { CHART_TOOLTIP_PROPS, DEFAULT_COLORS as colors } from '@/lib/utils/chart-colors'
import { WidgetRenderer } from '@/components/widgets/WidgetRenderer'
import { pickerRecordPath } from '@/lib/utils/record-picker'
import { drillHref } from '@/lib/utils/data-analysis'
import type { QqqChartPayload } from '@/components/widgets/widget-types'
import type { DataAnalysisDrillV1 } from '@/types/data-analysis'

/** An authorized analytical result for a process, record, or application widget. */
export interface AnalyticalResultData {
  title: string
  kind: string
  width?: number
  columns?: string[]
  rows?: string[][]
  recordLinks?: { tableName: string; primaryKeys: string[] }
  drill?: NonNullable<DataAnalysisDrillV1> & { rowField?: string; columnField?: string }
}

const widgetTypes = new Map([
  ['bar', 'barChart'],
  ['grouped', 'barChart'],
  ['ranked', 'horizontalBarChart'],
  ['histogram', 'barChart'],
  ['stacked', 'stackedBarChart'],
  ['percent', 'stackedBarChart'],
  ['line', 'lineChart'],
  ['timeline', 'lineChart'],
  ['sparkline', 'smallLineChart'],
  ['pie', 'pieChart'],
  ['donut', 'pieChart'],
  ['area', 'areaChart'],
  ['stackedArea', 'stackedAreaChart'],
  ['step', 'steppedLineChart'],
])

/** Resolve the same widget metadata for the host grid, chrome and content.
 * @param card - Authorized server result.
 * @returns A QQQ widget type.
 */
export function analyticalWidgetType(card: AnalyticalResultData) {
  if (card.kind === 'kpi' || (card.kind === 'summary' && card.columns?.length === 1))
    return 'statistics'
  if (['table', 'pivot', 'summary'].includes(card.kind)) return 'table'
  return widgetTypes.get(card.kind) ?? card.kind
}

/** Empty or suppressed cells must keep their missing-data semantics.
 * @param value - One exact server value.
 * @returns A finite plotting value, or NaN to retain only the original table.
 */
function numeric(value?: string) {
  if (!value?.trim()) return Number.NaN
  const result = Number(value)
  return Number.isFinite(result) ? result : Number.NaN
}

/** A two-column graph keeps source and target roles distinct even for identical labels.
 * @param props - Edge list in source, target, weight order.
 * @returns A graph with the exact values available in the accompanying table.
 */
function RelationshipGraph({ rows }: { rows: string[][] }) {
  const left = [...new Set(rows.map((row) => row[0]))]
  const right = [...new Set(rows.map((row) => row[1]))]
  const height = Math.max(left.length, right.length) * 28 + 16
  const peak = Math.max(...rows.map((row) => Math.abs(Number(row[2])) || 0), 1)
  if (rows.length > 100)
    return <p className="text-sm">Showing the edge list for more than 100 connections.</p>
  return (
    <div className="max-h-96 overflow-auto" aria-hidden="true">
      <svg viewBox={`0 0 540 ${height}`} className="w-full min-w-96 text-foreground">
        {rows.map(([from, to, weight], i) => {
          const a = left.indexOf(from) * 28 + 21
          const b = right.indexOf(to) * 28 + 21
          return (
            <path
              key={i}
              d={`M166 ${a} C250 ${a} 290 ${b} 374 ${b}`}
              stroke={colors[0]}
              opacity={0.65}
              strokeWidth={1 + (6 * (Math.abs(Number(weight)) || 0)) / peak}
              fill="none"
            >
              <title>
                {from} → {to} ({weight})
              </title>
            </path>
          )
        })}
        {[left, right].map((nodes, side) =>
          nodes.map((name, i) => (
            <g key={side + '-' + i} transform={`translate(${side ? 374 : 166} ${i * 28 + 21})`}>
              <circle r="4" fill={colors[side]} />
              <text
                x={side ? 10 : -10}
                y="4"
                textAnchor={side ? 'start' : 'end'}
                fontSize="12"
                fill="currentColor"
              >
                {name?.slice(0, 20)}
              </text>
            </g>
          ))
        )}
      </svg>
    </div>
  )
}
/** Append only server-authorized, raw axes. Display labels for buckets and missing values are never predicates.
 * @param card - A grouped server result and its native QQQ table query.
 * @param row - Data row offset.
 * @param column - Data column offset, including the leading label.
 * @param from - Encoded return navigation for the originating view.
 * @returns The exact query link when the group can be expressed without losing scope.
 */
function cellLink(card: AnalyticalResultData, row: number, column: number, from: string) {
  const { drill, rows, columns } = card
  if (
    !drill?.rowField ||
    !rows ||
    !columns ||
    !drill.filter ||
    !column ||
    drill.filter.booleanOperator === 'OR'
  )
    return null
  const value = rows[row]?.[column]
  if (!value || value === '—') return null
  const criteria = [...(drill.filter.criteria ?? [])]
  const totals = card.kind === 'pivot'
  if (!totals || row !== rows.length - 1) {
    const key = rows[row][0]
    if (!key || key === '(missing)') return null
    criteria.push({ fieldName: drill.rowField, operator: 'EQUALS', values: [key] })
  }
  if (drill.columnField && (!totals || column !== columns.length - 1)) {
    const key = columns[column]
    if (!key || key === '(missing)') return null
    criteria.push({ fieldName: drill.columnField, operator: 'EQUALS', values: [key] })
  }
  const path = drillHref({ ...drill, filter: { ...drill.filter, criteria } })
  return path ? path + from : null
}

/** Renders each data set without dropping rows for an unsupported or nonnumeric presentation.
 * @param props - Server-selected grouping and exact display values.
 * @param props.card - Authorized result with exact rows.
 * @param props.widgetName - Stable widget name within this view.
 * @param props.from - Encoded return navigation for the originating view.
 * @param props.results - QQQ matching records for a metric without a native table query.
 * @returns A metric, chart or table.
 */
export function AnalyticalResult({
  card,
  widgetName = 'analysis',
  from = '',
  results,
}: {
  card: AnalyticalResultData
  widgetName?: string
  from?: string
  results?: string
}) {
  const { rows = [], columns = [], kind, title } = card
  const metadata = { name: widgetName, label: title, gridColumns: card.width, hasPermission: true }
  if (kind === 'divider')
    return (
      <WidgetRenderer
        widgetMetaData={{ ...metadata, type: 'divider' }}
        data={{ type: 'divider' }}
      />
    )
  if (!rows.length) return null
  if (analyticalWidgetType(card) === 'statistics') {
    const value = rows[0]?.[0] ?? ''
    const count =
      Number.isSafeInteger(Number(value)) && String(Number(value)) === value ? Number(value) : value
    const href = drillHref(card.drill)
    return (
      <WidgetRenderer
        widgetMetaData={{ ...metadata, type: 'statistics' }}
        data={{ count, countURL: href ? href + from : results }}
      />
    )
  }
  const records = kind === 'table' && card.recordLinks?.primaryKeys?.length === rows.length
    ? card.recordLinks : undefined
  const links = rows.map((row, r) => {
    const key = records?.primaryKeys[r]
    if (records && typeof key === 'string' && key.trim() && !['.', '..'].includes(key) &&
      /^[A-Za-z][A-Za-z0-9_-]*$/.test(records.tableName)) {
      const href = pickerRecordPath(records.tableName, key) + (from ? '?' + from.slice(1) : '')
      const first = row.findIndex((value) => value.trim().length > 0)
      return row.map((_, column) => column === first ? href : null)
    }
    return row.map((_, c) => cellLink(card, r, c, from))
  })
  const table = (
    <WidgetRenderer
      widgetMetaData={{ ...metadata, type: 'table' }}
      data={{
        linkRows: !!records,
        columns: columns.map((header, i) => ({
          type: 'default',
          header,
          accessor: 'c' + i,
          urlAccessor: 'url' + i,
        })),
        rows: rows.map((row, r) =>
          Object.fromEntries(
            row.flatMap((value, i) => [
              ['c' + i, value],
              ['url' + i, links[r][i]],
            ])
          )
        ),
        fixedStickyLastRow: kind === 'pivot' && rows.at(-1)?.[0] === 'Total',
        rowsPerPage: 25,
        hidePaginationDropdown: rows.length <= 25,
        fixedHeight: 384,
      }}
    />
  )
  const points = rows.map(([label, value, , , cumulative]) => ({
    cumulative: numeric(cumulative),
    label: kind === 'scatter' || kind === 'bubble' ? numeric(label) : label,
    value: numeric(value),
  }))
  const type = widgetTypes.get(kind)
  if (type) {
    const names = columns.slice(1, kind === 'percent' ? -1 : undefined)
    const datasets = names.map((label, index) => ({
      // A grouped chart's series names are actual field values, even when one happens to read "SUM".
      label:
        !['grouped', 'stacked', 'stackedArea', 'percent'].includes(kind) &&
        Object.prototype.hasOwnProperty.call(PIVOT_OPERATORS, label)
          ? PIVOT_OPERATORS[label as keyof typeof PIVOT_OPERATORS]
          : label,
      data: rows.map((row) => numeric(row[index + 1])),
      urls: links.map((row) => row[index + 1] ?? null),
    }))
    if (datasets.length === 0 || datasets.some((set) => set.data.some((n) => !Number.isFinite(n))))
      return table
    if (
      type === 'pieChart' &&
      (points.some((p) => p.value < 0) || !points.some((p) => p.value > 0))
    )
      return table
    const payload: QqqChartPayload = {
      type,
      chartData: { labels: rows.map((row) => row[0] ?? ''), datasets },
    }
    return (
      <>
        <WidgetRenderer widgetMetaData={{ ...metadata, type }} data={payload} showAsOf={false} />
        <details className="mt-2 text-sm text-muted-foreground">
          <summary className="cursor-pointer text-sm">Chart data</summary>
          {table}
        </details>
      </>
    )
  }
  if (['progress', 'gauge', 'bullet', 'change'].includes(kind)) {
    const percent = numeric(rows[0]?.[3])
    const fill = Math.min(100, Math.max(0, percent))
    return (
      <>
        <div className="flex flex-wrap items-baseline gap-3">
          <strong className="text-3xl tabular-nums">{rows[0]?.[0]}</strong>
          {Number.isFinite(percent) && (
            <span className="font-medium tabular-nums">
              {kind === 'change' && percent > 0 ? '+' : ''}
              {rows[0]?.[3]}%
            </span>
          )}
        </div>
        {Number.isFinite(percent) &&
          kind !== 'change' &&
          (kind === 'gauge' ? (
            <svg viewBox="0 0 200 112" className="mx-auto w-48" aria-hidden="true">
              <path
                d="M12 100 A88 88 0 0 1 188 100"
                strokeWidth={16}
                fill="none"
                className="stroke-muted"
              />
              <path
                d="M12 100 A88 88 0 0 1 188 100"
                strokeWidth={16}
                fill="none"
                pathLength={100}
                strokeDasharray={fill + ' 100'}
                stroke={colors[0]}
              />
            </svg>
          ) : (
            <div className="relative h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className="h-full rounded-full"
                style={{
                  backgroundColor: colors[0],
                  width:
                    (kind === 'bullet' ? Math.min(100, Math.max(0, percent * 0.8)) : fill) + '%',
                }}
              />
              {kind === 'bullet' && (
                <div className="absolute inset-y-0 left-[80%] w-1 bg-foreground" />
              )}
            </div>
          ))}
        {table}
      </>
    )
  }
  if (
    kind === 'box' &&
    rows.every((row) => row.length === 7 && row.slice(2).every((v) => Number.isFinite(numeric(v))))
  ) {
    const statistics = ['min', 'p25', 'median', 'p75', 'max']
    return (
      <>
        <RelationshipChart
          chart={{
            kind: 'BOX',
            series: rows.map((row) => ({
              name: row[0],
              points: statistics.map((x, i) => ({ x, y: numeric(row[i + 2]) })),
            })),
          }}
        />
        {table}
      </>
    )
  }
  if (
    kind === 'scatter' &&
    points.every((p) => Number.isFinite(p.value) && Number.isFinite(p.label))
  ) {
    return (
      <>
        <RelationshipChart
          chart={{
            kind: 'SCATTER',
            x: { label: columns[0] },
            y: { label: columns[1] },
            series: [{ name: title, points: points.map((p) => ({ x: p.label, y: p.value })) }],
          }}
        />
        {table}
      </>
    )
  }
  if (kind === 'pareto' && points.every((p) => Number.isFinite(p.value))) {
    return (
      <>
        <ProfileChart
          chart={{
            kind: 'PARETO',
            x: { label: columns[0] },
            y: { label: columns[1] },
            series: [
              { name: title, points: rows.map((row) => ({ label: row[0], y: numeric(row[1]) })) },
            ],
          }}
        />
        {table}
      </>
    )
  }
  if (
    (kind === 'bubble' || kind === 'map') &&
    rows.every((row) => row.length === 3 && row.every((n) => Number.isFinite(numeric(n))))
  ) {
    const map = kind === 'map'
    const data = rows.map((row) => ({
      x: Number(row[map ? 1 : 0]),
      y: Number(row[map ? 0 : 1]),
      size: Math.abs(Number(row[2])),
    }))
    return (
      <>
        <div className="h-64" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis
                dataKey="x"
                type="number"
                domain={map ? [-180, 180] : ['auto', 'auto']}
                name={columns[map ? 1 : 0]}
              />
              <YAxis
                dataKey="y"
                type="number"
                domain={map ? [-90, 90] : ['auto', 'auto']}
                name={columns[map ? 0 : 1]}
              />
              <ZAxis dataKey="size" type="number" range={[20, 500]} name={columns[2]} />
              <Tooltip {...CHART_TOOLTIP_PROPS} />
              <Scatter data={data} fill={colors[0]} fillOpacity={0.65} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {table}
      </>
    )
  }
  if (
    (kind === 'graph' || kind === 'flow') &&
    rows.every((row) => Number.isFinite(numeric(row[2])))
  )
    return (
      <>
        <RelationshipGraph rows={rows} />
        {table}
      </>
    )
  if (
    ['combo', 'multiples'].includes(kind) &&
    rows.every((row) => row.slice(1).every((n) => Number.isFinite(numeric(n))))
  ) {
    const names = columns.slice(1)
    const data = rows.map((row) => ({ label: row[0], series: row.slice(1).map(Number) }))
    if (kind === 'multiples')
      return (
        <>
          <div aria-hidden="true" className="grid max-h-96 grid-cols-2 gap-3 overflow-auto">
            {names.map((name, i) => (
              <div key={i} className="h-28">
                <p className="truncate text-xs">{name}</p>
                <WidgetRenderer
                  widgetMetaData={{
                    ...metadata,
                    name: widgetName + '-' + i,
                    label: name,
                    type: 'smallLineChart',
                  }}
                  data={{
                    chartData: {
                      labels: rows.map((row) => row[0]),
                      datasets: [{ label: name, data: rows.map((row) => numeric(row[i + 1])) }],
                    },
                  }}
                />
              </div>
            ))}
          </div>
          {table}
        </>
      )
    return (
      <>
        <div aria-hidden="true" className="my-3 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} stackOffset="sign">
              <XAxis dataKey="label" />
              <YAxis />
              <Tooltip {...CHART_TOOLTIP_PROPS} />
              <Legend />
              {names.map((name, i) =>
                kind === 'combo' && i > 0 ? (
                  <Line
                    key={i}
                    name={name}
                    dataKey={`series[${i}]`}
                    stroke={colors[i % colors.length]}
                    isAnimationActive={false}
                  />
                ) : (
                  <Bar
                    key={i}
                    name={name}
                    dataKey={`series[${i}]`}
                    isAnimationActive={false}
                    fill={colors[i % colors.length]}
                  />
                )
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <details>
          <summary className="cursor-pointer text-sm">Chart data</summary>
          {table}
        </details>
      </>
    )
  }
  if (
    kind === 'treemap' &&
    points.every((p) => Number.isFinite(p.value) && p.value >= 0) &&
    points.some((p) => p.value > 0)
  ) {
    return (
      <>
        <div className="my-3 h-56" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <Treemap
              data={points}
              nameKey="label"
              dataKey="value"
              stroke="var(--background)"
              fill={colors[0]}
              isAnimationActive={false}
            >
              <Tooltip {...CHART_TOOLTIP_PROPS} />
            </Treemap>
          </ResponsiveContainer>
        </div>
        {table}
      </>
    )
  }
  if (
    kind === 'sunburst' &&
    rows.every((row) => Number.isFinite(numeric(row[2])) && Number(row[2]) >= 0) &&
    rows.some((row) => Number(row[2]) > 0)
  ) {
    const groups = [...new Set(rows.map((row) => row[0]))]
    const inner = groups.map((label) => ({
      label,
      value: Number(rows.find((row) => row[0] === label)?.[3]),
    }))
    const outer = rows.map((row) => ({
      label: row[1],
      value: Number(row[2]),
      group: groups.indexOf(row[0]),
    }))
    return (
      <>
        <div className="my-3 h-56" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={inner}
                dataKey="value"
                nameKey="label"
                outerRadius="56%"
                isAnimationActive={false}
              >
                {inner.map((_, i) => (
                  <Cell key={i} fill={colors[i % colors.length]} />
                ))}
              </Pie>
              <Pie
                data={outer}
                dataKey="value"
                nameKey="label"
                innerRadius="57%"
                outerRadius="95%"
                isAnimationActive={false}
              >
                {outer.map((item, i) => (
                  <Cell key={i} fill={colors[item.group % colors.length]} fillOpacity={0.72} />
                ))}
              </Pie>
              <Tooltip {...CHART_TOOLTIP_PROPS} />
            </PieChart>
          </ResponsiveContainer>
        </div>
        {table}
      </>
    )
  }
  if (kind === 'funnel' && points.every((p) => Number.isFinite(p.value))) {
    const maximum = Math.max(1, ...points.map((p) => p.value))
    return (
      <>
        <div className="space-y-1 overflow-auto max-h-80" aria-hidden="true">
          {points.map(({ label, value }, i) => (
            <div
              key={i}
              className="relative flex min-h-8 items-center justify-center overflow-hidden"
            >
              <div
                className="absolute inset-y-0 rounded-sm bg-teal-500/25"
                style={{ width: (value / maximum) * 100 + '%' }}
              />
              <span className="relative truncate text-sm">
                {label} · {rows[i]?.[1]}
              </span>
            </div>
          ))}
        </div>
        {table}
      </>
    )
  }
  if (
    kind === 'waterfall' &&
    rows.every((row) => Number.isFinite(numeric(row[2])) && Number.isFinite(numeric(row[3])))
  ) {
    const data = rows.map((row) => ({ label: row[0], level: [Number(row[2]), Number(row[3])] }))
    return (
      <>
        <div className="my-3 h-56" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data}>
              <XAxis dataKey="label" />
              <YAxis />
              <Tooltip {...CHART_TOOLTIP_PROPS} />
              <Bar dataKey="level" name="Before → after" isAnimationActive={false}>
                {data.map((item, i) => (
                  <Cell
                    key={i}
                    fill={colors[Number(item.level[1]) < Number(item.level[0]) ? 2 : 0]}
                  />
                ))}
              </Bar>
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {table}
      </>
    )
  }
  return table
}
