import { expect, test } from 'bun:test'
import type { Choice, Scene } from '@galgame/shared'
import { buildStoryMap } from '../../web/src/story-map-data'
import { layoutStoryMap } from '../../web/src/story-map-layout'

function scene(id: string, choices: Choice[] = []): Scene {
  return { id, title: id, location: '', summary: '', backgroundUrl: '', backgroundPrompt: '', dialogue: [], choices }
}
const guarded: Choice = {
  text: '上楼', targetSceneId: 'tower', hideWhenLocked: true,
  conditions: [{ variableId: 'ticket', operator: 'eq', value: true }],
  effects: [{ variableId: 'trust', operation: 'add', value: -1 }],
}

test('each authored choice has its own identity, source index, rules and destination status', () => {
  const start = scene('station:east', [guarded, { text: '上楼', targetSceneId: 'tower' },
    { text: '等候', targetSceneId: 'station:east' }, { text: '自由行动' }, { text: '旧路', targetSceneId: 'deleted' }])
  const map = buildStoryMap([start, scene('tower')])
  expect(map.edges).toHaveLength(5)
  expect(new Set(map.edges.map(edge => edge.id)).size).toBe(5)
  expect(map.edges.map(edge => edge.choiceIndex)).toEqual([0, 1, 2, 3, 4])
  expect(map.edges.map(edge => edge.kind)).toEqual(['fixed', 'fixed', 'fixed', 'free', 'missing'])
  expect(map.edges[0]).toMatchObject({ sourceId: start.id, targetId: 'tower', choice: guarded })
  expect(map.edges[0]!.id).not.toBe(map.edges[1]!.id)
  expect(map.edges[2]!.selfLoop).toBe(true)
  expect(map.edges[3]!.targetId).toBeNull()
  expect(map.edges[4]!.targetId).toBe('deleted')
  expect(map.nodes[0]!.outgoing).toEqual(map.edges)
  expect(map.nodes[0]!.incoming).toEqual([map.edges[2]!])
  expect(map.nodes[1]!.incoming).toEqual(map.edges.slice(0, 2))
  expect(map.nodes.map(node => node.dynamicFallback)).toEqual([false, true])
})

test('reachable scenes and shortest depths use live fixed choices; conditional and unconditional routes are distinguished', () => {
  const ending: Scene = { ...scene('end', [{ text: '旧版出口', targetSceneId: 'unseen' }]), ending: { title: '月落' } }
  const scenes = [
    scene('station', [guarded, { text: '步行', targetSceneId: 'bridge' }]),
    scene('tower', [{ ...guarded, text: '坐船', targetSceneId: 'island' }, { text: '告别', targetSceneId: 'end' }]),
    scene('bridge', [{ text: '走过桥', targetSceneId: 'gate' }]),
    scene('gate', [{ text: '上塔', targetSceneId: 'tower' }]),
    scene('island', [{ text: '回到车站', targetSceneId: 'station' }]),
    ending, scene('unseen'), { ...scene('short-end'), ending: { title: '夏末' } },
  ]
  const before = JSON.stringify(scenes)
  const map = buildStoryMap(scenes)
  expect(map.startId).toBe('station')
  expect(map.defaultStartId).toBe('station')
  const status = map.nodes.map(({ id, depth, reachableWithoutConditions }) => [id, depth, reachableWithoutConditions])
  expect(status).toEqual([
    ['station', 0, true], ['tower', 1, true], ['bridge', 1, true], ['gate', 2, true], ['island', 2, false],
    ['end', 2, true], ['unseen', null, false], ['short-end', null, false],
  ])
  const exit = map.nodes[5]!.outgoing[0]!
  expect(exit).toMatchObject({ targetId: 'unseen', kind: 'fixed', dormant: true })
  expect(map.nodes[6]!.incoming).toEqual([exit])
  expect(map.nodes[6]!.reachable).toBe(false)
  expect(map.nodes[7]!.dynamicFallback).toBe(false)
  const other = buildStoryMap(scenes, 'end')
  expect(other.startId).toBe('end')
  expect(other.defaultStartId).toBe('station')
  expect(other.nodes.filter(node => node.reachable).map(node => node.id)).toEqual(['end'])
  expect(JSON.stringify(scenes)).toBe(before)
})

test('an invalid entry selection falls back to the first scene and an empty project has no entry', () => {
  expect(buildStoryMap([], 'deleted')).toEqual({ defaultStartId: null, startId: null, nodes: [], edges: [] })
  const map = buildStoryMap([scene('first'), scene('second', [{ text: '试试' }])], 'deleted')
  expect(map.startId).toBe('first')
  expect(map.nodes.map(({ reachable, dynamicFallback }) => [reachable, dynamicFallback])).toEqual([[true, true], [false, false]])
})

test('crossing branches between adjacent ranks keep their choice badges distinguishable', () => {
  const fork = (id: string, targets: string[]) => scene(id, targets.map(target => ({ text: target, targetSceneId: target })))
  const graph = buildStoryMap([fork('start', ['a', 'b']), fork('a', ['c', 'd']), fork('b', ['c', 'd']), scene('c'), scene('d')])
  const { edges } = layoutStoryMap(graph)
  const first = edges.find(edge => edge.from === 'a' && edge.to === 'd')!.badge
  const second = edges.find(edge => edge.from === 'b' && edge.to === 'c')!.badge
  expect(Math.max(Math.abs(first.x - second.x), Math.abs(first.y - second.y))).toBeGreaterThanOrEqual(16)
})
