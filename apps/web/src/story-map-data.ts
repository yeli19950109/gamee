import type { Choice, Scene } from '@galgame/shared'

export interface StoryMapEdge {
  id: string
  sourceId: string
  targetId: string | null
  choiceIndex: number
  choice: Choice
  kind: 'fixed' | 'free' | 'missing'
  dormant: boolean
  selfLoop: boolean
}

export interface StoryMapNode {
  id: string
  scene: Scene
  index: number
  reachable: boolean
  depth: number | null
  reachableWithoutConditions: boolean
  dynamicFallback: boolean
  incoming: StoryMapEdge[]
  outgoing: StoryMapEdge[]
}

export interface StoryMapData {
  defaultStartId: string | null
  startId: string | null
  nodes: StoryMapNode[]
  edges: StoryMapEdge[]
}

// Only fixed authored jumps take part in graph traversal. Conditional paths are structural possibilities.
function distances(start: StoryMapNode, byId: Map<string, StoryMapNode>, unconditionalOnly: boolean) {
  const depths = new Map([[start.id, 0]])
  const queue = [start]
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head]!
    const nextDepth = depths.get(node.id)! + 1
    for (const edge of node.outgoing) {
      if (edge.dormant || edge.kind !== 'fixed' || (unconditionalOnly && edge.choice.conditions?.length)) continue
      const target = byId.get(edge.targetId!)!
      if (depths.has(target.id)) continue
      depths.set(target.id, nextDepth)
      queue.push(target)
    }
  }
  return depths
}

export function buildStoryMap(scenes: readonly Scene[], startSceneId?: string): StoryMapData {
  const nodes: StoryMapNode[] = scenes.map((scene, index) => ({
    id: scene.id, scene, index, reachable: false, depth: null, reachableWithoutConditions: false,
    dynamicFallback: !scene.ending && scene.choices.length === 0, incoming: [], outgoing: [],
  }))
  const byId = new Map(nodes.map(node => [node.id, node]))
  const edges: StoryMapEdge[] = []
  for (const node of nodes) {
    node.scene.choices.forEach((choice, choiceIndex) => {
      const targetId = choice.targetSceneId || null
      const target = targetId === null ? undefined : byId.get(targetId)
      const edge: StoryMapEdge = {
        id: `${node.id}:${choiceIndex}`, sourceId: node.id, targetId, choiceIndex, choice,
        kind: targetId === null ? 'free' : target ? 'fixed' : 'missing',
        dormant: !!node.scene.ending, selfLoop: targetId === node.id,
      }
      node.outgoing.push(edge)
      target?.incoming.push(edge)
      edges.push(edge)
    })
  }
  const first = nodes[0]
  const start = startSceneId === undefined ? first : byId.get(startSceneId) ?? first
  if (start) {
    const all = distances(start, byId, false)
    const unconditional = distances(start, byId, true)
    for (const node of nodes) {
      node.depth = all.get(node.id) ?? null
      node.reachable = node.depth !== null
      node.reachableWithoutConditions = unconditional.has(node.id)
    }
  }
  return { defaultStartId: first?.id ?? null, startId: start?.id ?? null, nodes, edges }
}
