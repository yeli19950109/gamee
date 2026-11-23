import { expect, test } from 'bun:test'
import { createEmptyProject, getSceneCastIds, getSceneCast, getSpeakingCharacterId, type Character, type Project, type Scene } from '@galgame/shared'
import { createApp } from '../src/app'
import { StudioStore } from '../src/store'
import { stageContext, stagePreview } from '../src/stage-context'

const staticActor: Character = { id: 'older', name: '夏', description: '', firstMessage: '', personality: '', portraitPrompt: '', portraitUrl: '/summer.png' }
const modelActor: Character = { ...staticActor, id: 'younger', name: '秋', portraitType: 'live2d', live2dModelUrl: '/secret-model.model3.json', source: { metadata: 'private-original-card' } }
const scene: Scene = { id: 'room', title: '钟楼', location: '', summary: '', backgroundPrompt: '', backgroundUrl: '',
  dialogue: [], choices: [], castIds: ['younger', 'older'], castMode: 'speaking', visualMode: 'layered',
  cgUrl: 'data:image/png;base64,c3RpbGw=', phaseCgs: { dusk: 'data:image/png;base64,c2t5' } }

test('cast order and speaking focus handle legacy portraits, explicit aliases, and narration', () => {
  const legacy = { ...scene, castIds: undefined, portraitCharacterId: 'older' }
  expect(getSceneCastIds(legacy)).toEqual(['older'])
  expect(getSceneCastIds({ ...legacy, castIds: [] })).toEqual([])
  const cast = getSceneCast(scene, [staticActor, modelActor])
  expect(cast.map(actor => actor.id)).toEqual(['younger', 'older'])
  const dialogue = [{ speaker: '旁白', text: '暮色四合。' }, { speaker: '秋', characterId: 'older', text: '是我。' },
    { speaker: '旁白', text: '她回头。' }, { speaker: '路人', text: '再会。' }, { speaker: '夏', text: '再会。' }]
  expect(dialogue.map((_, index) => getSpeakingCharacterId(cast, dialogue, index))).toEqual(['younger', 'older', 'older', 'younger', 'older'])
  expect(getSpeakingCharacterId([], dialogue, 0)).toBeUndefined()
})

test('the API saves CG and layered media, sends an ordered stage preview, and unlinks removed actors', async () => {
  const project = createEmptyProject('钟楼试演')
  const store = new StudioStore(':memory:', project)
  const app = createApp(store)
  async function call(path: string, method: string, data?: object): Promise<Project> {
    const response = await app.handle(new Request('http://localhost/api/projects/' + project.id + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: data && JSON.stringify(data),
    }))
    const result = await response.json()
    expect(response.status, JSON.stringify(result)).toBe(200)
    return result
  }
  try {
    const animated = { ...staticActor, portraitType: 'gif' as const, gifUrl: 'data:image/gif;base64,bW90aW9u' }
    const line = { characterId: 'younger', speaker: '来客', text: '是我。' }
    await call('/items/characters/older', 'PUT', { item: animated })
    await call('/items/characters/younger', 'PUT', { item: modelActor })
    await call('/items/scenes/room', 'PUT', { item: { ...scene, dialogue: [line] } })
    const started = await call('/play/start', 'POST', { sceneId: 'room' })
    expect(started.scenes[0]).toEqual({ ...scene, dialogue: [line] })
    const preview = stagePreview(started)
    expect(preview.cast).toMatchObject([{ id: 'younger', live2dModelUrl: modelActor.live2dModelUrl }, { id: 'older', gifUrl: animated.gifUrl }])
    expect(preview.turn.dialogue).toEqual([line])
    const context = stageContext(started, 0)
    expect(context.speakingCharacterId).toBe('younger')
    expect(context.cast.map(actor => actor.id)).toEqual(scene.castIds!)
    expect(JSON.stringify(context)).not.toMatch(/base64|secret-model|private-original-card/)
    const removed = await call('/items/characters/younger', 'DELETE')
    expect(removed.scenes[0]!.castIds).toEqual(['older'])
    expect(removed.scenes[0]!.dialogue).toEqual([{ speaker: '来客', text: '是我。' }])
    expect(removed.play!.history[0]!.dialogue).toEqual(removed.scenes[0]!.dialogue)
  } finally { store.db.close() }
})
