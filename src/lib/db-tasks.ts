import { getDb } from './db'

export type TaskStatus = 'running' | 'done' | 'error'

export async function createTask(question: string): Promise<number> {
  const { rows } = await getDb().query<{ id: number }>(
    `INSERT INTO tasks (question, status) VALUES ($1, 'running') RETURNING id`,
    [question]
  )
  return rows[0].id
}

export async function updateTaskStatus(taskId: number, status: TaskStatus): Promise<void> {
  await getDb().query(`UPDATE tasks SET status = $1, updated_at = now() WHERE id = $2`, [
    status,
    taskId,
  ])
}

export interface TaskEvent {
  id: number
  taskId: number
  type: string
  payload: unknown
  createdAt: string
}

export async function insertEvent(taskId: number, type: string, payload: unknown): Promise<TaskEvent> {
  const { rows } = await getDb().query<{ id: number; created_at: string }>(
    `INSERT INTO events (task_id, type, payload_json) VALUES ($1, $2, $3) RETURNING id, created_at`,
    [taskId, type, JSON.stringify(payload)]
  )
  return { id: rows[0].id, taskId, type, payload, createdAt: rows[0].created_at }
}

export async function getEventsForTask(taskId: number): Promise<TaskEvent[]> {
  const { rows } = await getDb().query<{
    id: number
    task_id: number
    type: string
    payload_json: unknown
    created_at: string
  }>(`SELECT id, task_id, type, payload_json, created_at FROM events WHERE task_id = $1 ORDER BY id`, [
    taskId,
  ])
  return rows.map(r => ({
    id: r.id,
    taskId: r.task_id,
    type: r.type,
    payload: r.payload_json,
    createdAt: r.created_at,
  }))
}

export async function insertMessages(
  taskId: number,
  messages: Array<{ role: string; content: unknown }>
): Promise<void> {
  const db = getDb()
  for (const m of messages) {
    await db.query(`INSERT INTO messages (task_id, role, content_json) VALUES ($1, $2, $3)`, [
      taskId,
      m.role,
      JSON.stringify(m.content),
    ])
  }
}
