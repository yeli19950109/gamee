import { afterEach, beforeEach, expect, test } from 'bun:test'
import { createDemoProject, DEFAULT_TIME_SETTINGS, getCurrentMinutes, getGameTime, type Project, type Scene } from '@galgame/shared'
import { createApp } from '../src/app'
import { StudioStore } from '../src/store'

let store: StudioStore
let app: ReturnType<typeof createApp>

beforeEach(() => {
  store = new StudioStore(':memory:', createDemoProject())
  app = createApp(store)
})
afterEach(() => store.db.close())

function request(path: string, method = 'GET', body?: object) {
  const data = body instanceof FormData ? body : body && JSON.stringify(body)
  return app.handle(new Request('http://localhost/api' + path, {
    method,
    headers: typeof data === 'string' ? { 'Content-Type': 'application/json' } : undefined,
    body: data,
  }))
}

async function read<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await request(path, method, body)
  const result = await response.json()
  expect(response.ok, JSON.stringify(result)).toBe(true)
  return result as T
}

test('an authored branch and a free input persist through reopening the player', async () => {
  const project = await read<Project>('/projects', 'POST', { title: '支线测试' })
  const path = '/projects/' + project.id
  const scene = (id: string, title: string): Scene => ({
    id, title, location: '车站', summary: '', backgroundPrompt: '', backgroundUrl: '',
    dialogue: [{ speaker: '旅人', text: title }], choices: [],
  })
  const a = scene('platform', '站台'), b = scene('train', '列车')
  a.choices = [{ text: '登车', targetSceneId: b.id }]
  await read(path + '/items/scenes/platform', 'PUT', { item: a })
  await read(path + '/items/scenes/train', 'PUT', { item: b })
  const start = await read<Project>(path + '/play/start', 'POST', { sceneId: a.id })
  expect(start.play?.choices).toEqual(a.choices)
  const arrival = await read<Project>(path + '/play/advance', 'POST', { input: '登车' })
  expect(arrival.play?.history[1]).toMatchObject({ sceneId: b.id, dialogue: b.dialogue, input: '登车' })
  const redraw = await read<Project>(path + '/play/choices', 'POST', {})
  expect(redraw.play?.history).toEqual(arrival.play?.history)
  expect(redraw.play?.choices).not.toEqual(arrival.play?.choices)
  const next = await read<Project>(path + '/play/advance', 'POST', { input: '我靠窗坐了下来' })
  expect(next.play?.history.at(-1)?.input).toBe('我靠窗坐了下来')
  expect((await read<Project>(path)).play).toEqual(next.play)
  const deleted = await read<Project>(path + '/items/scenes/train', 'DELETE')
  expect(deleted.play).toBeNull()
  expect(deleted.scenes.find(scene => scene.id === a.id)?.choices).toEqual([])
})

test('import accepts a multipart SillyTavern card and persists its embedded world book', async () => {
  const { id } = await read<Project>('/projects', 'POST', { title: '资料库' })
  const path = '/projects/' + id
  const file = new FormData()
  file.set('file', new File([JSON.stringify({
    spec: 'chara_card_v2', data: {
      name: '林檎', description: '钢琴师', first_mes: '听见了吗？',
      scenario: '台风前夜，林檎在空旷的大厅里调琴。', mes_example: '「先别说话，听这一拍。」',
      character_book: { entries: [{ keys: ['钟楼'], content: '海边每夜响起的铃声。', enabled: true }] },
    },
  })], 'card.json', { type: 'application/json' }))
  const imported = await read<Project>(path + '/import', 'POST', file)
  expect(imported.characters.at(-1)).toMatchObject({
    name: '林檎', scenario: '台风前夜，林檎在空旷的大厅里调琴。', dialogueExample: '「先别说话，听这一拍。」',
  })
  expect(imported.lore.at(-1)?.content).toBe('海边每夜响起的铃声。')
  const bad = new FormData()
  bad.set('file', new File(['{}'], 'invalid.json'))
  expect((await request(path + '/import', 'POST', bad)).status).toBe(400)
  expect((await read<Project>(path)).characters).toEqual(imported.characters)
})

test('model settings keep an omitted key on the same service and drop it on endpoint changes', async () => {
  const config = { provider: 'compatible', model: 'local-model', baseURL: 'http://localhost:9999/v1', imageEndpoint: '' }
  expect(await read('/settings', 'PUT', { ...config, apiKey: 'local-key' })).toEqual({ ...config, hasApiKey: true })
  expect(await read('/settings', 'PUT', config)).toEqual({ ...config, hasApiKey: true })
  expect(await read('/settings')).toEqual({ ...config, hasApiKey: true })
  const moved = { ...config, baseURL: config.baseURL + '/different' }
  expect(await read('/settings', 'PUT', moved)).toEqual({ ...moved, hasApiKey: false })
})

test('invalid item data and missing projects return actionable HTTP errors', async () => {
  const { id } = await read<Project>('/projects', 'POST', { title: '验证' })
  const response = await request('/projects/' + id + '/items/scenes/a', 'PUT', { item: { title: '缺少字段' } })
  expect(response.status).toBe(400)
  expect((await response.json()).error).toContain('格式')
  expect((await request('/projects/missing')).status).toBe(404)
})

test('replaying a saved scene uses the new dialogue and clears a removed portrait', async () => {
  const projects = await read<{ id: string }[]>('/projects')
  const path = '/projects/' + projects[0]!.id
  const demo = await read<Project>(path)
  const scene = { ...demo.scenes[0]!, portraitCharacterId: demo.characters[0]!.id }
  const url = path + '/items/scenes/' + scene.id
  await read<Project>(url, 'PUT', { item: scene })
  const earlierRun = await read<Project>(path + '/play/start', 'POST', { sceneId: scene.id })
  const { portraitCharacterId, ...rest } = scene
  const updatedScene = { ...rest, dialogue: [{ speaker: '旁白', text: '重新打过的开场。' }] }
  const saved = await read<Project>(url, 'PUT', { item: updatedScene })
  expect(saved.scenes[0]).toEqual(updatedScene)
  expect(saved.play?.history).toEqual(earlierRun.play?.history)
  const restarted = await read<Project>(path + '/play/start', 'POST', { sceneId: scene.id })
  expect(restarted.play?.history).toHaveLength(1)
  expect(restarted.play?.history[0]?.dialogue).toEqual(updatedScene.dialogue)
})

test('worldview patches and explicit character edits survive reopening a legacy project', async () => {
  const { worldview, ...legacy } = createDemoProject()
  const oldCard = legacy.characters[0]!
  delete oldCard.scenario
  delete oldCard.dialogueExample
  oldCard.source = { spec: 'chara_card_v2', data: { scenario: '去年的站台', mes_example: '去年写的对白' } }
  store.db.query('UPDATE projects SET document = ? WHERE id = ?').run(JSON.stringify(legacy), legacy.id)
  const path = '/projects/' + legacy.id

  const loaded = await read<Project>(path)
  expect(loaded.worldview).toBe('')
  expect(loaded.characters[0]).toMatchObject({ scenario: '去年的站台', dialogueExample: '去年写的对白' })
  const updated = await read<Project>(path, 'PATCH', { worldview: '信件只能在退潮时寄出。' })
  expect(updated.synopsis).toBe(legacy.synopsis)
  expect(updated.worldview).toBe('信件只能在退潮时寄出。')
  const renamed = await read<Project>(path, 'PATCH', { title: '潮汐来信' })
  expect(renamed.worldview).toBe(updated.worldview)
  await read(path, 'PATCH', { worldview: '' })

  const item = { ...loaded.characters[0], scenario: '', dialogueExample: '“潮退了。”' }
  await read(path + '/items/characters/' + item.id, 'PUT', { item })
  const reopened = await read<Project>(path)
  expect(reopened.worldview).toBe('')
  expect(reopened.characters[0]).toMatchObject({
    scenario: '', dialogueExample: '“潮退了。”', source: oldCard.source,
  })
})

test('the game clock advances only on actions, crosses midnight, and preserves earlier timestamps on a jump', async () => {
  const demo = createDemoProject()
  const path = '/projects/' + demo.id
  const configure = (startMinutes: number, minutesPerTurn: number) =>
    read<Project>(path, 'PATCH', { timeSettings: { startMinutes, minutesPerTurn } })
  const configured = await configure(1430, 20)
  expect(getCurrentMinutes(configured)).toBe(DEFAULT_TIME_SETTINGS.startMinutes)
  const started = await read<Project>(path + '/play/start', 'POST', { sceneId: 'platform' })
  expect(getGameTime(getCurrentMinutes(started))).toMatchObject({ day: 1, clock: '23:50', phase: 'night' })
  const next = await read<Project>(path + '/play/advance', 'POST', { input: started.play!.choices[0]!.text })
  expect(next.play?.sceneId).toBe('archive')
  expect(getGameTime(getCurrentMinutes(next))).toMatchObject({ day: 2, clock: '00:10' })
  const redraw = await read<Project>(path + '/play/choices', 'POST', {})
  expect(redraw.play?.history).toEqual(next.play?.history)
  const custom = await read<Project>(path + '/play/advance', 'POST', { input: '向钟楼张望' })
  expect(getCurrentMinutes(custom)).toBe(1470)
  const jumped = await read<Project>(path + '/play/time', 'POST', { timeMinutes: 1770 })
  expect(jumped.play?.history.map(turn => turn.timeMinutes)).toEqual([1430, 1450, 1770])
  expect(getGameTime(getCurrentMinutes(await read<Project>(path)))).toMatchObject({ day: 2, clock: '05:30', phase: 'dawn' })
  await configure(660, 0)
  const paused = await read<Project>(path + '/play/advance', 'POST', { input: '轻声问候' })
  expect(getCurrentMinutes(paused)).toBe(1770)
  const restarted = await read<Project>(path + '/play/start', 'POST', {})
  expect(getGameTime(getCurrentMinutes(restarted))).toMatchObject({ day: 1, clock: '11:00', phase: 'day' })
})

test('legacy saves fill missing timestamps from the last recorded turn before applying new settings', async () => {
  const legacy = createDemoProject()
  delete legacy.timeSettings
  for (const scene of legacy.scenes) {
    delete scene.visualMode
    delete scene.cgUrl
    delete scene.phaseCgs
  }
  legacy.scenes[0]!.backgroundUrl = '/art/platform.webp'
  legacy.scenes[2]!.backgroundUrl = '/my-platform.png'
  const play = legacy.play!
  const opening = play.history[0]!
  delete opening.timeMinutes
  play.history = [opening, { ...opening }, { ...opening, timeMinutes: 1800 }, { ...opening }]
  store.db.query('UPDATE projects SET document = ? WHERE id = ?').run(JSON.stringify(legacy), legacy.id)
  const path = '/projects/' + legacy.id
  const updated = await read<Project>(path, 'PATCH', { timeSettings: { startMinutes: 0, minutesPerTurn: 15 } })
  expect(updated.play?.history.map(turn => turn.timeMinutes)).toEqual([1050, 1080, 1800, 1830])
  expect(updated.play?.seenCgs?.map(photo => photo.url)).toEqual(['/art/platform.webp'])
  const saved = await read<Project>(path)
  expect(saved.scenes[0]!.phaseCgs?.night).toBe('/art/platform-night.webp')
  expect(saved.scenes[0]!.visualMode).toBe('cg')
  expect(saved.scenes[2]!.cgUrl).toBeUndefined()
  expect(saved.scenes[2]!.backgroundUrl).toBe('/my-platform.png')
  expect(getCurrentMinutes(saved)).toBe(1830)
  expect(getGameTime(saved.play!.history[0]!.timeMinutes!)).toMatchObject({ phase: 'dusk', clock: '17:30' })
  const scene = { ...saved.scenes[0]!, phaseBackgrounds: { dawn: '/sunrise.png', night: '/stars.png' } }
  await read(path + '/items/scenes/' + scene.id, 'PUT', { item: scene })
  expect((await read<Project>(path)).scenes[0]!.phaseBackgrounds).toEqual(scene.phaseBackgrounds)
})

test('the phone album keeps encountered CG variants, deduplicates revisits and resets with the playthrough', async () => {
  const path = '/projects/kirishima-letters'
  const album = (project: Project) => project.play!.seenCgs!.map(photo => photo.url)
  const dusk = '/art/platform.webp'
  const night = '/art/platform-night.webp'
  const opening = await read<Project>(path)
  expect(opening.play!.seenCgs).toEqual([{
    sceneId: 'platform', title: '暮色中的站台', location: '雾岛车站 · 月台', url: dusk, timeMinutes: 1050,
  }])
  const late = await read<Project>(path + '/play/time', 'POST', { timeMinutes: 1290 })
  expect(album(late)).toEqual([dusk, night])
  const revisit = await read<Project>(path + '/play/advance', 'POST', { input: '问她在等什么人' })
  expect(revisit.play!.sceneId).toBe('promise')
  expect(album(revisit)).toEqual([dusk, night])
  const layered = await read<Project>(path + '/play/advance', 'POST', { input: '一起拆开那封旧信' })
  expect(layered.play!.sceneId).toBe('archive')
  const previous = layered.scenes.find(scene => scene.id === 'platform')!
  await read(path + '/items/scenes/platform', 'PUT', { item: { ...previous, cgUrl: '/new-day.webp' } })
  expect(album(await read<Project>(path))).toEqual([dusk, night])
  const restart = await read<Project>(path + '/play/start', 'POST', { sceneId: 'archive' })
  expect(album(restart)).toEqual([])
})
