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
 * @file AssistantHeaderButton — the header's assistant toggle with its unread badge; renders
 * nothing when the assistant is unavailable.
 */

'use client'

import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'

import { HEADER_BADGE_CLASS, HEADER_BUTTON_CLASS, HEADER_STATUS_DOT_CLASS, HeaderIconAnchor } from '@/components/layout/HeaderMenu'
import { cn } from '@/lib/utils/cn'
import { assistantKeys, useAssistant } from './assistant-context'

/**
 * Toggles the assistant panel ("Ask"); the badge counts unread replies and the dot shows a reply
 * being written. The sparkles icon alone is ambiguous, so from 1440 px it carries the text label
 * "Ask" (its tooltip says so below that).
 *
 * @returns The button, or null when the assistant is unavailable.
 */
export function AssistantHeaderButton() {
  const assistant = useAssistant()
  const { data: busy = false } = useQuery({ queryKey: assistantKeys.busy(), queryFn: () => false, enabled: false })
  if (!assistant?.enabled) return null
  const { open, unreadCount, toggle, triggerRef } = assistant
  const label = unreadCount > 0 ? `Ask the assistant, ${unreadCount} unread (Ctrl+J or ⌘J)` : 'Ask the assistant (Ctrl+J or ⌘J)'
  return (
    <button
      ref={triggerRef}
      type="button"
      onClick={(event) => {
        // WebKit can activate a button without focusing it; focus returns here on close
        event.currentTarget.focus({ preventScroll: true })
        toggle()
      }}
      className={cn(HEADER_BUTTON_CLASS, 'gap-2')}
      aria-label={label}
      title="Ask the assistant (Ctrl+J or ⌘J)"
      aria-pressed={open}
      data-qqq-id="button-assistant"
    >
      {/* the indicators sit on the icon: the button's corner is past the label from 1440 px */}
      <HeaderIconAnchor>
        <Sparkles className="h-5 w-5" aria-hidden="true" />
        {busy && <span className={cn(HEADER_STATUS_DOT_CLASS, 'bg-primary motion-safe:animate-pulse')} role="status" aria-label="Assistant is answering" data-qqq-id="assistant-busy" />}
        {unreadCount > 0 && (
          <span className={cn(HEADER_BADGE_CLASS, 'bg-primary text-primary-foreground')} aria-hidden="true" data-qqq-id="assistant-unread-badge">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </HeaderIconAnchor>
      <span className="hidden text-sm font-medium min-[1440px]:inline" aria-hidden="true">Ask</span>
    </button>
  )
}
