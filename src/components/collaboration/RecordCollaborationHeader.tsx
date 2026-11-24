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

/** @file Lazy record presence, sharing and ownership controls. */
'use client'
import { useState } from 'react'
import dynamic from 'next/dynamic'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QRecord, QTableMetaData } from '@/types'
import { useCollaborationPresence } from '@/lib/hooks/use-collaboration-presence'
import { useRealtimeChannel } from '@/lib/hooks/use-realtime-channel'
import { getRecordFeatures, putAssignment } from '@/lib/api/collaboration'
import { queryKeys } from '@/lib/query-client'
import { updateRecord } from '@/lib/api/tables'
import { canEditRecords } from '@/lib/auth/permissions'
import { isNotEditable, sendableValues } from '@/lib/utils/record-write-values'
import { recordVersion } from '@/lib/utils/record-version'
import { pluralize } from '@/lib/utils/string-utils'
import { PresenceAvatars, PresenceReconnecting } from './PresenceAvatars'
import { CollaborationDialog, collaborationButton } from './CollaborationDialog'
import { PeoplePicker } from './PeoplePicker'
const Share = dynamic(() => import('./ShareDialog').then((m) => m.ShareDialog), { ssr: false })
/** Metadata field values take precedence over the qbit assignment summary.
 * @param props - Table, record and extension availability.
 * @returns Header controls.
 */
export function RecordCollaborationHeader({
  table,
  record,
  available,
}: {
  table: QTableMetaData
  record: QRecord
  available: boolean
}) {
  const pk = String(record.values[table.primaryKeyField])
  const target = { table: table.name, pk }
  const features = table.recordFeatures
  const [share, setShare] = useState(false)
  const [assign, setAssign] = useState(false)
  // A role kept in a field of the record is assigned by updating that field, so it is offered
  // only when the table takes an update from this person and does not mark the field not
  // editable; a role the collaboration service keeps is assigned through its own route.
  const roleField = { assigneeUserId: features?.ownership?.assigneeFieldName, ownerUserId: features?.ownership?.ownerFieldName }
  const roles = (['assigneeUserId', 'ownerUserId'] as const).filter((name) => {
    const nativeField = roleField[name]
    return !nativeField || (canEditRecords(table) && !isNotEditable(table.fields[nativeField]))
  })
  const [chosenRole, setRole] = useState<'ownerUserId' | 'assigneeUserId'>('assigneeUserId')
  const role = roles.includes(chosenRole) ? chosenRole : (roles[0] ?? chosenRole)
  const [selected, setSelected] = useState<string[]>([])
  const cache = useQueryClient()
  const realtime = features?.features?.some((f) => f === 'PRESENCE' || f === 'FOLLOW') === true
  useRealtimeChannel(`record:${table.name}:${pk}`, undefined, realtime)
  useRealtimeChannel('user:me', undefined, available)
  const presence = useCollaborationPresence(
    table.name,
    pk,
    false,
    undefined,
    available && features?.features?.includes('PRESENCE')
  )
  const summary = useQuery({
    queryKey: queryKeys.collaborationResource(table.name, pk, 'features'),
    queryFn: () => getRecordFeatures(target),
    enabled: available && !!features,
  })
  const assignment = useMutation({
    mutationFn: async () => {
      const nativeField = roleField[role]
      if (nativeField) {
        await updateRecord(
          table.name,
          pk,
          sendableValues(table, { [nativeField]: selected[0] ?? null }),
          undefined,
          recordVersion(table, record)
        )
      } else {
        await putAssignment(target, { [role]: selected[0] ?? null })
      }
    },
    onSuccess: () => {
      setAssign(false)
      void cache.invalidateQueries({ queryKey: queryKeys.collaborationRecord(table.name, pk) })
      void cache.invalidateQueries({ queryKey: queryKeys.tableRecord(table.name, pk) })
      void cache.invalidateQueries({ queryKey: queryKeys.collaborationMyWork() })
    },
  })
  const ownerField = features?.ownership?.ownerFieldName
  const assigneeField = features?.ownership?.assigneeFieldName
  const owner = ownerField
    ? (record.displayValues?.[ownerField] ?? record.values[ownerField])
    : summary.data?.owner
  const assignee = assigneeField
    ? (record.displayValues?.[assigneeField] ?? record.values[assigneeField])
    : summary.data?.assignee
  const capabilities = summary.data?.capabilities ?? features?.capabilities
  // The summary answers while presence cannot, and then says so itself. That is the server's word
  // that the room could not be read, which an empty room never carries. It only lifts the silence
  // below: the presence hook still decides when presence is back, on its own backoff, so the line
  // goes away with the first presence answer and the summary is not asked again.
  const presenceUnavailable = summary.data?.extensions?.presence?.status === 'unavailable'
  return (
    <div
      className="flex basis-full flex-wrap items-center gap-x-4 gap-y-2 text-sm"
      data-qqq-id="record-collaboration-header"
    >
      {presence.viewers.length > 0 && <PresenceAvatars viewers={presence.viewers} />}
      {/* Nobody else here looks like nothing, so a lost connection does too; it is only said when
          the people who were shown had to be taken away, or when the server itself says that
          presence is unavailable. The line stands where the avatars would be. */}
      {(presence.hadViewers || (presence.reconnecting && presenceUnavailable)) && <PresenceReconnecting />}
      {(owner != null || assignee != null) && (
        <dl className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {owner != null && (
            <div className="flex gap-1">
              <dt className="text-muted-foreground">Owner</dt>
              <dd className="break-words">{String(owner)}</dd>
            </div>
          )}
          {assignee != null && (
            <div className="flex gap-1">
              <dt className="text-muted-foreground">Assignee</dt>
              <dd className="break-words">{String(assignee)}</dd>
            </div>
          )}
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {available && capabilities?.assign === true && roles.length > 0 && (
          <button
            type="button"
            className={collaborationButton}
            onClick={() => setAssign(true)}
            data-qqq-id="record-assign"
          >
            Assign
          </button>
        )}
        {available && features?.features?.includes('SHARING') && (
          <button
            type="button"
            className={collaborationButton}
            onClick={() => setShare(true)}
            data-qqq-id="record-share"
          >
            Share
          </button>
        )}
      </div>
      {share && (
        <Share
          record={target}
          canShare={capabilities?.share === true}
          onClose={() => setShare(false)}
        />
      )}
      {assign && (
        <CollaborationDialog title="Assign record" open onOpenChange={setAssign}>
          <label className="block">
            Role
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as typeof role)}
              className={collaborationButton}
              data-qqq-id="assignment-role"
            >
              {roles.includes('assigneeUserId') && <option value="assigneeUserId">Assignee</option>}
              {roles.includes('ownerUserId') && <option value="ownerUserId">Owner</option>}
            </select>
          </label>
          <PeoplePicker record={target} selected={selected} onChange={setSelected} requireRead />
          <button
            className={collaborationButton}
            disabled={assignment.isPending}
            onClick={() => assignment.mutate()}
            data-qqq-id="assignment-save"
          >
            {selected.length ? 'Assign' : 'Clear assignment'}
          </button>
          {assignment.isError && <p role="alert">{assignment.error.message}</p>}
        </CollaborationDialog>
      )}
    </div>
  )
}
/** Table view lease and people count.
 * @param props - Table metadata.
 * @returns Count and avatars.
 */
export function TablePresence({ table, available }: { table: QTableMetaData; available: boolean }) {
  const enabled = available && table.recordFeatures?.features?.includes('PRESENCE') === true
  useRealtimeChannel(`table:${table.name}`)
  useRealtimeChannel('user:me', undefined, available)
  const presence = useCollaborationPresence(table.name, undefined, false, undefined, enabled)
  if (!enabled) return null
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-qqq-id="table-presence">
      <PresenceAvatars viewers={presence.viewers} />
      {/* The count is always here, so its place says when the count is not known for now. */}
      {presence.reconnecting ? (
        <PresenceReconnecting />
      ) : (
        <span>{`${pluralize(presence.viewers.length, 'person', 'people')} viewing`}</span>
      )}
    </div>
  )
}
