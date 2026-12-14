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

import { describe, expect, it } from 'vitest'

import type { QTableMetaData } from '@/types'
import { previewJoins } from './filter-and-columns-utils'

/**
 * A person table exposing one join to `team` with the given read permission flag.
 *
 * @param readPermission - The join table's readPermission value (possibly malformed).
 * @returns The table metadata.
 */
function personJoinedToTeam(readPermission: unknown): QTableMetaData {
  return {
    name: 'person',
    label: 'Person',
    fields: {},
    exposedJoins: [{
      label: 'Team',
      isMany: true,
      joinTable: { name: 'team', label: 'Team', readPermission, fields: {} },
      joinPath: [{ name: 'personTeam', type: 'MANY_TO_ONE', leftTable: 'person', rightTable: 'team' }],
    }],
  } as unknown as QTableMetaData
}

describe('previewJoins (A-14)', () => {
  it('joins a readable table whose fields are shown', () => {
    expect(previewJoins(personJoinedToTeam(true), ['name', 'team.name'], {})).toEqual({
      joins: [{ joinTable: 'team', select: true, type: 'LEFT', joinName: 'personTeam' }],
      includeDistinct: true,
    })
  })

  it.each([undefined, null, false, 'true', 1, {}])('never joins a table whose readPermission is %j', (flag) => {
    expect(previewJoins(personJoinedToTeam(flag), ['name', 'team.name'], {})).toEqual({ includeDistinct: false })
  })
})
