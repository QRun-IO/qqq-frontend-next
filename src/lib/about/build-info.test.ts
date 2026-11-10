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

// The build facts behind the About dialog: read from metaData.environmentValues, shown only when well formed

import { describe, expect, it } from 'vitest'

import { aboutDetailsText, aboutRows, formatUtcMinute, readBuildInfo, shortCommit } from './build-info'

const COMMIT = '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d'

describe('readBuildInfo', () => {
  it('reads every fact a server publishes', () => {
    expect(readBuildInfo({
      APP_ENVIRONMENT: 'dev',
      APP_VERSION: '0.2.0-SNAPSHOT.1a2b3c4',
      APP_COMMIT: COMMIT,
      APP_BUILT_AT: '2026-11-10T22:50:31Z',
      APP_STARTED_AT: '2026-11-10T17:04:09.120-06:00',
      QQQ_VERSION: '4.1.0-RC.29',
      ANALYTICS_PROVIDERS: 'google',
    })).toEqual({
      environment: 'dev',
      release: '0.2.0-SNAPSHOT.1a2b3c4',
      commit: COMMIT,
      builtAt: '2026-11-10T22:50:31.000Z',
      startedAt: '2026-11-10T23:04:09.120Z',
      qqqVersion: '4.1.0-RC.29',
    })
  })

  it.each(['0.1.3', '0.1.2-RC.3', '0.2.0-SNAPSHOT.1a2b3c4', 'v1.0.0+build.7'])('accepts the release name %s', (release) => {
    expect(readBuildInfo({ APP_VERSION: ` ${release} ` })).toEqual({ release })
  })

  it('reports nothing for a server that publishes no build facts', () => {
    expect(readBuildInfo(undefined)).toEqual({})
    expect(readBuildInfo(null)).toEqual({})
    expect(readBuildInfo({})).toEqual({})
    expect(readBuildInfo({ environment: 'mock', version: '0.1.0-mock' })).toEqual({})
  })

  it('leaves out a fact the server does not know or misreports, and keeps the others', () => {
    expect(readBuildInfo({
      APP_ENVIRONMENT: 'unknown',
      APP_VERSION: '0.1.3',
      APP_COMMIT: 'Unknown',
      APP_BUILT_AT: 'yesterday',
      APP_STARTED_AT: '2026-13-45T99:99:99Z',
      QQQ_VERSION: '',
    })).toEqual({ release: '0.1.3' })
  })

  it('never passes on a value that is not a short, plain name', () => {
    expect(readBuildInfo({
      APP_ENVIRONMENT: '<img src=x onerror=alert(1)>',
      APP_VERSION: 'x'.repeat(65),
      APP_COMMIT: '1A2B3C4',
      APP_BUILT_AT: 1731278400000,
      APP_STARTED_AT: { at: 'now' },
      QQQ_VERSION: 'jdbc:postgresql://db.internal:5432/forge',
    })).toEqual({})
    expect(readBuildInfo({ APP_COMMIT: 'abc123' })).toEqual({})
    expect(readBuildInfo({ APP_COMMIT: '1a2b3c4' })).toEqual({ commit: '1a2b3c4' })
  })
})

describe('formatUtcMinute and shortCommit', () => {
  it('shows an instant to the minute in UTC, the same for every viewer', () => {
    expect(formatUtcMinute('2026-11-10T22:50:31Z')).toBe('2026-11-10 22:50 UTC')
    expect(formatUtcMinute('2026-11-10T17:04:09-06:00')).toBe('2026-11-10 23:04 UTC')
    expect(formatUtcMinute('not a date')).toBe('')
  })

  it('shortens a commit id to seven characters', () => {
    expect(shortCommit(COMMIT)).toBe('1a2b3c4')
    expect(shortCommit('1a2b3c4')).toBe('1a2b3c4')
  })
})

describe('aboutRows', () => {
  const full = readBuildInfo({
    APP_ENVIRONMENT: 'prod',
    APP_VERSION: '0.1.3',
    APP_COMMIT: COMMIT,
    APP_BUILT_AT: '2026-11-10T22:50:31Z',
    APP_STARTED_AT: '2026-11-10T23:04:09Z',
    QQQ_VERSION: '4.1.0-RC.29',
  })

  it('lists every known fact in order, with the full commit to copy', () => {
    const rows = aboutRows(full, { frontendVersion: '1.0.0-RC.39', uiApiVersion: '1.8.0' })
    expect(rows.map((row) => [row.label, row.value])).toEqual([
      ['Environment', 'prod'],
      ['Release', '0.1.3'],
      ['Build', '1a2b3c4'],
      ['Built', '2026-11-10 22:50 UTC'],
      ['Server started', '2026-11-10 23:04 UTC'],
      ['Next UI', '1.0.0-RC.39'],
      ['QQQ', '4.1.0-RC.29'],
      ['UI API', '1.8.0'],
    ])
    expect(rows.find((row) => row.key === 'build')?.copyValue).toBe(COMMIT)
    expect(rows.find((row) => row.key === 'builtAt')?.dateTime).toBe('2026-11-10T22:50:31.000Z')
    expect(rows.filter((row) => row.copyValue).map((row) => row.key)).toEqual(['build'])
  })

  it('shows only what is known against a server that reports nothing', () => {
    expect(aboutRows({}, { frontendVersion: '1.0.0-RC.39', uiApiVersion: '1.4.0' }).map((row) => row.label)).toEqual(['Next UI', 'UI API'])
    expect(aboutRows({}, { frontendVersion: 'unknown' })).toEqual([])
    expect(aboutRows({})).toEqual([])
  })

  it('shows a release without a commit or dates', () => {
    expect(aboutRows({ release: '0.2.0-SNAPSHOT.1a2b3c4' }, { frontendVersion: '1.0.0-RC.39' }).map((row) => row.label)).toEqual(['Release', 'Next UI'])
  })

  it('writes the details as plain text, with the full commit id', () => {
    const rows = aboutRows(full, { frontendVersion: '1.0.0-RC.39', uiApiVersion: '1.8.0' })
    expect(aboutDetailsText('Acme Orders', rows)).toBe([
      'Acme Orders',
      'Environment: prod',
      'Release: 0.1.3',
      `Build: ${COMMIT}`,
      'Built: 2026-11-10 22:50 UTC',
      'Server started: 2026-11-10 23:04 UTC',
      'Next UI: 1.0.0-RC.39',
      'QQQ: 4.1.0-RC.29',
      'UI API: 1.8.0',
    ].join('\n'))
    expect(aboutDetailsText(undefined, aboutRows({}, { frontendVersion: '1.0.0-RC.39' }))).toBe('Next UI: 1.0.0-RC.39')
  })
})
