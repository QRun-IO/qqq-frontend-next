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
import { useSearchParams } from 'next/navigation'
import { ShareGrantForm } from '@/components/sharing/ShareGrantForm'
import { MetadataInput } from '@/components/forms/MetadataInput'
import { humanizeSegment } from '@/components/layout/Breadcrumbs'
import { BackLink } from '@/components/layout/BackLink'
import { drillHref } from '@/lib/utils/data-analysis'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dashboardStep, type DashboardScreen, type DashboardAction } from '@/lib/api/dashboards'
import { getErrorMessage, getErrorStatusCode } from '@/lib/utils/error-utils'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import {
  Eye,
  Pencil,
  Ellipsis,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Share2,
  Search,
} from 'lucide-react'
import { AppWidgetGrid } from '@/components/widgets/WidgetGrid'
import { WidgetBlock } from '@/components/widgets/WidgetBlock'
import {
  WidgetHeaderLinkButton,
  WidgetHeaderToggle,
} from '@/components/widgets/WidgetHeaderControls'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import {
  ALERT_CLASS,
  CARD_CLASS,
  LABEL_CLASS,
  MENU_CONTENT_CLASS,
  MENU_ITEM_CLASS,
  buttonClass,
  iconButtonClass,
} from '@/components/ui/controls'
import { cn } from '@/lib/utils/cn'
import { AnalyticalResult, analyticalWidgetType } from '@/components/widgets/AnalyticalResult'

const icons = {
  add: Plus,
  new: Plus,
  refresh: RefreshCw,
  sharing: Share2,
  search: Search,
}
const secondary = new Set(['rename', 'history', 'copy', 'delete'])
const widgetEdit = new Set(['edit', 'duplicate', 'up', 'down', 'remove'])

/** Identify the semantic page without depending on translated labels.
 * @param screen - Current process result, including older v1 servers.
 * @returns Whether this is a dashboard result.
 */
function isBoard(screen: DashboardScreen) {
  return screen.view
    ? screen.view === 'board'
    : screen.actions.some((a) => a.id === 'refresh') &&
        ((screen.actions.length === 1 && !!screen.cards?.length) ||
          screen.actions.some((a) => a.id === 'list') ||
          screen.actions.some((a) => a.id === 'add' || a.id === 'filter' || a.id === 'copy'))
}

/** Use the applied filter, never an unsaved change in the search field.
 * @param screen - Server response for the current board.
 * @returns A shareable dashboard route, including its scope.
 */
function boardPath(screen: DashboardScreen) {
  if (!screen.dashboardId) return '/my-dashboards'
  const params = new URLSearchParams({ id: screen.dashboardId })
  for (const field of screen.fields ?? []) {
    if (field.value && /^scope\d*$/.test(field.key)) params.set(field.key, field.value)
  }
  return '/my-dashboards?' + params
}

/** Renders only actions supplied for the current principal and revision.
 * @param props - Optional native library route for hosts with a My Dashboards table.
 * @param props.libraryHref - The host table query.
 * @returns The current workspace screen.
 */
export function MyDashboards({ libraryHref }: { libraryHref?: string } = {}) {
  const [editing, setEditing] = useState(false)
  const [screen, setScreen] = useState<DashboardScreen>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [origin, setOrigin] = useState('')
  const [returnPath, setReturnPath] = useState('/my-dashboards')
  const [detailPath, setDetailPath] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const search = useSearchParams()?.toString() ?? ''
  const appliedSearch = useRef<string | null>(null)
  const pending = useRef<AbortController | null>(null)
  const submit = useCallback(
    async (action: string, state: string, input: Record<string, string>, destination = '') => {
      if (pending.current) return
      const request = new AbortController()
      pending.current = request
      setBusy(true)
      setError('')
      try {
        let next = await dashboardStep(action, state, input, request.signal)
        if (request.signal.aborted) return
        const viewing = isBoard(next)
        if (
          action.startsWith('open:') ||
          action.startsWith('go:') ||
          action === 'list' ||
          action === 'publish'
        )
          setEditing(false)
        if (action === 'add' || action === 'create' || action === 'save' || destination === 'add')
          setEditing(true)
        const library = next.actions.some((a) => a.id === 'search')
        let path = ''
        if (viewing || library) {
          path = boardPath(next)
          setReturnPath(path)
          setOrigin(viewing ? next.title : '')
          // Only reopen a gallery or a result explicitly offered on the newly authorized board.
          if (viewing && destination) {
            const offered =
              destination === 'add'
                ? next.actions.some((a) => a.id === 'add')
                : destination.startsWith('detail:') &&
                  next.cards?.some((c) => c.actions?.some((a) => a.id === destination))
            if (offered) {
              next = await dashboardStep(destination, next.state, {}, request.signal)
              if (request.signal.aborted) return
              // A record can return to the exact selection, after a fresh authorization check.
              if (next.view === 'detail') {
                const saved = new URLSearchParams(window.location.search)
                const groups = Object.fromEntries(
                  ['rowGroup', 'columnGroup'].flatMap((key) => {
                    const value = saved.get(key)
                    return value ? [[key, value]] : []
                  })
                )
                if (Object.keys(groups).length && next.actions.some((a) => a.id === 'drill')) {
                  next = await dashboardStep('drill', next.state, groups, request.signal)
                  if (request.signal.aborted) return
                }
                const recordPage = saved.get('recordPage')
                if (recordPage && /^[1-9]\d*$/.test(recordPage) && next.actions.some((a) => a.id === 'jump')) {
                  next = await dashboardStep('jump', next.state, { recordPage }, request.signal)
                  if (request.signal.aborted) return
                }
              }
              path = ''
            }
          }
        }
        if (window.location.pathname.replace(/\/$/, '') === '/my-dashboards') {
          const params = new URLSearchParams(window.location.search)
          if (action === 'add' || action.startsWith('detail:')) {
            if (action === 'add') params.set('view', 'gallery')
            else params.set('detail', action.slice(7))
            path = '/my-dashboards?' + params
          }
          if (next.view === 'detail' && params.has('detail')) {
            for (const key of ['rowGroup', 'columnGroup', 'recordPage']) {
              const value = next.fields?.find((field) => field.key === key)?.value
              if (value && !(key === 'recordPage' && value === '1')) params.set(key, value)
              else params.delete(key)
            }
            path = '/my-dashboards?' + params
            setDetailPath(path)
          }
          if (path && window.location.pathname + window.location.search !== path) {
            appliedSearch.current = path.split('?')[1] ?? ''
            window.history.pushState(null, '', path)
          }
        }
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
    if (search === appliedSearch.current) return
    appliedSearch.current = search
    pending.current?.abort()
    pending.current = null
    const params = new URLSearchParams(search)
    const id = params.get('id')
    const applied = Object.fromEntries(
      Array.from(params.entries()).filter(([key, value]) => /^scope\d*$/.test(key) && value)
    )
    const detail = params.get('detail')
    const destination = detail ? 'detail:' + detail : params.get('view') === 'gallery' ? 'add' : ''
    void submit(id ? 'open:' + id : 'list', '', id ? applied : {}, destination)
  }, [submit, search])
  useEffect(
    () => () => {
      appliedSearch.current = null
      pending.current?.abort()
      pending.current = null
    },
    []
  )
  useEffect(() => {
    if (screen?.title) heading.current?.focus()
  }, [screen?.title])
  const board = !!screen && isBoard(screen)
  const dirty = screen?.fields?.some((field) => (values[field.key] ?? '') !== (field.value ?? ''))
  const [confirmation, setConfirmation] = useState<DashboardAction>()
  const [automatic, setAutomatic] = useState(false)
  const [lastRefresh, setLastRefresh] = useState<Date>()
  useEffect(() => {
    if (!board) {
      setAutomatic(false)
      return
    }
    setLastRefresh(
      screen?.asOf && Number.isFinite(Date.parse(screen.asOf)) ? new Date(screen.asOf) : new Date()
    )
  }, [screen, board])
  useEffect(() => {
    if (!board || !screen || dirty || busy || error || confirmation) return
    const refresh = () => {
      if (document.visibilityState === 'visible') void submit('refresh', screen.state, values)
    }
    document.addEventListener('visibilitychange', refresh)
    const timer = automatic ? window.setInterval(refresh, 60_000) : undefined
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.clearInterval(timer)
    }
  }, [board, screen, dirty, busy, error, automatic, submit, values, confirmation])

  const run = (action: DashboardAction) => {
    if (action.id.startsWith('grant:')) {
      const label = (key: string) =>
        screen?.fields
          ?.find((field) => field.key === key)
          ?.options?.find((o) => o.value === values[key])?.label
      const recipient = label('audience')
      if (values.audience && recipient)
        setConfirmation({
          ...action,
          confirm: `Give ${recipient} ${label('scope')} access? This replaces their existing grant. Source permissions still apply.`,
        })
    } else if (action.confirm) setConfirmation(action)
    else void submit(action.id, screen?.state ?? '', values)
  }
  const button = (action: DashboardAction) => {
    const Icon =
      (action.id !== 'refresh' || board) && Object.prototype.hasOwnProperty.call(icons, action.id)
        ? icons[action.id as keyof typeof icons]
        : undefined
    return (
      <button
        type="button"
        key={action.id}
        disabled={busy || (action.id.startsWith('grant:') && !values.audience)}
        data-qqq-id={`button-dashboard-${action.id}`}
        className={cn(
          buttonClass(
            action.primary ? 'primary' : action.destructive ? 'destructive' : 'secondary'
          ),
          'pointer-coarse:min-h-11'
        )}
        onClick={() => run(action)}
      >
        {Icon && <Icon aria-hidden="true" className="h-4 w-4" />}
        {action.label}
      </button>
    )
  }
  const menu = (label: string, actions: DashboardAction[]) =>
    actions.length > 0 && (
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            disabled={busy}
            aria-label={label}
            title={label}
            className={cn(iconButtonClass(), 'pointer-coarse:min-h-11 pointer-coarse:min-w-11')}
          >
            <Ellipsis aria-hidden="true" className="h-5 w-5" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            collisionPadding={8}
            className={cn(
              MENU_CONTENT_CLASS,
              'max-h-[var(--radix-dropdown-menu-content-available-height)]'
            )}
          >
            {actions.map((action) => (
              <DropdownMenu.Item
                key={action.id}
                disabled={busy}
                className={cn(MENU_ITEM_CLASS, action.destructive && 'text-destructive')}
                onSelect={() => run(action)}
              >
                {action.label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    )
  const actions = screen?.actions ?? []
  const cards = screen?.cards ?? []
  const recipient = screen?.fields?.find((f) => f.key === 'audience')
  const access = screen?.fields?.find((f) => f.key === 'scope')
  const grant = recipient && access?.options && actions.find((a) => a.id.startsWith('grant:'))
  const library = actions.some((action) => action.id === 'search')
  const toolbar = board || library
  const canEdit = board && actions.some((a) => a.id === 'add')
  const reading = !!screen?.view && board && !editing && cards.length > 0
  const affected = cards.filter((c) => c.controlApplied).length
  const fields = toolbar ? (screen?.fields ?? []) : []
  const active = board ? fields.filter((field) => field.value) : []
  const appliedLabels = active.map(
    (field) =>
      field.label +
      ' · ' +
      (field.options?.find((o) => o.value === field.value)?.label ?? field.value)
  )
  const filter = actions.find((action) => action.id === (board ? 'filter' : 'search'))
  const hasFilters = !!filter && fields.length > 0
  const freshness = board && lastRefresh && (
    <span className="text-xs text-muted-foreground">
      {error ? 'Refresh failed · Last updated' : 'Refreshed'} {lastRefresh.toLocaleTimeString()}
    </span>
  )
  const refreshControls = board && (
    <div className={cn('flex flex-wrap items-center gap-3', hasFilters && 'ml-auto')}>
      {active.length > 0 && affected > 0 && (
        <span className="text-xs text-muted-foreground" role="status">
          {appliedLabels.join(' · ')} · {affected} {affected === 1 ? 'widget' : 'widgets'}
        </span>
      )}
      {hasFilters && freshness}
      <WidgetHeaderToggle
        label="Refresh every minute"
        checked={automatic}
        onChange={setAutomatic}
        qqqId="dashboard-auto-refresh"
      />
      {automatic && (dirty || error) && (
        <span className="text-xs text-muted-foreground">Automatic refresh paused</span>
      )}
      {actions.filter((a) => a.id === 'refresh').map(button)}
    </div>
  )
  const subtitle = screen?.subtitle
  const separator = subtitle?.indexOf(' · ') ?? -1
  const description =
    board && subtitle && separator >= 0 && subtitle.slice(separator + 3) === screen?.title
      ? subtitle.slice(0, separator)
      : subtitle
  const from =
    board && screen?.dashboardId
      ? '&' + new URLSearchParams({ from: returnPath, fromLabel: screen.title })
      : screen?.view === 'detail' && origin
        ? '&' + new URLSearchParams({ from: detailPath || returnPath, fromLabel: detailPath ? screen.title : origin })
        : ''
  const back = board
    ? actions.find((a) => a.id === 'list')
    : screen?.view === 'sharing' || actions.some((a) => a.id.startsWith('audience:'))
      ? undefined
      : actions.find((a) => a.id === 'refresh')
  const items = cards.map((card, index) => ({
    name: 'dashboards-' + index,
    label: card.title,
    gridColumns: library ? 4 : (card.width ?? 12),
    type: analyticalWidgetType(card),
    hasPermission: true,
  }))
  return (
    <section
      aria-busy={busy}
      className="space-y-6 [overflow-wrap:anywhere]"
      data-qqq-id="my-dashboards"
    >
      {back && (
        <BackLink
          href={board ? (libraryHref ?? '/my-dashboards') : returnPath}
          label={board ? 'My Dashboards' : origin || 'dashboard'}
          onNavigate={board && libraryHref ? undefined : () => run(back)}
        />
      )}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0" aria-live="polite">
          <div className="flex items-center gap-3">
            <LayoutDashboard className="h-7 w-7 shrink-0 text-primary" aria-hidden="true" />
            <h1
              ref={heading}
              tabIndex={-1}
              className="outline-none min-w-0 break-words text-2xl font-bold tracking-tight text-foreground"
            >
              {screen?.title ?? 'My Dashboards'}
            </h1>
          </div>
          {(description || (!hasFilters && freshness)) && (
            <p className="mt-1 flex flex-wrap items-baseline gap-x-3 text-sm text-muted-foreground">
              {description}
              {!hasFilters && freshness}
            </p>
          )}
          {busy && (
            <span role="status" className="sr-only">
              Loading…
            </span>
          )}
          {screen?.message && <p>{screen.message}</p>}
        </div>
        {toolbar && (
          <div className="flex flex-wrap items-center gap-2">
            {!hasFilters && refreshControls}
            {canEdit && screen?.view && cards.length > 0 && (
              <button
                className={buttonClass(reading ? 'primary' : 'secondary')}
                disabled={busy}
                type="button"
                onClick={() => setEditing(!editing)}
              >
                {reading ? (
                  <Pencil aria-hidden className="h-4 w-4" />
                ) : (
                  <Eye aria-hidden className="h-4 w-4" />
                )}
                {reading ? 'Edit dashboard' : 'Preview'}
              </button>
            )}
            {actions
              .filter(
                (a) =>
                  !(reading && (a.id === 'add' || a.id === 'review')) &&
                  a !== filter &&
                  a !== back &&
                  a.id !== 'refresh' &&
                  !(board && secondary.has(a.id))
              )
              .map(button)}
            {board &&
              menu(
                'Dashboard actions',
                actions.filter(
                  (a) => secondary.has(a.id) && (!reading || a.id === 'copy' || a.id === 'history')
                )
              )}
          </div>
        )}
      </header>
      {error && (
        <div role="alert" className={ALERT_CLASS}>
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
      {toolbar && hasFilters && filter && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <form
            className={cn(
              'flex w-full flex-wrap items-center gap-2',
              fields.length === 1 && 'max-w-md'
            )}
            onSubmit={(event) => {
              event.preventDefault()
              run(filter)
            }}
          >
            {fields.map((field) => (
              <div
                key={field.key}
                className="flex min-w-0 max-w-full flex-1 items-center gap-2 basis-56"
              >
                {board && <span className={LABEL_CLASS}>{field.label}</span>}
                <MetadataInput
                  field={field}
                  className="min-w-0 flex-1"
                  disabled={busy}
                  search
                  value={values[field.key] ?? ''}
                  onValueChange={(value) => setValues({ ...values, [field.key]: value })}
                />
              </div>
            ))}
            <button type="submit" disabled={busy} className={buttonClass()}>
              {filter.label}
            </button>
            {board && active.length > 0 && (
              <button
                type="button"
                disabled={busy}
                className={buttonClass('secondary')}
                onClick={() =>
                  void submit(
                    filter.id,
                    screen?.state ?? '',
                    Object.fromEntries(fields.map((field) => [field.key, '']))
                  )
                }
              >
                {fields.length === 1 ? 'Clear' : 'Clear all'}
              </button>
            )}
          </form>
          {refreshControls}
        </div>
      )}
      {!toolbar && screen && (
        <div className="space-y-4">
          {!!screen.fields?.length && (
            <fieldset
              disabled={busy}
              className={cn(CARD_CLASS, 'grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3')}
            >
              {screen.fields.map((field) => {
                if (grant && (field === recipient || field === access)) return null
                const display = values.display ?? ''
                if (field.key === 'text' && display !== 'note' && !values.text) return null
                if (field.key === 'destination' && display !== 'link' && !values.destination)
                  return null
                if (field.key === 'baseline' && display !== 'change' && !values.baseline)
                  return null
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
                const change = (value: string) => {
                  const changed = { ...values, [field.key]: value }
                  setValues(changed)
                  if (field.key === 'source' && actions.some((a) => a.id === 'gallerySource'))
                    void submit('gallerySource', screen.state, changed)
                  if (/^binding\d+$/.test(field.key) && actions.some((a) => a.id === 'configure'))
                    void submit('configure', screen.state, changed)
                  if (field.key === 'filter' && actions.some((a) => a.id === 'configure'))
                    void submit('configure', screen.state, { ...changed, match: '' })
                }
                return (
                  <div className="contents" key={field.key}>
                    {heading && (
                      <h2 className="col-span-full mt-2 border-t border-border pt-4 text-sm font-semibold">
                        {heading}
                      </h2>
                    )}
                    <label className={cn(LABEL_CLASS, 'min-w-0')}>
                      {field.label}
                      <MetadataInput
                        field={field}
                        className="mt-1.5 w-full font-normal"
                        value={values[field.key] ?? ''}
                        onValueChange={change}
                      />
                    </label>
                  </div>
                )
              })}
              {grant && recipient && access?.options && (
                <ShareGrantForm
                  recipient={
                    <label className={LABEL_CLASS}>
                      {recipient.label}
                      <MetadataInput
                        id="share-audience"
                        field={recipient}
                        value={values.audience ?? ''}
                        className="mt-1 w-full"
                        onValueChange={(audience) => setValues({ ...values, audience })}
                      />
                    </label>
                  }
                  scopeLabel={access.label}
                  scope={values.scope ?? ''}
                  options={access.options}
                  onScopeChange={(scope) => setValues({ ...values, scope })}
                  busy={busy}
                  disabled={!values.audience}
                  submitLabel={grant.label}
                  onGrant={() => run(grant)}
                />
              )}
            </fieldset>
          )}
          <div className="flex flex-wrap gap-2">
            {actions
              .filter(
                (a) => a !== back && a !== grant && a.id !== 'gallerySource' && a.id !== 'configure'
              )
              .map(button)}
          </div>
        </div>
      )}
      <AppWidgetGrid
        items={items}
        render={(meta, index) => {
          const card = cards[index]
          const sublabel =
            card.subtitle !== card.title
              ? card.subtitle
              : card.drill?.rowField
                ? 'By ' + humanizeSegment(card.drill.rowField)
                : undefined
          const href = drillHref(card.drill)
          const detail = card.actions?.find((a) => a.id.startsWith('detail:'))
          const query = href && from ? href + from : undefined
          const results =
            !query && board && detail && screen?.dashboardId
              ? returnPath + '&' + new URLSearchParams({ detail: detail.id.slice(7) })
              : undefined
          const direct = (card.actions ?? []).filter((a) => !widgetEdit.has(a.id.split(':')[0]))
          const more = reading ? [] : (card.actions ?? []).filter((a) => !direct.includes(a))
          return (
            <WidgetBlock
              widgetMetaData={meta}
              data={{ sublabel }}
              className="min-w-0"
              headerActions={
                <>
                  {card.kind === 'unavailable' &&
                    board &&
                    actions.some((a) => a.id === 'refresh') && (
                      <WidgetHeaderLinkButton
                        label="Retry"
                        disabled={busy}
                        qqqId={`retry-${meta.name}`}
                        onClick={() => void submit('refresh', screen!.state, {})}
                      />
                    )}
                  {direct.map((a) => (
                    <WidgetHeaderLinkButton
                      href={a.id.startsWith('detail:') ? query : undefined}
                      key={a.id}
                      label={a.label}
                      disabled={busy}
                      qqqId={`button-${meta.name}-${a.id}`}
                      onClick={() => run(a)}
                    />
                  ))}
                  {menu(`Actions for ${card.title}`, more)}
                </>
              }
            >
              {board && active.length > 0 && card.controlApplied === false && (
                <p className="text-sm text-muted-foreground">
                  {active.length === 1
                    ? active[0].label + ' filter does not apply'
                    : 'Filters do not apply'}
                </p>
              )}
              {card.message && (
                <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                  {card.message}
                </p>
              )}
              <AnalyticalResult card={card} widgetName={meta.name} from={from} results={results} />
            </WidgetBlock>
          )
        }}
      />
      {confirmation && (
        <ConfirmDialog
          open
          scope="dashboard"
          title={confirmation.label}
          confirmLabel={confirmation.label}
          destructive={Boolean(confirmation.destructive)}
          pending={busy}
          onCancel={() => setConfirmation(undefined)}
          onConfirm={() => {
            setConfirmation(undefined)
            void submit(confirmation.id, screen?.state ?? '', values)
          }}
        >
          {confirmation.confirm}
        </ConfirmDialog>
      )}
    </section>
  )
}
