import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { getSceneCast, getSpeakingCharacterId, resolvePerformance, resolveStagePlacement, type Character, type Dialogue, type GamePhase, type Scene, type StagePortrait } from '@galgame/shared'
import Live2DPortrait from './Live2DPortrait'

type Performance = ReturnType<typeof resolvePerformance>
type Placement = ReturnType<typeof resolveStagePlacement>
const fadeMs = 220

// Keep the outgoing image or model intact until its fade completes.
const Portrait = memo(function Portrait({ name, state, cueKey }: {name: string; state: Performance; cueKey: string; visible: boolean}) {
  const { look, expressionId, motion } = state
  if (look.portraitType === 'live2d' && look.live2dModelUrl) {
    return <Live2DPortrait src={look.live2dModelUrl} name={name} fallbackUrl={look.portraitUrl}
      expression={expressionId} motion={motion} cueKey={cueKey}/>
  }
  const neutral = look.portraitType === 'gif' ? look.gifUrl || look.portraitUrl : look.portraitUrl
  const src = look.imageExpressions?.find(item => item.id === expressionId)?.url || neutral
  return src ? <img src={src} alt={name} onError={event => {
    const image = event.currentTarget
    const failed = image.getAttribute('src')
    if (neutral && failed === src && failed !== neutral) image.src = neutral
    else if (look.portraitUrl && failed !== look.portraitUrl) image.src = look.portraitUrl
  }}/> : null
}, (_previous, next) => !next.visible)

interface ActorProps {
  actor: StagePortrait
  placement: Placement
  performance: Performance
  speaking: boolean
  cueKey: string
}

function StageActor({ actor, placement, performance, speaking, cueKey }: ActorProps) {
  const { visible, x, y, scale, zIndex } = placement
  const [retained, setRetained] = useState(visible)
  const waitingAt = useRef(placement)
  useLayoutEffect(() => {
    if (!visible) waitingAt.current = placement
  }, [visible, placement])
  useEffect(() => {
    if (visible) { setRetained(true); return }
    if (!retained) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setRetained(false); return }
    const timeout = window.setTimeout(() => setRetained(false), fadeMs)
    return () => window.clearTimeout(timeout)
  }, [visible, retained])

  if (!visible && !retained) return null
  return <div className="vn-actor" data-character={actor.id} data-speaking={speaking} data-visible={visible}
    data-look={performance.lookId} data-expression={performance.expressionId}
    style={{
      '--vn-x': x + '%', '--vn-y': y + '%', '--vn-scale': scale, zIndex,
      '--vn-from-x': waitingAt.current.x + '%', '--vn-from-y': waitingAt.current.y + '%', '--vn-from-scale': waitingAt.current.scale,
    } as CSSProperties}>
    <Portrait name={actor.name} state={performance} cueKey={cueKey} visible={visible}/>
  </div>
}

type Props = {
  scene?: Scene
  characters: Character[]
  previewCast?: StagePortrait[]
  dialogue: Dialogue[]
  lineIndex: number
  performanceLines: readonly Dialogue[]
  cueKey: string
  phase: GamePhase
}

export default function StageArt({ scene, characters, previewCast, dialogue, lineIndex, performanceLines, cueKey, phase }: Props) {
  const cg = scene?.visualMode === 'cg'
  const variant = cg ? scene?.phaseCgs?.[phase] : scene?.phaseBackgrounds?.[phase]
  const image = variant || (cg ? scene?.cgUrl : scene?.backgroundUrl)
  const cast = previewCast ?? (scene ? getSceneCast(scene, characters) : [])
  const activeId = getSpeakingCharacterId(cast, dialogue, lineIndex)
  const actors = cg ? [] : scene?.castMode === 'speaking' ? cast.filter(actor => actor.id === activeId) : cast
  return <div className="vn-art" data-visual={cg ? 'cg' : 'layered'} data-specific-art={cg || !!variant} aria-hidden="true">
    {image && <img className="vn-background" src={image} alt=""/>}
    {scene && actors.length > 0 && <div className="vn-cast" data-count={actors.length}
      style={{ '--vn-slots': actors.length, '--vn-fade': fadeMs + 'ms' } as CSSProperties}>
      {actors.map(actor => <StageActor key={actor.id} actor={actor} speaking={actor.id === activeId} cueKey={cueKey}
        placement={resolveStagePlacement(scene, actor.id, performanceLines, performanceLines.length - 1)}
        performance={resolvePerformance(actor, performanceLines, performanceLines.length - 1)}/>)}
    </div>}
    <div className="vn-atmosphere"/>
    <div className="vn-scrim"/>
  </div>
}
