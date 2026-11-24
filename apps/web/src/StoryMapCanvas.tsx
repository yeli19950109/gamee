import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { Clapperboard, Flag, GitBranch, Maximize, Minus, Play, Plus, Sparkles, Unlink } from 'lucide-react'
import type { StoryMapData } from './story-map-data'
import { choiceKey, layoutStoryMap, MAP_NODE_HEIGHT as H, MAP_NODE_WIDTH as W, type MapPoint, type PlacedScene, type StoryLayout } from './story-map-layout'
import './story-map-canvas.css'

type Props = {
  graph: StoryMapData
  selectedId: string | null
  onSelect: (id: string, choiceIndices?: number[]) => void
  focusRequest?: { id: string; sequence: number }
}
type Camera = MapPoint & { zoom: number }
type ViewSize = { width: number; height: number }
const limit = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const colors = { other: '#757187', out: '#c09bf5', in: '#75c3ad' }

function fitCamera(layout: StoryLayout, size: ViewSize): Camera {
  const zoom = Math.max(.001, Math.min(1.12, (size.width - 18) / layout.width, (size.height - 26) / layout.height))
  return { zoom, x: (size.width - layout.width * zoom) / 2, y: (size.height - layout.height * zoom) / 2 }
}
function centerOn(scene: PlacedScene, zoom: number, size: ViewSize): Camera {
  return { zoom, x: size.width / 2 - (scene.x + W / 2) * zoom, y: size.height / 2 - (scene.y + H / 2) * zoom }
}
function inView(scene: PlacedScene, camera: Camera, size: ViewSize) {
  const left = scene.x * camera.zoom + camera.x, top = scene.y * camera.zoom + camera.y
  return left >= 0 && top >= 0 && left + W * camera.zoom <= size.width && top + H * camera.zoom <= size.height
}

function SceneCard({ slot, start, selected, onSelect }: { slot: PlacedScene; start: boolean; selected: boolean; onSelect: (id: string) => void }) {
  const { node } = slot
  const { scene } = node
  const cg = scene.visualMode === 'cg'
  const thumbnail = (cg ? scene.cgUrl : scene.backgroundUrl) || Object.values((cg ? scene.phaseCgs : scene.phaseBackgrounds) ?? {}).find(Boolean)
  const free = node.outgoing.filter(edge => edge.kind === 'free' && !edge.dormant).length
  const missing = node.outgoing.some(edge => edge.kind === 'missing' && !edge.dormant)
  const style: CSSProperties = { left: slot.x, top: slot.y, width: W, height: H }
  const status = [start && '起点', scene.ending && '结局', !node.reachable && '不可达'].filter(Boolean).join('、')
  return <button type="button" className="story-canvas-node" data-scene-id={node.id} data-reachable={node.reachable} style={style}
    aria-label={'场景「' + scene.title + '」' + (status ? '，' + status : '')} aria-pressed={selected} tabIndex={selected ? 0 : -1}
    title={[scene.title, scene.location].filter(Boolean).join(' · ')} onClick={() => onSelect(node.id)}>
    <span className="story-canvas-cover">
      {thumbnail ? <img src={thumbnail} alt="" loading="lazy" draggable={false} /> : <Clapperboard size={18} aria-hidden="true" />}
      <span className="story-canvas-tags">
        {start && <small className="is-start"><Play size={10} />起点</small>}
        {scene.ending && <small className="is-ending"><Flag size={10} />结局</small>}
        {!node.reachable && <small className="is-detached"><Unlink size={10} />不可达</small>}
      </span>
    </span>
    <span className="story-canvas-card-body">
      <strong>{scene.title}</strong>
      <span className="story-canvas-meta">
        {scene.ending ? <><Flag size={12} /><span>{scene.ending.title}</span></>
          : node.dynamicFallback ? <><Sparkles size={12} />动态选项</>
          : <><GitBranch size={12} /><span>{node.outgoing.length} 个选项{free > 0 && ' · ' + free + ' 项自由续写'}</span></>}
        {missing && <Unlink size={12} className="story-canvas-missing" aria-label="缺少目标" />}
      </span>
    </span>
  </button>
}

const MapContent = memo(function MapContent({ layout, startId, selectedId, onSelect }: {
  layout: StoryLayout; startId: string | null; selectedId: string | null; onSelect: (id: string, choiceIndices?: number[]) => void
}) {
  const uid = useId()
  const titles = useMemo(() => new Map(layout.nodes.map(slot => [slot.node.id, slot.node.scene.title])), [layout])
  const ordered = [...layout.edges].sort((a, b) =>
    Number(a.from === selectedId || a.to === selectedId) - Number(b.from === selectedId || b.to === selectedId))
  return <>
    <svg className="story-canvas-wires" width={layout.width} height={layout.height} aria-hidden="true">
      <defs>{Object.entries(colors).map(([key, color]) =>
        <marker id={uid + '-' + key} key={key} viewBox="0 0 9 8" refX="8" refY="4" markerWidth="9" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0 0 L9 4 L0 8 Z" fill={color} />
        </marker>
      )}</defs>
      {ordered.map(edge => {
        const relation = edge.from === selectedId ? 'out' : edge.to === selectedId ? 'in' : 'other'
        const dormant = edge.choices.every(choice => choice.dormant)
        const guarded = edge.choices.every(choice => !!choice.choice.conditions?.length)
        const badgeW = edge.labelWidth
        return <g key={edge.id} className="story-canvas-wire" data-relation={relation} data-dormant={dormant} data-guarded={guarded}
          data-source={edge.from} data-target={edge.to} style={{ '--wire-color': colors[relation] } as CSSProperties}
          onClick={() => onSelect(edge.from, edge.choices.map(item => item.choiceIndex))}>
          <title>{titles.get(edge.from)} → {titles.get(edge.to)}{'\n'}{edge.choices.map(item =>
            choiceKey(item.choiceIndex) + ' · ' + item.choice.text + (item.dormant ? '（结局中停用）' : item.choice.conditions?.length ? '（有条件）' : '')).join('\n')}</title>
          <path className="story-canvas-hit" d={edge.path} />
          <path className="story-canvas-line" d={edge.path} markerEnd={'url(#' + uid + '-' + relation + ')'} />
          {edge.badgeAnchor && <line x1={edge.badgeAnchor.x} y1={edge.badgeAnchor.y} x2={edge.badge.x} y2={edge.badge.y} stroke={colors[relation]} />}
          <g transform={`translate(${edge.badge.x} ${edge.badge.y})`} className="story-canvas-wire-label">
            <rect x={-badgeW / 2} y="-8.5" width={badgeW} height="17" rx="5" />
            <text textAnchor="middle" dominantBaseline="central">{edge.label}</text>
          </g>
        </g>
      })}
    </svg>
    {layout.unreachableTop !== undefined && <div className="story-canvas-divider" style={{ top: layout.unreachableTop }}>从当前起点不可达</div>}
    {layout.nodes.map(slot => <SceneCard key={slot.node.id} slot={slot} start={startId === slot.node.id} selected={selectedId === slot.node.id} onSelect={onSelect} />)}
  </>
})

type Contact = MapPoint & { start: MapPoint }
const mid = (a: MapPoint, b: MapPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y)

export default function StoryMapCanvas({ graph, selectedId, onSelect, focusRequest }: Props) {
  const view = useRef<HTMLDivElement>(null)
  const contacts = useRef(new Map<number, Contact>())
  const dragged = useRef(false)
  const focusSeen = useRef<number | undefined>(undefined)
  const selection = useRef(selectedId)
  const [size, setSize] = useState<ViewSize>({ width: 0, height: 0 })
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 })
  const [panning, setPanning] = useState(false)
  const layout = useMemo(() => layoutStoryMap(graph), [graph])
  const byId = useMemo(() => new Map(layout.nodes.map(slot => [slot.node.id, slot])), [layout])
  const fit = useMemo(() => fitCamera(layout, size), [layout, size])
  const minZoom = Math.min(.35, fit.zoom)

  useLayoutEffect(() => { selection.current = selectedId }, [selectedId])
  useLayoutEffect(() => {
    const element = view.current!
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element
      setSize(old => old.width === width && old.height === height ? old : { width, height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!size.width || !size.height) return
    const first = byId.get(selection.current ?? graph.startId ?? '') ?? layout.nodes[0]
    setCamera(fit.zoom < .65 && first ? centerOn(first, .9, size) : fit)
  }, [layout, fit, byId, size, graph.startId])
  useLayoutEffect(() => {
    if (!size.width || !focusRequest || focusSeen.current === focusRequest.sequence) return
    const node = byId.get(focusRequest.id)
    if (node) {
      focusSeen.current = focusRequest.sequence
      setCamera(old => old.zoom >= .85 && inView(node, old, size) ? old : centerOn(node, Math.max(.9, old.zoom), size))
    }
  }, [focusRequest, byId, size])

  const zoomBy = useCallback((factor: number, point: MapPoint) => {
    setCamera(old => {
      const zoom = limit(old.zoom * factor, minZoom, 2.5)
      return { zoom, x: point.x - (point.x - old.x) * zoom / old.zoom, y: point.y - (point.y - old.y) * zoom / old.zoom }
    })
  }, [minZoom])
  useEffect(() => {
    const element = view.current!
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const box = element.getBoundingClientRect()
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1)
      zoomBy(Math.exp(-limit(pixels, -240, 240) * .0025), { x: event.clientX - box.left, y: event.clientY - box.top })
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [zoomBy])

  function point(event: PointerEvent<HTMLDivElement>): MapPoint {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const at = point(event)
    if (!contacts.current.size) dragged.current = false
    contacts.current.set(event.pointerId, { ...at, start: at })
    if (!(event.target instanceof Element && event.target.closest('button, .story-canvas-wire'))) {
      event.currentTarget.focus({ preventScroll: true })
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    if (contacts.current.size > 1) dragged.current = true
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const points = contacts.current
    const previous = points.get(event.pointerId)
    if (!previous) return
    const at = point(event)
    const other = [...points].find(([id]) => id !== event.pointerId)?.[1]
    if (!dragged.current && !other && distance(previous.start, at) < 4) return
    dragged.current = true
    setPanning(true)
    event.currentTarget.setPointerCapture(event.pointerId)
    points.set(event.pointerId, { ...at, start: previous.start })
    if (other) {
      const before = mid(previous, other), after = mid(at, other)
      const factor = distance(at, other) / Math.max(1, distance(previous, other))
      setCamera(old => {
        const zoom = limit(old.zoom * factor, minZoom, 2.5)
        return { zoom, x: after.x - (before.x - old.x) * zoom / old.zoom, y: after.y - (before.y - old.y) * zoom / old.zoom }
      })
    } else {
      setCamera(old => ({ ...old, x: old.x + at.x - previous.x, y: old.y + at.y - previous.y }))
    }
  }
  function release(event: PointerEvent<HTMLDivElement>) {
    contacts.current.delete(event.pointerId)
    if (!contacts.current.size) setPanning(false)
  }
  const middle = { x: size.width / 2, y: size.height / 2 }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (['+', '=', '-', '0', 'Home'].includes(event.key)) {
      event.preventDefault()
      if (event.key === '0' || event.key === 'Home') setCamera(fit)
      else zoomBy(event.key === '-' ? .8 : 1.25, middle)
      return
    }
    const direction = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key]
    if (!direction) return
    event.preventDefault()
    const [dx, dy] = direction
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLButtonElement>('[data-scene-id]') : null
    const from = target && byId.get(target.dataset.sceneId!)
    if (!from) {
      const step = event.shiftKey ? 160 : 60
      setCamera(old => ({ ...old, x: old.x - dx * step, y: old.y - dy * step }))
      return
    }
    let nearest: PlacedScene | undefined, best = Infinity
    for (const slot of layout.nodes) {
      const x = slot.x - from.x, y = slot.y - from.y
      const forward = x * dx + y * dy
      const side = Math.abs(x * dy - y * dx)
      if (forward > 0 && forward + side * 2 < best) { nearest = slot; best = forward + side * 2 }
    }
    if (nearest) {
      onSelect(nearest.node.id)
      const nodeButton = view.current?.querySelector<HTMLButtonElement>('[data-scene-id="' + CSS.escape(nearest.node.id) + '"]')
      nodeButton?.focus({ preventScroll: true })
      if (!inView(nearest, camera, size)) setCamera(centerOn(nearest, camera.zoom, size))
      view.current?.scrollIntoView({ block: 'nearest' })
    }
  }

  return <section className="story-canvas" aria-label="场景连线图">
    <div className="story-canvas-tools" role="group" aria-label="缩放工具">
      <button type="button" aria-label="缩小" title="缩小（−）" disabled={camera.zoom <= minZoom + .0001} onClick={() => zoomBy(.8, middle)}><Minus size={15} /></button>
      <output aria-label="当前缩放">{Math.round(camera.zoom * 100)}%</output>
      <button type="button" aria-label="放大" title="放大（+）" disabled={camera.zoom >= 2.5} onClick={() => zoomBy(1.25, middle)}><Plus size={15} /></button>
      <button className="story-canvas-fit" type="button" aria-label="适应画布" title="适应画布（0）" onClick={() => setCamera(fit)}><Maximize size={14} /><span>适应画布</span></button>
    </div>
    <div className="story-canvas-view" ref={view} role="group" tabIndex={0} aria-label="剧情图画布"
      aria-description="拖动平移，双指或按住 Ctrl、Command 滚轮缩放。在画布上用方向键平移，在场景节点上用方向键选择相邻场景。加减键缩放，0 适应全图。"
      data-panning={panning} onPointerDown={down} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
      onPointerLeave={event => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) release(event) }}
      onClickCapture={event => { if (dragged.current && event.detail > 0) { event.preventDefault(); event.stopPropagation() } }}
      onKeyDown={key}>
      <div className="story-canvas-world" style={{
        width: layout.width, height: layout.height, visibility: size.width ? 'visible' : 'hidden',
        transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.zoom})`,
      }}>
        <MapContent layout={layout} startId={graph.startId} selectedId={selectedId ?? graph.startId} onSelect={onSelect} />
      </div>
    </div>
    <div className="story-canvas-legend" aria-label="连线图例"><span><i className="is-out" />出线</span><span><i className="is-in" />入线</span>
      <span><i className="is-guarded" />有条件</span><small>拖动平移 · 双指或 Ctrl/⌘ + 滚轮缩放</small></div>
  </section>
}
