import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDemoProject, type PlayArchive, type PlayRestore, type Project } from '@galgame/shared'
import { createApp } from '../src/app'
import { saveSettings } from '../src/settings'
import { StudioStore } from '../src/store'

const projectId = 'kirishima-letters'
const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
let directory: string
let store: StudioStore
let app: ReturnType<typeof createApp>

function openDatabase() {
  store = new StudioStore(join(directory, 'story.sqlite'), createDemoProject())
  app = createApp(store)
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'galgame-play-archive-'))
  openDatabase()
})
afterEach(() => {
  store.db.close()
  rmSync(directory, { recursive: true, force: true })
})

function http(path: string, method = 'GET', body?: object, id = projectId) {
  return app.handle(new Request('http://localhost/api/projects/' + id + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body),
  }))
}

async function read<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await http(path, method, body)
  const data = await response.json()
  expect(response.status, JSON.stringify(data)).toBe(200)
  return data as T
}

const current = () => read<Project>('')
const archive = () => read<PlayArchive>('/play/archive')
const advance = (input: string, lineIndex = 0) => read<Project>('/play/advance', 'POST', { input, lineIndex })
const restore = (nodeId: string, lineIndex = 0) => read<PlayRestore>('/play/route/' + nodeId + '/restore', 'POST', { lineIndex })
const load = (saveId: string, lineIndex = 0) => read<PlayRestore>('/play/saves/' + saveId + '/load', 'POST', { lineIndex })

function savedState(project: Project) {
  const { sceneId, history, choices, seenCgs, directorChat, phoneChats } = project.play!
  return { sceneId, history, choices, seenCgs, directorChat, phoneChats }
}

async function sendPhone(text: string) {
  const play = (await current()).play!
  await read('/play/phone/mio', 'POST', { text, sceneId: play.sceneId, turnNumber: play.history.length, lineIndex: 0, sessionId: play.sessionId })
}

function chatCompletion(content: string) {
  return Response.json({ id: 'test', model: 'archive-model', created: 1,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] })
}

async function withModel<T>(reply: string, run: () => Promise<T>) {
  saveSettings(store.db, { provider: 'compatible', model: 'archive-model', baseURL: 'http://model.test/v1', imageEndpoint: '' })
  const mock = spyOn(transport, 'fetch').mockImplementation(async () => chatCompletion(reply))
  try {
    const result = await run()
    expect(mock).toHaveBeenCalled()
    return result
  } finally {
    mock.mockRestore()
    saveSettings(store.db, { provider: 'demo', model: '', baseURL: '', imageEndpoint: '' })
  }
}

async function askDirector(instruction: string, reply: string) {
  await withModel(reply, async () => {
    const response = await http('/play/chat', 'POST', { instruction, lineIndex: 0 })
    const lastEvent = JSON.parse((await response.text()).trim().split('\n').at(-1)!)
    expect(lastEvent.type, JSON.stringify(lastEvent)).toBe('done')
  })
}

test('a named save restores its exact line, choices, clock and chats after restart and database reopen, preserving subsequent author edits', async () => {
  await read('/play/time', 'POST', { timeMinutes: 1155 })
  await read('/play/choices', 'POST', {})
  await sendPhone('保存前留下的车次')
  await askDirector('她刚才说了什么？', '她在等车。')
  const original = await current()
  const saved = await read<PlayArchive>('/play/saves', 'POST', { name: '收到第一封信', lineIndex: 1, sessionId: original.play!.sessionId })
  const slot = saved.saves.find(item => item.name === '收到第一封信')!
  expect(saved.nodes.find(node => node.id === slot.nodeId)).toMatchObject({ lineIndex: 1, turnNumber: 1, timeMinutes: 1155 })

  await read('/play/start', 'POST', { sceneId: 'archive', lineIndex: 0 })
  await read('', 'PATCH', { worldview: '作者已修订雾岛的潮汐设定' })
  const scene = original.scenes.find(item => item.id === 'platform')!
  const authoredDialogue = [{ speaker: '旁白', text: '下一次重演时采用的新开场' }]
  await read('/items/scenes/platform', 'PUT', { item: { ...scene, dialogue: authoredDialogue } })
  await sendPhone('重开之后的另一段短信')
  const discardedSession = (await current()).play!.sessionId

  store.db.close()
  openDatabase()
  expect((await archive()).saves).toContainEqual(slot)
  const loaded = await load(slot.id)
  expect(loaded.lineIndex).toBe(1)
  expect(savedState(loaded.project)).toEqual(savedState(original))
  expect(loaded.project.play!.history.at(-1)!.dialogue[loaded.lineIndex]).toEqual(original.play!.history[0]!.dialogue[1])
  expect(loaded.project.worldview).toBe('作者已修订雾岛的潮汐设定')
  expect(loaded.project.scenes.find(item => item.id === 'platform')!.dialogue).toEqual(authoredDialogue)
  expect(loaded.project.play!.sessionId).not.toBe(discardedSession)
  expect(savedState(await current())).toEqual(savedState(original))
  expect((await http('/play/advance', 'POST', { input: '迟到的旧窗口', sessionId: discardedSession })).status).toBe(409)
  const stale = { sessionId: discardedSession, lineIndex: 0 }
  expect((await http('/play/choices', 'POST', stale)).status).toBe(409)
  expect((await http('/play/time', 'POST', { ...stale, timeMinutes: 0 })).status).toBe(409)
  expect((await http('/play/perform', 'POST', { ...stale, sceneId: 'platform', turnNumber: 1 })).status).toBe(409)
  const director = await http('/play/chat', 'POST', { ...stale, instruction: '改成深夜' })
  expect(JSON.parse((await director.text()).trim())).toMatchObject({ type: 'error', message: expect.stringContaining('试玩已切换') })
  expect(savedState(await current())).toEqual(savedState(original))
})

test('rewinding a decision retains both routes and restores only that branch’s SMS, director answers and encountered CGs', async () => {
  await advance('接过她手中的信', 1)
  const root = (await archive()).nodes.find(node => node.sceneId === 'platform' && node.turnNumber === 1)!
  expect(root).toMatchObject({ parentId: null, lineIndex: 1 })
  await sendPhone('值班室路线的短信')
  await askDirector('值班室里有谁？', '站长在这里。')
  const routeA = await current()

  const rewound = await restore(root.id, 2)
  expect(rewound.lineIndex).toBe(1)
  expect(rewound.project.play!.history).toHaveLength(1)
  expect(rewound.project.play!.phoneChats?.mio ?? []).toEqual([])
  await advance('问她在等什么人', rewound.lineIndex)
  await read('/play/time', 'POST', { timeMinutes: 1320 })
  await sendPhone('夜间月台路线的短信')
  await askDirector('月台上的灯亮了吗？', '月亮已经升起。')
  const routeB = await current()
  expect(routeB.play!.seenCgs!.map(cg => cg.url)).toContain('/art/platform-night.webp')
  expect(routeA.play!.seenCgs!.map(cg => cg.url)).not.toContain('/art/platform-night.webp')

  const a = (await archive()).nodes.find(node => node.sceneId === 'archive' && node.parentId === root.id)!
  const reopenedA = await restore(a.id)
  expect(reopenedA.lineIndex).toBe(2)
  expect(savedState(reopenedA.project)).toEqual(savedState(routeA))
  const tree = await archive()
  const b = tree.nodes.find(node => node.sceneId === 'promise' && node.parentId === root.id)!
  expect(b.id).not.toBe(a.id)
  expect(tree.nodes.filter(node => node.parentId === null)).toHaveLength(1)
  expect(savedState((await restore(b.id, reopenedA.lineIndex)).project)).toEqual(savedState(routeB))
})

test('invalid selections and failed model generations do not move the route or create a phantom decision', async () => {
  const before = await current()
  const tree = await archive()
  const badChoice = await http('/play/advance', 'POST', { input: '并非第一个选项', choiceIndex: 0, lineIndex: 1 })
  expect(badChoice.status).toBe(400)
  await withModel('不符合新回合结构的文本', async () => {
    const failed = await http('/play/advance', 'POST', { input: '敲三下月台的钟', lineIndex: 1 })
    expect(failed.ok).toBe(false)
  })
  expect(await archive()).toEqual(tree)
  expect(savedState(await current())).toEqual(savedState(before))
})

test('authored choices with the same label still lead to the selected branch', async () => {
  const scene = (await current()).scenes.find(item => item.id === 'platform')!
  const choices = ['archive', 'promise'].map(targetSceneId => ({ text: '继续', targetSceneId }))
  await read('/items/scenes/platform', 'PUT', { item: { ...scene, choices } })
  await read('/play/start', 'POST', { sceneId: 'platform' })
  const selected = await read<Project>('/play/advance', 'POST', { input: '继续', choiceIndex: 1, lineIndex: 1 })
  expect(selected.play!.sceneId).toBe('promise')
  const decision = (await archive()).nodes.find(node => node.kind === 'decision' && node.sceneId === 'platform')!
  await restore(decision.id)
  const alternate = await read<Project>('/play/advance', 'POST', { input: '继续', choiceIndex: 0, lineIndex: 1 })
  expect(alternate.play!.sceneId).toBe('archive')
})

test('legacy histories start archiving at their known state and archive IDs stay scoped to the owning project', async () => {
  const legacy = createDemoProject()
  const original = legacy.play!.history[0]!
  legacy.play!.history.push({ ...original, title: '旧版存档里仅存的下一幕', input: '遗失的选择', timeMinutes: 1130 })
  delete legacy.play!.sessionId
  store.db.query('UPDATE projects SET document = ? WHERE id = ?').run(JSON.stringify(legacy), projectId)
  const archiveBefore = await archive()
  expect(archiveBefore.saves).toHaveLength(0)
  const named = await read<PlayArchive>('/play/saves', 'POST', { name: '旧版续玩', lineIndex: 1 })
  const slot = named.saves[0]!
  expect(named.nodes.every(node => node.turnNumber === 2)).toBe(true)
  const other = { ...createDemoProject(), id: 'other', title: '另一个故事' }
  store.insert(other)
  for (const path of ['/play/route/' + slot.nodeId + '/restore', '/play/saves/' + slot.id + '/load']) {
    expect((await http(path, 'POST', { lineIndex: 0 }, other.id)).status).toBe(404)
  }
  expect((await http('/play/saves', 'POST', { name: '不存在的台词', lineIndex: 99 })).status).toBe(400)
  expect((await archive()).saves).toEqual(named.saves)
  const loaded = await load(slot.id, 1)
  expect(loaded.lineIndex).toBe(1)
  expect(loaded.project.play!.history).toEqual(legacy.play!.history)
})

test('a scene removed after saving cannot turn a scripted choice into a different continuation', async () => {
  const opening = await read<PlayArchive>('/play/saves', 'POST', { name: '站台', lineIndex: 1 })
  await advance('接过她手中的信', 1)
  const arrival = await read<PlayArchive>('/play/saves', 'POST', { name: '值班室', lineIndex: 0 })
  await read('/items/scenes/archive', 'DELETE')
  expect((await current()).play).toBeNull()
  const missing = arrival.saves.find(save => save.name === '值班室')!
  expect((await http('/play/saves/' + missing.id + '/load', 'POST', {})).status).toBe(409)
  const restored = await load(opening.saves[0]!.id)
  expect((await http('/play/advance', 'POST', { input: '接过她手中的信', choiceIndex: 0 })).status).toBe(409)
  expect(savedState(await current())).toEqual(savedState(restored.project))
  expect((await advance('问她在等什么人')).play?.sceneId).toBe('promise')
})
