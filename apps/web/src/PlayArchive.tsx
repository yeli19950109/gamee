import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Bookmark, CornerDownRight, Download, GitBranch, LoaderCircle, Plus, RotateCcw, Upload, X } from 'lucide-react'
import { getCurrentMinutes, getGameTime, type PlayArchive as ArchiveData, type PlayRestore, type PlaySave, type Project, type RouteNode } from '@galgame/shared'
import { api } from './api'
import { downloadPackage, uploadPackage } from './project-transfer'
import './play-archive.css'

type Tab = 'saves' | 'route'
const operations = { read: '正在读取存档与路线…', save: '正在保存…', restore: '正在恢复进度…', import: '正在导入存档文件…', export: '正在导出存档文件…' }
type Props = {
  project: Project
  lineIndex: number
  initialTab?: Tab
  onRestore: (project: Project, lineIndex: number, reopenChoices?: boolean) => void
  onClose: () => void
}
type DisplayNode = Omit<RouteNode, 'kind'> & { kind: RouteNode['kind'] | 'live' }
type RouteRow = { node: DisplayNode; parent?: DisplayNode; depth: number; branch: string; fork: boolean }

const liveId = '@live'
const dateFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
const kindNames = { decision: '选择前', manual: '手动存档', tip: '分支停留处', live: '当前进度' }

function positionLabel(node: Pick<RouteNode, 'timeMinutes' | 'turnNumber' | 'lineIndex'>) {
  const time = getGameTime(node.timeMinutes)
  return `第 ${time.day} 天 ${time.clock} · 第 ${node.turnNumber} 回合 · 第 ${node.lineIndex + 1} 句`
}

function actionLabel(node: Pick<RouteNode, 'input' | 'choiceIndex'>) {
  if (node.choiceIndex == null) return node.input
  const key = node.choiceIndex < 26 ? String.fromCharCode(65 + node.choiceIndex) : String(node.choiceIndex + 1)
  return '选项 ' + key + ' · ' + node.input
}

function makeTree(nodes: DisplayNode[]) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const children = new Map<string | null, DisplayNode[]>()
  for (const node of [...nodes].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const parent = node.parentId && byId.has(node.parentId) ? node.parentId : null
    const siblings = children.get(parent)
    if (siblings) siblings.push(node)
    else children.set(parent, [node])
  }
  const rows: RouteRow[] = []
  const pending: RouteRow[] = []
  function pushChildren(parent: DisplayNode | undefined, depth: number, branch: string) {
    const group = children.get(parent?.id ?? null) ?? []
    const fork = group.length > 1
    for (let i = group.length - 1; i >= 0; i--) {
      const path = fork ? (branch ? branch + '.' : '') + (i + 1) : branch
      pending.push({ node: group[i], parent, depth: depth + (fork && parent ? 1 : 0), branch: path, fork })
    }
  }
  pushChildren(undefined, 0, '')
  while (pending.length) {
    const row = pending.pop()!
    rows.push(row)
    pushChildren(row.node, row.depth, row.branch)
  }
  return { rows, children, byId }
}

function RouteView({ archive, live, disabled, restore }: {
  archive: ArchiveData
  live: DisplayNode | null
  disabled: boolean
  restore: (id: string, reopenChoices?: boolean) => void
}) {
  const anchor = archive.nodes.find(node => node.id === archive.anchorId)
  const liveEdge = live && (!anchor || live.turnNumber > anchor.turnNumber) ? live : null
  const nodes = liveEdge ? [...archive.nodes, liveEdge] : archive.nodes
  const { rows, children, byId } = makeTree(nodes)
  const current = liveEdge?.id ?? (live ? anchor?.id : undefined)
  const activePath = new Set<string>()
  let pathNode = current && byId.get(current)
  while (pathNode) {
    activePath.add(pathNode.id)
    pathNode = pathNode.parentId ? byId.get(pathNode.parentId) : undefined
  }
  const names = new Map<string, string[]>()
  for (const save of archive.saves) {
    const list = names.get(save.nodeId)
    if (list) list.push(save.name)
    else names.set(save.nodeId, [save.name])
  }
  if (!rows.length) return <p className="pa-empty">开始试玩并做出选择后，可在这里回到选择前或切换已走过的分支。</p>
  return <ol className="pa-tree" aria-label="已走过的剧情路线">
    {rows.map(({ node, parent, fork, branch, depth }) => {
      const outgoing = children.get(node.id) ?? []
      const decision = node.kind === 'decision' || outgoing.some(child => child.turnNumber > node.turnNumber)
      const newTurn = !parent || node.turnNumber > parent.turnNumber
      const action = newTurn && node.input
      const active = node.id === current
      return <li key={node.id} style={{ '--pa-level': Math.min(depth, 4) } as CSSProperties} data-active={active} data-path={activePath.has(node.id)}>
        {fork && <div className="pa-fork"><GitBranch size={13} />{parent ? '分支 ' + branch + ' · 来自「' + parent.title + '」' : '起点 ' + branch}</div>}
        <div className="pa-node" aria-current={active ? 'location' : undefined}>
          {action && <div className="pa-action"><CornerDownRight size={13} />
            <span>{actionLabel(node)}</span>
            {parent && node.turnNumber === parent.turnNumber + 1 && <button type="button" className="pa-reselect" disabled={disabled}
              aria-label={'重选「' + action + '」'} onClick={() => restore(parent.id, true)}>重选</button>}
          </div>}
          <div className="pa-node-heading"><h3>{node.title}</h3>
            {active && <span className="pa-current">{node.kind === 'live' ? '正在游玩' : '当前路线'}</span>}
          </div>
          <p className="pa-meta">{positionLabel(node)}</p>
          {node.location && <p className="pa-location">{node.location}</p>}
          {active && live && node.kind !== 'live' && (live.lineIndex !== node.lineIndex || live.timeMinutes !== node.timeMinutes) &&
            <p className="pa-location">正在阅读 · {positionLabel(live)}</p>}
          {!!names.get(node.id)?.length && <div className="pa-names"><Bookmark size={12} />{names.get(node.id)!.join('、')}</div>}
          {node.kind !== 'live' && <div className="pa-node-foot"><small>{kindNames[node.kind]}</small>
            <button type="button" className="pa-link" disabled={disabled} aria-label={`${decision ? '回溯' : '切换'}至${node.title}第 ${node.lineIndex + 1} 句`}
              onClick={() => restore(node.id, decision)}><RotateCcw size={13} />{decision ? '回到选择前' : '切换至此'}</button>
          </div>}
        </div>
      </li>
    })}
  </ol>
}

export default function PlayArchive({ project, lineIndex, initialTab = 'saves', onRestore, onClose }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const [archive, setArchive] = useState<ArchiveData | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<keyof typeof operations | null>('read')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const saveFile = useRef<HTMLInputElement>(null)
  const mutation = useRef<AbortController | null>(null)
  const base = '/projects/' + encodeURIComponent(project.id) + '/play'
  const play = project.play
  const turn = play?.history.at(-1)
  const live: DisplayNode | null = turn && play ? {
    id: liveId, parentId: archive?.anchorId ?? null, kind: 'live', sceneId: turn.sceneId, title: turn.title,
    location: turn.location, input: turn.input, choiceIndex: turn.choiceIndex, turnNumber: play.history.length, lineIndex,
    timeMinutes: getCurrentMinutes(project), createdAt: project.updatedAt,
  } : null

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => {
      const request = mutation.current
      mutation.current = null
      request?.abort()
      node.close()
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    setBusy('read')
    setError('')
    api<ArchiveData>(base + '/archive', 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setArchive(result) })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)) })
      .finally(() => { if (!controller.signal.aborted) setBusy(null) })
    return () => controller.abort()
  }, [base, reload])

  function close() { if (!mutation.current) onClose() }

  async function run(kind: Exclude<keyof typeof operations, 'read'>, operation: (signal: AbortSignal) => Promise<void>) {
    if (mutation.current || busy) return
    const controller = new AbortController()
    mutation.current = controller
    setBusy(kind)
    setError('')
    setNotice('')
    try {
      await operation(controller.signal)
    } catch (cause) {
      if (mutation.current === controller) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (mutation.current === controller) { mutation.current = null; setBusy(null) }
    }
  }
  const cursor = { lineIndex, sessionId: play ? play.sessionId ?? '' : undefined }
  function createSave(event: FormEvent) {
    event.preventDefault()
    const label = name.trim()
    if (!label || !live) return
    void run('save', async signal => {
      const next = await api<ArchiveData>(base + '/saves', 'POST', { ...cursor, name: label }, signal)
      signal.throwIfAborted()
      setArchive(next)
      setName('')
      setNotice('已创建存档「' + label + '」')
    })
  }
  function restore(path: string, reopenChoices = false) {
    void run('restore', async signal => {
      const result = await api<PlayRestore>(base + path, 'POST', cursor, signal)
      signal.throwIfAborted()
      onRestore(result.project, result.lineIndex, reopenChoices)
    })
  }
  function exportSave(save: PlaySave) {
    void run('export', async signal => {
      const url = '/api' + base + '/saves/' + encodeURIComponent(save.id) + '/export'
      const filename = await downloadPackage(url, save.name + '.luma-save.json', { signal })
      setNotice('已开始下载「' + filename + '」')
    })
  }
  function importSave(file: File) {
    void run('import', async signal => {
      const next = await uploadPackage<ArchiveData>('/api' + base + '/saves/import', file, { signal })
      setArchive(next)
      setNotice('存档已加入列表，点击「读取」可从存档处继续。')
    })
  }
  const saves = [...(archive?.saves ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const nodes = new Map(archive?.nodes.map(node => [node.id, node]))
  const mutating = busy !== null && busy !== 'read'
  return <dialog ref={dialog} className="play-archive" aria-labelledby="pa-title"
    onCancel={event => { event.preventDefault(); close() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const box = event.currentTarget.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close()
    }}>
    <header className="pa-header"><h2 id="pa-title">存档与分支</h2><button type="button" className="pa-close" disabled={mutating} aria-label="关闭存档与分支" onClick={close}><X size={17} /></button></header>
    <nav className="pa-tabs" aria-label="存档与分支视图">
      {([{ id: 'saves', label: '我的存档', Icon: Bookmark }, { id: 'route', label: '分支路线', Icon: GitBranch }] as const).map(({ id, label, Icon }) =>
        <button type="button" key={id} disabled={mutating} aria-pressed={tab === id} onClick={() => { setTab(id); setNotice('') }}><Icon size={15} />{label}</button>
      )}
    </nav>
    {(busy || notice) && <p role="status" className="pa-status">{busy && <LoaderCircle className="spin" size={14} />}
      {busy ? operations[busy] : notice}
    </p>}
    {error && <div className="pa-error" role="alert"><span>{error}</span>{!archive && <button type="button" onClick={() => setReload(n => n + 1)}>重新读取</button>}</div>}
    <div className="pa-content">
      {tab === 'saves' ? <>
        {live && <form className="pa-create" onSubmit={createSave}>
          <div><h3>保存当前位置</h3><p className="pa-meta">{live.title} · {positionLabel(live)}</p></div>
          <label htmlFor="pa-save-name">存档名称</label>
          <div className="pa-create-row"><input id="pa-save-name" value={name} autoComplete="off" disabled={!!busy} placeholder="输入存档名称" onChange={event => setName(event.target.value)} />
            <button className="pa-primary" type="submit" disabled={!name.trim() || !!busy}><Plus size={15} />创建存档</button>
          </div>
        </form>}
        <div className="pa-files">
          <h3>命名存档</h3>
          <input ref={saveFile} hidden type="file" accept=".luma-save.json,.json,application/json" aria-label="选择存档文件"
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) importSave(file)
            }}/>
          <button type="button" className="pa-outline" disabled={!!busy} onClick={() => saveFile.current?.click()}><Upload size={14}/>导入存档</button>
        </div>
        {archive && (saves.length ? <ul className="pa-saves" aria-label="已命名存档">{saves.map(save => {
          const node = nodes.get(save.nodeId)
          return <li key={save.id}>
            <div><h3>{save.name}</h3>{node && <>
              <p className="pa-save-scene">{node.title}{node.location && ' · ' + node.location}</p>
              <p className="pa-meta">{positionLabel(node)}</p>
              {node.input && <p className="pa-save-choice"><CornerDownRight size={12} />{actionLabel(node)}</p>}
            </>}
            <time dateTime={save.createdAt}>保存于 {dateFormat.format(new Date(save.createdAt))}</time></div>
            <div className="pa-save-actions">
              <button type="button" className="pa-link" disabled={!!busy} aria-label={'导出存档「' + save.name + '」'} onClick={() => exportSave(save)}><Download size={14}/>导出</button>
              <button type="button" className="pa-outline" disabled={!!busy} aria-label={'读取存档「' + save.name + '」'} onClick={() => restore('/saves/' + encodeURIComponent(save.id) + '/load')}>读取</button>
            </div>
          </li>
        })}</ul> : <p className="pa-empty">{live ? '还没有命名存档。' : '暂无存档。开始试玩后可以保存进度。'}</p>)}
      </> : archive && <RouteView archive={archive} live={live} disabled={!!busy}
        restore={(id, reopenChoices) => restore('/route/' + encodeURIComponent(id) + '/restore', reopenChoices)} />}
    </div>
  </dialog>
}
