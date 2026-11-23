import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'
import { createEmptyProject, type AgentResult, type Project } from '@galgame/shared'
import { createApp } from '../src/app'
import { saveSettings } from '../src/settings'
import { StudioStore } from '../src/store'

let store: StudioStore
let app: ReturnType<typeof createApp>
let project: Project

beforeEach(() => {
  project = createEmptyProject('雾谷来客')
  store = new StudioStore(':memory:', project)
  app = createApp(store)
  saveSettings(store.db, {
    provider: 'compatible', baseURL: 'http://model.test/v1', model: 'tool-model', imageEndpoint: '',
  })
})

afterEach(() => {
  mock.restore()
  store.db.close()
})

function request(path = '', method = 'GET', body?: object, signal?: AbortSignal) {
  return app.handle(new Request('http://localhost/api/projects/' + project.id + path, {
    method, signal, body: body ? JSON.stringify(body) : undefined,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
  }))
}

function run(instruction: string, signal?: AbortSignal) {
  return request('/agent', 'POST', { instruction }, signal)
}

interface Message { role: string; content?: string; tool_call_id?: string }
interface ChatRequest { messages: Message[]; tools: { function: { name: string } }[] }
const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis

function model(reply: (step: number, body: ChatRequest, signal?: AbortSignal | null) => Response | Promise<Response>) {
  let step = 0
  return spyOn(transport, 'fetch').mockImplementation(async (url, init) => {
    if (String(url) !== 'http://model.test/v1/chat/completions') throw new Error('Unexpected model URL: ' + url)
    return reply(++step, JSON.parse(String(init?.body)), init?.signal)
  })
}

function tool(id: string, name: string, args: object) {
  const message = { role: 'assistant', content: null, tool_calls: [
    { id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
  ] }
  return Response.json({ id, model: 'tool-model', created: 1, choices: [{ index: 0, message, finish_reason: 'tool_calls' }] })
}

function finish(text: string) {
  return Response.json({ id: 'final', model: 'tool-model', created: 1, choices: [
    { index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' },
  ] })
}

function toolOutput<T>(body: ChatRequest, id: string): T {
  const result = body.messages.find(message => message.role === 'tool' && message.tool_call_id === id)
  if (!result?.content) throw new Error('Missing tool result for ' + id)
  return JSON.parse(result.content) as T
}

test('the model can use a generated character ID to stage a scene, revise it and inspect its own changes', async () => {
  let characterId = '', sceneId = ''
  const dialogue = [{ speaker: '槐弥', text: '来借书吗？' }]
  const provider = model((step, body) => {
    switch (step) {
      case 1:
        expect(body.tools.map(tool => tool.function.name)).toContain('writeScene')
        return tool('character', 'writeCharacter', { id: null, name: '槐弥', personality: '沉静' })
      case 2:
        characterId = toolOutput<{ id: string }>(body, 'character').id
        expect(characterId).toBeTruthy()
        return tool('scene', 'writeScene', { id: null, title: '旧书馆', portraitCharacterId: characterId, dialogue })
      case 3:
        sceneId = toolOutput<{ id: string }>(body, 'scene').id
        expect(sceneId).toBeTruthy()
        return tool('edit', 'writeScene', { id: sceneId, location: '钟楼二层' })
      case 4:
        return tool('details', 'inspectProject', {})
      case 5: {
        const draft = toolOutput<Pick<Project, 'characters' | 'scenes'>>(body, 'details')
        expect(draft.characters).toContainEqual(expect.objectContaining({ id: characterId, name: '槐弥' }))
        expect(draft.scenes).toContainEqual(expect.objectContaining({ id: sceneId, title: '旧书馆', location: '钟楼二层', portraitCharacterId: characterId }))
        expect(store.read(project.id).project.characters).toEqual([])
        return finish('已写好槐弥出场的旧书馆场景。')
      }
      default: throw new Error('Unexpected extra model step')
    }
  })

  const response = await run('新增管理员槐弥，在旧书馆出场并说一句对白，将地点设为钟楼二层。')
  const result = await response.json() as AgentResult
  expect(response.status, JSON.stringify(result)).toBe(200)
  expect(result.summary).toBe('已写好槐弥出场的旧书馆场景。')
  expect(result.steps.filter(step => step.changed).map(step => step.tool)).toEqual(['writeCharacter', 'writeScene', 'writeScene'])
  expect(result.project.scenes[0]).toMatchObject({ id: sceneId, portraitCharacterId: characterId, location: '钟楼二层', dialogue })
  expect(await (await request()).json()).toEqual(result.project)
  expect(store.read(project.id).revision).toBe(1)
  expect(provider).toHaveBeenCalledTimes(5)
})

test('a failed edit followed by a summary does not commit earlier successful tools', async () => {
  const provider = model(step => {
    if (step === 1) return tool('world', 'writeProject', { field: 'worldview', value: '书馆悬于云端' })
    if (step === 2) return tool('missing', 'writeScene', { id: 'missing-id', title: '失落的新标题' })
    return finish('修改完成。')
  })
  const response = await run('写入世界观并修改一个场景')
  expect(response.ok).toBe(false)
  expect((await response.json()).error).toBeTruthy()
  expect(provider).toHaveBeenCalledTimes(3)
  expect(store.read(project.id)).toEqual({ project, revision: 0 })
})

test('a summary without tool calls cannot claim to have edited the project', async () => {
  const provider = model(() => finish('资料已经更新。'))
  const response = await run('新增一个人物')
  expect(response.ok).toBe(false)
  expect(provider).toHaveBeenCalledTimes(1)
  expect(store.read(project.id)).toEqual({ project, revision: 0 })
})

test('reaching the step limit discards staged writes', async () => {
  const provider = model(step => step === 1
    ? tool('world', 'writeProject', { field: 'worldview', value: '草稿' })
    : tool('read-' + step, 'inspectProject', {}))
  const response = await run('整理作品')
  expect(response.ok).toBe(false)
  expect(provider).toHaveBeenCalledTimes(12)
  expect(store.read(project.id)).toEqual({ project, revision: 0 })
})

test('a manual edit during generation wins the revision conflict', async () => {
  model(async step => {
    if (step === 1) return tool('world', 'writeProject', { field: 'worldview', value: '模型的草稿' })
    await request('', 'PATCH', { worldview: '作者已保存的修订' })
    return finish('已修改世界观。')
  })
  const response = await run('改写世界观')
  expect(response.status).toBe(409)
  expect(store.read(project.id).project.worldview).toBe('作者已保存的修订')
  expect(store.read(project.id).revision).toBe(1)
})

test('inspection returns the latest project without claiming an extra revision', async () => {
  model(async step => {
    if (step === 1) return tool('read', 'inspectProject', {})
    await request('', 'PATCH', { title: '新书名' })
    return finish('已检查作品。')
  })
  const response = await run('检查当前作品')
  const result = await response.json() as AgentResult
  expect(response.status, JSON.stringify(result)).toBe(200)
  expect(result.steps.every(step => !step.changed)).toBe(true)
  expect(result.project.title).toBe('新书名')
  expect(store.read(project.id).revision).toBe(1)
})

test('aborting the request signals the upstream model and discards pending edits', async () => {
  const controller = new AbortController()
  let upstream: AbortSignal | undefined | null
  model((step, _body, signal) => {
    if (step === 1) return tool('world', 'writeProject', { field: 'worldview', value: '已中止的草稿' })
    upstream = signal
    controller.abort()
    return finish('已完成。')
  })
  const response = await run('暂停前写一份草稿', controller.signal)
  expect(response.ok).toBe(false)
  expect(upstream?.aborted).toBe(true)
  expect(store.read(project.id)).toEqual({ project, revision: 0 })
})

test('the model can recover from a bad ID after inspecting the draft', async () => {
  let sceneId = ''
  const provider = model((step, body) => {
    if (step === 1) return tool('new', 'writeScene', { id: null, title: '钟楼' })
    if (step === 2) return tool('bad', 'writeScene', { id: 'clocktower', location: '雾谷' })
    if (step === 3) return tool('read', 'inspectProject', {})
    if (step === 4) {
      const draft = toolOutput<{ scenes: Project['scenes'] }>(body, 'read')
      sceneId = draft.scenes[0]!.id
      return tool('corrected', 'writeScene', { id: sceneId, location: '雾谷' })
    }
    return finish('已创建钟楼并将地点设为雾谷。')
  })
  const response = await run('创建钟楼，地点设为雾谷')
  const result = await response.json() as AgentResult
  expect(response.status, JSON.stringify(result)).toBe(200)
  expect(provider).toHaveBeenCalledTimes(5)
  expect(store.read(project.id).project.scenes).toEqual([expect.objectContaining({ id: sceneId, location: '雾谷' })])
})
