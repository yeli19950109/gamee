import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { getSceneCast, resolvePerformance, type Character, type Dialogue, type PerformanceCue, type Scene } from '@galgame/shared'
import StagePlacementEditor, { hasStagePlacement } from './StagePlacementEditor'

type Props = {
  scene: Scene
  characters: Character[]
  lineIndex: number
  onChange: (cues: PerformanceCue[]) => void
}

// The empty option means inherit. The prefixed empty ID explicitly selects the default.
const overrideValue = (id: string | undefined) => id === undefined ? '' : 'id:' + id
const selectedId = (value: string) => value === '' ? undefined : value.slice(3)

function CueFields({ actor, dialogue, lineIndex, cue, set }: {
  actor: Character
  dialogue: Dialogue[]
  lineIndex: number
  cue: PerformanceCue
  set: (next: PerformanceCue) => void
}) {
  const before = resolvePerformance(actor, dialogue, lineIndex - 1)
  const { look, lookId } = resolvePerformance(actor, dialogue, lineIndex)
  const looks = actor.looks ?? []
  const inheritedLook = looks.find(item => item.id === before.lookId)?.name ?? '默认造型'
  const expressions = look.portraitType === 'live2d'
    ? (look.live2dCatalog?.expressions ?? []).map(id => ({ id, name: id }))
    : look.imageExpressions ?? []
  const inheritedExpressionId = lookId === before.lookId ? before.expressionId : ''
  const inheritedExpression = expressions.find(entry => entry.id === inheritedExpressionId)?.name ?? '默认表情'
  const motions = look.portraitType === 'live2d' ? look.live2dCatalog?.motions ?? [] : []
  const selectedMotion = cue.motion
  const motionIndex = selectedMotion ? motions.findIndex(motion => motion.group === selectedMotion.group && motion.index === selectedMotion.index) : -1
  const missingLook = cue.lookId && !looks.some(entry => entry.id === cue.lookId)
  const missingExpression = cue.expressionId && !expressions.some(entry => entry.id === cue.expressionId)
  return <div className="cue-fields">
    <label className="edit-field"><span>造型</span>
      <select aria-label={actor.name + '的演出造型'} value={overrideValue(cue.lookId)} onChange={event => {
        const nextId = selectedId(event.target.value)
        const sameLook = (nextId ?? before.lookId) === lookId
        set(sameLook ? { ...cue, lookId: nextId } : { ...cue, lookId: nextId, expressionId: undefined, motion: undefined })
      }}>
        <option value="">沿用 · {inheritedLook}</option><option value={overrideValue('')}>恢复默认造型</option>
        {missingLook && <option disabled value={overrideValue(cue.lookId)}>原造型已移除</option>}
        {looks.map(entry => <option key={entry.id} value={overrideValue(entry.id)}>{entry.name}</option>)}
      </select>
    </label>
    <label className="edit-field"><span>表情</span>
      <select aria-label={actor.name + '的演出表情'} value={overrideValue(cue.expressionId)} onChange={event => set({ ...cue, expressionId: selectedId(event.target.value) })}>
        <option value="">沿用 · {inheritedExpression}</option><option value={overrideValue('')}>恢复默认表情</option>
        {missingExpression && <option disabled value={overrideValue(cue.expressionId)}>当前造型没有此表情</option>}
        {expressions.map(entry => <option key={entry.id} value={overrideValue(entry.id)}>{entry.name}</option>)}
      </select>
    </label>
    {(look.portraitType === 'live2d' || cue.motion) && <label className="edit-field"><span>本句动作</span>
      <select aria-label={actor.name + '的本句动作'} value={cue.motion ? String(motionIndex) : ''} onChange={event => {
        set({ ...cue, motion: event.target.value === '' ? undefined : motions[Number(event.target.value)] })
      }}>
        <option value="">不触发动作</option>
        {cue.motion && motionIndex < 0 && <option value="-1" disabled>当前造型没有此动作</option>}
        {motions.map((motion, i) => <option key={i} value={i}>{motion.group || '默认组'} [{motion.index}]</option>)}
      </select>
    </label>}
  </div>
}

function CuePlacement({ scene, characters, actor, lineIndex, cue, set }: Omit<Props, 'onChange'> & {
  actor: Character; cue: PerformanceCue; set: (next: PerformanceCue) => void
}) {
  const [open, setOpen] = useState(false)
  return <details className="cue-placement" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary aria-label={`第 ${lineIndex + 1} 句${actor.name}的出入场与走位`}>出入场与走位{hasStagePlacement(cue) && ' · 已设置'}</summary>
    {open && <StagePlacementEditor scene={scene} actor={actor} characters={characters} lineIndex={lineIndex} value={cue}
      onPatch={patch => set({ ...cue, ...patch })} />}
  </details>
}

export default function PerformanceEditor({ scene, characters, lineIndex, onChange }: Props) {
  const cast = getSceneCast(scene, characters)
  const cues = scene.dialogue[lineIndex].performance ?? []
  const available = cast.filter(actor => !cues.some(cue => cue.characterId === actor.id))
  function replace(index: number, next: PerformanceCue) {
    onChange(cues.map((cue, i) => i === index ? next : cue))
  }
  return <details className="line-performance">
    <summary aria-label={`第 ${lineIndex + 1} 句角色演出`}>角色演出{cues.length > 0 && <span> · {cues.length} 人</span>}</summary>
    <div className="performance-body">
      {cues.map((cue, index) => {
        const actor = cast.find(entry => entry.id === cue.characterId)
        const name = actor?.name ?? characters.find(entry => entry.id === cue.characterId)?.name ?? '已移除角色'
        return <div className="cue-entry" key={index}>
          <div className="cue-header">
            <label className="edit-field"><span>演出角色</span>
              <select aria-label={`第 ${lineIndex + 1} 句第 ${index + 1} 位演出角色`} value={cue.characterId} onChange={event => replace(index, { characterId: event.target.value })}>
                {!actor && <option value={cue.characterId} disabled>{name}（未出场）</option>}
                {cast.map(person => <option key={person.id} value={person.id} disabled={person.id !== cue.characterId && cues.some(other => other.characterId === person.id)}>{person.name}</option>)}
              </select>
            </label>
            <button type="button" className="edit-icon danger" title={'移除' + name + '的演出'} aria-label={'移除' + name + '的演出'} onClick={() => onChange(cues.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
          </div>
          {actor && <>
            <CueFields actor={actor} dialogue={scene.dialogue} cue={cue} lineIndex={lineIndex} set={next => replace(index, next)} />
            <CuePlacement key={actor.id} scene={scene} characters={characters} actor={actor} cue={cue} lineIndex={lineIndex} set={next => replace(index, next)} />
          </>}
        </div>
      })}
      {available.length ? <label className="edit-field"><span>添加演出角色</span>
        <select value="" aria-label={`第 ${lineIndex + 1} 句添加演出角色`} onChange={event => {
          if (event.target.value) onChange([...cues, { characterId: event.target.value }])
        }}>
          <option value="">选择名单中的角色…</option>{available.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
        </select>
      </label> : !cast.length && <span className="edit-hint">先在本场景的出场名单中添加角色。</span>}
    </div>
  </details>
}
