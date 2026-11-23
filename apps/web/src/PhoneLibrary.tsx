import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Image as ImageIcon, MessageCircle, Users, X, ZoomIn, ZoomOut } from 'lucide-react'
import { getGameTime, type Project, type SeenCg } from '@galgame/shared'
import { phoneCharacters, type PhoneCharacter } from './phone-characters'
import './phone-library.css'

function gameStamp(minutes: number) {
  const { day, clock } = getGameTime(minutes)
  return `第 ${day} 天 · ${clock}`
}

function Avatar({ person }: { person: PhoneCharacter }) {
  const [failed, setFailed] = useState('')
  return <span className="pl-avatar" aria-hidden="true">
    {person.portrait && person.portrait !== failed
      ? <img src={person.portrait} alt="" onError={() => setFailed(person.portrait)}/>
      : <span>{Array.from(person.character.name)[0]}</span>}
  </span>
}

function DetailRow({ title, children }: {title: string; children: ReactNode}) {
  return <div><dt>{title}</dt><dd>{children}</dd></div>
}

function CharacterProfile({ person, onBack, onChat }: { person: PhoneCharacter; onBack: () => void; onChat: () => void }) {
  const { character, sceneRecord, last, chat } = person
  return <article className="pl-profile">
    <button className="pl-back" onClick={onBack}><ChevronLeft size={17}/>角色列表</button>
    <header className="pl-profile-head">
      <Avatar person={person}/>
      <div><h3>{character.name}</h3><span className="pl-presence" data-current={person.onStage}>{person.status}</span></div>
    </header>
    <button className="pl-message" onClick={onChat}><MessageCircle size={17}/>发私信</button>
    {(sceneRecord || person.lookName || person.expression || chat) && <dl className="pl-facts">
      {sceneRecord && <DetailRow title={person.sceneLabel}>{sceneRecord.title}{sceneRecord.location && <small>{sceneRecord.location}</small>}</DetailRow>}
      {person.lookName && <DetailRow title="当前造型">{person.lookName}</DetailRow>}
      {person.expression && <DetailRow title="当前表情">{person.expression}</DetailRow>}
      {chat && <DetailRow title="最近联系">{gameStamp(chat.timeMinutes)}</DetailRow>}
    </dl>}
    {last && <section className="pl-section"><h4>最近对白</h4>
      <blockquote>{last.line.text}</blockquote>
      {last.turn.timeMinutes !== undefined && <small>{gameStamp(last.turn.timeMinutes)}</small>}
    </section>}
    {character.description && <section className="pl-section"><h4>人物资料</h4><p>{character.description}</p></section>}
    {character.personality && <section className="pl-section"><h4>性格</h4><p>{character.personality}</p></section>}
  </article>
}

interface PeopleProps {
  project: Project
  lineIndex: number
  onChat: (characterId: string) => void
}

export function PhoneCharacters({ project, lineIndex, onChat }: PeopleProps) {
  const people = useMemo(() => phoneCharacters(project, lineIndex), [project, lineIndex])
  const [selectedId, setSelectedId] = useState('')
  const selected = people.find(person => person.character.id === selectedId)
  if (selected) return <CharacterProfile person={selected} onBack={() => setSelectedId('')} onChat={() => onChat(selected.character.id)}/>
  if (!people.length) return <div className="pl-empty"><Users size={30}/><p>作品中还没有角色</p></div>
  return <ul className="pl-people" aria-label="角色状态">
    {people.map(person => <li key={person.character.id}>
      <button className="pl-person" aria-label={`查看${person.character.name}的状态`} onClick={() => setSelectedId(person.character.id)}>
        <Avatar person={person}/><span className="pl-person-copy"><strong>{person.character.name}</strong>
          <span className="pl-presence" data-current={person.onStage}>{person.status}</span>
        </span>
      </button>
      <button className="pl-dm" onClick={() => onChat(person.character.id)} aria-label={`私聊${person.character.name}`} title="发私信"><MessageCircle size={18}/></button>
    </li>)}
  </ul>
}

interface ViewerProps {
  images: SeenCg[]
  index: number
  onSelect: (url: string) => void
  onClose: () => void
}

function CgViewer({ images, index, onSelect, onClose }: ViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [zoomed, setZoomed] = useState(false)
  const item = images[index]!
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  useLayoutEffect(() => {
    const el = viewport.current!
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2
  }, [zoomed, item.url])

  function select(next: number) {
    if (!images[next]) return
    setZoomed(false)
    onSelect(images[next]!.url)
  }

  return <dialog className="pl-lightbox" ref={dialog} aria-label={`CG 大图 · ${item.title}`}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose() }}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'ArrowLeft') { event.preventDefault(); select(index - 1) }
      if (event.key === 'ArrowRight') { event.preventDefault(); select(index + 1) }
    }}>
    <div className="pl-view-shell">
      <header className="pl-view-tools">
        <button onClick={onClose} aria-label="关闭大图" autoFocus><X size={21}/></button>
        <span>{index + 1} / {images.length}</span>
        <button onClick={() => setZoomed(!zoomed)} aria-pressed={zoomed} aria-label={zoomed ? '适应屏幕' : '放大图片'}>{zoomed ? <ZoomOut size={21}/> : <ZoomIn size={21}/>}</button>
      </header>
      <div className="pl-image-viewport" ref={viewport} data-zoomed={zoomed}>
        <div><img src={item.url} alt={item.title}/></div>
      </div>
      <footer className="pl-caption">
        <button disabled={!index} aria-label="上一张 CG" onClick={() => select(index - 1)}><ChevronLeft size={22}/></button>
        <div><strong>{item.title}</strong><small>{[item.location, gameStamp(item.timeMinutes), getGameTime(item.timeMinutes).label].filter(Boolean).join(' · ')}</small></div>
        <button disabled={index >= images.length - 1} aria-label="下一张 CG" onClick={() => select(index + 1)}><ChevronRight size={22}/></button>
      </footer>
    </div>
  </dialog>
}

export function PhoneGallery({ project }: {project: Project}) {
  const images = useMemo(() => [...(project.play?.seenCgs ?? [])].reverse(), [project.play?.seenCgs])
  const [url, setUrl] = useState('')
  const index = images.findIndex(image => image.url === url)
  if (!images.length) return <div className="pl-empty"><ImageIcon size={32}/><p>相册里还没有 CG</p><small>遇到的事件 CG 会自动收录在这里。</small></div>
  return <section className="pl-gallery" aria-label="已收录 CG">
    <p className="pl-count">{images.length} 张 CG</p>
    <ul>{images.map((item, i) => <li key={item.sceneId + ':' + item.timeMinutes + ':' + i}>
      <button onClick={() => setUrl(item.url)} aria-label={`查看${item.title}，${gameStamp(item.timeMinutes)}`}>
        <img src={item.url} alt="" loading="lazy"/>
        <strong>{item.title}</strong><small>{gameStamp(item.timeMinutes)} · {getGameTime(item.timeMinutes).label}</small>
      </button>
    </li>)}</ul>
    {index >= 0 && <CgViewer images={images} index={index} onSelect={setUrl} onClose={() => setUrl('')}/>}
  </section>
}
