import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Clapperboard, FileText, Image as ImageIcon, Plus, Save, Sparkles, Trash2, Upload, UsersRound, X } from 'lucide-react'
import { DEFAULT_TIME_SETTINGS, getGameTime, getSceneCastIds, type AIKind, type Character, type Dialogue, type GamePhase, type ItemKind, type LoreEntry, type Project, type Scene } from '@galgame/shared'
import { api } from './api'
import './studio.css'

import Live2DPortrait from './Live2DPortrait'

export type StudioTab = 'project' | ItemKind
type Props = {
  project: Project
  onProject: (project: Project) => void
  initialTab?: StudioTab; initialItemId?: string
  onDirtyChange?: (dirty: boolean) => void
  modelConnected: boolean
  onOpenModelSettings: () => void
}
type Draft =
  | { kind: 'project'; item: Pick<Project, 'title' | 'synopsis' | 'worldview'> & { startTime: string; minutesPerTurn: string } }
  | { kind: 'characters'; item: Character }
  | { kind: 'lore'; item: LoreEntry }
  | { kind: 'scenes'; item: Scene }

const icons = { project: FileText, characters: UsersRound, lore: BookOpen, scenes: Clapperboard }
const pageTitles = { project: '剧本工坊', characters: '角色卡', lore: '世界书', scenes: '场景库' }
const names = { project: '作品设定', characters: '角色卡', lore: '世界条目', scenes: '场景' }
const aiNames: Record<AIKind, string> = {
  plot: '剧情大纲', worldview: '世界观', character: '角色卡', lore: '世界条目', scene: '场景', dialogue: '对话', portrait: '立绘', background: '场景背景',
}
const editExamples: Record<AIKind, string> = {
  worldview: '让这座城市的居民每逢雨夜都会失去一段记忆。补充这一规则对日常生活的影响。',
  plot: '把两人重逢的时间提前到第二幕，在结尾回收旧车票的伏笔。',
  character: '她曾是车站的值班员。把这段经历写进背景，对话示例里让她习惯用报站的语气说话。',
  lore: '补充这座灯塔在雾天发出信号的规则，并把“雾笛”加到触发词。',
  scene: '把相遇地点改到闭站后的售票厅，保留两人交换信件的情节。',
  dialogue: '让她把关心藏在玩笑里，用两句短对白替换最后的独白。',
  portrait: '改成被晚风吹起的短发，保留原有的眼睛颜色和制服。',
  background: '把站台的午后阳光换成夜雨，在轨道上添一点信号灯的倒影。',
}
const createExamples: Record<ItemKind, string> = {
  characters: '写一张角色卡。她是熟悉旧车站时刻表的邮递员，却从来不肯坐火车。',
  lore: '新建一条关于雾笛的设定，写明触发词和居民听到它时的习俗。',
  scenes: '写一个在闭站后发生的重逢场景，包含对话和三个可以继续的行动。',
}
const primaryAI = { project: 'plot', characters: 'character', lore: 'lore', scenes: 'scene' } as const

function readDraft(project: Project, tab: StudioTab, id?: string): Draft | null {
  if (tab === 'project') {
    const settings = project.timeSettings ?? DEFAULT_TIME_SETTINGS
    return { kind: tab, item: {
      title: project.title, synopsis: project.synopsis, worldview: project.worldview,
      startTime: getGameTime(settings.startMinutes).clock, minutesPerTurn: String(settings.minutesPerTurn),
    } }
  }
  if (tab === 'characters') {
    const item = project.characters.find(entry => entry.id === id) ?? project.characters[0]
    return item ? { kind: tab, item } : null
  }
  if (tab === 'lore') {
    const item = project.lore.find(entry => entry.id === id) ?? project.lore[0]
    return item ? { kind: tab, item } : null
  }
  const item = project.scenes.find(entry => entry.id === id) ?? project.scenes[0]
  return item ? { kind: tab, item } : null
}

function newDraft(kind: ItemKind): Draft {
  const id = crypto.randomUUID()
  if (kind === 'characters') return { kind, item: { id, name: '新角色', description: '', personality: '', firstMessage: '', portraitUrl: '', portraitPrompt: '' } }
  if (kind === 'lore') return { kind, item: { id, title: '新世界条目', keys: [], content: '', enabled: true } }
  return { kind, item: { id, title: '新场景', location: '', summary: '', dialogue: [], choices: [], backgroundUrl: '', backgroundPrompt: '' } }
}

function Field({ label, value, onChange, rows, placeholder, action }: {
  label: string; value: string; onChange: (value: string) => void; rows?: number; placeholder?: string; action?: ReactNode
}) {
  const id = useId()
  return <div className="edit-field">
    <div className="edit-subhead"><label className="edit-label" htmlFor={id}>{label}</label>{action}</div>
    {rows
      ? <textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
      : <input id={id} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />}
  </div>
}

function Subsection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="edit-subsection"><div className="edit-subhead"><h3>{title}</h3>{action}</div>{children}</section>
}

function AIButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="edit-btn ai" onClick={onClick}><Sparkles size={14} />{label}</button>
}

type UploadArt = (file: File, applyUrl: (url: string) => void) => void

type UploadModel = (files: File[], applyUrl: (url: string) => void) => void
type ArtActions = { onAI: () => void; onGenerate: () => void; onUpload: UploadArt }

function ImageField({ label, url, onUrl, onUpload, defaultUrl, accept = 'image/*' }: {
  label: string; url: string; onUrl: (url: string) => void; onUpload: UploadArt; defaultUrl?: string; accept?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const embedded = url.startsWith('data:')
  const [failedUrl, setFailedUrl] = useState<string>()
  const source = url || defaultUrl
  const preview = source === failedUrl ? (defaultUrl !== failedUrl ? defaultUrl : undefined) : source
  return <div className="art-editor">
    {preview ? <img className="edit-art-preview" src={preview} alt={label} onError={preview === source ? () => setFailedUrl(source) : undefined} /> : <div className="edit-art-preview edit-art-empty"><ImageIcon size={24} /></div>}
    <div className="art-editor-content">
      <Field label={label.endsWith('CG') ? label + ' 地址' : label + '地址'} value={embedded ? '' : url} onChange={onUrl} placeholder={embedded ? '已嵌入本地文件，可填写地址替换' : 'https://…'} />
      <div className="art-editor-tools">
        <input hidden type="file" ref={input} aria-label={'上传' + label} accept={accept} onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onUpload(file, onUrl)
        }} />
        <button className="edit-btn" type="button" onClick={() => input.current?.click()}><Upload size={13} />上传{label}</button>
        {url && <button className="edit-btn" type="button" onClick={() => onUrl('')}>移除{label}</button>}
      </div>
    </div>
  </div>
}

function ArtGeneration({ label, prompt, onPrompt, onAI, onGenerate }: {
  label: string; prompt: string; onPrompt: (value: string) => void; onAI: () => void; onGenerate: () => void
}) {
  return <>
    <Field label="画面提示词" value={prompt} onChange={onPrompt} rows={3} />
    <div className="art-editor-tools">
      <AIButton label={'AI 设计' + label} onClick={onAI} />
      <button className="edit-btn" type="button" onClick={onGenerate} disabled={!prompt.trim()}><ImageIcon size={14} />生成{label}</button>
    </div>
  </>
}

function Live2DField({ item, onUrl, onUpload }: { item: Character; onUrl: (url: string) => void; onUpload: UploadModel }) {
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState('')
  const url = item.live2dModelUrl ?? ''
  const showPreview = Boolean(url && url === preview)
  return <>
    <Field label="Live2D 模型地址" value={url} placeholder="https://…/character.model3.json" onChange={onUrl} />
    <div className="art-editor-tools">
      <input type="file" hidden multiple {...{ webkitdirectory: '' }} ref={input} aria-label="选择 Live2D 模型目录" onChange={event => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        if (files.length) onUpload(files, modelUrl => { onUrl(modelUrl); setPreview(modelUrl) })
      }} />
      <button className="edit-btn" type="button" onClick={() => input.current?.click()}><Upload size={13} />导入模型目录</button>
      <button className="edit-btn" type="button" disabled={!url.trim()} onClick={() => setPreview(showPreview ? '' : url)}>
        {showPreview ? '关闭模型预览' : '预览模型'}
      </button>
    </div>
    {showPreview && <div className="edit-model-preview">
      <Live2DPortrait src={url} name={item.name} fallbackUrl={item.portraitUrl || undefined} />
    </div>}
  </>
}

function CharacterFields({ item, set, extra, onUploadModel }: {
  item: Character; set: (item: Character) => void; extra: ArtActions; onUploadModel: UploadModel
}) {
  const patch = (field: keyof Character, value: string) => set({ ...item, [field]: value })
  const portraitType = item.portraitType ?? 'image'
  const staticLabel = portraitType === 'image' ? '静态立绘' : '备用静态立绘'
  return <div className="edit-fields">
    <Field label="姓名" value={item.name} onChange={value => patch('name', value)} />
    <Field label="角色描述" rows={3} value={item.description} onChange={value => patch('description', value)} />
    <Field label="性格" rows={2} value={item.personality} onChange={value => patch('personality', value)} />
    <Field label="角色背景 / 初始情境" rows={3} value={item.scenario ?? ''} onChange={value => patch('scenario', value)} />
    <Field label="开场白" rows={3} value={item.firstMessage} onChange={value => patch('firstMessage', value)} />
    <Field label="对话示例" rows={4} value={item.dialogueExample ?? ''} onChange={value => patch('dialogueExample', value)} />
    <Subsection title="角色立绘">
      <label className="edit-field"><span>立绘类型</span>
        <select value={portraitType} onChange={event => set({ ...item, portraitType: event.target.value as Character['portraitType'] })}>
          <option value="image">静态图片</option><option value="gif">动态 GIF</option><option value="live2d">Live2D 模型</option>
        </select>
      </label>
      {portraitType === 'gif' && <ImageField label="GIF 立绘" url={item.gifUrl ?? ''} defaultUrl={item.portraitUrl} accept=".gif,image/gif" onUrl={url => patch('gifUrl', url)} onUpload={extra.onUpload} />}
      {portraitType === 'live2d' && <Live2DField item={item} onUrl={url => patch('live2dModelUrl', url)} onUpload={onUploadModel} />}
      <ImageField label={staticLabel} url={item.portraitUrl} onUrl={url => patch('portraitUrl', url)} onUpload={extra.onUpload} />
      <ArtGeneration label={staticLabel} prompt={item.portraitPrompt} onPrompt={value => patch('portraitPrompt', value)} onAI={extra.onAI} onGenerate={extra.onGenerate} />
    </Subsection>
  </div>
}

function LoreFields({ item, set }: { item: LoreEntry; set: (item: LoreEntry) => void }) {
  // Keep the separator visible while typing the next keyword.
  const [keys, setKeys] = useState(item.keys.join('，'))
  return <div className="edit-fields">
    <Field label="条目标题" value={item.title} onChange={title => set({ ...item, title })} />
    <Field label="触发词" value={keys} placeholder="多个词用逗号分隔" onChange={value => {
      setKeys(value)
      set({ ...item, keys: value.split(/[,，\n]/).map(key => key.trim()).filter(Boolean) })
    }} />
    <Field label="设定内容" value={item.content} rows={7} onChange={content => set({ ...item, content })} />
    <label className="edit-checkbox"><input type="checkbox" checked={item.enabled} onChange={event => set({ ...item, enabled: event.target.checked })} />在故事中启用此条目</label>
  </div>
}

function reordered<T>(items: T[], index: number, offset: number) {
  const next = [...items]
  const destination = index + offset
  const value = next[index]
  next[index] = next[destination]
  next[destination] = value
  return next
}

function characterThumbnail(character: Character) {
  return character.portraitType === 'gif' ? character.gifUrl || character.portraitUrl : character.portraitUrl
}

function libraryThumbnail(entry: Scene | Character | LoreEntry) {
  if ('portraitUrl' in entry) return characterThumbnail(entry)
  if (!('backgroundUrl' in entry)) return ''
  const cg = entry.visualMode === 'cg'
  const base = cg ? entry.cgUrl : entry.backgroundUrl
  const variants = cg ? entry.phaseCgs : entry.phaseBackgrounds
  return base || Object.values(variants ?? {}).find(Boolean)
}

function SceneArt({ item, set, extra }: { item: Scene; set: (item: Scene) => void; extra: ArtActions }) {
  const [phase, setPhase] = useState<'default' | GamePhase>('default')
  const cg = item.visualMode === 'cg'
  const label = cg ? '场景 CG' : '场景背景'
  const baseKey = cg ? 'cgUrl' : 'backgroundUrl'
  const variantsKey = cg ? 'phaseCgs' : 'phaseBackgrounds'
  const base = item[baseKey] ?? ''
  const url = phase === 'default' ? base : item[variantsKey]?.[phase] ?? ''
  function updateImage(value: string) {
    if (phase === 'default') return set({ ...item, [baseKey]: value })
    const variants = { ...item[variantsKey] }
    if (value) variants[phase] = value
    else delete variants[phase]
    set({ ...item, [variantsKey]: Object.keys(variants).length ? variants : undefined })
  }
  return <Subsection title="舞台画面">
    <div className="edit-two">
      <label className="edit-field"><span>画面模式</span>
        <select value={item.visualMode ?? 'layered'} onChange={event => {
          set({ ...item, visualMode: event.target.value as Scene['visualMode'] })
          setPhase('default')
        }}>
          <option value="layered">背景 + 角色立绘</option><option value="cg">整张 CG</option>
        </select>
      </label>
      <label className="edit-field"><span>{cg ? 'CG 时段' : '背景时段'}</span>
        <select value={phase} onChange={event => setPhase(event.target.value as typeof phase)}>
          <option value="default">{cg ? '默认 CG' : '默认背景'}</option><option value="dawn">清晨</option><option value="day">白昼</option>
          <option value="dusk">黄昏</option><option value="night">夜晚</option>
        </select>
      </label>
    </div>
    <ImageField label={label} url={url} defaultUrl={base} onUrl={updateImage} onUpload={extra.onUpload} />
    {phase === 'default'
      ? <ArtGeneration label={label} prompt={item.backgroundPrompt} onPrompt={backgroundPrompt => set({ ...item, backgroundPrompt })} onAI={extra.onAI} onGenerate={extra.onGenerate} />
      : !url && <span className="edit-hint">此时段使用{cg ? '默认 CG' : '默认背景'}。</span>}
  </Subsection>
}

function CastFields({ item, set, characters }: { item: Scene; set: (item: Scene) => void; characters: Character[] }) {
  const cast = getSceneCastIds(item)
  const available = characters.filter(character => !cast.includes(character.id))
  const updateCast = (castIds: string[]) => set({ ...item, castIds, portraitCharacterId: castIds[0] })
  return <Subsection title="出场角色">
    {cast.length > 0 && <ol className="edit-cast">
      {cast.map((id, index) => {
        const character = characters.find(person => person.id === id)
        const name = character?.name ?? '已移除的角色'
        const image = character && characterThumbnail(character)
        return <li key={id}><div className="edit-cast-row">
          {image ? <img className="lib-thumb" src={image} alt="" /> : <span className="lib-thumb"><UsersRound size={15} /></span>}
          <span className="edit-cast-name">{name}</span>
          <div className="line-actions">
            <button type="button" className="edit-icon" title={'上移' + name} aria-label={'上移' + name} disabled={index === 0} onClick={() => updateCast(reordered(cast, index, -1))}><ArrowUp size={13} /></button>
            <button type="button" className="edit-icon" title={'下移' + name} aria-label={'下移' + name} disabled={index === cast.length - 1} onClick={() => updateCast(reordered(cast, index, 1))}><ArrowDown size={13} /></button>
            <button type="button" className="edit-icon" title={'移出' + name} aria-label={'移出' + name} onClick={() => updateCast(cast.filter(member => member !== id))}><X size={14} /></button>
          </div>
        </div></li>
      })}
    </ol>}
    <div className="edit-two">
      <label className="edit-field"><span>添加出场角色</span>
        <select value="" disabled={!available.length} onChange={event => { if (event.target.value) updateCast([...cast, event.target.value]) }}>
          <option value="">{!characters.length ? '请先创建角色卡' : available.length ? '选择角色…' : '所有角色均已加入'}</option>
          {available.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
        </select>
      </label>
      {item.visualMode !== 'cg' && <label className="edit-field"><span>立绘展示</span>
        <select value={item.castMode ?? 'together'} onChange={event => set({ ...item, castMode: event.target.value as Scene['castMode'] })}>
          <option value="together">按出场顺序同屏</option><option value="speaking">按对白轮流展示</option>
        </select>
      </label>}
    </div>
  </Subsection>
}

function SceneFields({ item, set, project, onDialogueAI, extra }: { item: Scene; set: (item: Scene) => void; project: Project; onDialogueAI: () => void; extra: ArtActions }) {
  const updateLine = (index: number, patch: Partial<Dialogue>) =>
    set({ ...item, dialogue: item.dialogue.map((line, i) => i === index ? { ...line, ...patch } : line) })
  function bindLine(index: number, value: string) {
    if (value === '__narration__') return updateLine(index, { characterId: undefined, speaker: '旁白' })
    const actor = project.characters.find(character => character.id === value)
    if (actor) updateLine(index, { characterId: actor.id, speaker: actor.name })
    else updateLine(index, { characterId: undefined })
  }
  return <div className="edit-fields">
    <div className="edit-two">
      <Field label="场景名称" value={item.title} onChange={title => set({ ...item, title })} />
      <Field label="地点" value={item.location} onChange={location => set({ ...item, location })} />
    </div>
    <Field label="场景梗概" rows={3} value={item.summary} onChange={summary => set({ ...item, summary })} />
    <SceneArt item={item} set={set} extra={extra} />
    <CastFields item={item} set={set} characters={project.characters} />
    <Subsection title="场景对话" action={<AIButton label="AI 编写对话" onClick={onDialogueAI} />}>
      <datalist id="edit-speakers"><option value="旁白" />{project.characters.map(character => <option key={character.id} value={character.name} />)}</datalist>
      {item.dialogue.map((entry, index) => <div className="edit-dialogue" key={index}>
        <div className="edit-speaker-fields">
          <label className="edit-field"><span>绑定角色</span>
            <select aria-label={`第 ${index + 1} 句绑定角色`} value={entry.characterId ?? (entry.speaker === '旁白' ? '__narration__' : '')}
              onChange={event => bindLine(index, event.target.value)}>
              <option value="">按显示名匹配</option><option value="__narration__">旁白</option>
              {project.characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
            </select>
          </label>
          <label className="edit-field"><span>显示名</span>
            <input aria-label={`第 ${index + 1} 句发言者`} list={entry.characterId ? undefined : 'edit-speakers'} placeholder="旁白 / 角色别名" value={entry.speaker} onChange={event => {
              const speaker = event.target.value
              updateLine(index, { speaker, characterId: speaker.trim() === '旁白' ? undefined : entry.characterId })
            }} />
          </label>
        </div>
        <textarea aria-label={`第 ${index + 1} 句台词`} rows={3} placeholder="台词或旁白" value={entry.text} onChange={event => updateLine(index, { text: event.target.value })} />
        <div className="line-actions">
          <button type="button" title="上移台词" aria-label="上移台词" className="edit-icon" disabled={!index} onClick={() => set({ ...item, dialogue: reordered(item.dialogue, index, -1) })}><ArrowUp size={13} /></button>
          <button type="button" title="下移台词" aria-label="下移台词" className="edit-icon" disabled={index === item.dialogue.length - 1} onClick={() => set({ ...item, dialogue: reordered(item.dialogue, index, 1) })}><ArrowDown size={13} /></button>
          <button type="button" title="删除台词" aria-label="删除台词" className="edit-icon" onClick={() => set({ ...item, dialogue: item.dialogue.filter((_, i) => i !== index) })}><X size={14} /></button>
        </div>
      </div>)}
      <div><button type="button" className="edit-btn" onClick={() => set({ ...item, dialogue: [...item.dialogue, { speaker: '旁白', text: '' }] })}><Plus size={14} />添加台词</button></div>
    </Subsection>
    <Subsection title="分支选项">
      {item.choices.map((choice, index) => <div className="edit-choice" key={index}>
        <input value={choice.text} aria-label={`选项 ${index + 1}`} placeholder="玩家可以选择的行动" onChange={event => set({ ...item, choices: item.choices.map((entry, i) => i === index ? { ...entry, text: event.target.value } : entry) })} />
        <select value={choice.targetSceneId ?? ''} aria-label={`选项 ${index + 1} 的目标场景`} onChange={event => set({ ...item, choices: item.choices.map((entry, i) => i === index ? { ...entry, targetSceneId: event.target.value || undefined } : entry) })}>
          <option value="">自由续写</option>{project.scenes.map(scene => <option key={scene.id} value={scene.id}>{scene.title}</option>)}
        </select>
        <button type="button" title="删除选项" aria-label="删除选项" className="edit-icon" onClick={() => set({ ...item, choices: item.choices.filter((_, i) => i !== index) })}><X size={14} /></button>
      </div>)}
      <div><button type="button" className="edit-btn" onClick={() => set({ ...item, choices: [...item.choices, { text: '' }] })}><Plus size={14} />添加选项</button></div>
    </Subsection>
  </div>
}

function itemName(draft: Draft) { return draft.kind === 'characters' ? draft.item.name : draft.item.title }

export default function Studio({ project, onProject, initialItemId, initialTab: tab = 'project', onDirtyChange, modelConnected, onOpenModelSettings }: Props) {
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(project, tab, initialItemId))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [aiKind, setAIKind] = useState<AIKind | null>(null)
  const [instruction, setInstruction] = useState('')
  const [revision, setRevision] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  const instructionField = useRef<HTMLTextAreaElement>(null)
  const base = '/projects/' + project.id
  const itemId = draft && draft.kind !== 'project' ? draft.item.id : undefined
  const existing = draft && (draft.kind === 'project' || project[draft.kind].some(item => item.id === itemId))
  const creatingWithAI = tab !== 'project' && !existing && aiKind === primaryAI[tab]

  const aiTarget = aiKind === 'background' && draft?.kind === 'scenes' && draft.item.visualMode === 'cg'
    ? '场景 CG' : aiKind === 'portrait' && draft?.kind === 'characters' && draft.item.portraitType && draft.item.portraitType !== 'image'
      ? '备用静态立绘' : aiKind && aiNames[aiKind]

  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => { if (dirty) onDirtyChange?.(false) }
  }, [dirty, onDirtyChange])

  function select(value: Draft | null) {
    setDraft(value); setDirty(false); setAIKind(null); setInstruction(''); setError(''); setNotice(''); setRevision(n => n + 1)
  }
  const allowLeave = () => !dirty || window.confirm('放弃尚未保存的编辑？')
  function change(value: Draft) { setDraft(value); setDirty(true); setNotice('') }
  function showAI(kind: AIKind) {
    setAIKind(kind)
    if (kind !== aiKind) setInstruction('')
    setTimeout(() => instructionField.current?.focus(), 0)
  }
  function apply(result: Project, id?: string) {
    onProject(result)
    select(readDraft(result, tab, id))
  }
  async function run(label: string, action: () => Promise<void>) {
    setBusy(label); setError(''); setNotice('')
    try { await action() }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }
  async function persist() {
    if (!draft) throw new Error('请先选择编辑内容')
    if (!itemName(draft).trim()) throw new Error('请填写名称后再保存')
    if (draft.kind === 'scenes' && draft.item.choices.some(choice => !choice.text.trim())) throw new Error('请填写每个分支选项的行动文字')
    if (draft.kind === 'project') {
      const { startTime, minutesPerTurn } = draft.item
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) throw new Error('请选择有效的开场时间')
      const [hours, minutes] = startTime.split(':').map(Number)
      const startMinutes = hours * 60 + minutes
      const step = Number(minutesPerTurn)
      if (!minutesPerTurn.trim() || !Number.isSafeInteger(step) || step < 0) throw new Error('每次行动的推进分钟数须为非负整数')
      const current = project.timeSettings ?? DEFAULT_TIME_SETTINGS
      const changes: Partial<Pick<Project, 'title' | 'worldview' | 'synopsis' | 'timeSettings'>> = {}
      if (startMinutes !== current.startMinutes || step !== current.minutesPerTurn) {
        changes.timeSettings = { startMinutes, minutesPerTurn: step }
      }
      for (const field of ['title', 'synopsis', 'worldview'] as const) {
        if (draft.item[field] !== project[field]) changes[field] = draft.item[field]
      }
      return api<Project>(base, 'PATCH', changes)
    }
    return api<Project>(base + '/items/' + draft.kind + '/' + draft.item.id, 'PUT', { item: draft.item })
  }
  function save() {
    void run('正在保存…', async () => { apply(await persist(), itemId); setNotice('已保存') })
  }
  async function saveBeforeRequest() {
    if (!dirty && existing) return project
    const result = await persist()
    onProject(result); setDirty(false)
    return result
  }
  function generate() {
    if (!aiKind || !instruction.trim()) return
    void run('AI 正在创作…', async () => {
      const create = creatingWithAI && !dirty
      const before = create ? project : await saveBeforeRequest()
      const result = await api<Project>(base + '/ai', 'POST', { kind: aiKind, itemId: create ? undefined : itemId, instruction: instruction.trim() })
      const id = create ? result[tab].find(item => !before[tab].some(old => old.id === item.id))?.id : itemId
      apply(result, id)
      setNotice(creatingWithAI ? '已新建' + aiTarget : aiTarget + '修改已保存')
    })
  }
  function renderImage(kind: 'portrait' | 'background') {
    void run('正在生成图片…', async () => {
      await saveBeforeRequest()
      apply(await api<Project>(base + '/image', 'POST', { kind, itemId }), itemId)
      setNotice('图片已保存')
    })
  }
  function uploadArt(file: File, applyUrl: (url: string) => void) {
    void run('正在读取图片…', async () => {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('无法读取所选图片'))
        reader.readAsDataURL(file)
      })
      applyUrl(url)
    })
  }
  function uploadModel(files: File[], applyUrl: (url: string) => void) {
    void run('正在导入模型目录…', async () => {
      const body = new FormData()
      for (const file of files) body.append('files', file, file.name)
      body.set('paths', JSON.stringify(files.map(file => file.webkitRelativePath || file.name)))
      const { modelUrl } = await api<{ modelUrl: string }>('/assets/live2d', 'POST', body)
      applyUrl(modelUrl)
      setNotice('模型目录已导入，请保存角色卡以使用此模型。')
    })
  }
  function remove() {
    if (!draft || draft.kind === 'project' || !window.confirm('删除「' + itemName(draft) + '」？')) return
    void run('正在删除…', async () => { apply(await api<Project>(base + '/items/' + tab + '/' + itemId, 'DELETE')); setNotice('已删除') })
  }
  function importFile(event: ChangeEvent<HTMLInputElement>) {
    const upload = event.target.files?.[0]
    event.target.value = ''
    if (!upload) return
    const body = new FormData()
    body.set('file', upload)
    void run('正在导入…', async () => {
      const result = await api<Project>(base + '/import', 'POST', body)
      const character = result.characters.find(entry => !project.characters.some(old => old.id === entry.id))
      const addedLore = result.lore.filter(entry => !project.lore.some(old => old.id === entry.id))
      const importedId = tab === 'characters' ? character?.id : tab === 'lore' ? addedLore[0]?.id : undefined
      apply(result, importedId ?? itemId)
      setNotice([character && '已添加角色卡「' + character.name + '」', addedLore.length > 0 && '已向世界书导入 ' + addedLore.length + ' 个条目'].filter(Boolean).join('，') || '导入完成')
    })
  }

  function createItem(withAI = false) {
    if (tab === 'project' || !allowLeave()) return
    select(newDraft(tab))
    if (withAI) showAI(primaryAI[tab])
  }
  const ListIcon = icons[tab]
  return <div className="studio">
    <fieldset className="studio-controls" disabled={Boolean(busy)}>
      <div className="studio-heading"><h1>{pageTitles[tab]}</h1><div className="edit-actions">
        <input type="file" accept=".json,.png,application/json,image/png" hidden ref={file} onChange={importFile} />
        <button type="button" className="edit-btn" onClick={() => { if (allowLeave()) file.current?.click() }}><Upload size={15} />导入 SillyTavern 文件</button>
      </div></div>
      <div className={tab === 'project' ? '' : 'studio-layout'}>
        {tab !== 'project' && <aside className="studio-panel">
          <div className="lib-heading"><h2>{names[tab]} · {project[tab].length}</h2><button title={'新建' + names[tab]} aria-label={'新建' + names[tab]} className="edit-icon" type="button" onClick={() => createItem()}><Plus size={17} /></button></div>
          <div className="lib-items">{project[tab].map(entry => {
            const image = libraryThumbnail(entry)
            return <button className={'lib-item' + (entry.id === itemId ? ' selected' : '')} type="button" key={entry.id} onClick={() => { if (itemId !== entry.id && allowLeave()) select(readDraft(project, tab, entry.id)) }}>
              {image ? <img className="lib-thumb" src={image} alt="" /> : <span className="lib-thumb"><ListIcon size={17} /></span>}
              <span className="lib-name">{'name' in entry ? entry.name : entry.title}</span>
            </button>
          })}{!project[tab].length && <p className="lib-empty">暂无{names[tab]}</p>}</div>
          <div className="lib-create"><AIButton label={'AI 新建' + names[tab]} onClick={() => createItem(true)} /></div>
        </aside>}
        <article className={'edit-form' + (tab === 'project' ? ' project-form' : '') + (!draft ? ' studio-empty' : '')}>
          {error && <p className="edit-error" role="alert">{error}</p>}
          {(notice || busy) && <p className="edit-notice" role="status">{busy || notice}</p>}
          {!draft ? <><h2>创建第一个{names[tab]}</h2><button type="button" className="edit-btn primary" onClick={() => createItem()}><Plus size={15} />新建{names[tab]}</button></> : <>
            <div className="edit-form-heading"><h2>{draft.kind === 'project' ? '作品设定' : itemName(draft) || '未命名'}</h2>
              {tab !== 'project' && <AIButton label={'让 AI ' + (existing ? '修改' : '编写') + names[tab]} onClick={() => showAI(primaryAI[tab])} />}
            </div>
            {aiKind && <section className="ai-box">
              <label className="edit-field"><span>{creatingWithAI ? '新建' : '修改'}{aiTarget}的要求</span>
                <textarea rows={3} ref={instructionField} value={instruction} placeholder={creatingWithAI ? createExamples[tab] : editExamples[aiKind]} onChange={event => setInstruction(event.target.value)} />
              </label>
              <div className="ai-run"><span className="edit-hint">{!modelConnected ? '连接语言模型后即可提交这条要求。'
                : aiKind === 'portrait' || aiKind === 'background' ? '保存画面提示词，已接入生图服务时同时更新图片' : '当前编辑与生成结果会保存到作品'}</span>
                <button type="button" className="edit-btn" onClick={() => setAIKind(null)}>取消</button>
                {modelConnected
                  ? <button type="button" className="edit-btn primary" disabled={!instruction.trim()} onClick={generate}><Sparkles size={14} />{creatingWithAI ? '生成并保存' : '修改并保存'}</button>
                  : <button type="button" className="edit-btn primary" onClick={onOpenModelSettings}>连接模型</button>}
              </div>
            </section>}
            {draft.kind === 'project' && <div className="edit-fields">
              <Field label="作品名称" value={draft.item.title} onChange={title => change({ ...draft, item: { ...draft.item, title } })} />
              <Field label="全局世界观" rows={5} value={draft.item.worldview} placeholder="写下故事的时代、社会秩序和贯穿全篇的世界规则。"
                action={<AIButton label="让 AI 修改世界观" onClick={() => showAI('worldview')} />}
                onChange={worldview => change({ ...draft, item: { ...draft.item, worldview } })} />
              <Field label="剧情大纲" rows={7} value={draft.item.synopsis} action={<AIButton label="让 AI 修改剧情大纲" onClick={() => showAI('plot')} />}
                onChange={synopsis => change({ ...draft, item: { ...draft.item, synopsis } })} />
              <Subsection title="游戏时间">
                <div className="edit-two edit-time">
                  <label className="edit-field"><span>开场时间</span>
                    <input type="time" required step={60} value={draft.item.startTime}
                      onChange={event => change({ ...draft, item: { ...draft.item, startTime: event.target.value } })} />
                  </label>
                  <label className="edit-field"><span>每次行动推进（分钟）</span>
                    <input type="number" required min={0} step={1} value={draft.item.minutesPerTurn}
                      onChange={event => change({ ...draft, item: { ...draft.item, minutesPerTurn: event.target.value } })} />
                  </label>
                </div>
                <span className="edit-hint">开场时间在重新开始时生效。每次行动推进 0 分钟时，可在舞台手动调时。</span>
              </Subsection>
            </div>}
            {draft.kind === 'characters' && <CharacterFields key={draft.item.id} onUploadModel={uploadModel} item={draft.item} set={item => change({ ...draft, item })} extra={{ onAI: () => showAI('portrait'), onGenerate: () => renderImage('portrait'), onUpload: uploadArt }} />}
            {draft.kind === 'lore' && <LoreFields key={revision} item={draft.item} set={item => change({ ...draft, item })} />}
            {draft.kind === 'scenes' && <SceneFields key={draft.item.id} item={draft.item} set={item => change({ ...draft, item })} project={project} onDialogueAI={() => showAI('dialogue')} extra={{ onAI: () => showAI('background'), onGenerate: () => renderImage('background'), onUpload: uploadArt }} />}
            <div className="edit-footer">
              <div>{tab !== 'project' && existing && <button type="button" className="edit-btn danger" onClick={remove}><Trash2 size={14} />删除{names[tab]}</button>}</div>
              <div className="edit-actions">{dirty && <span className="edit-dirty">尚未保存</span>}
                <button type="button" className="edit-btn primary" disabled={!!existing && !dirty} onClick={save}><Save size={15} />保存{names[tab]}</button>
              </div>
            </div>
          </>}
        </article>
      </div>
    </fieldset>
  </div>
}
