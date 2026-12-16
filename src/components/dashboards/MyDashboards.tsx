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

/** @file Responsive dashboard editor, library, gallery, sharing and published view. */
'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dashboardStep, type DashboardScreen, type DashboardAction } from '@/lib/api/dashboards'
import { getErrorMessage, getErrorStatusCode } from '@/lib/utils/error-utils'
import { DashboardDisplay } from './DashboardDisplay'

const spans: Record<number, string> = {
  3: 'lg:col-span-3',
  4: 'lg:col-span-4',
  6: 'lg:col-span-6',
  8: 'lg:col-span-8',
  12: 'lg:col-span-12',
}
const control = 'mt-1.5 w-full rounded-md border bg-background px-3 py-2 text-sm font-normal'
/** Renders only actions supplied for the current principal and revision.
 * @returns The current workspace screen.
 */
export function MyDashboards() {
  const [screen, setScreen] = useState<DashboardScreen>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const submit = useCallback(
    async (action: string, state: string, input: Record<string, string>) => {
      if (pending.current) return
      const request = new AbortController()
      pending.current = request
      setBusy(true)
      setError('')
      try {
        const next = await dashboardStep(action, state, input, request.signal)
        if (request.signal.aborted) return
        setValues(
          Object.fromEntries((next.fields ?? []).map((field) => [field.key, field.value ?? '']))
        )
        setScreen(next)
      } catch (e) {
        if (request.signal.aborted) return
        if ([401, 403, 404].includes(getErrorStatusCode(e) ?? 0)) {
          setScreen(undefined)
          setValues({})
        }
        setError(getErrorMessage(e, 'Unable to load dashboards.'))
      } finally {
        if (pending.current === request) {
          pending.current = null
          setBusy(false)
        }
      }
    },
    []
  )
  useEffect(() => {
    void submit('list', '', {})
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [submit])
  const board = screen?.actions.some((a) => a.id === 'refresh' && a.label === 'Refresh')
  const dirty = screen?.fields?.some((field) => (values[field.key] ?? '') !== (field.value ?? ''))
  const [automatic, setAutomatic] = useState(false)
  const [lastRefresh, setLastRefresh] = useState<Date>()
  useEffect(() => {
    if (!board) {
      setAutomatic(false)
      return
    }
    setLastRefresh(new Date())
  }, [screen, board])
  useEffect(() => {
    if (!board || !screen || dirty || busy || error) return
    const refresh = () => {
      if (document.visibilityState === 'visible') void submit('refresh', screen.state, values)
    }
    document.addEventListener('visibilitychange', refresh)
    const timer = automatic ? window.setInterval(refresh, 60_000) : undefined
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.clearInterval(timer)
    }
  }, [board, screen, dirty, busy, error, automatic, submit, values])
  const buttons = (actions: DashboardAction[] = []) =>
    actions.map((a) => (
      <button
        key={a.id}
        type="button"
        disabled={busy}
        className={`rounded-md px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50 pointer-coarse:min-h-11 ${a.primary ? 'bg-primary text-primary-foreground hover:bg-primary/90' : a.destructive ? 'text-destructive hover:bg-destructive/10' : 'border bg-background hover:bg-accent'}`}
        onClick={() => {
          if (!a.confirm || window.confirm(a.confirm))
            void submit(a.id, screen?.state ?? '', values)
        }}
      >
        {a.label}
      </button>
    ))
  return (
    <section
      aria-busy={busy}
      className="mx-auto max-w-screen-2xl space-y-5 p-4 [overflow-wrap:anywhere] md:p-7"
      data-qqq-id="my-dashboards"
    >
      <header aria-live="polite">
        <h1 className="text-2xl font-semibold tracking-tight">
          {screen?.title ?? 'My Dashboards'}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{screen?.subtitle}</p>
        {busy && (
          <span role="status" className="text-sm">
            Loading…
          </span>
        )}
        {screen?.message && <p>{screen.message}</p>}
        {board && (
          <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={automatic}
                onChange={(event) => setAutomatic(event.target.checked)}
              />
              Refresh every minute
            </label>
            {lastRefresh && <span>Refreshed {lastRefresh.toLocaleTimeString()}</span>}
            {automatic && (dirty || error) && <span>Automatic refresh paused</span>}
          </div>
        )}
      </header>
      {error && (
        <div role="alert" className="rounded-lg border border-destructive p-3">
          {error}
          <button
            type="button"
            className="ml-3 underline"
            onClick={() => void submit('list', '', {})}
          >
            Reload My Dashboards
          </button>
        </div>
      )}
      {!!screen?.fields?.length && (
        <fieldset
          disabled={busy}
          className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2 xl:grid-cols-3"
        >
          {screen.fields.map((field) => {
            const display = values.display ?? ''
            if (field.key === 'text' && display !== 'note' && !values.text) return null
            if (field.key === 'destination' && display !== 'link' && !values.destination)
              return null
            if (field.key === 'baseline' && display !== 'change' && !values.baseline) return null
            if (
              field.key === 'target' &&
              !['gauge', 'progress', 'bullet'].includes(display) &&
              !values.target
            )
              return null
            if (
              field.key === 'zone' &&
              !values.grain &&
              values.period === 'all' &&
              values.zone === 'UTC'
            )
              return null
            const heading =
              field.key === 'operation'
                ? 'Calculation'
                : field.key === 'filter'
                  ? 'Filters'
                  : field.key === 'dateField'
                    ? 'Dates'
                    : field.key === 'width'
                      ? 'Layout and labels'
                      : undefined
            const props = {
              className: control,
              required: field.required,
              value: values[field.key] ?? '',
              onChange: (e: { target: { value: string } }) =>
                setValues({ ...values, [field.key]: e.target.value }),
            }
            return (
              <div className="contents" key={field.key}>
                {heading && (
                  <h2 className="col-span-full mt-2 border-t pt-4 text-sm font-semibold">
                    {heading}
                  </h2>
                )}
                <label className="min-w-0 text-sm font-medium">
                  {field.label}
                  {field.type === 'choice' ? (
                    <select {...props}>
                      {field.options?.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : field.type === 'multiline' ? (
                    <textarea {...props} />
                  ) : (
                    <input type={field.type === 'number' ? 'number' : 'text'} {...props} />
                  )}
                </label>
              </div>
            )
          })}
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">{buttons(screen?.actions)}</div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {screen?.cards?.map((card, i) => (
          <article
            key={i}
            className={`flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm ${spans[card.width ?? 12] ?? spans[12]}`}
          >
            <div>
              <h2 className="break-words font-semibold">{card.title}</h2>
              <p className="text-sm text-muted-foreground">{card.subtitle}</p>
            </div>
            {card.message && (
              <p className="whitespace-pre-wrap break-words text-sm">{card.message}</p>
            )}
            <DashboardDisplay card={card} widgetName={'dashboards-' + i} />
            {!!card.actions?.length && (
              <footer className="mt-auto flex flex-wrap gap-2">{buttons(card.actions)}</footer>
            )}
          </article>
        ))}
      </div>
    </section>
  )
}
