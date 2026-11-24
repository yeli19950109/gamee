import { isDeepStrictEqual } from 'node:util'
import { getCurrentMinutes, getGameTime, resolveDialogueBoxStyle, getPerformanceLines, resolvePerformance, resolveStagePlacement, getSceneCast, getSpeakingCharacterId, type Choice, type Dialogue, type PerformanceCue, type Project, type Scene, type StagePreview } from '@galgame/shared'
import { characterContext, sceneContext } from './asset-context'
import { routeVariables } from './ai-story-rules'
import { validateChoiceRules } from './story-rules'
import { HttpError } from './errors'
import { describeBoxStyle, dialogueBoxContext } from './dialogue-box'
import { validatePerformance, validatePerformanceEdits } from './performance'

function currentStage(project: Project) {
  const play = project.play
  const turn = play?.history.at(-1)
  const scene = project.scenes.find(item => item.id === play?.sceneId)
  if (!play || !turn || !scene) throw new HttpError(400, '请先开始试玩，再与舞台导演对话')
  return { play, turn, scene }
}

export function stagePreview(project: Project, lineIndex = 0): StagePreview {
  const { scene, turn, play } = currentStage(project)
  const cast = getSceneCast(scene, project.characters).map(({ id, name, portraitUrl, portraitType, gifUrl, live2dModelUrl, looks, live2dCatalog, imageExpressions }) =>
    ({ id, name, portraitUrl, portraitType, gifUrl, live2dModelUrl, looks, live2dCatalog, imageExpressions }))
  const character = cast[0]
  const line = turn.dialogue[Math.min(lineIndex, Math.max(0, turn.dialogue.length - 1))]
  return {
    ...(play.ending && { ending: play.ending }),
    dialogueBoxStyle: resolveDialogueBoxStyle(project.dialogueBox, project.characters, line),
    projectTitle: project.title, scene: { ...scene }, turn: { ...turn }, choices: play.choices, cast,
    portrait: character && { id: character.id, name: character.name, portraitUrl: character.portraitUrl },
  }
}

export function stageContext(project: Project, index: number) {
  const { play, turn, scene } = currentStage(project)
  const lineIndex = Math.min(index, Math.max(0, turn.dialogue.length - 1))
  const currentMinutes = getCurrentMinutes(project)
  const cast = getSceneCast(scene, project.characters)
  const timeline = getPerformanceLines(play, turn, lineIndex)
  const currentPerformance = cast.map(actor => {
    const { lookId, expressionId, motion } = resolvePerformance(actor, timeline.lines, timeline.index)
    return { characterId: actor.id, lookId, expressionId, motion, ...resolveStagePlacement(scene, actor.id, timeline.lines, timeline.index) }
  })
  const offstageSpeakers = project.characters.filter(person => !cast.includes(person)
    && turn.dialogue.some(line => line.characterId ? line.characterId === person.id : line.speaker === person.name))
  return {
    project: project.title, synopsis: project.synopsis, worldview: project.worldview,
    storyVariables: routeVariables(project), ending: play.ending,
    dialogueBox: dialogueBoxContext(project), currentDialogueBox: describeBoxStyle(resolveDialogueBoxStyle(project.dialogueBox, project.characters, turn.dialogue[lineIndex])),
    scene: sceneContext(scene), cast: cast.map(characterContext), offstageSpeakers: offstageSpeakers.map(characterContext),
    currentPerformance, speakingCharacterId: getSpeakingCharacterId(cast, turn.dialogue, lineIndex),
    turnNumber: play.history.length, currentTurn: turn, choices: play.choices, lineIndex,
    currentLine: turn.dialogue[lineIndex], previousTurns: play.history.slice(0, -1),
    time: { ...getGameTime(currentMinutes), timeMinutes: currentMinutes },
  }
}

export function editStagePerformance(project: Project, lineIndex: number, patch: PerformanceCue, clearMotion: boolean) {
  const { play, turn, scene } = currentStage(project)
  const index = Math.min(lineIndex, turn.dialogue.length - 1)
  const line = turn.dialogue[index]
  if (!line) throw new HttpError(422, '当前回合没有可编排的对白')
  const actor = getSceneCast(scene, project.characters).find(character => character.id === patch.characterId)
  if (!actor) throw new HttpError(422, '该角色未在本场出场')
  const timeline = getPerformanceLines(play, turn, index)
  const current = resolvePerformance(actor, timeline.lines, timeline.index)
  const cues = [...(line.performance ?? [])]
  const slot = cues.findIndex(cue => cue.characterId === actor.id)
  const cue: PerformanceCue = { ...cues[slot], ...patch }
  if (patch.lookId !== undefined && patch.lookId !== current.lookId) {
    if (patch.expressionId === undefined) delete cue.expressionId
    if (!patch.motion) delete cue.motion
  }
  if (clearMotion) delete cue.motion
  validatePerformance(project, scene, [{ ...line, performance: [cue] }], timeline.lines.slice(0, timeline.index))
  if (slot < 0) cues.push(cue)
  else cues[slot] = cue
  const dialogue = [...turn.dialogue]
  dialogue[index] = { ...line, performance: cues }
  return editCurrentTurn(project, { dialogue })
}

export interface StageEdit {
  ending?: Scene['ending'] | null
  sceneId?: string | null
  title?: string | null
  location?: string | null
  dialogue?: Dialogue[] | null
  choices?: Choice[] | null
}

/** Update only named fields on the latest snapshot. Older turns may reference the same authored scene. */
export function editCurrentTurn(project: Project, edit: StageEdit, authoredScene?: Scene) {
  const { play, turn } = currentStage(project)
  const updated = { ...turn }
  if (edit.sceneId != null) {
    if (!project.scenes.some(scene => scene.id === edit.sceneId)) throw new Error('找不到要用于当前舞台的场景')
    updated.sceneId = edit.sceneId
  }
  if (edit.title != null) updated.title = edit.title
  if (edit.location != null) updated.location = edit.location
  if (edit.dialogue != null) {
    updated.dialogue = edit.dialogue
    const scene = authoredScene ?? project.scenes.find(entry => entry.id === updated.sceneId)!
    const timeline = getPerformanceLines(play, updated, 0)
    validatePerformanceEdits(project, scene, updated.dialogue, turn.dialogue, timeline.lines.slice(0, timeline.index))
  }
  const targetScene = authoredScene ?? project.scenes.find(entry => entry.id === updated.sceneId)!
  let ending = play.ending
  if (edit.ending !== undefined) ending = edit.ending ? { title: edit.ending.title, sceneId: updated.sceneId } : undefined
  else if (ending && turn.sceneId !== updated.sceneId) ending = { ...ending, sceneId: updated.sceneId }
  if (edit.choices) validateChoiceRules(project, edit.choices)
  const choices = ending ? [] : edit.choices ?? (play.ending ? targetScene.choices : play.choices)
  const changed = !isDeepStrictEqual(turn, updated) || !isDeepStrictEqual(play.choices, choices) || !isDeepStrictEqual(play.ending, ending)
  if (ending) play.ending = ending
  else delete play.ending
  play.sceneId = updated.sceneId
  play.history[play.history.length - 1] = updated
  play.choices = choices
  return changed
}
