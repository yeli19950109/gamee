import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import {
  createDemoProject, resolveDialogueBoxStyle, validateDialogueBoxBackground, type Dialogue, type DialogueBoxSettings,
  type Project, type StageChatEvent,
} from '@galgame/shared'
import { createApp } from '../src/app'
import { saveSettings } from '../src/settings'
import { StudioStore } from '../src/store'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 60"><rect width="240" height="60" fill="#173247"/><path d="M0 5H240" stroke="#d1ad65"/></svg>'
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6V8AAAAASUVORK5CYII='
const theme: DialogueBoxSettings = {
  mode: 'character',
  base: { backgroundColor: '#283242', textColor: '#f5efdf', fontSize: 20, fontFamily: 'serif', position: 'bottom', background: { type: 'image', value: png } },
  characters: {
    mio: { nameColor: '#a5dbcc', position: 'top', background: null },
    'kirishima-stationmaster': { background: { type: 'svg', value: svg } },
  },
}
let store: StudioStore
let project: Project
let app: ReturnType<typeof createApp>
beforeEach(() => {
  project = createDemoProject()
  delete project.dialogueBox
  store = new StudioStore(':memory:', project)
  app = createApp(store)
})
afterEach(() => store.db.close())

function request(path: string, method = 'GET', body?: object) {
  return app.handle(new Request('http://localhost/api/projects/' + project.id + path, {
    method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  }))
}

async function result<T>(response: Promise<Response>): Promise<T> {
  const res = await response
  const data = await res.json()
  expect(res.ok, JSON.stringify(data)).toBe(true)
  return data as T
}

const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
function model(reply: (round: number, body: string) => { content?: string; call?: object }) {
  saveSettings(store.db, { provider: 'compatible', model: 'artist', baseURL: 'http://theme.test/v1', imageEndpoint: '' })
  let round = 0
  return spyOn(transport, 'fetch').mockImplementation(async (url, init) => {
    expect(String(url)).toBe('http://theme.test/v1/chat/completions')
    const { content, call } = reply(++round, String(init?.body))
    return Response.json({ id: 'reply', model: 'artist', created: 1, choices: [{
      index: 0, finish_reason: call ? 'tool_calls' : 'stop',
      message: { role: 'assistant', content: content ?? null, tool_calls: call && [{
        id: 'style-' + round, type: 'function', function: { name: 'setDialogueBox', arguments: JSON.stringify(call) },
      }] },
    }] })
  })
}

test('speaker styles use explicit identity or a unique name, and leave legacy, narrator and ambiguous lines on the base', () => {
  const [mio, keeper] = project.characters
  const cast = [mio!, keeper!, { ...mio!, id: 'twin', name: '同名' }, { ...keeper!, id: 'twin2', name: '同名' }, { ...mio!, id: 'voice', name: '旁白' }]
  const settings = { ...theme, characters: { ...theme.characters, twin: { fontSize: 26 }, twin2: { fontSize: 22 }, voice: { fontSize: 24 } } }
  const line = (speaker: string, characterId?: string): Dialogue => ({ speaker, characterId, text: '风停了。' })
  const resolve = (speaker: string, id?: string) => resolveDialogueBoxStyle(settings, cast, line(speaker, id))
  expect(resolveDialogueBoxStyle(undefined, cast, line(mio!.name))).toEqual({})
  expect(resolve(keeper!.name, mio!.id)).toEqual({ ...theme.base, ...theme.characters.mio })
  expect(resolve('  ' + keeper!.name + '  ')).toEqual({ ...theme.base, ...theme.characters[keeper!.id] })
  expect(resolve(mio!.name).background).toBeNull()
  expect(resolve(mio!.name, 'missing-actor')).toEqual(theme.base)
  for (const speaker of ['旁白', 'narrator', '路人', '同名', '']) expect(resolve(speaker)).toEqual(theme.base)
  expect(resolveDialogueBoxStyle({ ...theme, mode: 'shared' }, cast, line(mio!.name, mio!.id))).toEqual(theme.base)
})

test('raster uploads and SVG backgrounds survive project reads, mode changes and a reset', async () => {
  const old = await result<Project>(request(''))
  expect(resolveDialogueBoxStyle(old.dialogueBox, old.characters, old.play!.history[0]!.dialogue[0])).toEqual({})
  const changed = await result<Project>(request('', 'PATCH', { dialogueBox: theme }))
  expect(changed.dialogueBox).toEqual(theme)
  for (const mode of ['shared', 'character'] as const) {
    const saved = await result<Project>(request('', 'PATCH', { dialogueBox: { ...theme, mode } }))
    expect(saved.dialogueBox).toEqual({ ...theme, mode })
    expect((await result<Project>(request(''))).dialogueBox).toEqual(saved.dialogueBox)
  }
  const reset = await result<Project>(request('', 'PATCH', { dialogueBox: null }))
  expect(resolveDialogueBoxStyle(reset.dialogueBox, reset.characters, reset.play!.history[0]!.dialogue[0])).toEqual({})
})

test('standalone SVG backgrounds accept pasted fragments and reject broken XML before replacing a working frame', async () => {
  const fragment = '<!-- A copied <svg> fragment --><svg viewBox="0 0 12 8"><path d="M1 1h2"/></svg>'
  const source = validateDialogueBoxBackground({ type: 'svg', value: fragment })
  expect(source).toContain('fragment --><svg xmlns="http://www.w3.org/2000/svg" viewBox=')
  await result(request('', 'PATCH', { dialogueBox: theme }))
  const invalid = { type: 'svg', value: '<svg><g><path/></svg>' }
  expect((await request('', 'PATCH', { dialogueBox: { ...theme, base: { background: invalid } } })).status).toBe(400)
  expect((await result<Project>(request(''))).dialogueBox).toEqual(theme)
})

test('AI can design an SVG base, recolor the vector in place and update one speaker while preserving unrelated fields', async () => {
  await result(request('', 'PATCH', { dialogueBox: theme }))
  const revisedSvg = svg.replace('#d1ad65', '#b8d8cd')
  const mock = model((round, body) => {
    expect(body).not.toContain(png.slice(25, 65))
    if (round === 1) {
      expect(body).not.toContain('M0 5H240')
      return { content: JSON.stringify({ background: { type: 'svg', value: svg }, borderColor: '#b89965', borderRadius: 16 }) }
    }
    if (round === 2) {
      expect(body).toContain('M0 5H240')
      return { content: JSON.stringify({ background: { type: 'svg', value: revisedSvg } }) }
    }
    expect(body).toContain(project.characters.find(actor => actor.id === 'mio')!.personality)
    return { content: JSON.stringify({ nameColor: '#e1bb91', textColor: null }) }
  })
  try {
    const generated = await result<Project>(request('/ai', 'POST', { kind: 'dialogueBox', instruction: '画一张深蓝金边的 SVG 对白框' }))
    expect(generated.dialogueBox!.base).toEqual({ ...theme.base, background: { type: 'svg', value: svg }, borderColor: '#b89965', borderRadius: 16 })
    const recolored = await result<Project>(request('/ai', 'POST', { kind: 'dialogueBox', instruction: '将原图顶边的线条改成浅绿' }))
    expect(recolored.dialogueBox!.base).toEqual({ ...generated.dialogueBox!.base, background: { type: 'svg', value: revisedSvg } })
    const edited = await result<Project>(request('/ai', 'POST', { kind: 'dialogueBox', itemId: 'mio', instruction: '只把澪的姓名颜色改成暖杏色' }))
    expect(edited.dialogueBox).toEqual({
      ...recolored.dialogueBox!,
      characters: { ...theme.characters, mio: { ...theme.characters.mio, nameColor: '#e1bb91' } },
    })
    expect((await result<Project>(request(''))).dialogueBox).toEqual(edited.dialogueBox)
    expect(mock).toHaveBeenCalledTimes(3)
  } finally { mock.mockRestore() }
})

test('the director previews the resolved style for the displayed speaker and commits it through the agent tool', async () => {
  await result(request('', 'PATCH', { dialogueBox: { ...theme, mode: 'shared' } }))
  const mock = model((round, body) => {
    if (round === 1) {
      expect(body).toContain('setDialogueBox')
      return { call: { target: 'character', characterId: 'mio', textColor: '#faf6ee', inheritFields: ['background'] } }
    }
    return { content: '已修改澪的对白框。' }
  })
  try {
    const response = await request('/play/chat', 'POST', { instruction: '让当前角色沿用背景，只调整文字颜色', lineIndex: 1 })
    const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line) as StageChatEvent)
    const step = events.find(event => event.type === 'step')
    expect(step?.type === 'step' && step.step).toMatchObject({ tool: 'setDialogueBox', changed: true })
    expect(step?.type === 'step' && step.preview?.dialogueBoxStyle).toEqual({ ...theme.base, nameColor: '#a5dbcc', textColor: '#faf6ee', position: 'top' })
    const final = events.at(-1)
    expect(final?.type, JSON.stringify(final)).toBe('done')
    const stored = (await result<Project>(request(''))).dialogueBox!
    expect(stored.mode).toBe('character')
    expect(stored.characters.mio).toEqual({ nameColor: '#a5dbcc', textColor: '#faf6ee', position: 'top' })
    expect(stored.characters['kirishima-stationmaster']).toEqual(theme.characters['kirishima-stationmaster'])
    expect(mock).toHaveBeenCalledTimes(2)
  } finally { mock.mockRestore() }
})
