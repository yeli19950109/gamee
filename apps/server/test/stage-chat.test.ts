import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'
import { createDemoProject, type Project, type StageChatEvent } from '@galgame/shared'
import { createApp } from '../src/app'
import { saveSettings } from '../src/settings'
import { StudioStore } from '../src/store'

let store: StudioStore
let project: Project
let app: ReturnType<typeof createApp>
beforeEach(() => {
  project = createDemoProject()
  const play = project.play!
  const scene = project.scenes.find(scene => scene.id === play.sceneId)!
  scene.visualMode = 'layered'
  scene.castIds = ['director-actor']
  project.characters.push({ ...project.characters[0]!, id: 'director-actor', name: '澪' })
  scene.portraitCharacterId = scene.castIds[0]
  play.history.push({
    ...play.history[0]!, timeMinutes: 18 * 60, title: '临时站台', location: '雨廊',
    dialogue: [{ speaker: '我', text: '雨很大。' }, { speaker: '澪', text: '请把信给我。' }], input: '从小路绕行',
  })
  play.choices = [{ text: '问雨何时停' }]
  store = new StudioStore(':memory:', project)
  app = createApp(store)
  saveSettings(store.db, { provider: 'compatible', model: 'director', baseURL: 'http://model.test/v1', imageEndpoint: 'http://image.test/render' })
})
afterEach(() => { mock.restore(); store.db.close() })

function chat(instruction: string, lineIndex = 1, requestId?: string) {
  return app.handle(new Request(`http://localhost/api/projects/${project.id}/play/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instruction, lineIndex, requestId }),
  }))
}
function finish(content: string) {
  return Response.json({ id: 'r', model: 'director', created: 1,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] })
}
function action(name: string, args: object) {
  return Response.json({ id: 'r', model: 'director', created: 1, choices: [{
    index: 0, message: { role: 'assistant', content: null,
      tool_calls: [{ id: crypto.randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
    finish_reason: 'tool_calls',
  }] })
}
type Message = { role: string; content: string }
const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
function model(reply: (n: number, messages: Message[], signal?: AbortSignal | null) => Response | Promise<Response>) {
  let n = 0
  return spyOn(transport, 'fetch').mockImplementation(async (_url, init) =>
    reply(++n, JSON.parse(String(init?.body)).messages, init?.signal))
}
async function events(response: Response): Promise<StageChatEvent[]> {
  expect(response.headers.get('content-type')).toContain('application/x-ndjson')
  return (await response.text()).trim().split('\n').map(line => JSON.parse(line))
}

test('stage Q&A includes the visible line, current time and previously committed conversation', async () => {
  model((n, messages) => {
    const prompt = messages.at(-1)!.content
    expect(prompt).toContain('"currentLine":{"speaker":"澪","text":"请把信给我。"}')
    expect(prompt).toContain('"lineIndex":1')
    expect(prompt).toContain('"clock":"18:00"')
    expect(prompt).toContain('临时站台')
    if (n === 2) expect(messages).toContainEqual({ role: 'assistant', content: '她想收下这封信。' })
    return finish(n === 1 ? '她想收下这封信。' : '可以先问她原因。')
  })
  const first = await events(await chat('她想做什么？'))
  expect(first).toMatchObject([{ type: 'done', result: { steps: [], summary: '她想收下这封信。' } }])
  await events(await chat('那么我能怎么回应？'))
  const saved = store.read(project.id).project
  expect(saved.play?.directorChat?.map(message => message.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
  expect(saved.play!.history).toEqual(project.play!.history)
})

test('step events stream before commit; current-line edits, choices and clock persist together', async () => {
  const release = Promise.withResolvers<void>()
  model(async n => {
    if (n === 1) return action('writeCurrentLine', { text: '请收下这枚车票。' })
    if (n === 2) {
      await release.promise
      return action('writeCurrentTurn', { choices: [{ text: '收下车票' }] })
    }
    if (n === 3) return action('setStageTime', { day: 2, hour: 6, minute: 20 })
    return finish('已改为清晨递车票的场景。')
  })
  const response = await chat('修改当前对白和选项，并将时间调到第二天清晨')
  const reader = response.body!.getReader()
  try {
    const first = JSON.parse(new TextDecoder().decode((await reader.read()).value))
    expect(first).toMatchObject({ type: 'step', step: { tool: 'writeCurrentLine', changed: true },
      preview: { turn: { dialogue: [{ text: '雨很大。' }, { text: '请收下这枚车票。' }] } } })
    expect(Object.keys(first.preview).sort()).toEqual(['cast', 'choices', 'dialogueBoxStyle', 'portrait', 'projectTitle', 'scene', 'turn'])
    expect(Object.keys(first.preview.portrait).sort()).toEqual(['id', 'name', 'portraitUrl'])
    expect(first.preview.cast).toEqual([expect.objectContaining({ id: 'director-actor', name: '澪' })])
    expect(store.read(project.id).revision).toBe(0)
  } finally { release.resolve() }
  let rest = ''
  for (;;) {
    const next = await reader.read()
    if (next.done) break
    rest += new TextDecoder().decode(next.value)
  }
  const tail = rest.trim().split('\n').map(line => JSON.parse(line))
  expect(tail.map(event => event.type)).toEqual(['step', 'step', 'done'])
  expect(tail[0].preview.choices).toEqual([{ text: '收下车票' }])
  expect(tail[1].preview.turn.timeMinutes).toBe(1440 + 380)
  const saved = store.read(project.id).project
  expect(tail.at(-1).result.project).toEqual(saved)
  expect(saved.play!.history[0]).toEqual(project.play!.history[0])
  expect(saved.play!.history[1]).toMatchObject({
    title: '临时站台', location: '雨廊', timeMinutes: 1440 + 380,
    dialogue: [{ speaker: '我', text: '雨很大。' }, { speaker: '澪', text: '请收下这枚车票。' }],
  })
  expect(saved.play!.choices).toEqual([{ text: '收下车票' }])
  expect(saved.scenes).toEqual(project.scenes)
})

test('editing the authored scene syncs only explicitly named snapshot fields', async () => {
  const id = project.play!.sceneId
  model(n => n === 1 ? action('writeScene', { id, backgroundPrompt: '雾中的月台' })
    : n === 2 ? action('writeScene', { id, choices: [{ text: '打开收音机' }], dialogue: [{ speaker: '我', text: '有信号吗？' }] })
    : finish('完成。'))
  const result = await events(await chat('修改剧本中的背景、对白和选项'))
  expect(result.at(-1)?.type).toBe('done')
  const saved = store.read(project.id).project
  const scene = saved.scenes.find(scene => scene.id === id)!
  expect(saved.play!.choices).toEqual(scene.choices)
  expect(saved.play!.history[0]).toEqual(project.play!.history[0])
  expect(saved.play!.history[1]).toEqual({ ...project.play!.history[1], dialogue: scene.dialogue })
})

test('rendering stage background edits only the displayed time variant without sending its bytes to the model', async () => {
  const id = project.play!.sceneId
  const data = 'data:image/webp;base64,cGhvdG8='
  await store.edit(project.id, draft => {
    draft.scenes.find(scene => scene.id === id)!.phaseBackgrounds = { dusk: data }
    return draft
  })
  let round = 0
  spyOn(transport, 'fetch').mockImplementation(async (url, init) => {
    const payload = String(init?.body)
    if (String(url) === 'http://image.test/render') {
      expect(JSON.parse(payload)).toMatchObject({ referenceUrl: data })
      return Response.json({ url: 'https://image.test/dusk.webp' })
    }
    expect(payload).not.toContain('cGhvdG8=')
    round++
    if (round === 1) return action('inspectProject', {})
    if (round === 2) return action('renderImage', { kind: 'background', id })
    return finish('已更新黄昏背景。')
  })
  expect((await events(await chat('重新绘制舞台当前背景'))).at(-1)?.type).toBe('done')
  const scene = store.read(project.id).project.scenes.find(scene => scene.id === id)!
  expect(scene.phaseBackgrounds?.dusk).toBe('https://image.test/dusk.webp')
  expect(scene.backgroundUrl).toBe(project.scenes[0]!.backgroundUrl)
})

test('a concurrent project edit returns an error event and discards the whole director turn', async () => {
  const originalPlay = store.read(project.id).project.play
  model(async n => {
    if (n === 1) return action('writeCurrentTurn', { title: '未保存的场景' })
    await store.edit(project.id, draft => ({ ...draft, title: '作者保存的标题' }))
    return finish('已更改场景标题。')
  })
  const streamed = await events(await chat('为这一幕改标题'))
  expect(streamed.map(event => event.type)).toEqual(['step', 'error'])
  const saved = store.read(project.id).project
  expect(saved.title).toBe('作者保存的标题')
  expect(saved.play).toEqual(originalPlay)
})

test('cancelling a live response signals the model and discards staged edits and chat messages', async () => {
  const pending = Promise.withResolvers<AbortSignal>()
  const stopped = Promise.withResolvers<void>()
  model(async (n, _messages, signal) => {
    if (n === 1) return action('writeCurrentTurn', { location: '未保存的地点' })
    pending.resolve(signal!)
    await new Promise<void>(resolve => signal!.addEventListener('abort', () => resolve(), { once: true }))
    stopped.resolve()
    return finish('这段回复会被丢弃。')
  })
  const reader = (await chat('修改当前舞台地点')).body!.getReader()
  expect(JSON.parse(new TextDecoder().decode((await reader.read()).value)).type).toBe('step')
  const upstream = await pending.promise
  await reader.cancel()
  await stopped.promise
  expect(upstream.aborted).toBe(true)
  expect(store.read(project.id).revision).toBe(0)
})

test('the director can stage two actors, bind an aliased speaker and repaint only the visible CG variant', async () => {
  const sceneId = project.play!.sceneId
  const nightCg = 'data:image/png;base64,bl9jZw=='
  await store.edit(project.id, draft => {
    const scene = draft.scenes.find(scene => scene.id === sceneId)!
    scene.cgUrl = 'https://art.test/base-cg.png'
    scene.phaseCgs = { dusk: nightCg }
    scene.phaseBackgrounds = { dusk: 'https://art.test/unchanged-layer.png' }
    draft.characters.push({ ...draft.characters[0]!, id: 'outsider', name: '来客', gifUrl: 'data:image/gif;base64,Z2lm' })
    return draft
  })
  let round = 0
  spyOn(transport, 'fetch').mockImplementation(async (url, init) => {
    const payload = String(init?.body)
    if (String(url) === 'http://image.test/render') {
      expect(JSON.parse(payload).referenceUrl).toBe(nightCg)
      return Response.json({ url: 'https://art.test/cg.png' })
    }
    expect(payload).not.toMatch(/bl9jZw==|Z2lm|unchanged-layer/)
    round++
    if (round === 1) return action('writeScene', { id: sceneId, visualMode: 'cg', castIds: ['outsider', 'director-actor'], castMode: 'speaking' })
    if (round === 2) return action('writeCurrentLine', { characterId: 'outsider', speaker: '戴帽子的旅人' })
    if (round === 3) return action('inspectProject', {})
    if (round === 4) return action('renderImage', { kind: 'background', id: sceneId })
    return finish('已调整出场角色并重绘事件 CG。')
  })
  const result = await events(await chat('编排场景并重绘事件 CG'))
  expect(result.at(-1)?.type).toBe('done')
  const saved = store.read(project.id).project
  const current = saved.scenes.find(scene => scene.id === sceneId)!
  expect(current).toMatchObject({ visualMode: 'cg', castIds: ['outsider', 'director-actor'], castMode: 'speaking',
    cgUrl: 'https://art.test/base-cg.png', phaseCgs: { dusk: 'https://art.test/cg.png' }, phaseBackgrounds: { dusk: 'https://art.test/unchanged-layer.png' } })
  expect(saved.play!.history.at(-1)!.dialogue[1]).toMatchObject({ characterId: 'outsider', speaker: '戴帽子的旅人' })
})

test('directing a listener preserves other cues and uses the costume carried from the previous turn', async () => {
  const motion = { group: 'Greet', index: 0 }
  await store.edit(project.id, draft => {
    const listener = draft.characters.find(person => person.id === 'director-actor')!
    listener.looks = [{ id: 'cloak', name: '斗篷', portraitType: 'live2d', portraitUrl: 'data:image/png;base64,secret',
      live2dModelUrl: '/assets/private-model.json', live2dCatalog: { expressions: ['shy'], motions: [motion] } }]
    const other = { ...listener, id: 'other', name: '乘客', imageExpressions: [{ id: 'smile', name: '笑', url: '/smile-secret.png' }] }
    draft.characters.push(other)
    const active = draft.scenes.find(scene => scene.id === draft.play!.sceneId)!
    active.castIds = [other.id, listener.id]
    const prior = draft.play!.history[0]!, current = draft.play!.history.at(-1)!
    prior.dialogue = [{ speaker: '旁白', text: '入场', performance: [{ characterId: listener.id, lookId: 'cloak' }] }]
    current.dialogue[1] = { speaker: other.name, characterId: other.id, text: '请收下。',
      performance: [{ characterId: other.id, expressionId: 'smile' }, { characterId: listener.id, motion }] }
    return draft
  })
  model((round, messages) => {
    const input = JSON.stringify(messages)
    expect(input).not.toMatch(/base64,secret|private-model|smile-secret/)
    expect(input).toContain('cloak')
    if (round === 1) return action('setStagePerformance', { characterId: 'director-actor', expressionId: 'shy' })
    if (round === 2) return action('writeCurrentLine', { text: '请收下这封信。' })
    return finish('已让旁听的角色露出害羞的表情。')
  })
  const changes = await events(await chat('让旁边的旧友害羞，再微调说话人的台词'))
  expect(changes.at(-1)?.type).toBe('done')
  const preview = changes[0]
  if (preview?.type !== 'step') throw new Error('缺少预览')
  expect(preview.preview?.cast?.[1]?.looks?.[0]?.live2dModelUrl).toBe('/assets/private-model.json')
  const saved = store.read(project.id).project.play!.history
  expect(saved.at(-1)!.dialogue[1]).toEqual({ speaker: '乘客', characterId: 'other', text: '请收下这封信。',
    performance: [{ characterId: 'other', expressionId: 'smile' }, { characterId: 'director-actor', expressionId: 'shy', motion }] })
  expect(saved[0]!.dialogue[0]!.performance).toEqual([{ characterId: 'director-actor', lookId: 'cloak' }])
})

test('invented stage performance assets cannot be committed by a director summary', async () => {
  model(round => round === 1 ? action('setStagePerformance', { characterId: 'director-actor', lookId: 'missing-look' }) : finish('已完成。'))
  const changes = await events(await chat('换成不存在的造型'))
  expect(changes.at(-1)).toMatchObject({ type: 'error' })
  expect(store.read(project.id).revision).toBe(0)
})

test('the director patches initial and live blocking independently, with false and zero preserved', async () => {
  const sceneId = project.play!.sceneId
  await store.edit(project.id, draft => {
    const scene = draft.scenes.find(scene => scene.id === sceneId)!
    scene.initialStaging = [{ characterId: 'director-actor', scale: 1.2, x: 40 }]
    const turn = draft.play!.history.at(-1)!
    turn.dialogue[1]!.performance = [{ characterId: 'director-actor', x: 73, zIndex: 3 }]
    return draft
  })
  model((round, messages) => {
    if (round === 1) return action('writeScene', { id: sceneId, initialStaging: [{ characterId: 'director-actor', visible: false, x: 0 }] })
    if (round === 2) return action('setStagePerformance', { characterId: 'director-actor', visible: true, y: 0, zIndex: 0 })
    if (round === 3) return action('inspectProject', {})
    expect(messages.at(-1)?.content).toContain('"visible":true,"x":73,"y":0,"scale":1.2,"zIndex":0')
    return finish('已编排登场。')
  })
  const output = await events(await chat('开场隐藏演员，再让她从当前位置登场'))
  expect(output.at(-1)?.type).toBe('done')
  expect(output[0]).toMatchObject({ type: 'step', preview: { scene: { initialStaging: [{ characterId: 'director-actor', visible: false, x: 0, scale: 1.2 }] } } })
  expect(output[1]).toMatchObject({ type: 'step', preview: { turn: { dialogue: [{}, { performance: [{ characterId: 'director-actor', visible: true, x: 73, y: 0, zIndex: 0 }] }] } } })
})

function cancelChat(projectId: string, requestId: string) {
  return app.handle(new Request(`http://localhost/api/projects/${projectId}/play/chat/${requestId}/cancel`, { method: 'POST' }))
}

test('explicitly stopping a request rolls back the preview even when its browser connection stays open', async () => {
  const original = store.read(project.id)
  const waiting = Promise.withResolvers<AbortSignal>(), finishLate = Promise.withResolvers<void>()
  model(async (step, _messages, signal) => {
    if (step === 1) return action('writeCurrentTurn', { location: '暂时退场' })
    if (step === 2) {
      waiting.resolve(signal!)
      await finishLate.promise
    }
    return finish('模型依然发来了最终回复')
  })
  const reader = (await chat('退场', 1, 'current')).body!.getReader()
  const preview = JSON.parse(new TextDecoder().decode((await reader.read()).value))
  expect(preview.preview.turn.location).toBe('暂时退场')
  const upstream = await waiting.promise
  try {
    expect(await (await cancelChat('other-project', 'current')).json()).toEqual({ cancelled: false })
    expect(await (await cancelChat(project.id, 'unrelated')).json()).toEqual({ cancelled: false })
    expect(upstream.aborted).toBe(false)
    expect(await (await cancelChat(project.id, 'current')).json()).toEqual({ cancelled: true })
    expect(upstream.aborted).toBe(true)
  } finally { finishLate.resolve() }
  let tail = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    tail += new TextDecoder().decode(value)
  }
  expect(tail).not.toContain('"type":"done"')
  expect(store.read(project.id)).toEqual(original)

  const confirmed = await events(await chat('重新提问', 1, 'next'))
  expect(confirmed.at(-1)?.type).toBe('done')
  expect(await (await cancelChat(project.id, 'next')).json()).toEqual({ cancelled: false })
  expect(store.read(project.id).revision).toBe(1)
})

test('a stop that reaches the server before the chat prevents the pending job from starting', async () => {
  const provider = model(() => finish('不应发出请求'))
  await cancelChat(project.id, 'early')
  expect((await chat('未开始的任务', 1, 'early')).status).toBe(409)
  expect(provider).not.toHaveBeenCalled()
  expect(store.read(project.id).revision).toBe(0)
})
