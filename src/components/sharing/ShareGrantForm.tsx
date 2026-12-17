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

/** @file Shared recipient, access and submit controls for QQQ sharing processes. */
import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { MetadataInput } from '@/components/forms/MetadataInput'
import { buttonClass, LABEL_CLASS } from '@/components/ui/controls'

interface ShareGrantProps {
  recipient: ReactNode
  scopeLabel: string
  scope: string
  options: { value: string; label: string }[]
  onScopeChange: (value: string) => void
  onGrant: () => void
  submitLabel: string
  busy: boolean
  disabled: boolean
}

/** Present an authorized audience picker while leaving the owning process in charge of the mutation.
 * @param props - Directory or inline picker, scope choices and grant action.
 * @returns The grant controls shared by records and process forms.
 */
export function ShareGrantForm({
  recipient,
  scopeLabel,
  scope,
  options,
  onScopeChange,
  onGrant,
  submitLabel,
  busy,
  disabled,
}: ShareGrantProps) {
  return (
    <div className="col-span-full mt-2 flex flex-wrap items-end gap-3">
      <div className="min-w-[12rem] flex-1">{recipient}</div>
      <label className={LABEL_CLASS}>
        {scopeLabel}
        <MetadataInput
          field={{ label: scopeLabel, type: 'choice', options }}
          id="share-scope"
          value={scope}
          onValueChange={onScopeChange}
          disabled={busy}
          className="mt-1 block"
        />
      </label>
      <button
        type="button"
        onClick={onGrant}
        disabled={busy || disabled}
        className={buttonClass('primary')}
        data-qqq-id="button-share-save"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {submitLabel}
      </button>
    </div>
  )
}
