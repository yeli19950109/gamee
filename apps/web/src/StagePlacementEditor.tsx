import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { UserRound } from 'lucide-react'
import {
  getDefaultStagePlacement, getSceneCast, resolvePerformance, resolveStagePlacement,
  type Character, type Scene, type StagePlacement,
} from '@galgame/shared'

type Props = {
  scene: Scene
  characters: Character[]
  actor: Character
  lineIndex?: number
  value: StagePlacement
  onPatch: (patch: StagePlacement) => void
}

const numberFields = [
  { key: 'x', label: '横向位置 (%)', min: 0, max: 100 },
  { key: 'y', label: '纵向位置 (%)', min: 0, max: 100 },
  { key: 'scale', label: '缩放倍数', min: 0.1, max: 3 },
  { key: 'zIndex', label: '层级（大值在前）', min: -20, max: 20 },
] as const
const resetPlacement = { visible: undefined, x: undefined, y: undefined, scale: undefined, zIndex: undefined }
export function hasStagePlacement(value: StagePlacement) {
  return value.visible !== undefined || numberFields.some(({ key }) => value[key] !== undefined)
}
const round = (n: number) => Math.round(n * 100) / 100
const within = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

function NumberField({ field, label, value, placeholder, set }: {
  field: typeof numberFields[number]; label: string; value?: number; placeholder: string; set: (value?: number) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const integer = field.key === 'zIndex'
  return <label className="edit-field"><span>{field.label}</span>
    <input type="number" aria-label={label + field.label} min={field.min} max={field.max} step={integer ? 1 : 'any'}
      placeholder={placeholder} value={text ?? value ?? ''} onChange={event => {
        const input = event.currentTarget
        setText(input.value)
        if (input.value === '' && !input.validity.badInput) { if (value !== undefined) set(undefined); return }
        const n = input.valueAsNumber
        if (Number.isFinite(n) && n >= field.min && n <= field.max && (!integer || Number.isInteger(n)) && n !== value) set(n)
      }} onBlur={event => {
        const n = event.currentTarget.valueAsNumber
        if (Number.isFinite(n)) {
          const valid = within(integer ? Math.round(n) : n, field.min, field.max)
          if (valid !== value) set(valid)
        }
        setText(null)
      }} />
  </label>
}

export default function StagePlacementEditor({ scene, characters, actor, lineIndex, value, onPatch }: Props) {
  const hint = useId()
  const initial = lineIndex === undefined
  const prefix = actor.name + (initial ? '的开场' : '的本句')
  const index = lineIndex ?? -1
  const inherited = initial ? getDefaultStagePlacement(scene, actor.id) : resolveStagePlacement(scene, actor.id, scene.dialogue, index - 1)
  const position = resolveStagePlacement(scene, actor.id, scene.dialogue, index)
  const cast = getSceneCast(scene, characters)
  const inherit = initial ? '默认' : '沿用'
  const background = scene.visualMode === 'cg' ? undefined : scene.backgroundUrl

  function point(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.closest('fieldset:disabled')) return
    const box = event.currentTarget.getBoundingClientRect()
    const x = round(within((event.clientX - box.left) / box.width * 100, 0, 100))
    const y = round(within((event.clientY - box.top) / box.height * 100, 0, 100))
    if (x !== position.x || y !== position.y) onPatch({ x, y })
  }
  function nudge(event: KeyboardEvent<HTMLDivElement>) {
    if (event.currentTarget.closest('fieldset:disabled')) return
    const delta = event.shiftKey ? 5 : 1
    switch (event.key) {
      case 'ArrowLeft': onPatch({ x: round(within(position.x - delta, 0, 100)) }); break
      case 'ArrowRight': onPatch({ x: round(within(position.x + delta, 0, 100)) }); break
      case 'ArrowUp': onPatch({ y: round(within(position.y - delta, 0, 100)) }); break
      case 'ArrowDown': onPatch({ y: round(within(position.y + delta, 0, 100)) }); break
      default: return
    }
    event.preventDefault()
  }
  return <div className="placement-editor">
    <label className="edit-field"><span>{initial ? '开场状态' : '本句出入场'}</span>
      <select aria-label={prefix + '出入场'} value={value.visible === undefined ? '' : String(value.visible)}
        onChange={event => onPatch({ visible: event.target.value === '' ? undefined : event.target.value === 'true' })}>
        <option value="">{inherit} · {inherited.visible ? '在场' : '候场'}</option>
        <option value="true">{initial ? '开场登场' : '进场'}</option><option value="false">{initial ? '开场候场' : '退场'}</option>
      </select>
    </label>
    <div className="placement-map" tabIndex={0} role="group" aria-label={prefix + '站位图'} aria-describedby={hint}
      onKeyDown={nudge} onPointerDown={event => {
        if (event.button !== 0 || event.currentTarget.closest('fieldset:disabled')) return
        event.currentTarget.focus({ preventScroll: true })
        event.currentTarget.setPointerCapture(event.pointerId)
        point(event)
      }} onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event)
      }}>
      {background && <img className="placement-backdrop" src={background} alt="" draggable={false} />}
      {cast.map(member => {
        const placement = resolveStagePlacement(scene, member.id, scene.dialogue, index)
        const { look, expressionId } = resolvePerformance(member, scene.dialogue, index)
        const still = look.portraitType !== 'live2d' && look.imageExpressions?.find(entry => entry.id === expressionId)?.url
        const image = still || look.portraitUrl || (look.portraitType === 'gif' ? look.gifUrl : undefined)
        return <span key={member.id} className="placement-pin" data-selected={member.id === actor.id} data-visible={placement.visible}
          style={{ left: placement.x + '%', top: placement.y + '%', zIndex: 20 + placement.zIndex, transform: 'translate(-50%, -100%) scale(' + placement.scale + ')' }}>
          {image ? <img src={image} alt="" draggable={false} /> : <UserRound size={22} />}
          <small>{member.name}{!placement.visible && ' · 候场'}</small>
        </span>
      })}
    </div>
    <span id={hint} className="edit-hint">点击或拖动设置「{actor.name}」的脚下位置，方向键可微调。{scene.visualMode === 'cg' && '站位在分层画面模式下生效。'}</span>
    <div className="placement-presets" aria-label={prefix + '横向站位'}>
      {[{ label: '靠左', x: 25 }, { label: '居中', x: 50 }, { label: '靠右', x: 75 }].map(preset =>
        <button type="button" key={preset.x} className="edit-btn" aria-label={prefix + preset.label} onClick={() => onPatch({ x: preset.x })}>{preset.label}</button>
      )}
    </div>
    <div className="placement-numbers">
      {numberFields.map(field => <NumberField key={field.key} field={field} label={prefix} value={value[field.key]}
        placeholder={inherit + ' ' + round(inherited[field.key])} set={next => onPatch({ [field.key]: next })} />)}
    </div>
    <div><button type="button" className="edit-btn" disabled={!hasStagePlacement(value)} onClick={() => onPatch(resetPlacement)}>
      {initial ? '恢复自动站位' : '全部沿用上一句站位'}
    </button></div>
  </div>
}
