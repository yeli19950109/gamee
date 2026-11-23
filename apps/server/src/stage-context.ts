import { isDeepStrictEqual } from 'node:util'
import { getCurrentMinutes, getGameTime, getSceneCast, getSpeakingCharacterId, type Choice, type Dialogue, type Project, type StagePreview } from '@galgame/shared'
import { characterContext, sceneContext } from './asset-context'
import { HttpError } from './errors'

function currentStage(project: Project) {
  const play = project.play
  const turn = play?.history.at(-1)
  const scene = project.scenes.find(item => item.id === play?.sceneId)
  if (!play || !turn || !scene) throw new HttpError(400, '请先开始试玩，再与舞台导演对话')
  return { play, turn, scene }
}

export function stagePreview(project: Project): StagePreview {
  const { scene, turn, play } = currentStage(project)
  const cast = getSceneCast(scene, project.characters).map(({ id, name, portraitUrl, portraitType, gifUrl, live2dModelUrl }) =>
    ({ id, name, portraitUrl, portraitType, gifUrl, live2dModelUrl }))
  const character = cast[0]
  return {
    projectTitle: project.title, scene: { ...scene }, turn: { ...turn }, choices: play.choices, cast,
    portrait: character && { id: character.id, name: character.name, portraitUrl: character.portraitUrl },
  }
}

export function stageContext(project: Project, index: number) {
  const { play, turn, scene } = currentStage(project)
  const lineIndex = Math.min(index, Math.max(0, turn.dialogue.length - 1))
  const currentMinutes = getCurrentMinutes(project)
  const cast = getSceneCast(scene, project.characters)
  const offstageSpeakers = project.characters.filter(person => !cast.includes(person)
    && turn.dialogue.some(line => line.characterId ? line.characterId === person.id : line.speaker === person.name))
  return {
    project: project.title, synopsis: project.synopsis, worldview: project.worldview,
    scene: sceneContext(scene), cast: cast.map(characterContext), offstageSpeakers: offstageSpeakers.map(characterContext),
    speakingCharacterId: getSpeakingCharacterId(cast, turn.dialogue, lineIndex),
    turnNumber: play.history.length, currentTurn: turn, choices: play.choices, lineIndex,
    currentLine: turn.dialogue[lineIndex], previousTurns: play.history.slice(0, -1),
    time: { ...getGameTime(currentMinutes), timeMinutes: currentMinutes },
  }
}

export interface StageEdit {
  sceneId?: string | null
  title?: string | null
  location?: string | null
  dialogue?: Dialogue[] | null
  choices?: Choice[] | null
}

/** Update only named fields on the latest snapshot. Older turns may reference the same authored scene. */
export function editCurrentTurn(project: Project, edit: StageEdit) {
  const { play, turn } = currentStage(project)
  const updated = { ...turn }
  if (edit.sceneId != null) {
    if (!project.scenes.some(scene => scene.id === edit.sceneId)) throw new Error('找不到要用于当前舞台的场景')
    updated.sceneId = edit.sceneId
  }
  if (edit.title != null) updated.title = edit.title
  if (edit.location != null) updated.location = edit.location
  if (edit.dialogue != null) updated.dialogue = edit.dialogue
  const choices = edit.choices ?? play.choices
  const changed = !isDeepStrictEqual(turn, updated) || !isDeepStrictEqual(play.choices, choices)
  play.sceneId = updated.sceneId
  play.history[play.history.length - 1] = updated
  play.choices = choices
  return changed
}
