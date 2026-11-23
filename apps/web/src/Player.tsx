import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Check, ChevronLeft, ChevronRight, CircleAlert, Clapperboard, CornerDownLeft, Feather, GitBranch, History, Layers3, LoaderCircle, MapPin, Maximize2, Minimize2, Play, RefreshCw, RotateCcw, Sparkles, UserRound, X } from 'lucide-react'
import type { Project, Scene, Settings } from '@galgame/shared'
import { api } from './api'
import Dialog from './Dialog'

interface Props {
  project: Project
  onProject: (project: Project) => void
  model: Settings | null
  openScenes: () => void
  openCharacters: (id: string) => void
}

function padded(n: number) { return String(n).padStart(2, '0') }

export default function Player({ project, onProject, model, openScenes, openCharacters }: Props) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [focus, setFocus] = useState(false)
  const [modal, setModal] = useState<'history' | 'start' | null>(null)
  const [sceneId, setSceneId] = useState(project.play?.sceneId ?? project.scenes[0]?.id ?? '')
  const play = project.play
  const turn = play?.history.at(-1)
  const scene = project.scenes.find(s => s.id === play?.sceneId)
  const round = play?.history.length ?? 0
  const positionKey = 'luma-line:' + project.id
  const turnKey = JSON.stringify([round, turn?.sceneId, turn?.input, turn?.dialogue])
  const [position, setPosition] = useState(() => {
    try { return JSON.parse(localStorage.getItem(positionKey) ?? 'null') as { key: string; index: number } | null }
    catch { return null }
  })
  const lines = turn?.dialogue ?? []
  const index = Math.min(position?.key === turnKey ? position.index : 0, Math.max(0, lines.length - 1))
  const line = lines[index]
  const setLine = (index: number) => {
    const record = { key: turnKey, index }
    localStorage.setItem(positionKey, JSON.stringify(record))
    setPosition(record)
  }
  const sceneNo = scene ? project.scenes.indexOf(scene) + 1 : 0
  const sprite = project.characters.find(c => c.id === scene?.portraitCharacterId)
  const cast = project.characters.filter(c => c.id === scene?.portraitCharacterId || lines.some(line => line.speaker === c.name))
  const act = useCallback(async (action: 'start' | 'choices' | 'advance', body?: unknown) => {
    if (busy) return
    setBusy(action)
    setError('')
    try {
      const next = await api<Project>(`/projects/${project.id}/play/${action}`, 'POST', body)
      onProject(next)
      if (action !== 'choices') {
        setPosition(null)
        localStorage.removeItem(positionKey)
        setInput('')
      }
      setModal(null)
    } catch (err) { setError((err as Error).message) }
    finally { setBusy('') }
  }, [busy, project.id, positionKey, onProject])
  useEffect(() => {
    if (!focus) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [focus])
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open], [role="dialog"]') || e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') setFocus(false)
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT','TEXTAREA','SELECT','BUTTON'].includes(e.target.tagName))) return
      const n = ['a','b','c'].indexOf(e.key.toLowerCase())
      if (n >= 0 && play?.choices[n] && !busy) void act('advance', { input: play.choices[n].text })
    }
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [play, busy, act])
  const restart = () => { setSceneId(play?.sceneId ?? project.scenes[0]?.id ?? ''); setError(''); setModal('start') }
  const onError = error && <div className="notice" role="alert"><CircleAlert size={16}/><span>{error}</span><button aria-label="关闭错误提示" onClick={() => setError('')}><X size={15}/></button></div>

  return <section className={focus ? 'player focused' : 'player'} aria-label="剧情演绎">
    <div className="page-heading">
      <div className="title-line"><h1>{focus ? project.title : '剧情演绎'}</h1>{!!play && <span className="live-state"><span/>试玩中</span>}</div>
      <div className="heading-actions">
        <button className="button quiet" disabled={!play} onClick={() => setModal('history')}><History size={16}/>剧情回顾</button>
        <button className="button pale" onClick={() => setFocus(!focus)}>{focus ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}<span>{focus ? '退出沉浸' : '沉浸模式'}</span></button>
      </div>
    </div>
    {!modal && onError}
    {play && turn && scene ? <>
      <div className="stage" aria-label={turn.title}>
        {scene.backgroundUrl ? <img className="stage-image" src={scene.backgroundUrl} alt={scene.backgroundPrompt || scene.title}/> : <div className="stage-blank"><Clapperboard size={45}/></div>}
        {sprite?.portraitUrl && <img className="stage-sprite" src={sprite.portraitUrl} alt={sprite.name}/>}
        <div className="stage-shade"/>
        <div className="scene-stamp"><span className="stamp-dot"/><span>SCENE {padded(sceneNo)}</span><i/>{turn.title}</div>
        <div className="dialogue-block" aria-live="polite">
          <div className="speaker"><span className="speaker-line"/>{line?.speaker || '旁白'}</div>
          <p key={turnKey + index}>{line?.text || scene.summary}</p>
          <div className="line-controls"><span className="line-count">{padded(index+1)} <em>/</em> {padded(Math.max(1,lines.length))}</span>
            {lines.length > 1 && <><button aria-label="上一句对白" disabled={index === 0} onClick={() => setLine(index-1)}><ChevronLeft size={16}/></button>
            <button aria-label="下一句对白" disabled={index === lines.length-1} onClick={() => setLine(index+1)}><ChevronRight size={16}/></button></>}
          </div>
        </div>
      </div>
      <div className="detail-grid">
        <section className="decision-panel panel">
          <div className="section-heading"><h2><span className="section-icon"><GitBranch size={18}/></span>选择下一步</h2>
            <button className="reroll" disabled={!!busy} onClick={() => act('choices')}><RefreshCw size={14} className={busy==='choices'?'spin':''}/>{busy==='choices'?'抽取中…':'重新抽取'}</button>
          </div>
          <div className="choices">{play.choices.map((choice, i) => <button className="choice" key={i} disabled={!!busy} onClick={() => act('advance', { input: choice.text })}>
            <span className="choice-key">{String.fromCharCode(65+i)}</span><span>{choice.text}</span><ChevronRight className="choice-end" size={15}/>
          </button>)}</div>
          <form className="custom-action" onSubmit={e => {e.preventDefault(); if (input.trim()) void act('advance', {input:input.trim()})}}>
            <Feather size={16}/><input value={input} onChange={e => setInput(e.target.value)} placeholder="写下你的自定义行动…" aria-label="自定义行动" disabled={!!busy}/>
            <button title="提交行动" aria-label="提交行动" disabled={!input.trim() || !!busy}>{busy==='advance'?<LoaderCircle className="spin" size={16}/>:<CornerDownLeft size={16}/>}</button>
          </form>
        </section>
        <aside className="scene-panel panel">
          <div className="section-heading"><h2><span className="section-icon neutral"><BookOpen size={17}/></span>场景档案</h2><span className="scene-code">SC. {padded(sceneNo)}</span></div>
          <div className="dossier-location"><span className="item-label"><MapPin size={13}/>当前位置</span><strong>{turn.location || scene.title}</strong></div>
          {cast.length > 0 && <div className="cast-line"><span className="item-label"><UserRound size={13}/>出场角色</span><div className="cast-list">{cast.map(person =>
            <button key={person.id} onClick={() => openCharacters(person.id)}>{person.portraitUrl && <img alt="" src={person.portraitUrl}/>}<b>{person.name}</b><ChevronRight size={12}/></button>
          )}</div></div>}
          <div className="session-meta"><div><Layers3 size={14}/><span>演绎轮次</span><b>{padded(round)}</b></div>
            <div><Sparkles size={14}/><span>生成模式</span><b>{model?.provider === 'demo' ? '本地剧本' : model?.model || '模型'}</b></div>
          </div>
          <button className="restart" disabled={!!busy} onClick={restart}><RotateCcw size={13}/>从指定场景开始</button>
        </aside>
      </div>
    </> : <div className="empty-player panel"><Clapperboard size={36}/><h2>{project.scenes.length ? '准备开始演绎' : '为故事写下第一个场景'}</h2>
      {project.scenes.length > 0 ? <button className="button primary" onClick={restart}><Play size={15}/>选择起始场景</button> :
      <button className="button primary" onClick={openScenes}><Feather size={15}/>编写场景</button>}</div>}
    {modal==='history' && <Dialog close={() => setModal(null)} title="剧情回顾">
      <div className="history-list">{play?.history.map((entry, i) => <article key={i}><div className="history-turn"><span>{padded(i+1)}</span><h3>{entry.title}</h3></div>
        {entry.input && <div className="history-input"><GitBranch size={14}/>{entry.input}</div>}
        {entry.dialogue.map((line,k) => <p key={k}><b>{line.speaker}</b>{line.text}</p>)}</article>)}</div>
    </Dialog>}
    {modal==='start' && <Dialog close={() => setModal(null)} title="选择起始场景">
      {round > 0 && <p className="dialog-hint">开始后，当前试玩记录将由所选场景的新进度替换。</p>}
      <div className="scene-list">{project.scenes.map((s:Scene, i) => <button key={s.id} onClick={() => setSceneId(s.id)} className={s.id===sceneId?'chosen':''}>
        <span className="scene-mini">{s.backgroundUrl ? <img src={s.backgroundUrl} alt=""/> : <Clapperboard size={18}/>}</span><span><small>SCENE {padded(i+1)}</small><b>{s.title}</b></span>{s.id === sceneId && <Check size={17}/>}
      </button>)}</div>
      {onError}
      <button className="button primary dialog-submit" disabled={!!busy || !sceneId} onClick={() => act('start',{sceneId})}><Play size={15}/>{busy?'正在开始…':'从此处开始'}</button>
    </Dialog>}
  </section>
}
