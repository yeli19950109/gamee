import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw, Sparkles, Upload } from 'lucide-react'
import { getCurrentMinutes, getGameTime, getSceneCg, resolveDialogueBoxStyle, type Dialogue, type DialogueBoxBackground, type DialogueBoxSettings, type DialogueBoxStyle, type Project } from '@galgame/shared'
import DialogueBox from './DialogueBox'
import './dialogue-box-editor.css'

const defaults: DialogueBoxSettings = { mode: 'shared', base: {}, characters: {} }
const colors = [
  { key: 'backgroundColor', name: '背景底色', initial: '#28202c' },
  { key: 'textColor', name: '正文颜色', initial: '#fffaf7' },
  { key: 'nameColor', name: '发言人颜色', initial: '#e7c8ad' },
  { key: 'borderColor', name: '边框颜色', initial: '#ead4d9' },
] as const
const fonts = { serif: '衬线', sans: '无衬线', mono: '等宽' } as const
const positions = { top: '顶部', center: '中央', bottom: '底部' } as const
const fits = { cover: '裁切铺满', contain: '完整显示', stretch: '拉伸填满' } as const

type Props = {
  project: Project
  value?: DialogueBoxSettings
  targetId?: string
  onTarget: (id: string) => void
  onChange: (settings: DialogueBoxSettings) => void
  onUpload: (file: File, apply: (background: DialogueBoxBackground) => void) => void
  onAI: () => void
  aiPanel: ReactNode
}

function ResetField({ name, reset }: { name: string; reset: () => void }) {
  return <button type="button" className="db-reset-field" aria-label={'重置' + name} title={'重置' + name} onClick={reset}><RotateCcw size={12} /></button>
}

function Slider({ label, value, effective, fallback, max, min, unit, empty, onChange }: {
  label: string; value?: number; effective?: number; fallback: number; min: number; max: number
  unit: string; empty: string; onChange: (n?: number) => void
}) {
  const id = useId()
  return <div className="db-control">
    <div className="db-label"><label htmlFor={id}>{label}</label>{value !== undefined && <ResetField name={label} reset={() => onChange(undefined)} />}</div>
    <div className="db-slider"><input type="range" id={id} min={min} max={max} step="1" value={effective ?? fallback}
      onChange={event => onChange(Number(event.target.value))} /><output htmlFor={id}>{effective == null ? empty : effective + unit}</output></div>
  </div>
}

function BoxPreview({ project, settings, targetId }: { project: Project; settings: DialogueBoxSettings; targetId?: string }) {
  const [sample, setSample] = useState(0)
  const actor = project.characters.find(item => item.id === targetId)
  const uniqueName = actor && project.characters.filter(person => person.name.trim() === actor.name.trim()).length === 1
  const samples = useMemo(() => project.scenes.flatMap(scene => scene.dialogue
    .filter(line => line.text.trim() && (!actor || (line.characterId ? line.characterId === actor.id
      : uniqueName && !/^(旁白|narrator|narration)$/i.test(line.speaker.trim()) && line.speaker.trim() === actor.name.trim())))
    .map(line => ({ line, scene }))), [project.scenes, actor, uniqueName])
  const index = Math.min(sample, Math.max(0, samples.length - 1))
  const selection = samples[index]
  const fallback: Dialogue = { speaker: actor?.name ?? '旁白', characterId: actor?.id, text: (actor ? actor.firstMessage : project.synopsis) || '在这里预览对白。' }
  const line = selection?.line ?? fallback
  const scene = selection?.scene
  const phase = getGameTime(getCurrentMinutes(project)).phase
  const image = scene?.visualMode === 'cg' ? getSceneCg(scene, phase) : scene?.phaseBackgrounds?.[phase] || scene?.backgroundUrl
  const appearance = actor
    ? resolveDialogueBoxStyle(settings, project.characters, { ...line, characterId: actor.id })
    : settings.base
  return <div className="db-preview">
    <div className="db-preview-header"><div><strong>对白预览</strong>
      <span className="db-scene-caption">{scene?.title ?? (actor?.firstMessage ? '角色开场白' : !actor && project.synopsis ? '剧情大纲' : '示例')}</span></div>
      {samples.length > 1 && <div className="db-preview-nav">
        <button className="edit-icon" type="button" aria-label="预览上一句" disabled={index === 0} onClick={() => setSample(index - 1)}><ChevronLeft size={14} /></button>
        <span>{index + 1} / {samples.length}</span>
        <button className="edit-icon" type="button" aria-label="预览下一句" disabled={index >= samples.length - 1} onClick={() => setSample(index + 1)}><ChevronRight size={14} /></button>
      </div>}
    </div>
    <div className="dialogue-box-preview" data-position={appearance.position ?? 'bottom'} data-phase={phase}>
      {image && <img className="db-preview-scene" src={image} alt="" />}
      <DialogueBox appearance={appearance} speaker={line.speaker || '旁白'} text={line.text} />
    </div>
  </div>
}

export default function DialogueBoxEditor({ project, value = defaults, targetId, onTarget, onChange, onUpload, onAI, aiPanel }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const colorId = useId()
  const actor = value.mode === 'character' ? project.characters.find(person => person.id === targetId) : undefined
  const style = actor ? (Object.hasOwn(value.characters, actor.id) ? value.characters[actor.id] : {}) : value.base
  const effective = actor ? { ...value.base, ...style } : style
  const source = style.background === null ? 'none' : style.background?.type ?? 'inherit'
  const inherited = actor ? '沿用默认样式' : '使用舞台默认值'

  function replace(next: DialogueBoxStyle) {
    if (!actor) { onChange({ ...value, base: next }); return }
    const characters = { ...value.characters, [actor.id]: next }
    if (!Object.keys(next).length) delete characters[actor.id]
    onChange({ ...value, characters })
  }
  function patch(fields: Partial<DialogueBoxStyle>) {
    replace(Object.fromEntries(Object.entries({ ...style, ...fields }).filter(([, setting]) => setting !== undefined)))
  }
  return <section className="edit-subsection db-editor" aria-label="对白框样式">
    <div className="edit-subhead"><h3>对白框样式</h3>
      <button className="edit-btn ai" type="button" onClick={onAI}><Sparkles size={14} />让 AI 设计对白框</button>
    </div>
    <div className="edit-two">
      <label className="edit-field"><span>对白框模式</span>
        <select value={value.mode} onChange={event => {
          onTarget('')
          onChange({ ...value, mode: event.target.value as DialogueBoxSettings['mode'] })
        }}>
          <option value="shared">所有人共用</option><option value="character">按角色覆盖</option>
        </select>
      </label>
      {value.mode === 'character' && <label className="edit-field"><span>编辑目标</span>
        <select value={actor?.id ?? ''} onChange={event => onTarget(event.target.value)}>
          <option value="">默认对白框（含旁白）</option>
          {project.characters.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </label>}
    </div>
    {actor && <p className="edit-hint db-inheritance">未覆盖的项目沿用默认对白框。</p>}
    {aiPanel}
    <BoxPreview key={actor?.id ?? ''} project={project} settings={value} targetId={actor?.id} />
    <div className="db-palette">
      {colors.map(({ key, name, initial }) => <div className="db-control" key={key}>
        <div className="db-label"><label htmlFor={colorId + key}>{name}</label>{style[key] && <ResetField name={name} reset={() => patch({ [key]: undefined })} />}</div>
        <div className="db-swatch"><input type="color" id={colorId + key} value={effective[key] ?? initial} onChange={event => patch({ [key]: event.target.value })} />
          <small>{effective[key] ?? '随舞台'}</small></div>
      </div>)}
    </div>
    <div className="db-metrics">
      <label className="edit-field"><span>舞台位置</span>
        <select value={style.position ?? ''} onChange={event => patch({ position: event.target.value as DialogueBoxStyle['position'] || undefined })}>
          <option value="">{inherited} · {positions[actor ? value.base.position ?? 'bottom' : 'bottom']}</option>
          {Object.entries(positions).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </select>
      </label>
      <label className="edit-field"><span>正文字体</span>
        <select value={style.fontFamily ?? ''} onChange={event => patch({ fontFamily: event.target.value as DialogueBoxStyle['fontFamily'] || undefined })}>
          <option value="">{inherited}{actor && value.base.fontFamily ? ' · ' + fonts[value.base.fontFamily] : ''}</option>
          {Object.entries(fonts).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </select>
      </label>
      <Slider label="正文字号" min={14} max={36} unit=" px" empty="自适应" fallback={20} effective={effective.fontSize} value={style.fontSize} onChange={fontSize => patch({ fontSize })} />
      <Slider label="圆角半径" min={0} max={32} unit=" px" empty="随舞台" fallback={15} effective={effective.borderRadius} value={style.borderRadius} onChange={borderRadius => patch({ borderRadius })} />
      <Slider label="背景不透明度" min={0} max={100} unit="%" empty="随舞台" fallback={100}
        value={style.opacity} effective={effective.opacity == null ? undefined : Math.round(effective.opacity * 100)} onChange={n => patch({ opacity: n == null ? undefined : n / 100 })} />
    </div>
    <div className="db-art">
      <div className="db-art-head">
        <label className="edit-field"><span>背景素材</span>
          <select value={source} onChange={event => {
            const next = event.target.value
            if (next === 'inherit') patch({ background: undefined })
            else if (next === 'none') patch({ background: null })
            else patch({ background: { type: next as 'image' | 'svg', value: '' } })
          }}>
            <option value="inherit">{actor ? '沿用默认背景' : '引擎默认背景'}</option>
            <option value="none">无背景图</option>
            <option value="image">图片或 SVG 地址</option>
            <option value="svg">SVG 源码</option>
          </select>
        </label>
        <input hidden type="file" ref={file} aria-label="上传对白框背景素材" accept="image/*,.svg" onChange={event => {
          const asset = event.target.files?.[0]
          event.target.value = ''
          if (asset) onUpload(asset, background => patch({ background }))
        }} />
        <button className="edit-btn" type="button" onClick={() => file.current?.click()}><Upload size={14} />上传图片 / SVG</button>
      </div>
      {style.background?.type === 'image' && <label className="edit-field"><span>对白框背景地址</span>
        <input value={style.background.value.startsWith('data:') ? '' : style.background.value}
          placeholder={style.background.value.startsWith('data:') ? '已嵌入图片，填写新地址可替换' : 'https://… 或 /art/…'}
          onChange={event => patch({ background: { type: 'image', value: event.target.value } })} />
      </label>}
      {style.background?.type === 'svg' && <label className="edit-field"><span>SVG 源码</span>
        <textarea className="db-svg" rows={5} spellCheck={false} value={style.background.value} placeholder={'<svg xmlns="http://www.w3.org/2000/svg" …>…</svg>'}
          onChange={event => patch({ background: { type: 'svg', value: event.target.value } })} />
      </label>}
      {effective.background && <div className="db-art-head">
        <label className="edit-field"><span>背景适配</span>
          <select value={style.imageFit ?? ''} onChange={event => patch({ imageFit: event.target.value as DialogueBoxStyle['imageFit'] || undefined })}>
            <option value="">{inherited}{actor && value.base.imageFit ? ' · ' + fits[value.base.imageFit] : ''}</option>
            {Object.entries(fits).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
        </label>
        <button type="button" className="edit-btn" onClick={() => patch({ background: null })}>移除背景图</button>
      </div>}
    </div>
    <div><button type="button" className="edit-btn" disabled={!Object.keys(style).length} onClick={() => replace({})}><RotateCcw size={13} />
      {actor ? '清除角色覆盖' : '重置默认对白框'}</button></div>
  </section>
}
