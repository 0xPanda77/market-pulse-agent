'use client'

import { useState } from 'react'
import type { ActivityEvent } from '@/lib/events/types'

type FeedItem =
  | { kind: 'thinking'; id: number; label: string }
  | {
      kind: 'tool'
      id: number
      toolCallId: string
      tool: string
      args: unknown
      result?: { summary: string; raw: unknown; isError?: boolean }
    }
  | { kind: 'final'; id: number; text: string }

function buildFeed(events: ActivityEvent[]): { items: FeedItem[]; status: 'running' | 'done' | 'error' } {
  const items: FeedItem[] = []
  const toolItemByCallId = new Map<string, FeedItem & { kind: 'tool' }>()
  let status: 'running' | 'done' | 'error' = 'running'

  for (const event of events) {
    switch (event.type) {
      case 'task_status':
        status = event.payload.status
        break
      case 'llm_thinking':
        items.push({ kind: 'thinking', id: event.id, label: event.payload.label })
        break
      case 'tool_call': {
        const item: FeedItem & { kind: 'tool' } = {
          kind: 'tool',
          id: event.id,
          toolCallId: event.payload.toolCallId,
          tool: event.payload.tool,
          args: event.payload.args,
        }
        toolItemByCallId.set(item.toolCallId, item)
        items.push(item)
        break
      }
      case 'tool_result': {
        const item = toolItemByCallId.get(event.payload.toolCallId)
        if (item) {
          item.result = {
            summary: event.payload.summary,
            raw: event.payload.raw,
            isError: event.payload.isError,
          }
        }
        break
      }
      case 'final_message':
        items.push({ kind: 'final', id: event.id, text: event.payload.text })
        break
    }
  }

  return { items, status }
}

function StatusBadge({ status }: { status: 'running' | 'done' | 'error' }) {
  if (status === 'running') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700">
        <span className="h-2 w-2 animate-pulse rounded-full bg-blue-500" />
        Agent working...
      </span>
    )
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-red-50 px-3 py-1 text-sm font-medium text-red-700">
        ✕ Error
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-green-50 px-3 py-1 text-sm font-medium text-green-700">
      ✓ Done
    </span>
  )
}

function ThinkingRow({ label, pulse }: { label: string; pulse: boolean }) {
  return (
    <div className={`flex items-center gap-2 text-sm text-gray-500 ${pulse ? 'animate-pulse' : ''}`}>
      <span>🤔</span>
      <span>{label}</span>
    </div>
  )
}

function ToolBlock({ item }: { item: Extract<FeedItem, { kind: 'tool' }> }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="rounded-md border border-gray-200 bg-white">
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
      >
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-xs text-gray-400">
            {item.tool}({item.args ? JSON.stringify(item.args) : ''})
          </span>
          {item.result ? (
            <span className={item.result.isError ? 'text-red-600' : 'text-gray-700'}>
              {item.result.summary}
            </span>
          ) : (
            <span className="text-gray-400">running...</span>
          )}
        </div>
        {item.result && <span className="text-xs text-gray-400">{expanded ? '▲' : '▼'}</span>}
      </button>
      {expanded && item.result && (
        <pre className="overflow-x-auto border-t border-gray-100 bg-gray-50 px-3 py-2 text-xs text-gray-600">
          {JSON.stringify(item.result.raw, null, 2)}
        </pre>
      )}
    </div>
  )
}

export function ActivityFeed({ events }: { events: ActivityEvent[] }) {
  const { items, status } = buildFeed(events)
  const lastThinkingId = [...items].reverse().find(i => i.kind === 'thinking')?.id

  return (
    <div className="flex flex-col gap-2">
      <StatusBadge status={status} />
      <div className="flex flex-col gap-2">
        {items.map(item => {
          if (item.kind === 'thinking') {
            return <ThinkingRow key={item.id} label={item.label} pulse={status === 'running' && item.id === lastThinkingId} />
          }
          if (item.kind === 'tool') {
            return <ToolBlock key={item.id} item={item} />
          }
          return (
            <p key={item.id} className="whitespace-pre-wrap text-sm leading-relaxed text-gray-900">
              {item.text}
            </p>
          )
        })}
      </div>
    </div>
  )
}
