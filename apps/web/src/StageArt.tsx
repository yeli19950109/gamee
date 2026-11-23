import { getSceneCast, getSpeakingCharacterId, type Character, type Dialogue, type GamePhase, type Scene, type StagePortrait } from '@galgame/shared'

import Live2DPortrait from './Live2DPortrait'

function Portrait({ actor }: {actor: StagePortrait}) {
  if (actor.portraitType === 'live2d' && actor.live2dModelUrl) {
    return <Live2DPortrait src={actor.live2dModelUrl} name={actor.name} fallbackUrl={actor.portraitUrl}/>
  }
  const src = actor.portraitType === 'gif' ? actor.gifUrl || actor.portraitUrl : actor.portraitUrl
  return src ? <img src={src} alt={actor.name} onError={e => {
    if (actor.portraitUrl && e.currentTarget.getAttribute('src') !== actor.portraitUrl) e.currentTarget.src = actor.portraitUrl
  }}/> : null
}

type Props = {
  scene?: Scene
  characters: Character[]
  previewCast?: StagePortrait[]
  dialogue: Dialogue[]
  lineIndex: number
  phase: GamePhase
}

export default function StageArt({ scene, characters, previewCast, dialogue, lineIndex, phase }: Props) {
  const cg = scene?.visualMode === 'cg'
  const variant = cg ? scene?.phaseCgs?.[phase] : scene?.phaseBackgrounds?.[phase]
  const image = variant || (cg ? scene?.cgUrl : scene?.backgroundUrl)
  const cast = previewCast ?? (scene ? getSceneCast(scene, characters) : [])
  const activeId = getSpeakingCharacterId(cast, dialogue, lineIndex)
  const actors = cg ? [] : scene?.castMode === 'speaking' ? cast.filter(actor => actor.id === activeId) : cast
  return <div className="vn-art" data-visual={cg ? 'cg' : 'layered'} data-specific-art={cg || !!variant} aria-hidden="true">
    {image && <img className="vn-background" src={image} alt=""/>}
    {actors.length > 0 && <div className="vn-cast" data-count={actors.length}>
      {actors.map(actor => <div className="vn-actor" key={actor.id} data-character={actor.id} data-speaking={actor.id === activeId}>
        <Portrait actor={actor}/>
      </div>)}
    </div>}
    <div className="vn-atmosphere"/>
    <div className="vn-scrim"/>
  </div>
}
