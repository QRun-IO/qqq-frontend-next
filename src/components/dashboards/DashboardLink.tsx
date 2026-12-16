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

/** @file Optional signed-in navigation. */
'use client'
import Link from 'next/link'
import { LayoutDashboard } from 'lucide-react'
import { UI_API_EXTENSION, useUiApiExtensionInstalled } from '@/lib/api/ui-api-extensions'
/** Links to personal dashboards when registered.
 * @param props - Active route.
 * @returns A link or nothing.
 */
export default function DashboardLink({ pathname }: { pathname: string }) {
  if (!useUiApiExtensionInstalled(UI_API_EXTENSION.dashboards)) return null
  const active =
    pathname.replace(/\/$/, '') === '/my-dashboards' || /^\/app\/myDashboard(?:\/|$)/.test(pathname)
  return (
    <Link
      href="/my-dashboards/"
      data-qqq-id="sidebar-item-dashboards"
      aria-current={active ? 'page' : undefined}
      className="mb-1 flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-accent aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
    >
      <LayoutDashboard size={18} aria-hidden /> My Dashboards
    </Link>
  )
}
