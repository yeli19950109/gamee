import { expect, test } from 'bun:test'
import { createDemoProject } from '@galgame/shared'
import { upgradeDemoStage } from '../src/demo-upgrade'

test('the stock archive gains entrance cues without replacing custom staging or the current play snapshot', () => {
  const demo = createDemoProject()
  const old = structuredClone(demo)
  const archive = old.scenes.find(scene => scene.id === 'archive')!
  delete archive.initialStaging
  archive.dialogue[1]!.performance = [{ characterId: 'mio', expressionId: 'smile' }]
  delete archive.dialogue[2]!.performance
  old.play = {sceneId: archive.id, choices: [], history: [{
    sceneId: archive.id, title: archive.title, location: archive.location, input: '', dialogue: structuredClone(archive.dialogue),
  }]}
  const custom = structuredClone(old)
  custom.scenes.find(scene => scene.id === 'archive')!.dialogue[2]!.performance = [{characterId: 'mio', x: 45}]

  upgradeDemoStage(old, demo)
  expect(old.scenes.find(scene => scene.id === 'archive')!.initialStaging?.[0]?.visible).toBe(false)
  expect(archive.dialogue[1]!.performance?.some(cue => cue.visible)).toBe(true)
  expect(old.play.history[0]!.dialogue[1]!.performance).toEqual([{characterId:'mio', expressionId:'smile'}])
  upgradeDemoStage(custom, demo)
  const customScene = custom.scenes.find(scene => scene.id === 'archive')!
  expect(customScene.initialStaging).toBeUndefined()
  expect(customScene.dialogue[2]!.performance).toEqual([{characterId: 'mio', x: 45}])
})
