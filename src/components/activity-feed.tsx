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
  | { kind: 'agent'; id: number; role: string; text: string }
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
      case 'agent_message':
        items.push({ kind: 'agent', id: event.id, role: event.payload.role, text: event.payload.text })
        break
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
      <span className="inline-flex items-center gap-2 rounded-sm border border-accent-dim bg-accent-soft px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-accent">
        <span className="status-dot" />
        Running
      </span>
    )
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-2 rounded-sm border border-negative/40 bg-negative/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-negative">
        ✕ Error
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-2 rounded-sm border border-border-strong bg-surface-2 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-text-muted">
      ✓ Done
    </span>
  )
}

function ThinkingRow({ label, pulse }: { label: string; pulse: boolean }) {
  return (
    <div className="flex items-center gap-2 font-mono text-xs text-text-faint">
      <span className={pulse ? 'caret text-accent' : 'text-accent'}>▌</span>
      <span className={pulse ? 'animate-pulse' : ''}>{label}</span>
    </div>
  )
}

function ToolBlock({ item }: { item: Extract<FeedItem, { kind: 'tool' }> }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="rounded-sm border border-border bg-bg/40">
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-xs"
      >
        <div className="flex flex-col gap-1">
          <span className="text-text-faint">
            <span className="text-accent">{item.tool}</span>
            <span className="text-text-faint">({item.args ? JSON.stringify(item.args) : ''})</span>
          </span>
          {item.result ? (
            <span className={item.result.isError ? 'text-negative' : 'text-text-muted'}>
              {item.result.summary}
            </span>
          ) : (
            <span className="text-text-faint">running...</span>
          )}
        </div>
        {item.result && <span className="text-text-faint">{expanded ? '▲' : '▼'}</span>}
      </button>
      {expanded && item.result && (
        <pre className="overflow-x-auto border-t border-border bg-surface px-3 py-2 font-mono text-[11px] text-text-muted">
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
    <div className="flex flex-col gap-3">
      <StatusBadge status={status} />
      <div className="flex flex-col gap-2">
        {items.map(item => {
          if (item.kind === 'thinking') {
            return <ThinkingRow key={item.id} label={item.label} pulse={status === 'running' && item.id === lastThinkingId} />
          }
          if (item.kind === 'tool') {
            return <ToolBlock key={item.id} item={item} />
          }
          if (item.kind === 'agent') {
            return (
              <div key={item.id} className="rounded-sm border border-border bg-bg/40 p-3">
                <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.2em] text-accent">
                  {item.role}
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-muted">{item.text}</p>
              </div>
            )
          }
          return (
            <p
              key={item.id}
              className="whitespace-pre-wrap border-l-2 border-accent pl-3 text-sm leading-relaxed text-text"
            >
              {item.text}
            </p>
          )
        })}
      </div>
    </div>
  )
}
