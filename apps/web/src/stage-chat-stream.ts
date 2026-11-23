import type { AgentResult, StageChatEvent } from '@galgame/shared'

export async function sendStageMessage(projectId: string, instruction: string, lineIndex: number, signal: AbortSignal,
  onStep: (event: Extract<StageChatEvent, {type: 'step'}>) => void): Promise<AgentResult> {
  const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/play/chat', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instruction, lineIndex }),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || `请求失败（${response.status}）`)
  }
  if (!response.body) throw new Error('未收到舞台回复')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      pending += value ?? ''
      const lines = pending.split('\n')
      pending = done ? '' : lines.pop()!
      for (const line of lines) {
        if (!line.trim()) continue
        const event = JSON.parse(line) as StageChatEvent
        if (event.type === 'error') throw new Error(event.message)
        if (event.type === 'done') return event.result
        if (event.type === 'step') onStep(event)
      }
      if (done) throw new Error('连接已中断，请重新打开对话核对进度。')
    }
  } finally {
    reader.releaseLock()
  }
}
