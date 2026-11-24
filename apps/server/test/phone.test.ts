import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEmptyProject, type Character, type PhoneThreadResult, type Project, type Scene } from '@galgame/shared'
import { createApp } from '../src/app'
import { saveSettings } from '../src/settings'
import { StudioStore } from '../src/store'

let store: StudioStore
let app: ReturnType<typeof createApp>
let project: Project
let diskDirectory: string | undefined
const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
const first: Character = { id: 'mei', name: '梅', description: '旧书店的店员', personality: '直截了当', dialogueExample: '我喜欢清楚的回答。',
  firstMessage: '', portraitPrompt: '', portraitUrl: 'data:image/png;base64,PRIVATE_IMAGE' }
const second: Character = { ...first, id: 'lan', name: '兰', personality: '寡言', dialogueExample: 'SECOND_CONTACT_VOICE' }
const scene: Scene = { id: 'shop', title: '旧书店', location: '路口', summary: 'UNSEEN_SCENE_SUMMARY', backgroundUrl: '', backgroundPrompt: '',
  dialogue: [{ speaker: first.name, text: '外面开始下雨了。' }, { speaker: '旁白', text: 'UNREAD_NEXT_LINE' }],
  choices: [{ text: '前往车站', targetSceneId: 'next' }], castIds: [first.id] }

beforeEach(() => {
  project = createEmptyProject('书店')
  project.characters = [first, second]
  project.scenes = [scene, { ...scene, id: 'next', title: 'FUTURE_SCENE_TITLE' }]
  project.synopsis = 'UNREAD_PLOT_TWIST'
  project.play = { sceneId: scene.id, history: [{ sceneId: scene.id, title: scene.title, location: scene.location, input: '', timeMinutes: 900, dialogue: scene.dialogue }], choices: scene.choices }
  store = new StudioStore(':memory:', project)
  app = createApp(store)
})
afterEach(() => {
  mock.restore()
  store.db.close()
  if (diskDirectory) rmSync(diskDirectory, { recursive: true, force: true })
  diskDirectory = undefined
})

function request(path: string, method = 'GET', body?: object) {
  return app.handle(new Request('http://localhost/api/projects/' + project.id + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body),
  }))
}
function send(text: string, actor = first.id) {
  return request('/play/phone/' + actor, 'POST', { text, sceneId: scene.id, turnNumber: 1, lineIndex: 0 })
}
async function json<T>(response: Promise<Response>): Promise<T> {
  const res = await response, result = await res.json()
  expect(res.ok, JSON.stringify(result)).toBe(true)
  return result as T
}
function enableModel() {
  saveSettings(store.db, { provider: 'compatible', model: 'phone-model', baseURL: 'http://model.test/v1', imageEndpoint: '' })
}
function reply(content: string) {
  return Response.json({ id: 'msg', model: 'phone-model', created: 1, choices: [
    { index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' },
  ] })
}

test('offline SMS saves both sides to one contact, without changing the story, clock or project revision', async () => {
  const before = store.read(project.id)
  const result = await json<PhoneThreadResult>(send('  现在几点？ '))
  expect(result.messages).toHaveLength(2)
  expect(result.messages[0]).toMatchObject({ role: 'user', text: '现在几点？', timeMinutes: 900 })
  expect(result.messages[1]).toMatchObject({ role: 'assistant', timeMinutes: 900 })
  expect(result.messages[1]!.text).toContain('15:00')
  expect(result.messages[0]!.id).not.toBe(result.messages[1]!.id)
  expect(await json(request('/play/phone/mei'))).toEqual(result)
  expect((await json<PhoneThreadResult>(request('/play/phone/lan'))).messages).toEqual([])
  expect(store.read(project.id)).toEqual({ revision: before.revision,
    project: { ...before.project, play: { ...before.project.play!, phoneChats: { mei: result.messages } } } })
  await request('', 'PATCH', { title: '新标题' })
  expect((await json<Project>(request(''))).play?.phoneChats?.mei).toEqual(result.messages)
  expect(store.db.query<{ document: string }, []>('SELECT document FROM projects').get()!.document).not.toContain('phoneChats')
  expect((await send(' ')).status).toBe(400)
  expect((await send('你好', 'unknown')).status).toBe(404)
})

test('phone roleplay receives the current route state without changing the values', async () => {
  await store.edit(project.id, draft => {
    draft.variables = [{ id: 'trust', name: '对梅的信任', type: 'number', initialValue: 1 }]
    draft.play!.variables = { trust: 3 }
    return draft
  })
  enableModel()
  spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const system = JSON.parse(String(init?.body)).messages[0].content
    expect(system).toContain('"name":"对梅的信任","type":"number","value":3')
    return reply('那封信我收好了。')
  })
  await json(send('你还留着信吗？'))
  expect(store.read(project.id).project.play?.variables).toEqual({ trust: 3 })
})

test('the real SDK sends only this contact thread and the visible story prefix; provider failure leaves history intact', async () => {
  await json(send('OTHER_PRIVATE_MESSAGE', second.id))
  await json(send('记住这条 MEI_MEMORY'))
  enableModel()
  const provider = spyOn(transport, 'fetch').mockImplementation(async (url, init) => {
    expect(String(url)).toBe('http://model.test/v1/chat/completions')
    const body = JSON.parse(String(init?.body))
    expect(body.messages.at(-1)).toEqual({ role: 'user', content: '我该带伞吗？' })
    expect(body.messages[0].content).toContain(first.personality)
    expect(body.messages[0].content).toContain(first.description)
    expect(body.messages[0].content).toContain('外面开始下雨了。')
    expect(String(init?.body)).toContain('MEI_MEMORY')
    expect(String(init?.body)).not.toMatch(/OTHER_PRIVATE_MESSAGE|SECOND_CONTACT_VOICE|PRIVATE_IMAGE|UNREAD_|UNSEEN_|FUTURE_SCENE_TITLE/)
    return reply('带把伞吧，雨还没停。')
  })
  const result = await json<PhoneThreadResult>(send('我该带伞吗？'))
  expect(result.messages.at(-1)?.text).toBe('带把伞吧，雨还没停。')
  provider.mockImplementationOnce(async () => Response.json({ error: { message: 'model unavailable' } }, { status: 401 }))
  expect((await send('再确认一下')).ok).toBe(false)
  expect((await json<PhoneThreadResult>(request('/play/phone/mei'))).messages).toEqual(result.messages)
})

test('a queued reply survives story progression and another contact response, retaining the send-time context', async () => {
  enableModel()
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    if (body.messages.at(-1).content === '慢慢回') { started.resolve(); await release.promise }
    return reply('我在。')
  })
  const pending = send('慢慢回')
  await started.promise
  try {
    await json(send('另一部手机', second.id))
    await json(request('/play/advance', 'POST', { input: '前往车站' }))
  } finally { release.resolve() }
  const exchange = await json<PhoneThreadResult>(pending)
  expect(exchange.messages[1]!.timeMinutes).toBe(900)
  const saved = store.read(project.id)
  expect(saved.project.play!.history).toHaveLength(2)
  expect(saved.project.play!.sceneId).toBe('next')
  expect(saved.project.play!.phoneChats?.lan).toHaveLength(2)
  expect(saved.project.play!.phoneChats?.mei).toEqual(exchange.messages)
  expect(saved.revision).toBe(1)
})

test('a pending AI story operation retains SMS written before the new turn commits', async () => {
  enableModel()
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    if (body.messages.at(-1).content === '等你答复') return reply('路上小心。')
    started.resolve()
    await release.promise
    return reply(JSON.stringify({ sceneId: scene.id, title: '雨停了', location: '路口', dialogue: [{ speaker: '我', text: '出发吧' }], choices: ['走路', '打车', '等车'] }))
  })
  const advance = request('/play/advance', 'POST', { input: '从后门走' })
  await started.promise
  try { await json(send('等你答复')) } finally { release.resolve() }
  const saved = await json<Project>(advance)
  expect(saved.play!.history).toHaveLength(2)
  expect(saved.play!.phoneChats?.mei?.at(-1)?.text).toBe('路上小心。')
  expect(store.read(project.id).project.play).toEqual(saved.play)
})

test('restarting at the identical scene, turn and line discards a late reply from the previous playthrough', async () => {
  await json(send('旧消息'))
  const initial = await json<Project>(request('/play/start', 'POST', { sceneId: scene.id }))
  expect(initial.play?.phoneChats).toBeUndefined()
  enableModel()
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  spyOn(transport, 'fetch').mockImplementation(async () => { started.resolve(); await release.promise; return reply('迟到的答复') })
  const pending = send('能听到吗？')
  await started.promise
  const restarted = await json<Project>(request('/play/start', 'POST', { sceneId: scene.id }))
  release.resolve()
  expect(restarted.play?.sessionId).not.toBe(initial.play?.sessionId)
  expect((await pending).status).toBe(409)
  expect((await json<PhoneThreadResult>(request('/play/phone/mei'))).messages).toEqual([])
})

test('speaking mode and aliased lines use the bound contact even when their display names match', async () => {
  await store.edit(project.id, draft => {
    draft.characters[1]!.name = draft.characters[0]!.name
    draft.scenes[0]!.castIds = [first.id, second.id]
    draft.scenes[0]!.castMode = 'speaking'
    draft.play!.history[0]!.dialogue = [{ characterId: second.id, speaker: '戴帽的人', text: '这句是兰说的。' }]
    return draft
  })
  const demo = await json<PhoneThreadResult>(send('刚才怎么说的？', second.id))
  expect(demo.messages.at(-1)?.text).toContain('这句是兰说的。')
  const elsewhere = await json<PhoneThreadResult>(send('你在哪', first.id))
  expect(elsewhere.messages.at(-1)?.text).not.toContain('路口')
  enableModel()
  spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const system = JSON.parse(String(init?.body)).messages[0].content
    const context = JSON.parse(system.split('\n').at(-1))
    expect(context.current.onStage).toBe(context.contact.id === second.id)
    return reply('听到了。')
  })
  await json(send('你好', first.id))
  await json(send('你好', second.id))
})

test('a competing send on the same contact cannot overwrite the reply that was actually saved', async () => {
  enableModel()
  const pending = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>()
  spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    if (JSON.parse(String(init?.body)).messages.at(-1).content === '慢消息') {
      pending.resolve()
      await resume.promise
    }
    return reply('收到。')
  })
  const slow = send('慢消息')
  await pending.promise
  const saved = await json<PhoneThreadResult>(send('快消息'))
  resume.resolve()
  expect((await slow).status).toBe(409)
  expect((await json<PhoneThreadResult>(request('/play/phone/mei'))).messages).toEqual(saved.messages)
})

test('reopening the SQLite file restores a legacy playthrough phone thread and deleting the contact clears it', async () => {
  diskDirectory = mkdtempSync(join(tmpdir(), 'luma-phone-'))
  const path = join(diskDirectory, 'saved.sqlite')
  store.db.close()
  store = new StudioStore(path, project)
  app = createApp(store)
  const sent = await json<PhoneThreadResult>(send('你在吗'))
  store.db.close()
  store = new StudioStore(path, project)
  app = createApp(store)
  expect((await json<PhoneThreadResult>(request('/play/phone/mei'))).messages).toEqual(sent.messages)
  expect((await json<Project>(request(''))).play?.phoneChats?.mei).toEqual(sent.messages)
  await json(request('/items/characters/mei', 'DELETE'))
  expect((await request('/play/phone/mei')).status).toBe(404)
  await json(request('/items/characters/mei', 'PUT', { item: first }))
  expect((await json<PhoneThreadResult>(request('/play/phone/mei'))).messages).toEqual([])
})
