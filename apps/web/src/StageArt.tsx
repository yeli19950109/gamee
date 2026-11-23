import { getSceneCast, getSpeakingCharacterId, resolvePerformance, type Character, type Dialogue, type GamePhase, type Scene, type StagePortrait } from '@galgame/shared'
import Live2DPortrait from './Live2DPortrait'

type Performance = ReturnType<typeof resolvePerformance>

function Portrait({ name, state, cueKey }: {name: string; state: Performance; cueKey: string}) {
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
    {actors.length > 0 && <div className="vn-cast" data-count={actors.length}>
      {actors.map(actor => {
        const state = resolvePerformance(actor, performanceLines, performanceLines.length - 1)
        return <div className="vn-actor" key={actor.id} data-character={actor.id} data-speaking={actor.id === activeId}
          data-look={state.lookId} data-expression={state.expressionId}>
          <Portrait name={actor.name} state={state} cueKey={cueKey}/>
        </div>
      })}
    </div>}
    <div className="vn-atmosphere"/>
    <div className="vn-scrim"/>
  </div>
}
