import { expect, test } from 'bun:test'
import { createEmptyProject, resolvePerformance, type Character, type Dialogue, type Scene } from '@galgame/shared'
import { createApp } from '../src/app'
import { StudioStore } from '../src/store'

const motion = { group: 'Wave', index: 1 }
const actor: Character = {
  id: 'actor', name: '旧友', description: '', personality: '', firstMessage: '', portraitPrompt: '', portraitUrl: '/day.webp',
  imageExpressions: [{ id: 'smile', name: '微笑', url: '/smile.webp' }],
  looks: [{ id: 'rain', name: '雨衣', portraitType: 'live2d', portraitUrl: '/coat.webp', live2dModelUrl: '/coat.model3.json',
    live2dCatalog: { motions: [motion], expressions: ['surprised'] } }],
}
const scene: Scene = { id: 'shop', title: '书店', location: '', summary: '', backgroundUrl: '', backgroundPrompt: '', castIds: ['actor'], dialogue: [], choices: [] }
const script: Dialogue[] = [
  { speaker: '我', text: '你好', performance: [{ characterId: 'actor', expressionId: 'smile' }] },
  { speaker: '旁白', text: '下雨了', performance: [{ characterId: 'actor', lookId: 'rain' }] },
  { speaker: '我', text: '有客人', performance: [{ characterId: 'actor', expressionId: 'surprised', motion }] },
  { speaker: '旧友', text: '欢迎' },
  { speaker: '旁白', text: '雨停了', performance: [{ characterId: 'actor', lookId: '', expressionId: '' }] },
]
test('looks and expressions persist until changed, and a motion occurs only on its own line', () => {
  expect(resolvePerformance(actor, script, 0)).toMatchObject({ lookId: '', expressionId: 'smile' })
  expect(resolvePerformance(actor, script, 1)).toMatchObject({ lookId: 'rain', expressionId: '', look: actor.looks![0] })
  expect(resolvePerformance(actor, script, 2)).toMatchObject({ expressionId: 'surprised', motion })
  expect(resolvePerformance(actor, script, 3)).toMatchObject({ lookId: 'rain', expressionId: 'surprised', motion: undefined })
  expect(resolvePerformance(actor, script, 4)).toMatchObject({ lookId: '', expressionId: '', motion: undefined })
  expect(resolvePerformance({ ...actor, looks: [] }, script, 2)).toMatchObject({ lookId: '', expressionId: '', motion: undefined })
})

test('the API persists look media and validates character, expression and motion references against the active look', async () => {
  const project = createEmptyProject('雨天')
  const store = new StudioStore(':memory:', project)
  const app = createApp(store)
  const call = (path: string, method = 'GET', body?: object) => app.handle(new Request('http://localhost/api/projects/' + project.id + path,
    { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }))
  try {
    expect((await call('/items/characters/actor', 'PUT', { item: actor })).status).toBe(200)
    expect((await call('/items/scenes/shop', 'PUT', { item: { ...scene, dialogue: script } })).status).toBe(200)
    const get = await (await call('')).json()
    expect(get.characters[0].looks).toEqual(actor.looks!)
    expect(get.scenes[0].dialogue).toEqual(script)
    for (const cue of [{ characterId: 'other' }, { characterId: 'actor', lookId: 'invented' },
      { characterId: 'actor', expressionId: 'surprised' }, { characterId: 'actor', lookId: 'rain', motion: { group: 'Wave', index: 9 } }]) {
      const response = await call('/items/scenes/shop', 'PUT', { item: { ...scene, dialogue: [{ speaker: '我', text: 'Hi', performance: [cue] }] } })
      expect(response.status).toBe(422)
    }
    expect(store.read(project.id).project.scenes[0]!.dialogue).toEqual(script)
    await call('/items/characters/actor', 'PUT', { item: { ...actor, looks: [] } })
    const updated = script.map(line => ({ ...line, text: line.text + '。' }))
    expect((await call('/items/scenes/shop', 'PUT', { item: { ...scene, dialogue: updated } })).status).toBe(200)
  } finally { store.db.close() }
})
