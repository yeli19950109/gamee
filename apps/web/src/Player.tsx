import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, BookMarked, BookOpen, Check, ChevronLeft, ChevronRight, CircleAlert, Clock3, CornerDownLeft, Feather, Flag, GitBranch, LoaderCircle, LockKeyhole, MapPin, Maximize2, Menu, MessageCircle, Minimize2, Moon, Play, RefreshCw, RotateCcw, Smartphone, Sun, Sunrise, Sunset, Sparkles, X } from 'lucide-react'
import { getChoiceLockReason, getCurrentMinutes, getGameTime, getPerformanceLines, getPlayEnding, getSceneCast, hasPerformanceOptions, resolveDialogueBoxStyle, type PhoneThreadResult, type PlayArchive as ArchiveData, type PlayRestore, type Project, type Settings, type StagePreview } from '@galgame/shared'
import { api } from './api'
import Dialog from './Dialog'
import DialogueBox from './DialogueBox'
import StageChat from './StageChat'
import StageArt from './StageArt'
import PlayerPhone from './PlayerPhone'
import PlayArchive from './PlayArchive'
import './stage.css'

type Props = {
  project: Project
  onProject: (project: Project) => void
  onPhoneChat: (thread: PhoneThreadResult, sessionId?: string) => void
  model: Settings | null
  onOpenSettings: () => void
  exitHref: string
}
type Panel = 'choices' | 'journal' | 'restart' | 'time' | 'menu' | 'chat' | 'phone' | 'saves' | 'route'
type Action = 'start' | 'choices' | 'advance' | 'time'
type LinePosition = { key: string; index: number }

const phaseIcons = { dawn: Sunrise, day: Sun, dusk: Sunset, night: Moon }
const padded = (number: number) => String(number).padStart(2, '0')

function turnPositionKey(play: Project['play']) {
  const turn = play?.history.at(-1)
  return JSON.stringify([play?.sessionId ?? '', play?.history.length ?? 0, turn?.sceneId, turn?.input])
}

function loadPosition(key: string, sessionId: string): LinePosition | null {
  try {
    const record = JSON.parse(localStorage.getItem(key) ?? 'null') as LinePosition | null
    if (!record) return null
    // Older cursors started with the turn count and sometimes included the entire dialogue.
    const parts = JSON.parse(record.key)
    if (typeof parts[0] === 'number') record.key = JSON.stringify([sessionId, ...parts.slice(0, 3)])
    return record
  }
  catch { return null }
}

export default function Player({ project, onProject, onPhoneChat, model, onOpenSettings, exitHref }: Props) {
  const [preview, setPreview] = useState<StagePreview | null>(null)
  const play = project.play
  const savedTurn = play?.history.at(-1)
  const turn = preview?.turn ?? savedTurn
  const scene = preview?.scene ?? project.scenes.find(item => item.id === play?.sceneId) ?? project.scenes[0]
  const choices = preview?.choices ?? play?.choices
  const visibleChoices = useMemo(() => (choices ?? []).map((choice, index) => ({
    choice, index, reason: getChoiceLockReason(project, choice),
  })).filter(({ choice, reason }) => !choice.hideWhenLocked || !reason), [project, choices])
  const title = preview?.projectTitle ?? project.title
  const active = Boolean(play && turn && scene)
  const lines = turn?.dialogue ?? []
  const positionKey = 'luma-line:' + project.id
  const turnKey = turnPositionKey(play)
  const [position, setPosition] = useState(() => loadPosition(positionKey, play?.sessionId ?? ''))
  const lastIndex = position?.key === turnKey && Number.isInteger(position.index) ? position.index : 0
  const lineIndex = Math.max(0, Math.min(lastIndex, lines.length - 1))
  const savedLineIndex = Math.max(0, Math.min(lastIndex, (savedTurn?.dialogue.length ?? 0) - 1))
  const line = lines[lineIndex]
  const ending = preview ? preview.ending : getPlayEnding(project)
  const atEnding = !!ending && lineIndex >= lines.length - 1
  const dialogueStyle = preview?.dialogueBoxStyle ?? resolveDialogueBoxStyle(project.dialogueBox, project.characters, line)
  const time = getGameTime(preview?.turn.timeMinutes ?? getCurrentMinutes(project))
  const PhaseIcon = phaseIcons[time.phase]

  const [panel, setPanel] = useState<Panel | null>(null)
  const [archiveBack, setArchiveBack] = useState<'choices' | 'journal' | null>(null)
  const [busy, setBusy] = useState<Action | 'backtrack' | null>(null)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const [input, setInput] = useState('')
  const [startScene, setStartScene] = useState('')
  const [day, setDay] = useState('')
  const [clock, setClock] = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const [autoPerform, setAutoPerform] = useState(() => localStorage.getItem('luma-auto-performance:' + project.id) === 'on')
  const [directing, setDirecting] = useState(false)
  const connected = !!model && model.provider !== 'demo'
  const eligible = !!scene && scene.visualMode !== 'cg' && getSceneCast(scene, project.characters).some(hasPerformanceOptions)
  const performanceLines = turn ? getPerformanceLines(play, turn, lineIndex).lines : []

  useEffect(() => {
    if (!autoPerform || !connected || !eligible || panel || busy || !play || !savedTurn) return
    const line = savedTurn.dialogue[savedLineIndex]
    if (!line || line.performance !== undefined) return
    const controller = new AbortController()
    setDirecting(true)
    api<Pick<Project, 'updatedAt' | 'play'>>(`/projects/${project.id}/play/perform`, 'POST', {
      sceneId: savedTurn.sceneId, turnNumber: play.history.length, lineIndex: savedLineIndex, sessionId: play.sessionId ?? '',
    }, controller.signal).then(next => {
      if (!controller.signal.aborted) onProject({ ...project, ...next })
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setError('AI 自动演出：' + cause.message)
    }).finally(() => { if (!controller.signal.aborted) setDirecting(false) })
    return () => { controller.abort(); setDirecting(false) }
  }, [autoPerform, connected, eligible, panel, busy, play, savedTurn, savedLineIndex, project, onProject])

  function toggleAutoPerform() {
    if (!connected && !autoPerform) { onOpenSettings(); return }
    const next = !autoPerform
    localStorage.setItem('luma-auto-performance:' + project.id, next ? 'on' : 'off')
    setAutoPerform(next)
    setPanel(null)
  }

  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled

  const open = useCallback((next: Panel) => {
    if (next === 'choices' && ending) return
    setError('')
    if (next === 'saves' || next === 'route') {
      setArchiveBack(panel === 'choices' || panel === 'journal' ? panel : null)
    }
    if (next === 'time') { setDay(String(time.day)); setClock(time.clock) }
    if (next === 'restart') setStartScene(scene?.id ?? '')
    setPanel(next)
  }, [ending, panel, time.day, time.clock, scene?.id])

  const setLine = useCallback((index: number, key = turnKey) => {
    const value = { key, index }
    localStorage.setItem(positionKey, JSON.stringify(value))
    setPosition(value)
  }, [positionKey, turnKey])

  function resumeAt(next: Project, index: number, reopenChoices = false) {
    setLine(index, turnPositionKey(next.play))
    setPreview(null)
    setInput('')
    setError('')
    onProject(next)
    setPanel(reopenChoices && !getPlayEnding(next) ? 'choices' : null)
  }

  async function backtrack() {
    if (pending.current || !play) return
    pending.current = true
    setBusy('backtrack')
    setError('')
    const base = '/projects/' + encodeURIComponent(project.id) + '/play'
    try {
      const archive = await api<ArchiveData>(base + '/archive')
      const nodes = new Map(archive.nodes.map(node => [node.id, node]))
      let node = archive.anchorId ? nodes.get(archive.anchorId) : undefined
      // A manual save in the ending is newer than the decision that led there.
      while (node && node.turnNumber >= play.history.length) node = node.parentId ? nodes.get(node.parentId) : undefined
      if (!node) { setError('此进度没有保留结局前的分歧点，可读取其他存档或重新开始。'); return }
      const result = await api<PlayRestore>(base + '/route/' + encodeURIComponent(node.id) + '/restore', 'POST', {
        lineIndex: savedLineIndex, sessionId: play.sessionId ?? '',
      })
      resumeAt(result.project, result.lineIndex, true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally { pending.current = false; setBusy(null) }
  }

  const act = useCallback(async (action: Action, body?: Record<string, unknown>) => {
    if (pending.current || (ending && (action === 'advance' || action === 'choices'))) return
    if (action === 'advance') {
      const selected = typeof body?.choiceIndex === 'number' ? choices?.[body.choiceIndex] : (
        choices?.find(choice => choice.text === body?.input) ?? scene?.choices.find(choice => choice.text.trim() === body?.input && getChoiceLockReason(project, choice))
      )
      const reason = selected && getChoiceLockReason(project, selected)
      if (reason) { setError(selected.hideWhenLocked ? '这个行动当前不可选。' : reason); return }
    }
    pending.current = true
    setBusy(action)
    setError('')
    try {
      const payload = { ...body, ...(action === 'advance' && { turnNumber: play?.history.length }), lineIndex: savedLineIndex, sessionId: play?.sessionId ?? '' }
      const next = await api<Project>(`/projects/${project.id}/play/${action}`, 'POST', payload)
      if (action === 'start' || action === 'advance') {
        localStorage.removeItem(positionKey)
        setPosition(null)
        setInput('')
      }
      onProject(next)
      if (action !== 'choices') setPanel(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      pending.current = false
      setBusy(null)
    }
  }, [project, choices, scene, ending, play, savedLineIndex, onProject, positionKey])

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement))
    update()
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  async function toggleFullscreen() {
    setPanel(null)
    setError('')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setError('浏览器未允许切换全屏，可以继续在当前窗口游玩。')
    }
  }

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (!active || busy || event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select'))) return
      const key = event.key.toLowerCase()
      if (panel === 'choices') {
        const choiceIndex = /^[a-z]$/.test(key) ? key.charCodeAt(0) - 97 : -1
        const selected = visibleChoices.find(entry => entry.index === choiceIndex)
        if (selected) { event.preventDefault(); void act('advance', { input: selected.choice.text, choiceIndex }) }
        return
      }
      if (panel || document.querySelector('dialog[open], [role="dialog"]')) return
      if ((key === ' ' || key === 'enter') && target instanceof HTMLElement && target.closest('button, a')) return
      switch (key) {
        case 'arrowleft':
          event.preventDefault()
          if (lineIndex > 0) setLine(lineIndex - 1)
          break
        case 'arrowright': case ' ': case 'enter':
          event.preventDefault()
          if (lineIndex < lines.length - 1) setLine(lineIndex + 1)
          else if (!ending) open('choices')
          break
        case 'j': open('journal'); break
        case 't': open('chat'); break
        case 'p': open('phone'); break
        case 's': open('saves'); break
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [active, act, busy, visibleChoices, ending, lines.length, lineIndex, open, panel, setLine])

  function changeTime(event: FormEvent) {
    event.preventDefault()
    const [hour, minute] = clock.split(':').map(Number)
    void act('time', { timeMinutes: (Number(day) - 1) * 1440 + hour * 60 + minute })
  }

  const notice = error && <div className="vn-notice" role="alert"><CircleAlert size={17} /><span>{error}</span>
    <button type="button" aria-label="关闭错误提示" onClick={() => setError('')}><X size={14} /></button>
  </div>

  return <main className="vn-stage" data-phase={time.phase} data-chat-open={panel === 'chat'} aria-label="剧情舞台">
    <StageArt scene={scene} phase={time.phase} dialogue={lines} lineIndex={lineIndex}
      characters={project.characters} performanceLines={performanceLines} cueKey={turnKey + '/' + lineIndex}
      previewCast={preview?.cast ?? (preview?.portrait ? [preview.portrait] : undefined)}/>

    <div className="vn-ui" inert={panel === 'chat'}>
      <header className="vn-hud">
        <div className="vn-heading">
          <a className="vn-glass-icon" href={exitHref} title="返回工作台" aria-label="返回工作台"><ArrowLeft size={19} /></a>
          <div>{active && <span className="vn-work-title">{title}</span>}
            <h1>{active ? turn?.title : title}</h1>
          </div>
        </div>
        <div className="vn-hud-actions">
          {active && <button className="vn-glass-icon vn-phone-launch" aria-label="打开手机" title="打开手机（P）"
            aria-haspopup="dialog" disabled={!!busy} onClick={() => open('phone')}><Smartphone size={19}/><span>手机</span></button>}
          <button className="vn-clock" disabled={!active || !!busy} onClick={() => open('time')} title="调整游戏时间" aria-label={`调整游戏时间，第 ${time.day} 天 ${time.clock} ${time.label}`}>
            <PhaseIcon size={20} /><span><small>第 {time.day} 天 · {time.label}</small><strong>{time.clock}</strong></span>
          </button>
          <button className="vn-glass-icon" aria-label="舞台菜单" title="舞台菜单" disabled={!!busy} onClick={() => open('menu')}><Menu size={19} /></button>
        </div>
      </header>
      {!panel && error && <div className="vn-stage-error">{notice}</div>}

      {active ? <section className="vn-reader" data-position={dialogueStyle.position ?? 'bottom'} aria-label="当前对白">
        {turn?.location && <div className="vn-location"><MapPin size={13} /><span>{turn.location}</span></div>}
        <DialogueBox appearance={dialogueStyle} speaker={line?.speaker ?? ''} text={line?.text || scene?.summary || ''}
          lineKey={turnKey + lineIndex} headerTools={<>
            {directing && <span className="vn-directing" role="status"><Sparkles size={13}/>AI 配演中</span>}
            <div className="vn-pager">
              <button type="button" title="上一句（←）" aria-label="上一句对白" disabled={lineIndex === 0 || !!busy} onClick={() => setLine(lineIndex - 1)}><ChevronLeft size={16} /></button>
              <span aria-label={`第 ${lineIndex + 1} 句，共 ${Math.max(1, lines.length)} 句`}>{padded(lineIndex + 1)} <i>/</i> {padded(Math.max(1, lines.length))}</span>
              <button type="button" title="下一句（→）" aria-label="下一句对白" disabled={lineIndex >= lines.length - 1 || !!busy} onClick={() => setLine(lineIndex + 1)}><ChevronRight size={16} /></button>
            </div>
          </>}>
          <button className="vn-text-tool" title="剧情日记（J）" disabled={!!busy} onClick={() => open('journal')}><BookOpen size={15} />日记</button>
          <button className="vn-text-tool" title="存档与读档（S）" disabled={!!busy} onClick={() => open('saves')}><BookMarked size={15} />存档</button>
          <button className="vn-text-tool" title="AI 对话（T）" disabled={!!busy} onClick={() => open('chat')}><MessageCircle size={15} />AI 对话</button>
          {ending ? !atEnding && <button className="vn-act" disabled={!!busy} onClick={() => setLine(lineIndex + 1)}>继续阅读<ChevronRight size={16} /></button>
            : <button className="vn-act" disabled={!!busy} onClick={() => open('choices')}>选择行动<ArrowUpRight size={16} /></button>}
        </DialogueBox>
        {atEnding && ending && <section className="vn-ending" aria-label="故事结局">
          <div><span className="vn-ending-label"><Flag size={13} />达成结局</span><h2>{ending.title}</h2></div>
          <div className="vn-ending-actions">
            {play && play.history.length > 1 && <button className="vn-ending-back" disabled={!!busy} onClick={backtrack}>
              {busy === 'backtrack' ? <LoaderCircle size={15} className="spin" /> : <GitBranch size={15} />}回到分歧点</button>}
            <button className="vn-act" disabled={!!busy || !project.scenes.length} onClick={() => {
              open('restart')
              setStartScene(project.scenes[0]?.id ?? '')
            }}><RotateCcw size={14} />重新开始</button>
          </div>
        </section>}
      </section> : <section className="vn-intro">
        <h2>{project.scenes.length ? '开始故事' : '作品中还没有场景'}</h2>
        {project.scenes.length ? <>
          {project.synopsis && <p>{project.synopsis}</p>}
          <button className="vn-act" disabled={!!busy} onClick={() => open('restart')}><Play size={16} />选择起始场景</button>
        </> : <a className="vn-act" href={exitHref}>返回工作台编写场景<ArrowUpRight size={15} /></a>}
      </section>}
    </div>

    {panel === 'choices' && play && !ending && <Dialog title="选择行动" close={() => setPanel(null)}>
      <div className="vn-choice-head">
        <span><GitBranch size={15} />{turn?.title}</span>
        <button className="vn-modal-tool vn-choice-save" disabled={!!busy} onClick={() => open('saves')}><BookMarked size={14}/>存档</button>
        <button className="vn-modal-tool" disabled={!!busy} onClick={() => act('choices')}><RefreshCw size={14} className={busy === 'choices' ? 'spin' : ''} />{busy === 'choices' ? '抽取中…' : '重新抽取'}</button>
      </div>
      <div className="vn-choices">{visibleChoices.map(({ choice, index, reason }) =>
        <button key={index} disabled={!!busy || !!reason} data-locked={!!reason} onClick={() => act('advance', { input: choice.text, choiceIndex: index })}>
          <kbd>{index < 26 ? String.fromCharCode(65 + index) : index + 1}</kbd><span>{choice.text}{reason && <small className="vn-choice-reason">{reason}</small>}</span>
          {reason ? <LockKeyhole size={15} /> : <ChevronRight size={15} />}
        </button>
      )}</div>
      {!visibleChoices.some(entry => !entry.reason) && <div className="vn-no-choices">
        <span>当前没有已解锁的选项。</span>
        {play.history.length > 1 && <button type="button" className="vn-modal-tool" disabled={!!busy} onClick={() => open('route')}><GitBranch size={14} />查看分支与回溯</button>}
      </div>}
      <form className="vn-custom" onSubmit={event => { event.preventDefault(); if (input.trim()) void act('advance', { input: input.trim() }) }}>
        <Feather size={16} /><input aria-label="自定义行动" placeholder="写下你的自定义行动…" value={input} disabled={!!busy} onChange={event => setInput(event.target.value)} />
        <button type="submit" title="提交行动" aria-label="提交行动" disabled={!!busy || !input.trim()}><CornerDownLeft size={16} /></button>
      </form>
      {busy === 'advance' && <p className="vn-status" role="status"><LoaderCircle size={15} className="spin" />正在展开下一幕…</p>}
      {notice}
    </Dialog>}

    {panel === 'journal' && play && <Dialog title="剧情日记" close={() => setPanel(null)}>
      <button className="vn-modal-tool vn-journal-route" onClick={() => open('route')}><GitBranch size={16}/>查看剧情分支与回溯</button>
      <div className="vn-journal">{play.history.slice().reverse().map((entry, i) => {
        const stamp = entry.timeMinutes == null ? null : getGameTime(entry.timeMinutes)
        const dialogue = i === 0 ? entry.dialogue.slice(0, lineIndex + 1) : entry.dialogue
        return <article key={play.history.length - i}>
          {stamp && <small>第 {stamp.day} 天 · {stamp.clock} · {stamp.label}</small>}
          <h3>{entry.title}</h3>
          {entry.input && <p className="vn-journal-action"><GitBranch size={14} />{entry.input}</p>}
          {dialogue.map((speech, j) => <p key={j}><b>{speech.speaker || '旁白'}</b>{speech.text}</p>)}
        </article>
      })}</div>
    </Dialog>}

    {panel === 'restart' && <Dialog title="选择起始场景" close={() => setPanel(null)}>
      {active && <p className="vn-modal-note">重新开始会建立新的试玩进度。当前路线会保存在「剧情分支」中，可随时回来。</p>}
      <div className="vn-scene-list">{project.scenes.map((entry, i) => {
        const thumbnail = entry.visualMode === 'cg' ? entry.cgUrl : entry.backgroundUrl
        return <button key={entry.id} type="button" aria-pressed={startScene === entry.id} onClick={() => setStartScene(entry.id)} disabled={!!busy}>
          {thumbnail ? <img src={thumbnail} alt="" /> : <span className="vn-scene-fallback">{padded(i + 1)}</span>}
          <span><strong>{entry.title}</strong>{entry.location && <small>{entry.location}</small>}</span>
          {entry.id === startScene && <Check size={17} />}
        </button>
      })}</div>
      {notice}
      <button className="vn-act vn-submit" disabled={!!busy || !startScene} onClick={() => act('start', { sceneId: startScene })}><Play size={15} />{busy ? '正在开始…' : '从此处开始'}</button>
    </Dialog>}

    {panel === 'time' && <Dialog title="调整游戏时间" close={() => setPanel(null)}>
      <form onSubmit={changeTime}>
        <div className="vn-time-fields">
          <label>游戏日<input type="number" min="1" step="1" required value={day} disabled={!!busy} onChange={event => setDay(event.target.value)} /></label>
          <label>时间<input type="time" required value={clock} disabled={!!busy} onChange={event => setClock(event.target.value)} /></label>
        </div>
        {notice}
        <button className="vn-act vn-submit" disabled={!!busy}><Clock3 size={15} />{busy ? '正在保存…' : '应用时间'}</button>
      </form>
    </Dialog>}

    {panel === 'menu' && <Dialog title="舞台菜单" close={() => setPanel(null)}>
      <div className="vn-menu">
        <button onClick={() => open('saves')}><BookMarked size={17}/>存档与读档</button>
        <button onClick={() => open('route')}><GitBranch size={17}/>剧情分支与回溯</button>
        <button aria-pressed={autoPerform} onClick={toggleAutoPerform}><Sparkles size={17}/>
          {autoPerform ? 'AI 自动演出已开启' : connected ? '开启 AI 自动演出' : '连接模型以启用 AI 自动演出'}
        </button>
        {canFullscreen && <button onClick={toggleFullscreen}>{fullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}{fullscreen ? '退出浏览器全屏' : '进入浏览器全屏'}</button>}
        {!!project.scenes.length && <button onClick={() => open('restart')}><RotateCcw size={17} />从指定场景开始</button>}
        <a href={exitHref}><ArrowLeft size={17} />返回工作台</a>
      </div>
      {active && <div className="vn-shortcuts"><span>对白翻页 <kbd>← →</kbd></span><span>存档 <kbd>S</kbd></span><span>手机 <kbd>P</kbd></span><span>日记 <kbd>J</kbd></span><span>AI 对话 <kbd>T</kbd></span></div>}
    </Dialog>}

    {(panel === 'saves' || panel === 'route') && <PlayArchive project={project} lineIndex={savedLineIndex}
      initialTab={panel} onRestore={resumeAt} onClose={() => setPanel(archiveBack)}/>}
    {active && <PlayerPhone key={project.id + ':' + (play?.sessionId ?? '')} open={panel === 'phone'} project={project}
      lineIndex={savedLineIndex} onPhoneChat={thread => onPhoneChat(thread, play?.sessionId)} modelConnected={connected}
      onOpenSettings={onOpenSettings} onClose={() => setPanel(null)}/>}
    {panel === 'chat' && <StageChat project={project} onProject={onProject} onPreview={setPreview} lineIndex={savedLineIndex}
      modelConnected={!!model && model.provider !== 'demo'} onOpenSettings={onOpenSettings} onClose={() => setPanel(null)} />}
  </main>
}
