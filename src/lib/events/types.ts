export interface ActivityEvent {
  id: number
  taskId: number
  type: 'task_status' | 'llm_thinking' | 'tool_call' | 'tool_result' | 'final_message' | 'agent_message'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any
  createdAt: string
}
