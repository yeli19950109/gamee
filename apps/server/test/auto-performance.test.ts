import { afterEach, expect, mock, spyOn, test } from 'bun:test'
import { createDemoProject, getPerformanceLines, resolvePerformance, type PerformanceCue, type Project, type Turn } from '@galgame/shared'
import { createApp } from '../src/app'
import { saveSettings } from '../src/settings'
import { StudioStore } from '../src/store'

afterEach(() => mock.restore())

test('automatic direction scores only unplanned lines, reuses saved decisions, and rejects invented assets', async () => {
  const project = createDemoProject()
  const scene = project.scenes.find(scene => scene.id === 'archive')!
  project.play = {sceneId: scene.id, choices: [], history: [{
    sceneId: scene.id, title: scene.title, location: scene.location, input: '',
    dialogue: [{speaker: '旁白', text: '下起了雨。'}, {speaker: '澪', text: '我在这里。', performance: []}, {speaker:'旁白',text:'她望向门边。'}],
  }]}
  const store = new StudioStore(':memory:', project)
  const app = createApp(store)
  saveSettings(store.db, { provider:'compatible', baseURL:'http://model.test/v1', model:'test', imageEndpoint:'' })
  const transport: {fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>} = globalThis
  const decisions: PerformanceCue[] = [{ characterId:'mio', lookId:'raincoat', expressionId:'smile' }]
  const model = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    expect(String(init?.body)).toContain('下起了雨')
    expect(String(init?.body)).not.toContain('.webp')
    return Response.json({id:'test',model:'test',created:1,choices:[{index:0,message:{role:'assistant',content:JSON.stringify({performance:decisions})},finish_reason:'stop'}]})
  })
  const perform = (lineIndex:number, turnNumber = 1) => app.handle(new Request('http://localhost/api/projects/' + project.id + '/play/perform', {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sceneId:scene.id,turnNumber,lineIndex}),
  }))
  try {
    expect((await perform(0,2)).status).toBe(409)
    expect((await perform(1)).status).toBe(200)
    expect(model).not.toHaveBeenCalled()
    const result = await perform(0)
    expect(result.status).toBe(200)
    const saved = (await result.json()) as Pick<Project, 'updatedAt' | 'play'>
    expect(saved.play!.history[0]!.dialogue[0]!.performance).toEqual(decisions)
    expect(saved).not.toHaveProperty('characters')
    expect(store.read(project.id).project.scenes.find(s => s.id === scene.id)!.dialogue[0]!.performance).toBeUndefined()
    expect((await perform(0)).status).toBe(200)
    expect(model).toHaveBeenCalledTimes(1)
    decisions[0]!.lookId = 'invented'
    expect((await perform(2)).status).toBe(422)
    expect(store.read(project.id).project.play!.history[0]!.dialogue[2]!.performance).toBeUndefined()

    // The author scored a later smile unique to the default outfit.
    await store.edit(project.id, doc => {
      const lines = doc.play!.history[0]!.dialogue
      delete lines[0]!.performance
      lines[1]!.performance = [{ characterId:'mio', expressionId:'smile' }]
      doc.characters[0]!.looks![0]!.imageExpressions = []
      return doc
    })
    decisions[0] = { characterId:'mio', lookId:'raincoat' }
    expect((await perform(0)).status).toBe(200)
    const directed = store.read(project.id).project.play!.history[0]!.dialogue
    expect(directed[0]!.performance).toEqual([])
    expect(directed[1]!.performance).toEqual([{ characterId:'mio', expressionId:'smile' }])
  } finally { store.db.close() }
})

test('continuing the same scene inherits a look and expression, without replaying a previous motion', () => {
  const actor = createDemoProject().characters[0]!
  const turn = (sceneId: string, dialogue: Turn['dialogue']): Turn => ({ sceneId, title:'', location:'',input:'',dialogue })
  const first = turn('a', [{speaker:'澪',text:'前一幕',performance:[{characterId:actor.id,lookId:'raincoat',expressionId:'smile'}]}])
  const later = turn('a', [{speaker:'旁白',text:'下一个回合'}])
  const elsewhere = turn('b', later.dialogue)
  const inherited = getPerformanceLines({sceneId:'a',history:[first,later],choices:[]},later,0)
  expect(resolvePerformance(actor,inherited.lines,inherited.index)).toMatchObject({lookId:'raincoat',expressionId:'smile',motion:undefined})
  const returned = getPerformanceLines({sceneId:'a',history:[first,elsewhere,later],choices:[]},later,0)
  expect(resolvePerformance(actor,returned.lines,returned.index)).toMatchObject({lookId:'',expressionId:''})
})

test('automatic staging can move an actor with only one static portrait', async () => {
  const project = createDemoProject()
  const scene = project.scenes.find(entry => entry.id === project.play!.sceneId)!
  const actor = project.characters[0]!
  actor.looks = []; actor.imageExpressions = []; actor.live2dCatalog = undefined
  actor.portraitType = 'image'; actor.portraitUrl = '/single.webp'
  scene.visualMode = 'layered'; scene.castIds = [actor.id]
  scene.initialStaging = [{ characterId: actor.id, visible: false, x: 0, y: 70, scale: 0.7 }]
  project.play!.history[0]!.dialogue = [{ speaker: '旁白', text: '她走上月台。' }]
  const store = new StudioStore(':memory:', project)
  const app = createApp(store)
  saveSettings(store.db, { provider: 'compatible', baseURL: 'http://model.test/v1', model: 'test', imageEndpoint: '' })
  const transport: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = globalThis
  const model = spyOn(transport, 'fetch').mockImplementation(async (_url, init) => {
    const prompt = JSON.parse(String(init?.body)).messages.at(-1).content
    expect(prompt).toContain('"visible":false,"x":0,"y":70,"scale":0.7,"zIndex":0')
    expect(prompt).not.toContain('single.webp')
    return Response.json({ id: 's', model: 'test', created: 1, choices: [{ index: 0, message: { role: 'assistant',
      content: JSON.stringify({ performance: [{ characterId: actor.id, visible: true, x: 30, zIndex: 0 }] }) }, finish_reason: 'stop' }] })
  })
  try {
    const response = await app.handle(new Request('http://localhost/api/projects/' + project.id + '/play/perform', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sceneId: scene.id, turnNumber: 1, lineIndex: 0 }),
    }))
    expect(response.status).toBe(200)
    expect(model).toHaveBeenCalledTimes(1)
    expect(store.read(project.id).project.play!.history[0]!.dialogue[0]!.performance).toEqual([{ characterId: actor.id, visible: true, x: 30, zIndex: 0 }])
  } finally { model.mockRestore(); store.db.close() }
})
