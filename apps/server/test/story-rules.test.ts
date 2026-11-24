import { afterEach, expect, spyOn, test } from 'bun:test'
import { createEmptyProject, getChoiceLockReason, getStoryValues, type Choice, type PlayArchive, type PlayRestore, type Project, type Scene } from '@galgame/shared'
import { createApp } from '../src/app'
import { StudioStore } from '../src/store'

const stores: StudioStore[] = []

function room(id: string, title: string, choices: Choice[] = []): Scene {
  return { id, title, location: '海边车站', summary: title, dialogue: [{ speaker: '旁白', text: title }],
    choices, backgroundUrl: '', backgroundPrompt: '' }
}

function studio(project = createEmptyProject('分支测试')) {
  const store = new StudioStore(':memory:', project)
  stores.push(store)
  const app = createApp(store)

  function http(path: string, method = 'GET', body?: object) {
    const form = body instanceof FormData
    return app.handle(new Request('http://localhost' + (path.startsWith('/api/') ? path : '/api/projects/' + project.id + path), {
      method, headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
      body: form ? body : body && JSON.stringify(body),
    }))
  }
  async function read<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const response = await http(path, method, body)
    const result = await response.json()
    expect(response.ok, response.ok ? undefined : JSON.stringify(result)).toBe(true)
    return result as T
  }
  return { app, store, http, read }
}

afterEach(() => { for (const store of stores.splice(0)) store.db.close() })

const definitions: NonNullable<Project['variables']> = [
  { id: 'ticket', name: '车票', type: 'boolean', initialValue: false },
  { id: 'trust', name: '信任', type: 'number', initialValue: 1 },
]
const defaults = { ticket: false, trust: 1 }
const stamped = { ticket: true, trust: 3 }
const arrived = { ticket: false, trust: 9 }

function story() {
  const doc = createEmptyProject('末班列车')
  doc.variables = structuredClone(definitions)
  const board: Choice = {
    text: '凭票登车', targetSceneId: 'terminal',
    conditions: [{ variableId: 'ticket', operator: 'eq', value: true }, { variableId: 'trust', operator: 'gte', value: 2 }],
    effects: [{ variableId: 'ticket', operation: 'set', value: false },
      { variableId: 'trust', operation: 'set', value: 8 }, { variableId: 'trust', operation: 'add', value: -2 },
      { variableId: 'trust', operation: 'add', value: 3 }],
  }
  const stamp: Choice = {
    text: '请站长盖章', targetSceneId: 'desk',
    effects: [{ variableId: 'trust', operation: 'add', value: 2 }, { variableId: 'ticket', operation: 'set', value: true }],
  }
  doc.scenes = [
    room('platform', '月台', [board, stamp]),
    room('desk', '值班室', [board, { text: '留下车票', targetSceneId: 'platform', effects: [
      { variableId: 'ticket', operation: 'set', value: false }, { variableId: 'trust', operation: 'add', value: -2 },
    ] }]),
    { ...room('terminal', '列车尽头'), ending: { title: '到达彼岸' } },
  ]
  return studio(doc)
}

const start = (s: ReturnType<typeof studio>, sceneId = 'platform') => s.read<Project>('/play/start', 'POST', { sceneId })
const pick = (s: ReturnType<typeof studio>, text: string, index: number, turnNumber: number) =>
  s.read<Project>('/play/advance', 'POST', { input: text, choiceIndex: index, lineIndex: 0, turnNumber })
const save = (s: ReturnType<typeof studio>, name: string) => s.read<PlayArchive>('/play/saves', 'POST', { name, lineIndex: 0 })

test('all conditions must match typed variable values at the moment a choice is made', async () => {
  const s = story()
  const initial = await start(s)
  const choice = initial.play!.choices[0]!
  expect(getStoryValues(initial)).toEqual(defaults)
  expect(getChoiceLockReason(initial, choice)).toBeTruthy()
  type Operator = NonNullable<Choice['conditions']>[number]['operator']
  const comparisons: [Operator, number, boolean][] = [
    ['eq', 1, true], ['ne', 1, false], ['lt', 1, false], ['lte', 1, true], ['gt', 1, false], ['gte', 1, true],
    ['ne', 3, true], ['gt', 0, true], ['lt', 2, true], ['lte', 0, false], ['gte', 2, false],
  ]
  for (const [operator, value, passes] of comparisons) {
    const rule: Choice = { text: '比对', conditions: [
      { variableId: 'ticket', operator: 'ne', value: true }, { variableId: 'trust', operator, value },
    ] }
    expect(!getChoiceLockReason(initial, rule)).toBe(passes)
  }
  expect((await s.http('/play/advance', 'POST', { input: choice.text, choiceIndex: 0, turnNumber: 1 })).status).toBe(409)
  expect((await s.http('/play/advance', 'POST', { input: choice.text })).status).toBe(409)
  expect((await s.read<PlayArchive>('/play/archive')).nodes).toHaveLength(0)
  const after = await s.read<Project>('')
  expect(after.play!.history).toEqual(initial.play!.history)
  expect(after.play!.variables).toEqual(defaults)
})

test('redraw, time changes and saving do not pay choice rewards or unlock generic shortcuts', async () => {
  const s = story()
  const initial = await start(s)
  const archive = await save(s, '尚未领票')
  await s.read('/play/time', 'POST', { timeMinutes: 1200 })
  const redraw = await s.read<Project>('/play/choices', 'POST', {})
  expect(redraw.play!.choices.filter(choice =>
    choice.targetSceneId === 'terminal' && !getChoiceLockReason(redraw, choice))).toEqual([])
  expect((await s.http('/play/advance', 'POST', { input: '凭票登车' })).status).toBe(409)
  expect((await s.read<Project>('')).play!.variables).toEqual(defaults)

  const restored = await s.read<PlayRestore>('/play/saves/' + archive.saves[0]!.id + '/load', 'POST', {})
  expect(restored.project.play!.choices).toEqual(initial.play!.choices)
  const next = await pick(s, '请站长盖章', 1, 1)
  expect(next.play!.variables).toEqual(stamped)
  expect(next.play!.sceneId).toBe('desk')
  expect(getChoiceLockReason(next, next.play!.choices[0]!)).toBeFalsy()
  expect((await s.http('/play/advance', 'POST', { input: '请站长盖章', choiceIndex: 1, turnNumber: 1 })).status).toBe(409)
  expect((await s.read<Project>('')).play!.variables).toEqual(stamped)
})

test('an ending applies ordered effects once, closes actions and redraws, and can be left or revisited by restoring a fork', async () => {
  const s = story()
  await start(s)
  const desk = await pick(s, '请站长盖章', 1, 1)
  const beforeEnd = (await save(s, '盖章以后')).saves[0]!
  const end = await pick(s, '凭票登车', 0, 2)
  expect(end.play).toMatchObject({ sceneId: 'terminal', variables: arrived, ending: { sceneId: 'terminal', title: '到达彼岸' }, choices: [] })
  const finalState = end.play!
  for (const [path, body] of [['/play/advance', { input: '继续前进' }], ['/play/choices', {}]] as const) {
    expect((await s.http(path, 'POST', body)).status).toBe(409)
  }
  expect((await s.read<Project>('')).play).toEqual(finalState)
  const terminalSave = (await save(s, '到达彼岸')).saves[0]!
  const fork = await s.read<PlayRestore>('/play/route/' + beforeEnd.nodeId + '/restore', 'POST', {})
  expect(fork.project.play!.ending).toBeUndefined()
  expect(fork.project.play!.variables).toEqual(stamped)
  expect(fork.project.play!.choices).toEqual(desk.play!.choices)
  const alternate = await pick(s, '留下车票', 1, 2)
  expect(alternate.play!.sceneId).toBe('platform')
  expect(alternate.play!.variables).toEqual(defaults)
  expect(getChoiceLockReason(alternate, alternate.play!.choices[0]!)).toBeTruthy()
  const again = await s.read<PlayRestore>('/play/saves/' + terminalSave.id + '/load', 'POST', {})
  expect(again.project.play!.ending).toEqual(finalState.ending)
  expect(again.project.play!.variables).toEqual(arrived)
  const restarted = await start(s)
  expect(restarted.play!.variables).toEqual(defaults)
  expect(restarted.play!.ending).toBeUndefined()
  expect((await start(s, 'terminal')).play!.ending).toEqual(finalState.ending)
})

function packageFile(file: string, data: string) {
  const form = new FormData()
  form.set('file', new File([data], file, { type: 'application/json' }))
  return form
}

test('whole works and standalone saves transport rule definitions, completed endings and branch-local values', async () => {
  const s = story()
  await start(s)
  await pick(s, '请站长盖章', 1, 1)
  const ongoing = (await save(s, '还有一班车')).saves[0]!
  const end = await pick(s, '凭票登车', 0, 2)
  const ending = (await save(s, '终点')).saves[0]!
  const wholeFile = await (await s.http('/export')).text()
  const endingFile = await (await s.http('/play/saves/' + ending.id + '/export')).text()
  const dst = studio()
  const copy = await dst.read<Project>('/api/projects/import', 'POST', packageFile('story.luma.json', wholeFile))
  expect(copy.variables).toEqual(definitions)
  expect(copy.scenes[0]!.choices).toEqual(end.scenes[0]!.choices)
  expect(copy.play!.variables).toEqual(arrived)
  expect(copy.play!.ending).toEqual(end.play!.ending)
  const base = '/api/projects/' + copy.id
  const slots = await dst.read<PlayArchive>(base + '/play/archive')
  const old = slots.saves.find(slot => slot.name === ongoing.name)!
  const loaded = await dst.read<PlayRestore>(base + '/play/saves/' + old.id + '/load', 'POST', {})
  expect(loaded.project.play!.variables).toEqual(stamped)
  expect(loaded.project.play!.ending).toBeUndefined()
  const imported = await dst.read<PlayArchive>(base + '/play/saves/import', 'POST', packageFile('end.luma-save.json', endingFile))
  expect((await dst.read<Project>(base)).play).toEqual(loaded.project.play)
  const newSlot = imported.saves.find(slot => !slots.saves.some(previous => previous.id === slot.id))!
  const readEnding = await dst.read<PlayRestore>(base + '/play/saves/' + newSlot.id + '/load', 'POST', {})
  expect(readEnding.project.play!.ending).toEqual(end.play!.ending)
  expect(readEnding.project.play!.variables).toEqual(arrived)
})

test('existing runs and snapshots acquire newly defined defaults without replaying effects or retroactively entering an ending', async () => {
  const old = createEmptyProject('旧车站')
  const oldChoice = { text: '搭上列车', targetSceneId: 'terminal' }
  old.scenes = [room('platform', '起点', [oldChoice]), room('terminal', '终点', [{ text: '回起点', targetSceneId: 'platform' }])]
  const s = studio(old)
  await start(s)
  const prior = await pick(s, oldChoice.text, 0, 1)
  const slot = (await save(s, '旧进度')).saves[0]!
  // These settings were added after the player's visit and named save.
  await s.read('', 'PATCH', { variables: definitions })
  await s.read('/items/scenes/platform', 'PUT', { item: {
    ...old.scenes[0], choices: [{ ...oldChoice, effects: [{ variableId: 'trust', operation: 'add', value: 8 }] }],
  } })
  await s.read('/items/scenes/terminal', 'PUT', { item: { ...old.scenes[1], choices: [], ending: { title: '新定义的终章' } } })
  const live = await s.read<Project>('')
  expect(live.play!.ending).toBeUndefined()
  expect(live.play!.variables).toEqual(defaults)
  const restored = await s.read<PlayRestore>('/play/saves/' + slot.id + '/load', 'POST', {})
  expect(restored.project.play!.history).toEqual(prior.play!.history)
  expect(restored.project.play!.ending).toBeUndefined()
  expect(restored.project.play!.variables).toEqual(defaults)
  const continued = await pick(s, '回起点', 0, 2)
  expect(continued.play!.sceneId).toBe('platform')
})

test('a failed generation does not commit the selected effects, a turn or a branch node', async () => {
  const s = story()
  const scene = (await s.read<Project>('')).scenes[0]!
  const choice: Choice = { text: '向风里寄出一封信', effects: [{ variableId: 'trust', operation: 'add', value: 5 }] }
  await s.read('/items/scenes/platform', 'PUT', { item: { ...scene, choices: [choice] } })
  const before = await start(s)
  await s.read('/api/settings', 'PUT', { provider: 'compatible', model: 'mock', baseURL: 'http://rules.test/v1', imageEndpoint: '' })
  const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
  const mock = spyOn(transport, 'fetch').mockImplementation(async () => Response.json({
    id: 'incomplete', model: 'mock', created: 1,
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '缺少下一回合的 JSON' } }],
  }))
  try {
    const failed = await s.http('/play/advance', 'POST', { input: choice.text, choiceIndex: 0, turnNumber: 1 })
    expect(failed.ok).toBe(false)
    expect(mock).toHaveBeenCalled()
    expect((await s.read<Project>('')).play).toEqual(before.play)
    expect((await s.read<PlayArchive>('/play/archive')).nodes).toEqual([])
  } finally { mock.mockRestore() }
})

test('authored rule edits round-trip, reject incompatible operators and remove only references to deleted variables', async () => {
  const doc = createEmptyProject('试写路线')
  doc.scenes = [room('platform', '售票口'), room('desk', '站长室')]
  const s = studio(doc)
  const configured = await s.read<Project>('', 'PATCH', { variables: definitions })
  expect(configured.variables).toEqual(definitions)
  const edited: Scene = { ...doc.scenes[0]!, choices: [{
    text: '兑换车票', targetSceneId: 'desk', conditions: [{ variableId: 'trust', operator: 'gte', value: 1 }],
    effects: [{ variableId: 'trust', operation: 'add', value: -1 }, { variableId: 'ticket', operation: 'set', value: true }],
  }] }
  const saved = await s.read<Project>('/items/scenes/platform', 'PUT', { item: edited })
  expect(saved.scenes[0]!.choices).toEqual(edited.choices)
  const invalid = await s.http('/items/scenes/platform', 'PUT', { item: {
    ...edited, choices: [{ text: '错误的布尔比较', conditions: [{ variableId: 'ticket', operator: 'gt', value: false }] }],
  } })
  expect(invalid.ok).toBe(false)
  const active = await start(s)
  expect(active.play!.choices).toEqual(edited.choices)
  const dropped = await s.read<Project>('', 'PATCH', { variables: [definitions[0]] })
  expect(dropped.play!.variables).toEqual({ ticket: false })
  for (const choice of [dropped.scenes[0]!.choices[0]!, dropped.play!.choices[0]!]) {
    expect(choice.conditions ?? []).toEqual([])
    expect(choice.effects).toEqual([{ variableId: 'ticket', operation: 'set', value: true }])
  }
  const next = await pick(s, '兑换车票', 0, 1)
  expect(next.play!.variables).toEqual({ ticket: true })
})

test('redrawing a staged choice cannot replace its conditions or effects with a same-label free action', async () => {
  const s = story()
  const initial = await start(s)
  const staged: Choice = { text: '认领遗失的行李', targetSceneId: 'desk',
    conditions: [{ variableId: 'ticket', operator: 'eq', value: true }], effects: [{ variableId: 'trust', operation: 'add', value: 5 }] }
  // A stage edit writes to the current hand without modifying scene.choices.
  await s.store.edit(initial.id, project => { project.play!.choices = [staged]; return project })
  await s.read('/api/settings', 'PUT', { provider: 'compatible', model: 'mock', baseURL: 'http://rules.test/v1', imageEndpoint: '' })
  const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
  const mock = spyOn(transport, 'fetch').mockImplementation(async () => Response.json({
    id: 'directions', model: 'mock', created: 1, choices: [{ index: 0, finish_reason: 'stop', message: {
      role: 'assistant', content: JSON.stringify({ choices: [staged.text, '看一眼时刻表', '挥挥手'] }),
    } }],
  }))
  try {
    const redrawn = await s.read<Project>('/play/choices', 'POST', {})
    expect(redrawn.play!.choices.filter(choice => choice.text === staged.text)).toEqual([staged])
    expect(getChoiceLockReason(redrawn, staged)).toBeTruthy()
    const blocked = await s.http('/play/advance', 'POST', { input: staged.text })
    expect(blocked.status).toBe(409)
    const stamp = redrawn.play!.choices.findIndex(choice => choice.text === '请站长盖章')
    const next = await pick(s, '请站长盖章', stamp, 1)
    expect(next.play!.choices.some(choice => choice.text === staged.text)).toBe(false)
    expect(next.play!.variables).toEqual(stamped)
  } finally { mock.mockRestore() }
})

test('an invalid variable definition or authored choice rule rejects the entire import', async () => {
  const src = story(), dst = studio()
  const pack = await (await src.http('/export?includeProgress=false')).json()
  const brokenDefinition = structuredClone(pack)
  brokenDefinition.project.variables[1].initialValue = true
  const brokenRule = structuredClone(pack)
  brokenRule.project.scenes[0].choices[0].effects[0] = { variableId: 'missing-variable', operation: 'set', value: 2 }
  const before = await dst.read('/api/projects')
  for (const bad of [brokenDefinition, brokenRule]) {
    const response = await dst.http('/api/projects/import', 'POST', packageFile('invalid.luma.json', JSON.stringify(bad)))
    expect(response.status).toBe(400)
    expect(await dst.read('/api/projects')).toEqual(before)
  }
})
