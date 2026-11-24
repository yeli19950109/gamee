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

test('only the original demo choices receive the postmark rules and ending on upgrade', () => {
  const demo = createDemoProject()
  const old = structuredClone(demo)
  delete old.variables
  delete old.play!.variables
  old.scenes = old.scenes.filter(scene => scene.id !== 'postmark-ending')
  old.scenes[0]!.choices = old.scenes[0]!.choices.map(({ effects: _effects, ...choice }) => choice)
  old.play!.choices = structuredClone(old.scenes[0]!.choices)
  const office = old.scenes.find(scene => scene.id === 'archive')!
  office.choices = office.choices.filter(choice => choice.targetSceneId !== 'postmark-ending')
  const custom = structuredClone(old)
  custom.scenes[0]!.choices[0]!.text = '保留我的剧本'
  upgradeDemoStage(custom, demo)
  expect(custom.variables).toBeUndefined()
  expect(custom.scenes[0]!.choices[0]!.text).toBe('保留我的剧本')
  const rewritten = structuredClone(old)
  rewritten.scenes[0]!.dialogue[0]!.text = '另一位旅客抵达了海岛。'
  upgradeDemoStage(rewritten, demo)
  expect(rewritten.scenes.some(scene => scene.id === 'postmark-ending')).toBe(false)
  upgradeDemoStage(old, demo)
  upgradeDemoStage(old, demo)
  expect(demo.variables).toEqual(old.variables)
  expect(old.play!.choices).toEqual(demo.play!.choices)
  expect(old.scenes.filter(scene => scene.ending)).toHaveLength(1)
})
