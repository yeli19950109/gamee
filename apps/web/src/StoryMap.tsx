import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowDownLeft, ArrowRight, CheckCircle2, CircleAlert, Flag, GitBranch, GitFork, LocateFixed, MapPin, Pencil, Search, X } from 'lucide-react'
import type { Project, Scene, StoryCondition, StoryValue } from '@galgame/shared'
import StoryMapCanvas from './StoryMapCanvas'
import { buildStoryMap, type StoryMapEdge, type StoryMapNode } from './story-map-data'
import { choiceKey } from './story-map-layout'
import './story-map.css'

type EditScene = (id?: string, choiceIndex?: number) => void
type Props = {
  project: Project
  startId?: string
  onStart: (id: string) => void
  selectedId: string | null
  onSelect: (id: string) => void
  onEdit: EditScene
  editDisabled: boolean
}

const comparisons: Record<StoryCondition['operator'], string> = { eq: '等于', ne: '不等于', gt: '>', gte: '≥', lt: '<', lte: '≤' }
const valueText = (value: StoryValue) => typeof value === 'boolean' ? (value ? '开启' : '关闭') : String(value)

function SceneSearch({ scenes, locate }: { scenes: readonly Scene[]; locate: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const term = query.trim().toLocaleLowerCase()
  const matches = term ? scenes.filter(scene => [scene.title, scene.location, scene.ending?.title, scene.id]
    .some(field => field?.toLocaleLowerCase().includes(term))) : []
  function pick(id: string) { locate(id); setQuery(''); setOpen(false) }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (matches.length) pick(matches[0]!.id)
  }
  return <form className="sm-search" role="search" onSubmit={submit}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
    onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}>
    <Search size={16} aria-hidden="true"/>
    <input aria-label="查找场景" placeholder="查找场景、地点或结局" value={query}
      onFocus={() => setOpen(true)} onChange={e => { setQuery(e.target.value); setOpen(true) }}/>
    {query && <button type="button" aria-label="清除搜索" onClick={() => setQuery('')}><X size={14}/></button>}
    {open && term && <div className="sm-results" aria-label="场景搜索结果">
      {matches.length ? matches.map(scene => <button type="button" key={scene.id} onClick={() => pick(scene.id)}>
        <strong>{scene.title}</strong><small>{scene.location || scene.id}</small>
      </button>) : <p role="status">没有匹配的场景</p>}
    </div>}
  </form>
}

function EdgeDetails({ edge, titles, variables, locate, edit, disabled, highlighted }: {
  edge: StoryMapEdge; titles: Map<string, string>; variables: Map<string, string>
  locate: (id: string) => void; edit: EditScene; disabled: boolean; highlighted: boolean
}) {
  const choice = edge.choice
  const variable = (id: string) => variables.get(id) ?? id
  return <li className="sm-branch" data-choice-index={edge.choiceIndex} data-highlighted={highlighted}>
    <div className="sm-branch-title"><span className="sm-letter">{choiceKey(edge.choiceIndex)}</span><strong>{choice.text}</strong>
      <button type="button" className="sm-edit-icon" disabled={disabled} title="编辑此选项" aria-label={'编辑选项「' + choice.text + '」'} onClick={() => edit(edge.sourceId, edge.choiceIndex)}><Pencil size={13}/></button>
    </div>
    {edge.dormant && <p className="sm-subtle">结局中停用</p>}
    <div className="sm-dest"><ArrowRight size={14}/>
      {edge.kind === 'fixed' && edge.targetId ? <button type="button" onClick={() => locate(edge.targetId!)}>{titles.get(edge.targetId)}{edge.selfLoop && '（本场景）'}</button>
        : edge.kind === 'free' ? <span>自由续写</span> : <span className="sm-warning">缺少目标 · {edge.targetId}</span>}
    </div>
    {!!choice.conditions?.length && <div className="sm-rules"><span>全部满足</span><ul>{choice.conditions.map((rule, i) =>
      <li key={i}>{variable(rule.variableId)} {comparisons[rule.operator]} {valueText(rule.value)}</li>)}</ul>
      {choice.hideWhenLocked && <small>未满足时隐藏选项</small>}</div>}
    {!!choice.effects?.length && <div className="sm-rules"><span>选择后</span><ol>{choice.effects.map((rule, i) =>
      <li key={i}>{variable(rule.variableId)} {rule.operation === 'set' ? '设为' : '加上'} {valueText(rule.value)}</li>)}</ol></div>}
  </li>
}

export default function StoryMap({ project, startId, onStart, selectedId, onSelect, onEdit, editDisabled }: Props) {
  const graph = useMemo(() => buildStoryMap(project.scenes, startId), [project.scenes, startId])
  const titles = useMemo(() => new Map(project.scenes.map(scene => [scene.id, scene.title])), [project.scenes])
  const variables = useMemo(() => new Map(project.variables?.map(item => [item.id, item.name])), [project.variables])
  const selected = graph.nodes.find(node => node.id === selectedId) ?? graph.nodes.find(node => node.id === graph.startId)
  const [tab, setTab] = useState<'details' | 'checks'>('details')
  const [focus, setFocus] = useState<{ id: string; sequence: number }>()
  const [linkedChoices, setLinkedChoices] = useState<number[]>()
  const panel = useRef<HTMLElement>(null)
  const diagram = useRef<HTMLDivElement>(null)
  const missing = graph.edges.filter(edge => edge.kind === 'missing' && !edge.dormant)
  const detached = graph.nodes.filter(node => !node.reachable)
  const issueCount = missing.length + detached.length
  const startTitle = titles.get(graph.startId ?? '')

  useLayoutEffect(() => {
    if (tab === 'details' && linkedChoices?.length) {
      panel.current?.querySelector(`[data-choice-index="${linkedChoices[0]}"]`)?.scrollIntoView({ block: 'nearest' })
    }
  }, [linkedChoices, tab])

  function locate(id: string) {
    onSelect(id)
    setTab('details')
    setLinkedChoices(undefined)
    setFocus(previous => ({ id, sequence: (previous?.sequence ?? 0) + 1 }))
    diagram.current?.scrollIntoView({ block: 'nearest' })
  }
  function selectFromCanvas(id: string, indices?: number[]) {
    onSelect(id)
    setTab('details')
    setLinkedChoices(indices)
    if (!indices?.length && window.matchMedia('(max-width: 1100px)').matches) panel.current?.scrollIntoView({ block: 'start' })
  }
  function reachLabel(node: StoryMapNode) {
    if (!node.reachable) return '起点未连通'
    if (node.depth === 0) return '分析起点'
    return node.reachableWithoutConditions ? '有无条件路径' : '仅有条件路径'
  }
  return <section className="studio story-map">
    <header className="studio-heading"><div><h1>剧情路线图</h1>
      <p className="sm-summary">{graph.nodes.length} 个场景 · {graph.edges.filter(edge => !edge.dormant).length} 个选项 · {project.scenes.filter(scene => scene.ending).length} 个结局</p>
    </div></header>
    {!selected ? <div className="sm-empty"><GitFork size={28}/><h2>作品中还没有场景</h2>
      <button className="edit-btn primary" type="button" disabled={editDisabled} onClick={() => onEdit()}>去场景库创建</button></div> : <>
      <div className="sm-toolbar">
        <label className="sm-start"><Flag size={15}/>分析起点
          <select aria-label="分析起点" value={graph.startId ?? ''} onChange={event => { const id = event.target.value; onStart(id); locate(id) }}>
            {project.scenes.map(scene => <option key={scene.id} value={scene.id}>{scene.title}{scene.id === graph.defaultStartId ? '（默认）' : ''}</option>)}
          </select>
        </label>
        <SceneSearch scenes={project.scenes} locate={locate}/>
      </div>
      <div className="sm-workspace">
        <div className="sm-diagram" ref={diagram}>
          <StoryMapCanvas graph={graph} selectedId={selected.id} onSelect={selectFromCanvas} focusRequest={focus}/>
        </div>
        <aside className="sm-inspector" ref={panel} aria-label="路线分析">
          <nav aria-label="路线分析视图" className="sm-tabs">
            <button type="button" aria-pressed={tab === 'details'} onClick={() => setTab('details')}><GitBranch size={15}/>场景详情</button>
            <button type="button" aria-pressed={tab === 'checks'} onClick={() => setTab('checks')}><CircleAlert size={15}/>路线检查{issueCount > 0 && <span>{issueCount}</span>}</button>
          </nav>
          {tab === 'details' ? <div className="sm-panel-body" key={selected.id}>
            <div className="sm-heading"><h2>{selected.scene.title}</h2>
              <button type="button" className="sm-edit-icon" aria-label="在图中定位" title="在图中定位" onClick={() => locate(selected.id)}><LocateFixed size={17}/></button></div>
            {selected.scene.location && <p className="sm-location"><MapPin size={13}/>{selected.scene.location}</p>}
            <p className={'sm-reach' + (selected.reachable ? '' : ' sm-warning')}>{reachLabel(selected)}{selected.depth !== null && selected.depth > 0 && ' · 最短 ' + selected.depth + ' 次跳转'}</p>
            {selected.scene.ending && <p className="sm-end"><Flag size={14}/>结局 · {selected.scene.ending.title}</p>}
            <button className="edit-btn sm-edit" type="button" disabled={editDisabled} onClick={() => onEdit(selected.id)}><Pencil size={13}/>编辑场景</button>
            <h3 className="sm-subhead">分支选项 <small>{selected.outgoing.length}</small></h3>
            {selected.outgoing.length ? <ol className="sm-branches">{selected.outgoing.map(edge => <EdgeDetails key={edge.id} edge={edge}
              titles={titles} variables={variables} locate={locate} edit={onEdit} disabled={editDisabled}
              highlighted={linkedChoices?.includes(edge.choiceIndex) ?? false}/>)}</ol>
              : <p className="sm-subtle">{selected.dynamicFallback ? '未预写选项，游玩时会生成后续行动。' : '最后一句对白后结束这条路线。'}</p>}
            <details className="sm-incoming"><summary>来源选项（{selected.incoming.length}）</summary>
              {selected.incoming.length ? <ul>{selected.incoming.map(edge => <li key={edge.id}>
                <button type="button" onClick={() => locate(edge.sourceId)}><ArrowDownLeft size={13}/>{titles.get(edge.sourceId)}</button>
                <small>{choiceKey(edge.choiceIndex)} · {edge.choice.text}{edge.dormant && '（停用）'}</small>
              </li>)}</ul> : <p className="sm-subtle">没有场景通过固定选项指向这里。</p>}
            </details>
          </div> : <div className="sm-panel-body">
            <p className="sm-check-note">从「{startTitle}」沿已编写的固定跳转检查。带条件的连接按可能通行计算，自由续写没有固定目标。</p>
            {!issueCount && <p className="sm-ok"><CheckCircle2 size={16}/>固定路线均已连通，未发现缺失目标。</p>}
            {!!missing.length && <section className="sm-check-group"><h3>目标缺失 <small>{missing.length}</small></h3>
              {missing.map(edge => <div key={edge.id}><strong>{titles.get(edge.sourceId)} · {choiceKey(edge.choiceIndex)}</strong>
                <p>{edge.choice.text} → {edge.targetId}</p><button className="sm-link" type="button" disabled={editDisabled} onClick={() => onEdit(edge.sourceId, edge.choiceIndex)}>修复选项</button>
              </div>)}</section>}
            {!!detached.length && <section className="sm-check-group"><h3>从起点未连通 <small>{detached.length}</small></h3>
              {detached.map(node => <div key={node.id}><strong>{node.scene.title}</strong>
                <button type="button" className="sm-link" onClick={() => locate(node.id)}>定位场景</button>
              </div>)}</section>}
          </div>}
        </aside>
      </div>
    </>}
  </section>
}
