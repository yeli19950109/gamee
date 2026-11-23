import type { AgentResult, StageChatEvent } from '@galgame/shared'
import { runAuthorAgent } from './author-agent'
import type { ServerSettings } from './settings'
import type { StudioStore } from './store'

export function stageChat(store: StudioStore, id: string, instruction: string, lineIndex: number, settings: ServerSettings, signal: AbortSignal) {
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
          result = await runAuthorAgent(original, instruction, settings, combined, {
            lineIndex, onStep: (step, preview) => send({ type: 'step', step, preview }),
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
        if (!streamAbort.signal.aborted) controller.close()
      })
    },
    cancel(reason) { streamAbort.abort(reason) },
  })
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
