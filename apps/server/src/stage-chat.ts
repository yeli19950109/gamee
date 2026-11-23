import type { AgentResult, StageChatEvent } from '@galgame/shared'
import { runAuthorAgent } from './author-agent'
import { HttpError } from './errors'
import { checkCursor, type Cursor } from './play-archive'
import type { ServerSettings } from './settings'
import type { StudioStore } from './store'

export function createStageChats(store: StudioStore) {
  const active = new Map<string, AbortController>()
  const stoppedBeforeStart = new Set<string>()
  const keyFor = (projectId: string, requestId: string) => JSON.stringify([projectId, requestId])

  function cancel(projectId: string, requestId: string) {
    const key = keyFor(projectId, requestId)
    const job = active.get(key)
    if (job) job.abort(new Error('舞台对话已停止'))
    else if (!stoppedBeforeStart.has(key)) {
      // A quick stop can overtake the original POST on a different connection.
      stoppedBeforeStart.add(key)
      setTimeout(() => stoppedBeforeStart.delete(key), 30_000).unref()
    }
    return { cancelled: !!job }
  }

  function start(id: string, instruction: string, cursor: Cursor, settings: ServerSettings, signal: AbortSignal, requestId?: string) {
    if (!requestId) return stageChat(store, id, instruction, cursor, settings, signal)
    const key = keyFor(id, requestId)
    if (stoppedBeforeStart.delete(key)) throw new HttpError(409, '舞台对话已停止')
    if (active.has(key)) throw new HttpError(409, '这条舞台请求正在处理')
    const job = new AbortController()
    active.set(key, job)
    return stageChat(store, id, instruction, cursor, settings, AbortSignal.any([signal, job.signal]), () => active.delete(key))
  }

  return { start, cancel }
}

function stageChat(store: StudioStore, id: string, instruction: string, cursor: Cursor, settings: ServerSettings, signal: AbortSignal, finished?: () => void) {
  const encoder = new TextEncoder()
  const streamAbort = new AbortController()
  const combined = AbortSignal.any([signal, streamAbort.signal])
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      function send(event: StageChatEvent) {
        if (!streamAbort.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      }
      async function respond() {
        let result!: AgentResult
        const project = await store.edit(id, async original => {
          if (cursor.sessionId !== undefined) checkCursor(original, cursor)
          result = await runAuthorAgent(original, instruction, settings, combined, {
            lineIndex: cursor.lineIndex ?? 0, onStep: (step, preview) => send({ type: 'step', step, preview }),
          })
          combined.throwIfAborted()
          const play = result.project.play!
          play.directorChat = [...(play.directorChat ?? []), { role: 'user', text: instruction }, { role: 'assistant', text: result.summary }]
          return result.project
        })
        send({ type: 'done', result: { ...result, project } })
      }
      void respond().catch(error => {
        send({ type: 'error', message: error instanceof Error ? error.message : '舞台对话未能完成' })
      }).finally(() => {
        finished?.()
        if (!streamAbort.signal.aborted) controller.close()
      })
    },
    cancel(reason) { streamAbort.abort(reason) },
  })
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
