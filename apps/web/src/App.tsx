import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, BookOpenText, Check, ChevronDown, ChevronRight, ChevronsUpDown, CircleAlert, Clapperboard, FolderOpen, GitFork, Images, LoaderCircle, Menu, MonitorPlay, PanelLeftClose, Plus, Settings2, Sparkles, UsersRound, Workflow, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Project, ProjectSummary, Settings as ModelSettings } from '@galgame/shared'
import Studio from './Studio'
import StoryMap from './StoryMap'
import AgentStudio from './AgentStudio'
import Settings from './Settings'
import Dialog from './Dialog'
import ProjectTransfer from './ProjectTransfer'
import { api } from './api'

type View = 'project' | 'agent' | 'map' | 'characters' | 'lore' | 'scenes'
const links: { id: View; title: string; icon: LucideIcon }[] = [
  { id: 'project', title: '剧本工坊', icon: Clapperboard },
  { id: 'agent', title: 'AI 多步创作', icon: Sparkles },
  { id: 'map', title: '剧情路线图', icon: GitFork },
  { id: 'characters', title: '角色卡', icon: UsersRound },
  { id: 'lore', title: '世界书', icon: BookOpenText },
  { id: 'scenes', title: '场景库', icon: Images },
]

export default function App({ projectId }: { projectId?: string }) {
  const [project, setProject] = useState<Project | null>(null)
  const activeId = useRef('')
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [view, setView] = useState<View>('project')
  const [mapStart, setMapStart] = useState<string>()
  const [mapScene, setMapScene] = useState<string | null>(null)
  const [choiceToEdit, setChoiceToEdit] = useState<number>()
  const [settings, setSettings] = useState<ModelSettings | null>(null)
  const [modal, setModal] = useState<'projects' | 'settings' | null>(null)
  const [title, setTitle] = useState('')
  const [menu, setMenu] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [transferBusy, setTransferBusy] = useState(false)
  const [studioBusy, setStudioBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [agentRunning, setAgentRunning] = useState(false)
  const [agentRevision, setAgentRevision] = useState(0)
  const modelConnected = !!settings && settings.provider !== 'demo'
  const projectLocked = agentRunning || studioBusy
  const dialogBusy = busy || transferBusy
  const applyProject = useCallback((next: Project) => {
    if (activeId.current && next.id !== activeId.current) return
    setProject(next)
    setProjects(list => [{ id: next.id, title: next.title, updatedAt: next.updatedAt }, ...list.filter(item => item.id !== next.id)])
  }, [])
  const load = async () => {
    setError('')
    try {
      const [list, config] = await Promise.all([api<ProjectSummary[]>('/projects'), api<ModelSettings>('/settings')])
      const preferred = projectId || localStorage.getItem('luma-project')
      const selected = list.find(item => item.id === preferred) || list[0]
      setProjects(list)
      setSettings(config)
      if (selected) {
        const doc = await api<Project>('/projects/' + selected.id)
        activeId.current = doc.id
        localStorage.setItem('luma-project', doc.id)
        window.history.replaceState(null, '', '/studio/' + encodeURIComponent(doc.id))
        applyProject(doc)
      }
    } catch (err) { setError((err as Error).message) }
  }
  useEffect(() => { void load() }, [])
  function showView(next: View) {
    setView(next)
    setMenu(false)
    window.scrollTo(0, 0)
  }
  function canLeave() {
    return !dirty || window.confirm('离开后会丢弃尚未保存的编辑，继续吗？')
  }
  function navigate(next: View) {
    if (view !== next && (studioBusy || !canLeave())) return
    if (view !== next) setChoiceToEdit(undefined)
    showView(next)
  }
  function openScene(id?: string, choiceIndex?: number) {
    if (projectLocked || !canLeave()) return
    setMapScene(id ?? null)
    setChoiceToEdit(choiceIndex)
    showView('scenes')
  }
  function openMap(id?: string) {
    if (studioBusy || !canLeave()) return
    setMapScene(id ?? null)
    setChoiceToEdit(undefined)
    showView('map')
  }
  function openProjects() {
    if (projectLocked) return
    setError('')
    setModal('projects')
    setMenu(false)
  }
  function activate(next: Project, imported = false) {
    activeId.current = next.id
    applyProject(next)
    localStorage.setItem('luma-project', next.id)
    window.history.replaceState(null, '', '/studio/' + encodeURIComponent(next.id))
    setTitle('')
    setMapScene(null)
    setMapStart(undefined)
    setChoiceToEdit(undefined)
    setModal(null)
    setError('')
    setNotice(imported ? '已导入并打开新作品「' + next.title + '」。' : '')
    showView('project')
  }
  async function switchProject(id?: string) {
    if (dialogBusy || projectLocked) return
    if (id === project?.id && id !== undefined) { setModal(null); return }
    if (!canLeave()) return
    setBusy(true)
    setError('')
    try {
      const next = id ? await api<Project>('/projects/' + id) : await api<Project>('/projects', 'POST', { title: title.trim() })
      activate(next)
    } catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }
  const coverScene = project?.scenes[0]
  const cover = coverScene?.visualMode === 'cg' ? coverScene.cgUrl : coverScene?.backgroundUrl
  const titleCounts = new Map<string, number>()
  for (const item of projects) titleCounts.set(item.title, (titleCounts.get(item.title) ?? 0) + 1)
  const renderLink = (link: typeof links[number]) => <button key={link.id} onClick={() => navigate(link.id)} disabled={studioBusy && view !== link.id}
    className={'nav-link ' + (view === link.id ? 'selected' : '')} aria-current={view === link.id ? 'page' : undefined}>
    <link.icon size={18} strokeWidth={1.75}/><span>{link.title}</span>
    {link.id === 'agent' && agentRunning && <LoaderCircle size={14} className="nav-tail spin" aria-label="正在创作"/>}
  </button>

  return <div className="app-shell">
    {menu && <button className="mobile-scrim" aria-label="关闭导航" onClick={() => setMenu(false)}/>}
    <aside className={'rail' + (menu ? ' open' : '')}>
      <div className="brand"><img src="/luma.svg" alt=""/><div><strong>星幕</strong><span>LUMA ENGINE</span></div>
        <button className="mobile-close icon-control" aria-label="收起导航" onClick={() => setMenu(false)}><PanelLeftClose size={18}/></button>
      </div>
      <button className="project-switch" disabled={projectLocked} onClick={openProjects} aria-haspopup="dialog" title="我的作品 · 切换、导入与导出">
        <span className="switch-thumb">{cover ? <img src={cover} alt=""/> : <BookOpen size={19}/>}</span>
        <span><small>我的作品</small><b>{project?.title || '选择作品'}</b></span><ChevronsUpDown className="switch-caret" size={15}/>
      </button>
      <nav aria-label="主导航">
        <div className="nav-label">工作空间</div>
        {links.slice(0, 3).map(renderLink)}
        <div className="nav-label assets-label">素材管理</div>
        {links.slice(3).map(renderLink)}
      </nav>
      <div className="rail-bottom">
        <button className="nav-link settings-link" onClick={() => { setModal('settings'); setMenu(false) }}><Settings2 size={18}/>模型设置</button>
        <div className="engine-status"><span className="status-led"/><span>本地工作空间</span><span className="engine-version">v0.1</span></div>
      </div>
    </aside>
    <div className="work-area">
      <header className="topbar">
        <button className="mobile-open icon-control" onClick={() => setMenu(true)} aria-label="展开导航"><Menu size={20}/></button>
        <span className="crumb-workspace"><Workflow size={15}/>创作工作台</span><ChevronRight size={12}/>
        <button className="crumb-project" disabled={projectLocked} aria-haspopup="dialog" title="打开我的作品" onClick={openProjects}>{project?.title || '作品'}<ChevronDown size={12}/></button>
        {agentRunning ? <button className="top-status agent-status" onClick={() => navigate('agent')}><LoaderCircle size={14} className="spin"/>AI 正在创作</button>
          : <span className="top-status"><span className={'status-led' + (dirty ? ' unsaved' : '')}/>{dirty ? '有未保存的编辑' : project ? '已同步至本地' : '正在连接'}</span>}
        {project && !projectLocked && <a className="button primary launch-stage" href={'/play/' + encodeURIComponent(project.id)}
          onClick={event => { if (!event.ctrlKey && !event.metaKey && !canLeave()) event.preventDefault() }}><MonitorPlay size={15}/>进入舞台</a>}
      </header>
      <main className="content">
        {error && !modal && <div className="notice" role="alert"><CircleAlert size={17}/>{error}<button onClick={project ? () => setError('') : load}>{project ? <X size={15}/> : '重试'}</button></div>}
        {notice && <div className="notice project-transfer-result" role="status"><Check size={17}/>{notice}<button aria-label="关闭导入提示" onClick={() => setNotice('')}><X size={15}/></button></div>}
        {project ? <>
          <div hidden={view !== 'agent'}>
            <AgentStudio key={project.id} project={project} modelConnected={modelConnected}
              onProject={next => { applyProject(next); setAgentRevision(revision => revision + 1) }}
              onRunningChange={setAgentRunning} onOpenModelSettings={() => setModal('settings')}/>
          </div>
          {view === 'map' && <StoryMap key={project.id} project={project} startId={mapStart} onStart={setMapStart}
            selectedId={mapScene} onSelect={setMapScene} onEdit={openScene} editDisabled={projectLocked}/>}
          {view !== 'agent' && view !== 'map' && <fieldset className="studio-controls" disabled={agentRunning}>
            <Studio key={project.id + view + agentRevision} project={project} onProject={applyProject} onDirtyChange={setDirty} onBusyChange={setStudioBusy}
              initialTab={view} initialItemId={view === 'scenes' ? mapScene ?? undefined : undefined}
              initialChoiceIndex={choiceToEdit} onOpenMap={openMap} modelConnected={modelConnected} onOpenModelSettings={() => setModal('settings')}/>
          </fieldset>}
        </>
          : !error && <div className="empty-player"><LoaderCircle className="spin"/>正在打开工作空间…</div>}
      </main>
    </div>
    {modal === 'settings' && <Settings onClose={() => setModal(null)} onSaved={setSettings}/>}
    {modal === 'projects' && <Dialog title="我的作品" closeDisabled={dialogBusy} close={() => setModal(null)}>
      <div className="project-list">{projects.map(item => <button disabled={dialogBusy} key={item.id} onClick={() => switchProject(item.id)} aria-current={item.id === project?.id ? 'true' : undefined}>
        <FolderOpen size={19}/><strong>{item.title}</strong>{(titleCounts.get(item.title) ?? 0) > 1 && <code>#{item.id.slice(0, 8)}</code>}{item.id === project?.id && <Check size={17}/>}
      </button>)}</div>
      <form className="create-project" onSubmit={event => { event.preventDefault(); void switchProject() }}>
        <label htmlFor="new-title">新建作品</label><div><input autoComplete="off" id="new-title" value={title} placeholder="输入作品名称" disabled={dialogBusy} onChange={e => setTitle(e.target.value)}/>
        <button className="button primary" disabled={!title.trim() || dialogBusy}><Plus size={16}/>创建</button></div>
      </form>
      {error && <p role="alert" className="notice">{error}</p>}
      <ProjectTransfer project={project} dirty={dirty} disabled={busy || projectLocked} canLeave={canLeave}
        onBusyChange={setTransferBusy} onImported={next => activate(next, true)}/>
    </Dialog>}
  </div>
}
