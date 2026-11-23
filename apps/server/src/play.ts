import { DEFAULT_TIME_SETTINGS, getNextMinutes, getSceneCast, type Choice, type PlayState, type Project, type Scene, type Turn } from '@galgame/shared'
import { generateChoices, generateNext } from './ai'
import { HttpError } from './errors'
import type { ServerSettings } from './settings'

function turnFromScene(scene: Scene, input: string, timeMinutes: number): Turn {
  return {
    sceneId: scene.id, title: scene.title, location: scene.location, input, timeMinutes,
    dialogue: scene.dialogue.length ? scene.dialogue : [{ speaker: '旁白', text: scene.summary || scene.title }],
  }
}

function localOptions(project: Project, scene: Scene): Choice[] {
  const links = project.scenes.filter(other => other.id !== scene.id).map(other => ({
    text: `前往「${other.title}」`, targetSceneId: other.id,
  }))
  return [
    ...scene.choices, ...links,
    { text: '环顾四周' }, { text: '整理已知线索' }, { text: '试着搭话' }, { text: '静候片刻' },
  ].filter((choice, index, list) => list.findIndex(other => other.text === choice.text) === index)
}

function drawLocalChoices(project: Project, scene: Scene, previous: Choice[]) {
  const pool = localOptions(project, scene)
  // Prefer unused directions on a redraw, then fill the hand from the previous draw.
  const previousTexts = new Set(previous.map(choice => choice.text))
  const shuffled = pool.map(choice => ({ choice, weight: Math.random() + Number(previousTexts.has(choice.text)) }))
  return shuffled.sort((a, b) => a.weight - b.weight).slice(0, 3).map(entry => entry.choice)
}

function localTurn(project: Project, scene: Scene, input: string, timeMinutes: number): Turn {
  const character = getSceneCast(scene, project.characters)[0] ?? project.characters[0]
  const turn = turnFromScene(scene, input, timeMinutes)
  if (input === '环顾四周') turn.dialogue = [{ speaker: '旁白', text: scene.summary || scene.location || scene.title }]
  else if (input === '整理已知线索') turn.dialogue = [{ speaker: '手记', text: project.lore.find(entry => entry.enabled)?.content || project.synopsis || scene.title }]
  else if (input === '试着搭话' && character?.firstMessage) turn.dialogue = [{ speaker: character.name, characterId: character.id, text: character.firstMessage }]
  else {
    const beat = turn.dialogue[(project.play?.history.length ?? 0) % turn.dialogue.length]!
    turn.dialogue = [{ speaker: '我', text: input }, beat]
  }
  return turn
}

function current(project: Project): { play: PlayState; scene: Scene } {
  const play = project.play
  const scene = project.scenes.find(scene => scene.id === play?.sceneId)
  if (!play || !scene) throw new HttpError(400, '请先从一个场景开始试玩')
  return { play, scene }
}

async function initialChoices(project: Project, scene: Scene, settings: ServerSettings) {
  if (scene.choices.length) return scene.choices
  return settings.provider === 'demo' ? drawLocalChoices(project, scene, []) : generateChoices(project, settings)
}

export async function startPlay(project: Project, sceneId: string | undefined, settings: ServerSettings) {
  const scene = sceneId ? project.scenes.find(scene => scene.id === sceneId) : project.scenes[0]
  if (!scene) throw new HttpError(400, '请先创建或选择一个场景')
  const { startMinutes } = project.timeSettings ?? DEFAULT_TIME_SETTINGS
  project.play = { sessionId: crypto.randomUUID(), sceneId: scene.id, choices: [], history: [turnFromScene(scene, '', startMinutes)] }
  project.play.choices = await initialChoices(project, scene, settings)
  return project
}

export async function redraw(project: Project, settings: ServerSettings) {
  const { play, scene } = current(project)
  play.choices = settings.provider === 'demo'
    ? drawLocalChoices(project, scene, play.choices)
    : await generateChoices(project, settings)
  return project
}

export async function advance(project: Project, rawInput: string, settings: ServerSettings, choiceIndex?: number) {
  const input = rawInput.trim()
  if (!input) throw new HttpError(400, '请输入下一步行动')
  const { play, scene } = current(project)
  const choice = choiceIndex === undefined ? play.choices.find(choice => choice.text === input) : play.choices[choiceIndex]
  if (choiceIndex !== undefined && choice?.text.trim() !== input) throw new HttpError(400, '选项已改变，请重新选择')
  const target = project.scenes.find(scene => scene.id === choice?.targetSceneId)
  if (choice?.targetSceneId && !target) throw new HttpError(409, '这个分支的目标场景已从作品删除，请选择其他行动')
  const timeMinutes = getNextMinutes(project)
  if (target) {
    play.history.push(turnFromScene(target, input, timeMinutes))
    play.sceneId = target.id
    play.choices = await initialChoices(project, target, settings)
  } else if (settings.provider === 'demo') {
    play.history.push(localTurn(project, scene, input, timeMinutes))
    play.choices = drawLocalChoices(project, scene, play.choices)
  } else {
    const { turn, choices } = await generateNext(project, input, settings, timeMinutes)
    play.sceneId = turn.sceneId
    play.history.push(turn)
    play.choices = choices
  }
  if (choiceIndex !== undefined) play.history.at(-1)!.choiceIndex = choiceIndex
  return project
}

export function setGameTime(project: Project, timeMinutes: number) {
  if (!Number.isSafeInteger(timeMinutes) || timeMinutes < 0) throw new HttpError(400, '游戏时间需要填写非负整数分钟')
  const turn = current(project).play.history.at(-1)
  if (!turn) throw new HttpError(400, '请先开始试玩')
  turn.timeMinutes = timeMinutes
  return project
}
