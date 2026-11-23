import { useRef, useState, type ReactNode } from 'react'
import { Plus, RefreshCw, Trash2, Upload } from 'lucide-react'
import type { Character, Live2DCatalog, PortraitExpression, PortraitLook, PortraitMedia } from '@galgame/shared'
import Live2DPortrait from './Live2DPortrait'
import { Field, ImageField, type UploadArt } from './StudioFields'

export type ModelActions = {
  upload: (files: File[], apply: (url: string, catalog: Live2DCatalog) => void) => void
  read: (url: string, apply: (catalog: Live2DCatalog) => void) => void
}

type Props = {
  actor: Character
  onChange: (actor: Character) => void
  onUploadArt: UploadArt
  models: ModelActions
  children: ReactNode
}

function ExpressionLibrary({ expressions, onChange, onUpload }: {
  expressions: PortraitExpression[]
  onChange: (entries: PortraitExpression[]) => void
  onUpload: UploadArt
}) {
  const [selectedId, setSelectedId] = useState('')
  const entry = expressions.find(item => item.id === selectedId) ?? expressions[0]
  function add() {
    const expression = { id: crypto.randomUUID(), name: '新表情', url: '' }
    onChange([...expressions, expression])
    setSelectedId(expression.id)
  }
  function patch(fields: Partial<Pick<PortraitExpression, 'name' | 'url'>>) {
    onChange(expressions.map(item => item.id === entry.id ? { ...item, ...fields } : item))
  }
  return <section className="look-expressions">
    <div className="edit-subhead"><h4>表情差分</h4>
      <button type="button" className="edit-btn" onClick={add}><Plus size={14} />添加差分</button>
    </div>
    {entry && <>
      <div className="edit-two"><label className="edit-field"><span>编辑差分</span>
        <select value={entry.id} onChange={event => setSelectedId(event.target.value)}>
          {expressions.map(option => <option key={option.id} value={option.id}>{option.name || '未命名差分'}</option>)}
        </select>
      </label>
      <Field label="差分名称" value={entry.name} onChange={name => patch({ name })} /></div>
      <ImageField label="差分图片" url={entry.url} onUrl={url => patch({ url })} onUpload={onUpload} />
      <div><button type="button" className="edit-btn danger" onClick={() => onChange(expressions.filter(item => item.id !== entry.id))}><Trash2 size={13} />删除差分</button></div>
    </>}
  </section>
}

function ModelField({ media, name, onChange, models }: {
  media: PortraitMedia; name: string; onChange: (patch: Partial<PortraitMedia>) => void; models: ModelActions
}) {
  const folder = useRef<HTMLInputElement>(null)
  const [previewURL, setPreviewURL] = useState('')
  const [expression, setExpression] = useState('')
  const [motionIndex, setMotionIndex] = useState('')
  const [playCount, setPlayCount] = useState(0)
  const url = media.live2dModelUrl ?? ''
  const catalog = media.live2dCatalog
  const previewing = Boolean(url.trim() && url === previewURL)
  function resetPreview() {
    setExpression('')
    setMotionIndex('')
    setPlayCount(0)
  }
  return <>
    <Field label="Live2D 模型地址" value={url} placeholder="https://…/character.model3.json" onChange={value => {
      resetPreview()
      setPreviewURL('')
      onChange({ live2dModelUrl: value, live2dCatalog: undefined })
    }} />
    <div className="art-editor-tools">
      <input type="file" hidden multiple {...{ webkitdirectory: '' }} ref={folder} aria-label="选择 Live2D 模型目录" onChange={event => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        if (files.length) models.upload(files, (modelUrl, imported) => {
          resetPreview()
          onChange({ live2dModelUrl: modelUrl, live2dCatalog: imported })
          setPreviewURL(modelUrl)
        })
      }} />
      <button type="button" className="edit-btn" onClick={() => folder.current?.click()}><Upload size={13} />导入模型目录</button>
      <button type="button" className="edit-btn" disabled={!url.trim()} onClick={() => models.read(url.trim(), next => {
        resetPreview()
        onChange({ live2dModelUrl: url.trim(), live2dCatalog: next })
      })}><RefreshCw size={13} />读取动作与表情</button>
      <button className="edit-btn" type="button" disabled={!url.trim()} onClick={() => setPreviewURL(previewing ? '' : url)}>
        {previewing ? '关闭模型预览' : '预览模型'}
      </button>
    </div>
    {catalog && <details className="look-catalog">
      <summary>模型清单 · {catalog.motions.length} 个动作 · {catalog.expressions.length} 个表情</summary>
      <dl><dt>动作</dt><dd>{catalog.motions.map(motion => (motion.group || '默认组') + ' [' + motion.index + ']').join('、') || '无'}</dd>
        <dt>表情</dt><dd>{catalog.expressions.join('、') || '无'}</dd></dl>
    </details>}
    {previewing && <>
      <div className="edit-model-preview"><Live2DPortrait src={url} name={name} fallbackUrl={media.portraitUrl || undefined}
        expression={expression} motion={motionIndex === '' ? undefined : catalog?.motions[Number(motionIndex)]} cueKey={String(playCount)} /></div>
      {catalog && <div className="edit-two">
        <label className="edit-field"><span>预览表情</span>
          <select value={expression} onChange={event => setExpression(event.target.value)}>
            <option value="">默认表情</option>{catalog.expressions.map(id => <option value={id} key={id}>{id}</option>)}
          </select>
        </label>
        <label className="edit-field"><span>预览动作</span>
          <select value={motionIndex} onChange={event => { setMotionIndex(event.target.value); setPlayCount(n => n + 1) }}>
            <option value="">无动作</option>{catalog.motions.map((motion, index) => <option key={index} value={index}>{motion.group || '默认组'} [{motion.index}]</option>)}
          </select>
        </label>
      </div>}
      {motionIndex !== '' && <div><button type="button" className="edit-btn" onClick={() => setPlayCount(n => n + 1)}>重播动作</button></div>}
    </>}
  </>
}

export default function CharacterLooks({ actor, onChange, onUploadArt, models, children }: Props) {
  const [selectedId, setSelectedId] = useState('')
  const looks = actor.looks ?? []
  const selected = looks.find(look => look.id === selectedId)
  const media = selected ?? actor
  const type = media.portraitType ?? 'image'
  function changeMedia(patch: Partial<PortraitMedia>) {
    if (!selected) { onChange({ ...actor, ...patch }); return }
    const next = { ...selected, ...patch, portraitType: patch.portraitType ?? selected.portraitType }
    onChange({ ...actor, looks: looks.map(look => look.id === selected.id ? next : look) })
  }
  function addLook() {
    const look: PortraitLook = { id: crypto.randomUUID(), name: '新造型', portraitType: 'image', portraitUrl: '' }
    onChange({ ...actor, looks: [...looks, look] })
    setSelectedId(look.id)
  }
  return <>
    <div className="look-selector">
      <label className="edit-field"><span>编辑造型</span>
        <select value={selected?.id ?? ''} onChange={event => setSelectedId(event.target.value)}>
          <option value="">默认造型</option>{looks.map(look => <option value={look.id} key={look.id}>{look.name || '未命名造型'}</option>)}
        </select>
      </label>
      <button className="edit-btn" type="button" onClick={addLook}><Plus size={14} />新增造型</button>
    </div>
    {selected && <div className="look-selector">
      <Field label="造型名称" value={selected.name} onChange={name => onChange({ ...actor, looks: looks.map(look => look.id === selected.id ? { ...look, name } : look) })} />
      <button className="edit-btn danger" type="button" onClick={() => {
        onChange({ ...actor, looks: looks.filter(look => look.id !== selected.id) })
        setSelectedId('')
      }}><Trash2 size={13} />删除造型</button>
    </div>}
    <label className="edit-field"><span>立绘类型</span>
      <select value={type} onChange={event => changeMedia({ portraitType: event.target.value as PortraitLook['portraitType'] })}>
        <option value="image">静态图片</option><option value="gif">动态 GIF</option><option value="live2d">Live2D 模型</option>
      </select>
    </label>
    <div key={selected?.id ?? ''} className="look-media">
      {type === 'gif' && <ImageField label="GIF 立绘" url={media.gifUrl ?? ''} defaultUrl={media.portraitUrl} accept=".gif,image/gif"
        onUrl={gifUrl => changeMedia({ gifUrl })} onUpload={onUploadArt} />}
      {type === 'live2d' && <ModelField media={media} name={selected ? actor.name + ' · ' + selected.name : actor.name} onChange={changeMedia} models={models} />}
      <ImageField label={type === 'image' ? '静态立绘' : '备用静态立绘'} url={media.portraitUrl} onUrl={portraitUrl => changeMedia({ portraitUrl })} onUpload={onUploadArt} />
      {!selected && children}
      {type !== 'live2d' && <ExpressionLibrary expressions={media.imageExpressions ?? []} onChange={imageExpressions => changeMedia({ imageExpressions })} onUpload={onUploadArt} />}
    </div>
  </>
}
