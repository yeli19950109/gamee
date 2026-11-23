import { expect, test } from 'bun:test'
import { createEmptyProject, getDefaultStagePlacement, getPerformanceLines, resolveStagePlacement, type Character, type Dialogue, type Project, type Scene, type Turn } from '@galgame/shared'
import { createApp } from '../src/app'
import { StudioStore } from '../src/store'

const actor: Character = { id: 'a', name: '甲', description: '', personality: '', firstMessage: '', portraitPrompt: '', portraitUrl: '/a.webp' }
const scene: Scene = {
  id: 's', title: '码头', location: '', summary: '', backgroundPrompt: '', backgroundUrl: '', choices: [], dialogue: [],
  castIds: ['a', 'b'], initialStaging: [{ characterId: 'a', visible: false, y: 85, scale: 1.25, zIndex: -2 }],
}
const positioned: Dialogue[] = [
  { speaker: '我', text: '登场', performance: [{ characterId: 'a', visible: true, x: 0, zIndex: 0 }, { characterId: 'b', x: 60 }] },
  { speaker: '甲', text: '远望', performance: [{ characterId: 'a', y: 0, scale: 0.5 }] },
  { speaker: '我', text: '暂停' },
]

test('initial blocking and per-line patches inherit independent actor fields within one continuous scene', () => {
  const defaultA = { visible: true, x: 28.5, y: 100, scale: 1, zIndex: 0 }
  expect(getDefaultStagePlacement(scene, 'a')).toEqual(defaultA)
  expect(getDefaultStagePlacement({ ...scene, castMode: 'speaking' }, 'b').x).toBe(50)
  expect(getDefaultStagePlacement({ ...scene, castIds: undefined, portraitCharacterId: 'a' }, 'a').x).toBe(50)
  expect(resolveStagePlacement(scene, 'a', positioned, -1)).toEqual({ visible: false, x: 28.5, y: 85, scale: 1.25, zIndex: -2 })
  expect(resolveStagePlacement(scene, 'a', positioned, 0)).toEqual({ visible: true, x: 0, y: 85, scale: 1.25, zIndex: 0 })
  expect(resolveStagePlacement(scene, 'a', positioned, 2)).toEqual({ visible: true, x: 0, y: 0, scale: 0.5, zIndex: 0 })
  expect(resolveStagePlacement(scene, 'b', positioned, 2)).toEqual({ ...defaultA, x: 60 })
  const turn = (sceneId: string, dialogue: Dialogue[]): Turn => ({ sceneId, title: '', location: '', input: '', dialogue })
  const prior = turn('s', positioned), current = turn('s', [{ speaker: '我', text: '继续' }])
  const play = { sceneId: 's', history: [prior, current], choices: [] }
  const continuing = getPerformanceLines(play, current, 0)
  expect(resolveStagePlacement(scene, 'a', continuing.lines, continuing.index).scale).toBe(0.5)
  const again = getPerformanceLines({ ...play, history: [prior, turn('other', []), current] }, current, 0)
  expect(resolveStagePlacement(scene, 'a', again.lines, again.index).visible).toBe(false)
})

test('scene layout and cues persist, validate bounded fields, and unlink cast members', async () => {
  const project = createEmptyProject('码头')
  project.characters = [actor, { ...actor, id: 'b' }]
  const store = new StudioStore(':memory:', project)
  const app = createApp(store)
  const path = 'http://localhost/api/projects/' + project.id
  const save = (item: Scene) => app.handle(new Request(path + '/items/scenes/s', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item }),
  }))
  try {
    const base = { ...scene, dialogue: positioned, initialStaging: [...scene.initialStaging!, { characterId: 'b', x: 0 }] }
    const first = await save(base)
    expect(first.status).toBe(200)
    expect((await first.json() as Project).scenes[0]).toEqual(base)
    for (const placement of [{ x: 101 }, { y: -1 }, { scale: 0 }, { scale: 4 }, { zIndex: 1.25 }, { zIndex: -21 }]) {
      expect((await save({ ...base, initialStaging: [{ characterId: 'a', ...placement }] })).status).toBe(400)
      expect((await save({ ...base, dialogue: [{ speaker: '', text: '', performance: [{ characterId: 'a', ...placement }] }] })).status).toBe(400)
    }
    expect((await save({ ...base, initialStaging: [{ characterId: 'a' }, { characterId: 'a' }] })).status).toBe(422)
    expect((await save({ ...base, initialStaging: [{ characterId: 'nobody' }] })).status).toBe(422)
    expect(store.read(project.id).revision).toBe(1)
    const trimmed = await save({ ...base, castIds: ['b'] })
    expect(trimmed.status).toBe(200)
    expect((await trimmed.json() as Project).scenes[0]!.initialStaging).toEqual([{ characterId: 'b', x: 0 }])
    await app.handle(new Request(path + '/items/characters/b', { method: 'DELETE' }))
    expect(store.read(project.id).project.scenes[0]!.initialStaging).toEqual([])
  } finally { store.db.close() }
})
