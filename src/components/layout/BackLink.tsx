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

/** @file Return link above records, queries and process forms. */
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'

/** Preserve the originating route, including the source's query state.
 * @param props - Safe local URL, source label and automation identifier.
 * @returns The standard back link.
 */
export function BackLink({ href, label, onNavigate, qqqId = 'link-back-to-source' }: {
  href: string
  label: string
  qqqId?: string
  onNavigate?: () => void
}) {
  return (
    <Link href={href} onNavigate={onNavigate ? event => {event.preventDefault(); onNavigate()} : undefined} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11" data-qqq-id={qqqId}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to {label}
    </Link>
  )
}
