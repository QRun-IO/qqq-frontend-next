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
 * @file Build facts of the running application, for the About dialog: which release, commit and
 * environment the server reports in `metaData.environmentValues` (signed-in users only), read
 * defensively so a server that reports none, or reports something malformed, shows less and
 * never an error. See docs/ABOUT.md.
 */

/**
 * Names of the build facts in `metaData.environmentValues`. An application publishes one by
 * setting `QQQ_ENV_<name>` in its environment, or by adding it to its instance's environment
 * values; the server sends only the names on its allow-list.
 */
export const BUILD_ENVIRONMENT_VALUES = {
  /** The deployment's name, e.g. `dev`, `staging`, `prod`. */
  environment: 'APP_ENVIRONMENT',
  /** The application's release as deployed, e.g. `0.1.3`, `0.1.2-RC.3`, `0.2.0-SNAPSHOT.1a2b3c4`. */
  release: 'APP_VERSION',
  /** The commit the running image was built from (7 to 40 hex digits). */
  commit: 'APP_COMMIT',
  /** When the running image was built (ISO-8601 instant). */
  builtAt: 'APP_BUILT_AT',
  /** When the server process that answered started (ISO-8601 instant). */
  startedAt: 'APP_STARTED_AT',
  /** The QQQ version the application runs on. */
  qqqVersion: 'QQQ_VERSION',
} as const

/** The build facts a server reported; a fact it did not report (or misreported) is absent. */
export interface ApplicationBuildInfo {
  /** The deployment's name. */
  environment?: string
  /** The application's release as deployed. */
  release?: string
  /** The full commit id the server reported. */
  commit?: string
  /** When the running image was built, as an ISO-8601 instant in UTC. */
  builtAt?: string
  /** When the server process started, as an ISO-8601 instant in UTC. */
  startedAt?: string
  /** The QQQ version the application runs on. */
  qqqVersion?: string
}

/** One line of the About dialog. */
export interface AboutRow {
  /** Stable key, also the row's `data-qqq-id` suffix. */
  key: 'environment' | 'release' | 'build' | 'builtAt' | 'startedAt' | 'frontend' | 'qqq' | 'uiApi'
  /** The label shown. */
  label: string
  /** The value shown. */
  value: string
  /** The value copied, when it differs from the one shown (the full commit id). */
  copyValue?: string
  /** An ISO-8601 instant, for a `<time>` element. */
  dateTime?: string
}

/** What the About dialog knows besides the server's build facts. */
export interface AboutVersions {
  /** This frontend's version. */
  frontendVersion?: string
  /** The server's UI API version. */
  uiApiVersion?: string
}

// a version or release name, as Maven and image tags write them
const VERSION = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/
const COMMIT = /^[0-9a-f]{7,40}$/
const ENVIRONMENT = /^[0-9A-Za-z][0-9A-Za-z ._-]{0,31}$/
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/

/** What a server answers for a fact it does not know. */
const UNKNOWN = 'unknown'

/**
 * A reported value when it has the expected shape.
 *
 * @param value - The reported value.
 * @param shape - The shape it must have.
 * @returns The trimmed value, or undefined when absent, `unknown` or misshapen.
 */
function shaped(value: unknown, shape: RegExp): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text.toLowerCase() !== UNKNOWN && shape.test(text) ? text : undefined
}

/**
 * A reported instant, normalised to UTC.
 *
 * @param value - The reported value.
 * @returns The instant as `YYYY-MM-DDTHH:mm:ss.sssZ`, or undefined when it is not one.
 */
function instant(value: unknown): string | undefined {
  const text = shaped(value, INSTANT)
  const time = text ? Date.parse(text) : NaN
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined
}

/**
 * Reads the build facts from `metaData.environmentValues`.
 *
 * @param environmentValues - The environment values the server published, if any.
 * @returns The facts that were reported with the expected shape.
 */
export function readBuildInfo(environmentValues: Record<string, unknown> | null | undefined): ApplicationBuildInfo {
  const values = environmentValues && typeof environmentValues === 'object' ? environmentValues : {}
  const info: ApplicationBuildInfo = {
    environment: shaped(values[BUILD_ENVIRONMENT_VALUES.environment], ENVIRONMENT),
    release: shaped(values[BUILD_ENVIRONMENT_VALUES.release], VERSION),
    commit: shaped(values[BUILD_ENVIRONMENT_VALUES.commit], COMMIT),
    builtAt: instant(values[BUILD_ENVIRONMENT_VALUES.builtAt]),
    startedAt: instant(values[BUILD_ENVIRONMENT_VALUES.startedAt]),
    qqqVersion: shaped(values[BUILD_ENVIRONMENT_VALUES.qqqVersion], VERSION),
  }
  // absent facts are left out, so `'release' in info` means it was reported
  return Object.fromEntries(Object.entries(info).filter(([, value]) => value !== undefined))
}

/**
 * The short form of a commit id.
 *
 * @param commit - The full commit id.
 * @returns Its first seven characters.
 */
export function shortCommit(commit: string): string {
  return commit.slice(0, 7)
}

/**
 * An instant to the minute in UTC, the same for every viewer: `2026-11-10 22:50 UTC`.
 *
 * @param isoInstant - An ISO-8601 instant.
 * @returns The text, or an empty string when the value is not an instant.
 */
export function formatUtcMinute(isoInstant: string): string {
  const time = Date.parse(isoInstant)
  if (!Number.isFinite(time)) return ''
  const iso = new Date(time).toISOString()
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`
}

/**
 * The About dialog's lines, in order, leaving out whatever is not known.
 *
 * @param build - The server's build facts.
 * @param versions - This frontend's version and the server's UI API version.
 * @returns The rows to show.
 */
export function aboutRows(build: ApplicationBuildInfo, versions: AboutVersions = {}): AboutRow[] {
  const frontendVersion = shaped(versions.frontendVersion, VERSION)
  const uiApiVersion = shaped(versions.uiApiVersion, VERSION)
  const rows: Array<AboutRow | false | undefined | ''> = [
    build.environment && { key: 'environment', label: 'Environment', value: build.environment },
    build.release && { key: 'release', label: 'Release', value: build.release },
    build.commit && { key: 'build', label: 'Build', value: shortCommit(build.commit), copyValue: build.commit },
    build.builtAt && { key: 'builtAt', label: 'Built', value: formatUtcMinute(build.builtAt), dateTime: build.builtAt },
    build.startedAt && { key: 'startedAt', label: 'Server started', value: formatUtcMinute(build.startedAt), dateTime: build.startedAt },
    frontendVersion && { key: 'frontend', label: 'Next UI', value: frontendVersion },
    build.qqqVersion && { key: 'qqq', label: 'QQQ', value: build.qqqVersion },
    uiApiVersion && { key: 'uiApi', label: 'UI API', value: uiApiVersion },
  ]
  return rows.filter((row): row is AboutRow => Boolean(row))
}

/**
 * The About dialog as plain text, for a support ticket.
 *
 * @param appName - The application's name, when it has one.
 * @param rows - The dialog's rows.
 * @returns One line for the name (when it has one) and one per row (`Label: value`), with the full commit id.
 */
export function aboutDetailsText(appName: string | undefined, rows: AboutRow[]): string {
  const name = appName?.trim()
  return [...(name ? [name] : []), ...rows.map((row) => `${row.label}: ${row.copyValue ?? row.value}`)].join('\n')
}
