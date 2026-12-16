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
  Area,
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
import { WidgetRenderer } from '@/components/widgets/WidgetRenderer'
import type { QqqChartPayload } from '@/components/widgets/widget-types'
import type { DashboardCard } from '@/lib/api/dashboards'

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
])

const colors = ['#0f766e', '#4f46e5', '#b45309', '#0369a1', '#be185d', '#65a30d']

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
/** Renders each data set without dropping rows for an unsupported or nonnumeric presentation.
 * @param props - Server-selected grouping and exact display values.
 * @param props.card - Authorized result with exact rows.
 * @param props.widgetName - Stable widget name within this view.
 * @returns A metric, chart or table.
 */
export function DashboardDisplay({
  card,
  widgetName = 'dashboards',
}: {
  card: DashboardCard
  widgetName?: string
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
  if (kind === 'table' && columns.length) {
    const data = {
      columns: columns.map((header, i) => ({ type: 'default', header, accessor: 'c' + i })),
      rows: rows.map((row) => Object.fromEntries(row.map((value, i) => ['c' + i, value]))),
    }
    return <WidgetRenderer widgetMetaData={{ ...metadata, type: 'table' }} data={data} />
  }
  if (!rows.length) return null
  if (kind === 'kpi' || (kind === 'summary' && columns.length === 1))
    return (
      <div className="my-4">
        <p className="text-xs uppercase tracking-wider text-muted-foreground">{columns[0]}</p>
        <WidgetRenderer
          widgetMetaData={{ ...metadata, type: 'statistics' }}
          data={{ count: rows[0]?.[0] }}
        />
      </div>
    )
  const points = rows.map(([label, value, , , cumulative]) => ({
    cumulative: numeric(cumulative),
    label: kind === 'scatter' || kind === 'bubble' ? numeric(label) : label,
    value: numeric(value),
  }))
  const pie = kind === 'donut'
  const chart =
    ['area', 'scatter', 'donut', 'step', 'pareto'].includes(kind) &&
    points.every((p) => Number.isFinite(p.value)) &&
    (kind !== 'scatter' || points.every((p) => Number.isFinite(p.label))) &&
    (!pie || (points.every((p) => p.value >= 0) && points.some((p) => p.value > 0)))
  const peak =
    kind === 'heatmap' || kind === 'calendar'
      ? Math.max(1, ...rows.flatMap((row) => row.slice(1).map((v) => Math.abs(numeric(v)) || 0)))
      : 1
  const table = (
    <div className="max-h-96 overflow-auto">
      <table aria-label={title} className="w-full text-left text-sm tabular-nums">
        <thead className="sticky top-0 bg-muted">
          <tr>
            {columns.map((column, i) => (
              <th key={i} scope="col" className="p-2">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b">
              {row.map((cell, j) => (
                <td
                  key={j}
                  className="max-w-72 break-words p-2"
                  style={
                    (kind === 'heatmap' || kind === 'calendar') &&
                    j > 0 &&
                    Number.isFinite(numeric(cell))
                      ? {
                          backgroundColor: `rgba(13,148,136,${(Math.abs(Number(cell)) / peak) * 0.5})`,
                        }
                      : undefined
                  }
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  const type = widgetTypes.get(kind)
  if (type) {
    const names = columns.slice(1, kind === 'percent' ? -1 : undefined)
    const datasets = names.map((label, index) => ({
      label,
      data: rows.map((row) => numeric(row[index + 1])),
    }))
    if (datasets.length === 0 || datasets.some((set) => set.data.some((n) => !Number.isFinite(n))))
      return table
    if (kind === 'pie' && (points.some((p) => p.value < 0) || !points.some((p) => p.value > 0)))
      return table
    const payload: QqqChartPayload = {
      type,
      chartData: { labels: rows.map((row) => row[0] ?? ''), datasets },
    }
    return (
      <>
        <WidgetRenderer widgetMetaData={{ ...metadata, type }} data={payload} />
        <details open={kind === 'pie'}>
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
    const low = Math.min(...rows.map((row) => Number(row[2])))
    const high = Math.max(...rows.map((row) => Number(row[6])))
    const x = (n?: string) => (high === low ? 225 : 10 + (430 * (Number(n) - low)) / (high - low))
    return (
      <>
        <div className="max-h-80 overflow-auto" aria-hidden="true">
          {rows.map((row, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">
              <span className="w-24 truncate">{row[0]}</span>
              <svg viewBox="0 0 450 32" className="min-w-36 flex-1">
                <path
                  d={`M${x(row[2])} 16 H${x(row[6])} M${x(row[2])} 8 v16 M${x(row[6])} 8 v16`}
                  stroke="currentColor"
                />
                <rect
                  x={x(row[3])}
                  y={5}
                  width={Math.max(1, x(row[5]) - x(row[3]))}
                  height={22}
                  fill={colors[0]}
                />
                <path d={`M${x(row[4])} 5 v22`} stroke="white" strokeWidth={2} />
              </svg>
            </div>
          ))}
        </div>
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
              <CartesianGrid strokeDasharray="3 3" />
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
              <Tooltip />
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
    ['stackedArea', 'combo', 'multiples'].includes(kind) &&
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
                <ResponsiveContainer width="100%" height={84}>
                  <ComposedChart data={data}>
                    <YAxis width={44} fontSize={10} />
                    <XAxis dataKey="label" fontSize={10} />
                    <Line
                      dataKey={`series[${i}]`}
                      stroke={colors[i % colors.length]}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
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
              <Tooltip />
              <Legend />
              {names.map((name, i) =>
                kind === 'stackedArea' ? (
                  <Area
                    key={i}
                    name={name}
                    dataKey={`series[${i}]`}
                    stackId="values"
                    stroke={colors[i % colors.length]}
                    fill={colors[i % colors.length]}
                    isAnimationActive={false}
                  />
                ) : kind === 'combo' && i > 0 ? (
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
              <Tooltip />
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
              <Tooltip />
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
              <Tooltip />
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
  if (!chart) return table
  return (
    <>
      <div aria-hidden="true" className="my-3 h-56">
        <ResponsiveContainer width="100%" height="100%">
          {pie ? (
            <PieChart>
              <Pie
                data={points}
                nameKey="label"
                dataKey="value"
                innerRadius="40%"
                isAnimationActive={false}
              >
                {points.map((_, i) => (
                  <Cell key={i} fill={colors[i % colors.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          ) : (
            <ComposedChart data={points} margin={{ left: -10, right: 12 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                type={kind === 'scatter' ? 'number' : 'category'}
                domain={kind === 'scatter' ? ['auto', 'auto'] : undefined}
                name={columns[0]}
                fontSize={11}
              />
              <YAxis fontSize={11} />
              <Tooltip />
              {kind === 'pareto' && (
                <Bar dataKey="value" name={columns[1]} fill={colors[0]} isAnimationActive={false} />
              )}
              {kind === 'pareto' && (
                <YAxis yAxisId="percent" orientation="right" domain={[0, 100]} unit="%" />
              )}
              {kind === 'pareto' && (
                <Line
                  yAxisId="percent"
                  dataKey="cumulative"
                  name="Cumulative %"
                  stroke={colors[1]}
                  isAnimationActive={false}
                />
              )}
              {kind === 'step' && (
                <Line
                  type="stepAfter"
                  dataKey="value"
                  name={columns[1]}
                  stroke={colors[1]}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              )}
              {kind === 'area' && (
                <Area
                  dataKey="value"
                  name={columns[1]}
                  stroke={colors[0]}
                  fill={colors[0]}
                  isAnimationActive={false}
                />
              )}
              {kind === 'scatter' && (
                <Scatter
                  dataKey="value"
                  name={columns[1]}
                  fill={colors[1]}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          )}
        </ResponsiveContainer>
      </div>
      <details open={pie}>
        <summary className="cursor-pointer text-sm">Chart data</summary>
        {table}
      </details>
    </>
  )
}
