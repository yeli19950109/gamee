import type { AgentResult, StageChatEvent } from '@galgame/shared'

export async function sendStageMessage(projectId: string, instruction: string, lineIndex: number, signal: AbortSignal,
  onStep: (event: Extract<StageChatEvent, {type: 'step'}>) => void, sessionId?: string): Promise<AgentResult> {
  signal.throwIfAborted()
  const url = '/api/projects/' + encodeURIComponent(projectId) + '/play/chat'
  const requestId = crypto.randomUUID()
  let reader: ReadableStreamDefaultReader<string> | undefined
  const cancel = () => {
    // Some embedded browsers keep forwarding a fetch after its local signal aborts.
    void fetch(url + '/' + requestId + '/cancel', { method: 'POST', keepalive: true }).catch(() => {})
    void reader?.cancel().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const response = await fetch(url, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instruction, lineIndex, sessionId, requestId }),
    })
    signal.throwIfAborted()
    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      throw new Error(error.error || `请求失败（${response.status}）`)
    }
    if (!response.body) throw new Error('未收到舞台回复')
    reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let pending = ''
    while (true) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      pending += value ?? ''
      const lines = pending.split('\n')
      pending = done ? '' : lines.pop()!
      for (const line of lines) {
        signal.throwIfAborted()
        if (!line.trim()) continue
        const event = JSON.parse(line) as StageChatEvent
        if (event.type === 'error') throw new Error(event.message)
        if (event.type === 'done') return event.result
        if (event.type === 'step') onStep(event)
      }
      if (done) throw new Error('连接已中断，请重新打开对话核对进度。')
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader?.releaseLock()
  }
}
