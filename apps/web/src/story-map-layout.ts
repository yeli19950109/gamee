import type { StoryMapData, StoryMapEdge, StoryMapNode } from './story-map-data'

export const MAP_NODE_WIDTH = 174
export const MAP_NODE_HEIGHT = 100
const W = MAP_NODE_WIDTH
const H = MAP_NODE_HEIGHT
const rowGap = 42
const laneWidth = 20

export interface MapPoint { x: number; y: number }
export interface PlacedScene extends MapPoint { node: StoryMapNode; rank: number }
export interface PlacedEdge {
  id: string
  from: string
  to: string
  choices: StoryMapEdge[]
  path: string
  badge: MapPoint
  badgeAnchor?: MapPoint
  label: string
  labelWidth: number
}
export interface StoryLayout {
  width: number
  height: number
  nodes: PlacedScene[]
  edges: PlacedEdge[]
  unreachableTop?: number
}

type Side = 'left' | 'right'
interface Port { slot: PlacedScene; side: Side; otherY: number; y: number; lane: number }
type Track = { low: number; high: number }[]
type Plan = {
  choices: StoryMapEdge[]
  from: Port
  to: Port
  route: 'across' | 'side' | 'outside'
  top: boolean
  band: number
}

export function choiceKey(index: number) { return index < 26 ? String.fromCharCode(65 + index) : String(index + 1) }

// Non-overlapping runs can share a gutter. This also keeps separate return paths apart.
function claim(tracks: Track[], first: number, last: number, gap: number) {
  const low = Math.min(first, last), high = Math.max(first, last)
  const free = tracks.findIndex(track => track.every(run => run.high + gap < low || high + gap < run.low))
  if (free >= 0) { tracks[free].push({ low, high }); return free }
  tracks.push([{ low, high }])
  return tracks.length - 1
}

function groupsOfEdges(graph: StoryMapData) {
  const groups = new Map<string, Map<string, StoryMapEdge[]>>()
  for (const edge of graph.edges) {
    if (edge.kind !== 'fixed' || edge.targetId === null) continue
    const targets = groups.get(edge.sourceId) ?? new Map<string, StoryMapEdge[]>()
    const links = targets.get(edge.targetId)
    if (links) links.push(edge)
    else targets.set(edge.targetId, [edge])
    groups.set(edge.sourceId, targets)
  }
  return [...groups.values()].flatMap(targets => [...targets.values()])
}

function roundedPath(points: MapPoint[]) {
  let path = `M ${points[0].x} ${points[0].y}`
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1]
    const before = Math.hypot(b.x - a.x, b.y - a.y), after = Math.hypot(c.x - b.x, c.y - b.y)
    if (!before || !after) continue
    const r = Math.min(8, before / 2, after / 2)
    path += ` L ${b.x + (a.x - b.x) * r / before} ${b.y + (a.y - b.y) * r / before}`
    path += ` Q ${b.x} ${b.y} ${b.x + (c.x - b.x) * r / after} ${b.y + (c.y - b.y) * r / after}`
  }
  const last = points[points.length - 1]
  return path + ` L ${last.x} ${last.y}`
}

function edgeLabel(choices: StoryMapEdge[]) {
  const letters = choices.map(edge => choiceKey(edge.choiceIndex))
  const label = letters.length > 3 ? letters.slice(0, 2).join('·') + ' +' + (letters.length - 2) : letters.join('·')
  return { label, labelWidth: Math.max(17, label.length * 7 + 8) }
}

interface Rect extends MapPoint { width: number; height: number }
function reserveBadge(points: MapPoint[], width: number, occupied: Rect[], world: Rect) {
  function fits(p: MapPoint) {
    const left = p.x - width / 2, right = p.x + width / 2, top = p.y - 9, bottom = p.y + 9
    if (left < 0 || top < 0 || right > world.width || bottom > world.height) return false
    return occupied.every(r => right + 3 < r.x || left > r.x + r.width + 3 || bottom + 3 < r.y || top > r.y + r.height + 3)
  }
  let badge = points.find(fits)
  let badgeAnchor: MapPoint | undefined
  if (!badge) {
    // If the path is crowded, keep the label connected by a short leader.
    for (const offset of [18, -18, 35, -35]) {
      const anchor = points.find(p => fits({ x: p.x, y: p.y + offset }))
      if (anchor) { badgeAnchor = anchor; badge = { x: anchor.x, y: anchor.y + offset }; break }
    }
  }
  badge ??= points[0]
  occupied.push({ x: badge.x - width / 2, y: badge.y - 8.5, width, height: 17 })
  return { badge, badgeAnchor }
}

function placeEdge(plan: Plan, top: number, bottom: number, occupied: Rect[], world: Rect): PlacedEdge {
  const { from, to, choices } = plan
  const endpoint = (p: Port) => ({ x: p.slot.x + (p.side === 'right' ? W + 4 : -4), y: p.y + top })
  const a = endpoint(from), b = endpoint(to)
  const { label, labelWidth } = edgeLabel(choices)
  const standOff = plan.route === 'side' ? Math.max(17, labelWidth / 2 + 5) : 17
  const lane = (p: Port, x: number) => x + (p.side === 'right' ? 1 : -1) * (standOff + p.lane * laneWidth)
  let path: string, position: (t: number) => MapPoint
  if (plan.route === 'across') {
    const mid = (a.x + b.x) / 2
    path = `M ${a.x} ${a.y} C ${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`
    position = t => ({
      x: (1 - t) ** 3 * a.x + 3 * (1 - t) * t * mid + t ** 3 * b.x,
      y: a.y + (b.y - a.y) * (3 * t ** 2 - 2 * t ** 3),
    })
  } else {
    const x1 = lane(from, a.x), x2 = lane(to, b.x)
    if (plan.route === 'side') {
      path = roundedPath([a, { x: x1, y: a.y }, { x: x1, y: b.y }, b])
      position = t => ({ x: x1, y: a.y + (b.y - a.y) * t })
    } else {
      const outsideY = plan.top ? top - 22 - plan.band * laneWidth : bottom + 22 + plan.band * laneWidth
      path = roundedPath([a, { x: x1, y: a.y }, { x: x1, y: outsideY }, { x: x2, y: outsideY }, { x: x2, y: b.y }, b])
      position = t => ({ x: x1 + (x2 - x1) * t, y: outsideY })
    }
  }
  const placements = reserveBadge([.5, .3, .7, .4, .6, .2, .8, .1, .9].map(position), labelWidth, occupied, world)
  return { id: choices[0].id, from: from.slot.node.id, to: to.slot.node.id, choices, path, label, labelWidth, ...placements }
}

export function layoutStoryMap(graph: StoryMapData): StoryLayout {
  if (!graph.nodes.length) return { width: 1, height: 1, nodes: [], edges: [] }
  const levels = new Map<number, StoryMapNode[]>()
  const detached: StoryMapNode[] = []
  for (const node of graph.nodes) {
    if (node.depth === null) { detached.push(node); continue }
    const group = levels.get(node.depth) ?? []
    group.push(node)
    levels.set(node.depth, group)
  }
  const stageRows = Math.max(1, ...[...levels.values()].map(nodes => nodes.length))
  const stageHeight = stageRows * (H + rowGap) - rowGap
  const slots: PlacedScene[] = []
  for (const [rank, nodes] of levels) {
    const offset = (stageRows - nodes.length) * (H + rowGap) / 2
    nodes.forEach((node, i) => slots.push({ node, rank, x: 0, y: offset + i * (H + rowGap) }))
  }
  const detachedTop = stageHeight + 75
  const detachedCols = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(detached.length))))
  detached.forEach((node, i) => slots.push({ node, rank: i % detachedCols, x: 0, y: detachedTop + Math.floor(i / detachedCols) * (H + rowGap) }))

  const byId = new Map(slots.map(slot => [slot.node.id, slot]))
  const bottom = Math.max(...slots.map(slot => slot.y + H))
  const rankCount = Math.max(...slots.map(slot => slot.rank)) + 1
  const gutters = Array.from({ length: rankCount }, () => ({ left: [] as Track[], right: [] as Track[] }))
  const bands = { top: [] as Track[], bottom: [] as Track[] }
  const ports = new Map<PlacedScene, { left: Port[]; right: Port[] }>()
  function port(slot: PlacedScene, side: Side, otherY: number): Port {
    const p = { slot, side, otherY, y: slot.y + H / 2, lane: 0 }
    const sides = ports.get(slot) ?? { left: [], right: [] }
    sides[side].push(p)
    ports.set(slot, sides)
    return p
  }
  const plans: Plan[] = []
  for (const choices of groupsOfEdges(graph)) {
    const edge = choices[0]
    const source = byId.get(edge.sourceId)!, target = byId.get(edge.targetId!)!
    const sameRank = source.rank === target.rank
    const sourceSide = (sameRank ? target.y >= source.y : target.rank > source.rank) ? 'right' : 'left'
    const targetSide = sameRank ? sourceSide : sourceSide === 'left' ? 'right' : 'left'
    const from = port(source, sourceSide, target.y), to = port(target, targetSide, source.y)
    const route = sameRank ? 'side' : target.rank === source.rank + 1 ? 'across' : 'outside'
    const top = from.y + to.y <= bottom
    let band = 0
    if (route === 'side') {
      from.lane = claim(gutters[source.rank][sourceSide], Math.min(source.y, target.y), Math.max(source.y, target.y) + H, 9)
      to.lane = from.lane
    } else if (route === 'outside') {
      const limit = top ? -H : bottom + H
      from.lane = claim(gutters[source.rank][sourceSide], from.y, limit, H / 2)
      to.lane = claim(gutters[target.rank][targetSide], to.y, limit, H / 2)
      band = claim(top ? bands.top : bands.bottom, source.rank, target.rank, 0)
    }
    plans.push({ choices, from, to, route, top, band })
  }
  for (const [slot, sides] of ports) {
    for (const group of [sides.left, sides.right]) {
      group.sort((a, b) => a.otherY - b.otherY)
      group.forEach((p, i) => { p.y = slot.y + 7 + (H - 14) * (i + 1) / (group.length + 1) })
    }
  }
  const widestGroup = plans.reduce((width, plan) => Math.max(width, edgeLabel(plan.choices).labelWidth), 0)
  const outerMargin = 30 + Math.max(0, widestGroup - 32)
  const rankX: number[] = [outerMargin + gutters[0].left.length * laneWidth]
  for (let r = 1; r < rankCount; r++) {
    rankX.push(rankX[r - 1] + W + 76 + (gutters[r - 1].right.length + gutters[r].left.length) * laneWidth)
  }
  const top = 28 + bands.top.length * laneWidth
  const width = rankX[rankCount - 1] + W + outerMargin + gutters[rankCount - 1].right.length * laneWidth
  const height = top + bottom + 28 + bands.bottom.length * laneWidth
  for (const slot of slots) { slot.x = rankX[slot.rank]; slot.y += top }
  const occupied = slots.map(slot => ({ x: slot.x, y: slot.y, width: W, height: H }))
  return {
    nodes: slots, edges: plans.map(plan => placeEdge(plan, top, top + bottom, occupied, { x: 0, y: 0, width, height })),
    width, height,
    unreachableTop: detached.length ? detachedTop + top - 42 : undefined,
  }
}
