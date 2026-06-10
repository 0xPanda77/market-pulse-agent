'use client'

import { useState } from 'react'
import { ActivityFeed } from '@/components/activity-feed'
import type { ActivityEvent } from '@/lib/events/types'

interface Run {
  id: string
  question: string
  events: ActivityEvent[]
}

export default function ResearchPage() {
  const [question, setQuestion] = useState('')
  const [runs, setRuns] = useState<Run[]>([])
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const q = question.trim()
    if (!q || loading) return

    const runId = crypto.randomUUID()
    setRuns(prev => [...prev, { id: runId, question: q, events: [] }])
    setQuestion('')
    setLoading(true)

    try {
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      })

      if (!res.body) throw new Error('No response stream')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const chunks = buffer.split('\n\n')
        buffer = chunks.pop() ?? ''

        for (const chunk of chunks) {
          const line = chunk.trim()
          if (!line.startsWith('data: ')) continue
          const event = JSON.parse(line.slice('data: '.length)) as ActivityEvent

          setRuns(prev =>
            prev.map(run => (run.id === runId ? { ...run, events: [...run.events, event] } : run))
          )
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setRuns(prev =>
        prev.map(run =>
          run.id === runId
            ? {
                ...run,
                events: [
                  ...run.events,
                  {
                    id: -1,
                    taskId: -1,
                    type: 'task_status',
                    payload: { status: 'error', error: message },
                    createdAt: new Date().toISOString(),
                  },
                ],
              }
            : run
        )
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 p-6">
      <h1 className="text-xl font-semibold">Market Pulse — Research</h1>

      <div className="flex flex-col gap-6">
        {runs.map(run => (
          <div key={run.id} className="flex flex-col gap-2 rounded-lg border border-gray-200 p-4">
            <p className="text-sm font-medium text-gray-900">{run.question}</p>
            <ActivityFeed events={run.events} />
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="sticky bottom-6 flex gap-2">
        <input
          type="text"
          value={question}
          onChange={e => setQuestion(e.target.value)}
          placeholder="Ask about your portfolio or the market..."
          disabled={loading}
          className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none disabled:bg-gray-50"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {loading ? 'Working...' : 'Ask'}
        </button>
      </form>
    </div>
  )
}
