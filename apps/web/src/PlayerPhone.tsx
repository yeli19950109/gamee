import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BatteryMedium, ChevronLeft, ChevronRight, Image as ImageIcon, LoaderCircle, MapPin, MessageCircle, Send, Signal, UserRound, UsersRound, X } from 'lucide-react'
import { getCurrentMinutes, getGameTime, getSceneCg, type Character, type PhoneThreadResult, type Project } from '@galgame/shared'
import { api } from './api'
import { PhoneCharacters, PhoneGallery } from './PhoneLibrary'
import './phone.css'

type App = 'messages' | 'characters' | 'gallery'
type Screen = 'home' | App
type Props = {
  open: boolean
  project: Project
  lineIndex: number
  modelConnected: boolean
  onOpenSettings: () => void
  onPhoneChat: (thread: PhoneThreadResult) => void
  onClose: () => void
}

type ThreadUI = {
  draft: string
  loading: boolean
  loaded: boolean
  readError: string
  sending: string
  sentAt: number
  sendError: string
}
const blankThread: ThreadUI = { draft: '', loading: false, loaded: false, readError: '', sending: '', sentAt: 0, sendError: '' }
const apps = [
  { id: 'messages', name: '消息', icon: MessageCircle },
  { id: 'characters', name: '角色状态', icon: UsersRound },
  { id: 'gallery', name: 'CG 相册', icon: ImageIcon },
] as const

function Avatar({ person }: { person: Character }) {
  const url = person.portraitUrl || person.gifUrl
  const [failed, setFailed] = useState<string>()
  return <span className="ph-avatar" aria-hidden="true">
    {url && failed !== url
      ? <img src={url} alt="" onError={() => setFailed(url)} />
      : person.name.trim().slice(0, 1) || <UserRound size={18} />}
  </span>
}

function timeLabel(minutes: number) {
  const time = getGameTime(minutes)
  return `第 ${time.day} 天 · ${time.clock}`
}

export default function PlayerPhone({ open, project, lineIndex, modelConnected, onOpenSettings, onPhoneChat, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const reads = useRef(new Map<string, AbortController>())
  const sends = useRef(new Map<string, AbortController>())
  const [screen, setScreen] = useState<Screen>('home')
  const [visited, setVisited] = useState({ characters: false, gallery: false })
  const [characterId, setCharacterId] = useState('')
  const [origin, setOrigin] = useState<'messages' | 'characters'>('messages')
  const [local, setLocal] = useState<Record<string, ThreadUI>>({})
  const person = screen === 'messages' && characterId ? project.characters.find(item => item.id === characterId) : undefined
  const ui = local[characterId] ?? blankThread
  const chats = project.play?.phoneChats ?? {}
  const messages = chats[characterId] ?? []
  const time = getGameTime(getCurrentMinutes(project))
  const turn = project.play?.history.at(-1)
  const scene = project.scenes.find(item => item.id === project.play?.sceneId)
  const wallpaper = scene?.visualMode === 'cg' ? getSceneCg(scene, time.phase) : scene?.phaseBackgrounds?.[time.phase] || scene?.backgroundUrl
  const home = screen === 'home'

  useEffect(() => {
    const node = dialog.current!
    if (open && !node.open) node.showModal()
    if (!open && node.open) node.close()
  }, [open])
  useEffect(() => {
    const node = dialog.current!
    const outstandingReads = reads.current
    const outstandingSends = sends.current
    return () => {
      for (const queue of [outstandingReads, outstandingSends]) {
        for (const request of queue.values()) request.abort()
        queue.clear()
      }
      node.close()
    }
  }, [])
  useEffect(() => {
    const node = log.current
    if (node && open && person) node.scrollTop = node.scrollHeight
  }, [open, person?.id, messages.length, ui.sending, ui.sendError, ui.readError])

  function patch(id: string, fields: Partial<ThreadUI>) {
    setLocal(old => ({ ...old, [id]: { ...blankThread, ...old[id], ...fields } }))
  }
  function endpoint(id: string) {
    return '/projects/' + encodeURIComponent(project.id) + '/play/phone/' + encodeURIComponent(id)
  }
  function navigate(next: Screen) {
    setScreen(next)
    setCharacterId('')
    if (next === 'characters' || next === 'gallery') setVisited(old => ({ ...old, [next]: true }))
  }
  async function loadThread(id: string) {
    if (reads.current.has(id) || sends.current.has(id) || local[id]?.loaded) return
    const controller = new AbortController()
    reads.current.set(id, controller)
    patch(id, { loading: true, readError: '' })
    try {
      const result = await api<PhoneThreadResult>(endpoint(id), 'GET', undefined, controller.signal)
      if (reads.current.get(id) !== controller) return
      onPhoneChat(result)
      patch(id, { loaded: true })
    } catch (cause) {
      if (reads.current.get(id) === controller) patch(id, { readError: cause instanceof Error ? cause.message : String(cause) })
    } finally {
      if (reads.current.get(id) === controller) { reads.current.delete(id); patch(id, { loading: false }) }
    }
  }
  function startChat(id: string, from: 'messages' | 'characters') {
    setScreen('messages')
    setOrigin(from)
    setCharacterId(id)
    void loadThread(id)
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    const text = ui.draft.trim()
    if (!text || !person || !turn || !project.play || ui.loading || sends.current.has(person.id)) return
    const id = person.id
    const controller = new AbortController()
    sends.current.set(id, controller)
    patch(id, { sending: text, sentAt: getCurrentMinutes(project), sendError: '' })
    try {
      const result = await api<PhoneThreadResult>(endpoint(id), 'POST', {
        text, sessionId: project.play.sessionId ?? '', sceneId: turn.sceneId, turnNumber: project.play.history.length, lineIndex,
      }, controller.signal)
      if (sends.current.get(id) !== controller) return
      onPhoneChat(result)
      patch(id, { draft: '', loaded: true, readError: '' })
    } catch (cause) {
      if (sends.current.get(id) === controller) patch(id, { sendError: cause instanceof Error ? cause.message : String(cause) })
    } finally {
      if (sends.current.get(id) === controller) { sends.current.delete(id); patch(id, { sending: '' }) }
    }
  }

  const contacts = [...project.characters].sort((a, b) => {
    const aDate = chats[a.id]?.at(-1)?.createdAt ?? ''
    const bDate = chats[b.id]?.at(-1)?.createdAt ?? ''
    return bDate.localeCompare(aDate)
  })
  const back = () => navigate(person ? origin : 'home')
  const appTitle = apps.find(app => app.id === screen)?.name

  return <dialog className="player-phone" ref={dialog} aria-label="主角手机"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose()
    }}>
    <div className="ph-screen" data-home={home}>
      {home && <div className="ph-wallpaper" aria-hidden="true">{wallpaper && <img src={wallpaper} alt="" />}</div>}
      <div className="ph-status">
        <span className="ph-network-name">{home ? project.title : time.clock}</span>
        <i className="ph-earpiece" aria-hidden="true" />
        <div><Signal size={14} aria-hidden="true" /><BatteryMedium size={17} aria-hidden="true" />
          <button type="button" className="ph-close" aria-label="收起手机" title="收起手机" onClick={onClose}><X size={15} /></button>
        </div>
      </div>

      {home ? <section className="ph-home" aria-label="手机桌面">
        <div className="ph-clock"><span>第 {time.day} 天 · {time.label}</span><strong>{time.clock}</strong>
          {turn?.location && <small><MapPin size={13} />{turn.location}</small>}
        </div>
        <nav className="ph-apps" aria-label="手机应用">{apps.map(({ id, name, icon: Icon }) =>
          <button type="button" key={id} className={'ph-launch ph-' + id} onClick={() => navigate(id)}>
            <span><Icon size={27} strokeWidth={1.85} /></span>{name}
          </button>
        )}</nav>
      </section> : <header className={'ph-header' + (person ? ' ph-chat-header' : '')}>
        <button type="button" className="ph-back" title={person ? '返回' : '返回手机桌面'} aria-label={person ? (origin === 'characters' ? '返回角色状态' : '返回消息列表') : '返回手机桌面'} onClick={back}><ChevronLeft size={21} /></button>
        {person ? <><Avatar person={person} /><div><h2>{person.name}</h2><small>{ui.sending ? '正在回复…' : '私聊'}</small></div></> : <h2>{appTitle}</h2>}
      </header>}

      {screen === 'messages' && !person && <section className="ph-scroll ph-contact-list" aria-label="私聊联系人">
        {!contacts.length && <p className="ph-empty">当前作品还没有联系人。</p>}
        {contacts.map(contact => {
          const last = chats[contact.id]?.at(-1)
          const state = local[contact.id]
          const preview = state?.sending ? '正在等候回复…' : state?.sendError ? '消息发送失败' : state?.draft.trim()
            ? '草稿 · ' + state.draft : last ? (last.role === 'user' ? '我：' : '') + last.text : '开始聊天'
          return <button type="button" key={contact.id} className="ph-contact" aria-label={'与' + contact.name + '私聊'} onClick={() => startChat(contact.id, 'messages')}>
            <Avatar person={contact} /><span className="ph-contact-info"><strong>{contact.name}</strong><small>{preview}</small></span>
            {last ? <time>{timeLabel(last.timeMinutes)}</time> : <ChevronRight size={15} />}
          </button>
        })}
      </section>}

      {person && <section className="ph-conversation" aria-label={person.name + '的私聊'}>
        <div key={person.id} className="ph-log" ref={log} role="log" aria-label="私聊记录">
          {ui.loading && <p className="ph-feedback" role="status"><LoaderCircle className="spin" size={14} />正在读取消息…</p>}
          {ui.readError && <div className="ph-error" role="alert"><span>{ui.readError}</span><button type="button" onClick={() => void loadThread(person.id)}>重试读取</button></div>}
          {!ui.loading && !ui.readError && !messages.length && !ui.sending && <p className="ph-empty">和{person.name}打个招呼吧。</p>}
          {messages.map((message, index) => <div className="ph-message-block" key={message.id}>
            {messages[index - 1]?.timeMinutes !== message.timeMinutes && <time>{timeLabel(message.timeMinutes)}</time>}
            <article className={'ph-bubble-row ' + message.role} aria-label={message.role === 'user' ? '我' : person.name}>
              {message.role === 'assistant' && <Avatar person={person} />}<p>{message.text}</p>
            </article>
          </div>)}
          {ui.sending && <div className="ph-message-block">
            {messages.at(-1)?.timeMinutes !== ui.sentAt && <time>{timeLabel(ui.sentAt)}</time>}
            <article className="ph-bubble-row user ph-pending" aria-label="正在发送"><p>{ui.sending}</p></article>
            <p className="ph-feedback" role="status"><LoaderCircle className="spin" size={14} />等候{person.name}回复…</p>
          </div>}
          {ui.sendError && <p className="ph-error" role="alert">发送失败。{ui.sendError}</p>}
        </div>
        <form className="ph-composer" onSubmit={send}>
          {!modelConnected && <div className="ph-demo">本地演示回复<button type="button" onClick={onOpenSettings}>连接模型</button></div>}
          <div className="ph-compose-row">
            <textarea rows={2} value={ui.draft} aria-label={'发给' + person.name + '的消息'} placeholder="写一条消息…" readOnly={!!ui.sending}
              onChange={event => patch(person.id, { draft: event.target.value, sendError: '' })}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }
              }} />
            <button type="submit" aria-label={ui.sendError ? '重试发送' : '发送消息'} title={ui.sendError ? '重试发送' : '发送消息'}
              disabled={!!ui.sending || ui.loading || !ui.draft.trim()}>{ui.sending ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}</button>
          </div>
        </form>
      </section>}

      {visited.characters && <div className="ph-scroll ph-library" hidden={screen !== 'characters'}>
        <PhoneCharacters project={project} lineIndex={lineIndex} onChat={id => startChat(id, 'characters')} />
      </div>}
      {visited.gallery && <div className="ph-scroll ph-library" hidden={screen !== 'gallery'}><PhoneGallery project={project} /></div>}

      {!home && !person && <nav className="ph-tabs" aria-label="手机导航">{apps.map(({ id, name, icon: Icon }) =>
        <button type="button" key={id} className={screen === id ? 'active' : ''} aria-current={screen === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={18} />{name}</button>
      )}</nav>}
      <div className="ph-gesture" aria-hidden="true"><span /></div>
    </div>
  </dialog>
}
