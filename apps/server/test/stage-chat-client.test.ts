import { expect, spyOn, test } from 'bun:test'
import { sendStageMessage } from '../../web/src/stage-chat-stream'

test('stopping a buffered response sends an independent cancellation and ignores every later event', async () => {
  let requestId: string | undefined
  const controller = new AbortController()
  const observed: string[] = []
  const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
  const mock = spyOn(transport, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).endsWith('/cancel')) return Response.json({ cancelled: true })
    requestId = JSON.parse(String(init?.body)).requestId
    // This transport ignores AbortSignal and buffers all events in one network chunk.
    return new Response([
      { type: 'step', step: { tool: 'one', label: 'preview', changed: true } },
      { type: 'step', step: { tool: 'two', label: 'late', changed: true } },
      { type: 'done', result: { summary: 'late' } },
    ].map(event => JSON.stringify(event)).join('\n') + '\n')
  })
  try {
    const result = sendStageMessage('demo', '离开舞台', 0, controller.signal, event => {
      observed.push(event.step.label)
      controller.abort()
    })
    await expect(result).rejects.toHaveProperty('name', 'AbortError')
    expect(observed).toEqual(['preview'])
    expect(requestId).toBeTruthy()
    expect(mock).toHaveBeenCalledWith('/api/projects/demo/play/chat/' + requestId + '/cancel', { method: 'POST', keepalive: true })
  } finally { mock.mockRestore() }
})
