import { expect, spyOn, test } from 'bun:test'
import { Buffer } from 'node:buffer'
import { crc32 } from 'node:zlib'
import { createDemoProject, type Project } from '@galgame/shared'
import { authorWithAI, generateChoices, generateNext } from '../src/ai'
import { generateImage } from '../src/images'
import { importFile } from '../src/imports'
import type { ServerSettings } from '../src/settings'

const empty: Project = {
  id: 'test', title: '候鸟', synopsis: '一座将要落雪的城市', worldview: '每座车站只为候鸟停靠', updatedAt: '',
  characters: [], lore: [], scenes: [], play: null,
}
const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
const settings: ServerSettings = {
  provider: 'compatible', model: 'local', baseURL: 'http://model.test/v1', apiKey: '', imageEndpoint: '',
}
const jsonFile = (object: unknown) => new File([JSON.stringify(object)], 'example.json')
const card = {
  name: '阿雪', description: '候车室里的朋友', personality: '直率',
  first_mes: '你也在等末班车吗？', scenario: '北方小站', mes_example: '车就要来了。',
}
const bookEntry = { keys: ['北站'], content: '北站的候车室从不关灯。', enabled: true, extensions: { original: 1 } }

test('imports V1 and V2 JSON, preserving details and embedded lore', async () => {
  const plain = await importFile(empty, jsonFile(card))
  expect(plain.characters[0]?.firstMessage).toBe(card.first_mes)
  const original = { spec: 'chara_card_v2', data: { ...card, character_book: { entries: [bookEntry] } } }
  const added = await importFile(plain, jsonFile(original))
  expect(added.characters).toHaveLength(2)
  expect(added.characters[1]?.id).not.toBe(plain.characters[0]?.id)
  expect(added.characters[1]?.source).toEqual(original)
  expect(added.lore[0]).toMatchObject({ title: '北站', keys: ['北站'], source: bookEntry })
})

test('imports UID-indexed SillyTavern world books including disabled entries', async () => {
  const entry = { uid: 3, comment: '雪线', key: ['雪线'], content: '冬季关闭', disable: true }
  const project = await importFile(empty, jsonFile({ entries: { '3': entry } }))
  expect(project.lore[0]).toMatchObject({ enabled: false, content: '冬季关闭', keys: ['雪线'], source: entry })
})

function textChunk(key: string, object: unknown) {
  const payload = Buffer.from(key + '\0' + Buffer.from(JSON.stringify(object)).toString('base64'))
  const chunk = Buffer.alloc(payload.length + 12)
  chunk.writeUInt32BE(payload.length)
  chunk.write('tEXt', 4)
  payload.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, payload.length + 8)), payload.length + 8)
  return chunk
}

test('live generation uses settled route variables and cannot select a guarded ending as the next backdrop', async () => {
  const project = createDemoProject()
  const ending = project.scenes.find(scene => scene.ending)!
  project.play!.variables = { hasLetter: true, mioTrust: 4 }
  const options = ['抬头望云', '走近长椅', '听一听风声']
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const prompt = JSON.parse(String(init?.body)).messages.at(-1).content
    expect(prompt).toContain('"name":"澪的信任度","type":"number","value":4')
    expect(prompt).not.toContain(ending.title)
    return chat({ sceneId: ending.id, title: '云散', location: '站台', dialogue: [{ speaker: '旁白', text: '风停了。' }], choices: options })
  })
  try {
    expect((await generateChoices(project, settings)).map(option => option.text)).toEqual(options)
    expect((await generateNext(project, '抬头望云', settings)).turn.sceneId).toBe(project.play!.sceneId)
    expect(project.play!.variables).toEqual({ hasLetter: true, mioTrust: 4 })
  } finally { mock.mockRestore() }
})

test('single-scene AI edits preserve branch rules unless explicitly changed and validate variable references', async () => {
  const project = createDemoProject()
  const office = project.scenes.find(scene => scene.id === 'archive')!
  const gated = office.choices.find(choice => choice.conditions?.length)!
  let unknown = false
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const prompt = JSON.parse(String(init?.body)).messages.at(-1).content
    expect(prompt).toContain('"id":"hasLetter"')
    return chat({ choices: office.choices.map(({ text, targetSceneId }) => ({
      text, targetSceneId, ...(unknown && text === gated.text && { conditions: [{ variableId: 'wrong-id', operator: 'eq', value: true }] }),
    })), ...(unknown ? {} : { endingTitle: '值班室的灯' }) })
  })
  try {
    const update = { kind: 'scene' as const, itemId: office.id, instruction: '这是结局场景，保留所有原有选项设定。' }
    const result = await authorWithAI(project, update, settings)
    const edited = result.scenes.find(scene => scene.id === office.id)!
    expect(edited.ending?.title).toBe('值班室的灯')
    expect(edited.choices).toEqual(office.choices)
    unknown = true
    await expect(authorWithAI(project, update, settings)).rejects.toThrow('变量')
    expect(office.ending).toBeUndefined()
  } finally { mock.mockRestore() }
})

test('uses the ccv3 PNG payload over the chara fallback and retains the image', async () => {
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6V8AAAAASUVORK5CYII=', 'base64')
  const png = Buffer.concat([pixel.subarray(0, -12), textChunk('chara', card),
    textChunk('ccv3', { spec: 'chara_card_v3', data: { ...card, name: '小枝' } }), pixel.subarray(-12)])
  const imported = await importFile(empty, new File([png], 'card.png'))
  expect(imported.characters[0]?.name).toBe('小枝')
  expect(imported.characters[0]?.portraitUrl).toBe('data:image/png;base64,' + png.toString('base64'))
  await expect(importFile(empty, new File([pixel], 'image.png'))).rejects.toThrow('没有 SillyTavern')
})

function chat(content: unknown) {
  return Response.json({
    id: 'chat', created: 1, model: 'local',
    choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(content) }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
  })
}

test('compatible chat provider rewrites a portrait prompt and calls the configured image bridge', async () => {
  const project = await importFile(empty, jsonFile(card))
  const imageEndpoint = 'http://art.test/render'
  const itemId = project.characters[0]!.id
  const mock = spyOn(transport, 'fetch').mockImplementation(async (url, init) => {
    if (String(url) === imageEndpoint) {
      expect(JSON.parse(String(init?.body))).toEqual({ kind: 'portrait', prompt: '雪中的蓝色大衣，正面半身' })
      return Response.json({ url: 'https://art.test/generated.png' })
    }
    expect(String(url)).toBe('http://model.test/v1/chat/completions')
    expect(String(init?.body)).toContain('改为冬装')
    expect(String(init?.body)).toContain('北方小站')
    return chat({ artPrompt: '雪中的蓝色大衣，正面半身' })
  })
  try {
    const updated = await authorWithAI(project, { kind: 'portrait', itemId, instruction: '改为冬装' }, { ...settings, imageEndpoint })
    expect(updated.characters[0]).toMatchObject({ id: itemId, name: card.name, portraitUrl: 'https://art.test/generated.png' })
    expect(mock).toHaveBeenCalledTimes(2)
  } finally {
    mock.mockRestore()
  }
})

test('play generation uses history, matching lore, previous draws and a free-form action', async () => {
  let project = await importFile(empty, jsonFile({ entries: [bookEntry, { ...bookEntry, content: '禁用的词条', enabled: false }] }))
  project = {
    ...project, timeSettings: { startMinutes: 1435, minutesPerTurn: 35 },
    scenes: [{ id: 'station', title: '北站', location: '候车室', summary: '', dialogue: [], choices: [], backgroundPrompt: '', backgroundUrl: '', phaseBackgrounds: { night: 'data:image/png;base64,private-art' } }],
    play: { sceneId: 'station', choices: [{ text: '询问时刻表' }], history: [
      { sceneId: 'station', title: '北站', location: '候车室', dialogue: [{ speaker: '我', text: '窗外下雪了' }], input: '' },
    ] },
  }
  const choices = ['拉开窗帘', '穿过站台', '递出车票']
  const input = '把车票夹进日记'
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const body = String(init?.body)
    const prompt: string = JSON.parse(body).messages.find((message: { role: string }) => message.role === 'user').content
    expect(prompt).toContain('"currentTime":{"day":1,"clock":"23:55"')
    expect(prompt).not.toContain('private-art')
    if (body.includes(input)) expect(prompt).toContain('"arrivalTime":{"day":2,"clock":"00:30"')
    expect(body).toContain(project.worldview)
    expect(body).toContain(bookEntry.content)
    expect(body).not.toContain('禁用的词条')
    expect(body).toContain('窗外下雪了')
    expect(body).toContain('询问时刻表')
    return chat(body.includes(input)
      ? { sceneId: 'station', title: '扉页', location: '候车室', dialogue: [{ speaker: '我', text: '留给明天吧。' }], choices }
      : { choices })
  })
  try {
    expect(await generateChoices(project, settings)).toEqual(choices.map(text => ({ text })))
    const result = await generateNext(project, input, settings)
    expect(result.turn).toMatchObject({ sceneId: 'station', title: '扉页', timeMinutes: 1470, input })
    expect(result.choices.map(choice => choice.text)).toEqual(choices)
  } finally {
    mock.mockRestore()
  }
})

test('sends bundled art as image bytes a remote rendering bridge can read', async () => {
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const { referenceUrl } = JSON.parse(String(init?.body))
    const original = Bun.file(new URL('../../web/public/art/mio.webp', import.meta.url))
    expect(referenceUrl).toBe('data:image/webp;base64,' + Buffer.from(await original.arrayBuffer()).toString('base64'))
    return Response.json({ url: 'https://art.test/edited.webp' })
  })
  try {
    await generateImage({ kind: 'portrait', prompt: '冬装', referenceUrl: '/art/mio.webp' }, { imageEndpoint: 'http://art.test/render' })
    expect(mock).toHaveBeenCalledTimes(1)
  } finally {
    mock.mockRestore()
  }
})

const nativeProviders = [
  { provider: 'openai', model: 'ft:gpt-4o-mini:example' },
  { provider: 'anthropic', model: 'claude-sonnet-4-6' },
  { provider: 'google', model: 'gemini-2.5-flash' },
] as const
for (const config of nativeProviders) {
  test(`validates choice count locally with a portable ${config.provider} output schema`, async () => {
    const choices = ['打开车窗', '推开车门', '原地等待']
    const project = { ...empty, play: { sceneId: 'station', choices: [], history: [] } }
    const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      const schema = body.text?.format?.schema ?? body.output_config?.format?.schema ?? body.generationConfig?.responseSchema
      expect(schema.properties.choices.items.type).toMatch(/^string$/i)
      expect(JSON.stringify(schema)).not.toMatch(/minItems|maxItems|minLength/)
      const text = JSON.stringify({ choices })
      switch (config.provider) {
        case 'openai': return Response.json({ created_at: 1, output: [{ type: 'message', role: 'assistant', id: 'turn',
          content: [{ type: 'output_text', annotations: [], text }] }], usage: { input_tokens: 1, output_tokens: 1 } })
        case 'anthropic': return Response.json({ type: 'message', content: [{ type: 'text', text }],
          stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } })
        case 'google': return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] })
      }
    })
    try {
      const native = { ...settings, ...config, apiKey: 'mock-key' }
      expect(await generateChoices(project, native)).toEqual(choices.map(text => ({ text })))
      choices.pop()
      await expect(generateChoices(project, native)).rejects.toThrow()
      expect(mock).toHaveBeenCalledTimes(2)
    } finally {
      mock.mockRestore()
    }
  })
}

test('AI edits a single character field, using the edited card values and preserving its import metadata', async () => {
  const project = await importFile(empty, jsonFile(card))
  const character = { ...project.characters[0]!, scenario: '', dialogueExample: '请把灯留给晚归的人。' }
  project.characters = [character]
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const prompt = String(init?.body)
    expect(prompt).toContain(project.worldview)
    expect(prompt).toContain(character.dialogueExample)
    expect(prompt).not.toContain(card.mes_example)
    expect(prompt).not.toContain(card.scenario)
    return chat({ name: null, personality: '沉着' })
  })
  const request = { kind: 'character', itemId: character.id, instruction: '把性格改为沉着' } as const
  try {
    const updated = await authorWithAI(project, request, settings)
    expect(updated.characters).toEqual([{ ...character, personality: '沉着' }])
    mock.mockImplementationOnce(async () => chat({ dialogueExample: '' }))
    const cleared = await authorWithAI(updated, { ...request, instruction: '清空对话示例' }, settings)
    expect(cleared.characters[0]).toEqual({ ...updated.characters[0], dialogueExample: '' })
    mock.mockImplementationOnce(async () => chat({ name: ' ' }))
    await expect(authorWithAI(project, request, settings)).rejects.toThrow('格式')
    expect(project.characters[0]?.name).toBe(card.name)
  } finally {
    mock.mockRestore()
  }
})

test('strict native providers receive nullable lore edit fields, leaving all unselected fields intact', async () => {
  const project = await importFile(empty, jsonFile({ entries: [bookEntry] }))
  const entry = project.lore[0]!
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const schema = JSON.parse(String(init?.body)).text.format.schema
    expect(schema.required.sort()).toEqual(['content', 'enabled', 'keys', 'title'])
    const text = JSON.stringify({ content: null, title: null, enabled: null, keys: ['南站'] })
    return Response.json({ created_at: 1, output: [{ type: 'message', role: 'assistant', id: 'edit',
      content: [{ type: 'output_text', annotations: [], text }] }], usage: { input_tokens: 1, output_tokens: 1 } })
  })
  try {
    const updated = await authorWithAI(project, { kind: 'lore', itemId: entry.id, instruction: '把关键词改成南站' },
      { ...settings, provider: 'openai', apiKey: 'mock-key' })
    expect(updated.lore).toEqual([{ ...entry, keys: ['南站'] }])
  } finally {
    mock.mockRestore()
  }
})

test('worldview authoring updates the setting independently of the plot and supplies it when creating a card', async () => {
  const character = { name: '北风', description: '', personality: '', firstMessage: '', portraitPrompt: '',
    scenario: '候鸟离开前夕', dialogueExample: '这些时刻表是写给鸟的吗？' }
  const mock = spyOn(transport, 'fetch').mockImplementationOnce(async (_url, init) => {
    expect(String(init?.body)).toContain(empty.worldview)
    return chat({ worldview: '潮汐决定列车的方向' })
  }).mockImplementationOnce(async (_url, init) => {
    expect(String(init?.body)).toContain('潮汐决定列车的方向')
    return chat(character)
  })
  try {
    const revised = await authorWithAI(empty, { kind: 'worldview', instruction: '改用潮汐设定' }, settings)
    expect(revised).toEqual({ ...empty, worldview: '潮汐决定列车的方向' })
    const created = await authorWithAI(revised, { kind: 'character', instruction: '创作一名乘客' }, settings)
    expect(created.characters[0]).toMatchObject(character)
  } finally {
    mock.mockRestore()
  }
})

test('a model scene revision preserves the ordered cast and CG assets when changing only dialogue', async () => {
  const imported = await importFile(empty, jsonFile(card))
  const actor = imported.characters[0]!
  const scene = { id: 'arrival', title: '到站', location: '', summary: '', backgroundUrl: '', backgroundPrompt: '',
    visualMode: 'cg' as const, cgUrl: 'data:image/png;base64,cGljdHVyZQ==', castMode: 'speaking' as const,
    castIds: [actor.id], choices: [], dialogue: [{ speaker: actor.name, characterId: actor.id, text: '晚安。' }] }
  const project = { ...imported, scenes: [scene] }
  const line = { speaker: '卖票的人', characterId: actor.id, text: '明早见。' }
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const payload = String(init?.body)
    expect(payload).not.toContain('cGljdHVyZQ==')
    expect(payload).toContain(actor.id)
    return chat({ dialogue: [line], portraitCharacterId: '', castIds: null, visualMode: null, castMode: null })
  })
  try {
    const updated = await authorWithAI(project, { kind: 'scene', itemId: scene.id, instruction: '只修改台词' }, settings)
    expect(updated.scenes[0]).toEqual({ ...scene, dialogue: [line] })
  } finally { mock.mockRestore() }
})

test('drawing a still fallback retains an old GIF used as the active animated portrait', async () => {
  const imported = await importFile(empty, jsonFile(card))
  const actor = { ...imported.characters[0]!, portraitType: 'gif' as const, portraitUrl: 'data:image/gif;base64,R0lG' }
  const project = { ...imported, characters: [actor] }
  const imageEndpoint = 'http://art.test/generate'
  const mock = spyOn(transport, 'fetch').mockImplementation(async (url, init) => {
    if (String(url) === imageEndpoint) return Response.json({ url: 'https://art.test/still.webp' })
    expect(String(init?.body)).not.toContain('R0lG')
    return chat({ artPrompt: '夏季制服，银灰色双眼' })
  })
  try {
    const updated = await authorWithAI(project, { kind: 'portrait', itemId: actor.id, instruction: '重绘备用立绘' }, { ...settings, imageEndpoint })
    expect(updated.characters[0]).toMatchObject({ portraitType: 'gif', gifUrl: actor.portraitUrl, portraitUrl: 'https://art.test/still.webp' })
  } finally { mock.mockRestore() }
})

test('generated continuation validates performance against same-scene history and omits costume media from the prompt', async () => {
  const imported = await importFile(empty, jsonFile(card))
  const actor = imported.characters[0]!
  actor.looks = [{ id: 'winter', name: '冬装', portraitType: 'gif', portraitUrl: '/winter-only.webp', gifUrl: '/winter-only.gif',
    imageExpressions: [{ id: 'happy', name: '开心', url: 'data:image/gif;base64,aGlkZGVu' }] }]
  const scene = { id: 'snow', title: '雪', location: '候车亭', summary: '', backgroundPrompt: '', backgroundUrl: '', choices: [], dialogue: [], castIds: [actor.id] }
  const line = { speaker: '我', text: '到了。', performance: [{ characterId: actor.id, lookId: 'winter', x: 25, scale: 1.4 }] }
  const project = { ...imported, scenes: [scene, { ...scene, id: 'other' }], play: { sceneId: 'snow', choices: [],
    history: [{ sceneId: 'snow', title: '雪', location: '候车亭', input: '', dialogue: [line] }] } }
  let sceneId = 'snow'
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const prompt = String(init?.body)
    expect(prompt).toContain('happy')
    expect(prompt).not.toMatch(/aGlkZGVu|winter-only/)
    expect(JSON.parse(String(init?.body)).messages.at(-1).content).toContain('"x":25,"y":100,"scale":1.4')
    return chat({ sceneId, title: '雪', location: '候车亭', dialogue: [
      { speaker: '我', text: '看那边。', performance: [{ characterId: actor.id, expressionId: 'happy', visible: false, x: 0 }] },
    ], choices: ['追上列车', '挥手', '继续等待'] })
  })
  try {
    const next = await generateNext(project, '回头', settings)
    expect(next.turn.dialogue[0]?.performance).toEqual([{ characterId: actor.id, expressionId: 'happy', visible: false, x: 0 }])
    sceneId = 'other'
    await expect(generateNext(project, '去下一站', settings)).rejects.toThrow('没有表情')
  } finally { mock.mockRestore() }
})

test('native strict scene revisions can patch one initial coordinate without replacing another actor or the dialogue', async () => {
  const project = await importFile(empty, jsonFile(card))
  const first = project.characters[0]!, second = { ...first, id: 'second' }
  project.characters.push(second)
  project.scenes.push({ id: 'stage', title: '月台', location: '', summary: '', backgroundPrompt: '', backgroundUrl: '', dialogue: [], choices: [],
    castIds: [first.id, second.id], initialStaging: [{ characterId: first.id, x: 45, scale: 1.8 }, { characterId: second.id, zIndex: -3 }] })
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const schema = JSON.parse(String(init?.body)).text.format.schema
    expect(schema.required).toContain('initialStaging')
    const output = Object.fromEntries(schema.required.map((key: string) => [key, null]))
    output.initialStaging = [{ characterId: first.id, x: 0, visible: false, y: null, scale: null, zIndex: null }]
    return Response.json({ created_at: 1, output: [{ type: 'message', role: 'assistant', id: 'r',
      content: [{ type: 'output_text', annotations: [], text: JSON.stringify(output) }] }], usage: { input_tokens: 1, output_tokens: 1 } })
  })
  try {
    const updated = await authorWithAI(project, { kind: 'scene', itemId: 'stage', instruction: '开场时让第一位演员在最左端候场' },
      { ...settings, provider: 'openai', apiKey: 'mock-key' })
    expect(updated.scenes[0]!.initialStaging).toEqual([{ characterId: first.id, x: 0, visible: false, scale: 1.8 }, { characterId: second.id, zIndex: -3 }])
    expect(project.scenes[0]!.initialStaging![0]!.x).toBe(45)
  } finally { mock.mockRestore() }
})

test('a strict native model patches dialogue-box placement and zero opacity without receiving uploaded artwork', async () => {
  const project: Project = { ...empty, dialogueBox: { mode: 'shared', base: {
    background: { type: 'image', value: 'data:image/png;base64,cHJpdmF0ZS1ib3g=' }, fontSize: 21,
  }, characters: {} } }
  const mock = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    expect(String(init?.body)).not.toContain('cHJpdmF0ZS1ib3g=')
    const schema = body.text.format.schema
    expect(schema.required.sort()).toEqual(Object.keys(schema.properties).sort())
    expect(schema.required).toContain('position')
    const patch = Object.fromEntries(schema.required.map((field: string) => [field, null]))
    patch.position = 'top'; patch.opacity = 0; patch.borderRadius = 0
    return Response.json({ created_at: 1, output: [{ type: 'message', role: 'assistant', id: 'box',
      content: [{ type: 'output_text', annotations: [], text: JSON.stringify(patch) }] }], usage: { input_tokens: 1, output_tokens: 1 } })
  })
  try {
    const result = await authorWithAI(project, { kind: 'dialogueBox', instruction: '对白框置顶、直角，背景透明' },
      { ...settings, provider: 'openai', apiKey: 'mock-key' })
    expect(result.dialogueBox!.base).toEqual({ ...project.dialogueBox!.base, position: 'top', opacity: 0, borderRadius: 0 })
    expect(project.dialogueBox!.base.position).toBeUndefined()
  } finally { mock.mockRestore() }
})
