import { DEFAULT_TIME_SETTINGS, applyStoryEffects, getChoiceLockReason, getNextMinutes, getProtectedSceneIds, getSceneCast, getStoryValues, type Choice, type PlayState, type Project, type Scene, type Turn } from '@galgame/shared'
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
  const protectedIds = getProtectedSceneIds(project)
  const links = project.scenes.filter(other => other.id !== scene.id && !protectedIds.has(other.id)).map(other => ({
    text: `前往「${other.title}」`, targetSceneId: other.id,
  }))
  return [
    ...scene.choices, ...links,
    { text: '环顾四周' }, { text: '整理已知线索' }, { text: '试着搭话' }, { text: '静候片刻' },
  ].filter((choice, index, list) => list.findIndex(other => other.text === choice.text) === index)
}

function drawLocalChoices(project: Project, scene: Scene, previous: Choice[], reserved = new Set<string>()) {
  const pool = localOptions(project, scene).filter(choice => !reserved.has(choice.text.trim()))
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

function pinnedChoices(project: Project, scene: Scene, currentHand: Choice[] = []) {
  const protectedIds = getProtectedSceneIds(project)
  const keep = (choice: Choice) => !!(choice.conditions?.length || choice.effects?.length
    || (choice.targetSceneId && protectedIds.has(choice.targetSceneId)))
  const currentRules = currentHand.filter(keep)
  const reserved = new Set(currentRules.map(choice => choice.text.trim()))
  return [...currentRules, ...scene.choices.filter(choice => keep(choice) && !reserved.has(choice.text.trim()))]
}

// Authored game rules survive fresh draws; the extra free directions have no authored target or effects.
async function directions(project: Project, scene: Scene, settings: ServerSettings, previous: Choice[], pinned = pinnedChoices(project, scene), generated?: Choice[]) {
  const reserved = new Set(pinned.map(choice => choice.text.trim()))
  const drawn = generated ?? (settings.provider === 'demo'
    ? drawLocalChoices(project, scene, previous, reserved)
    : await generateChoices(project, settings))
  return [...pinned, ...drawn.filter(choice => !reserved.has(choice.text.trim()))]
}

async function enterScene(project: Project, scene: Scene, settings: ServerSettings) {
  const play = project.play!
  play.sceneId = scene.id
  if (scene.ending) {
    play.ending = { title: scene.ending.title, sceneId: scene.id }
    play.choices = []
  } else {
    play.choices = scene.choices.length ? scene.choices : await directions(project, scene, settings, [])
  }
}

export async function startPlay(project: Project, sceneId: string | undefined, settings: ServerSettings) {
  const scene = sceneId ? project.scenes.find(scene => scene.id === sceneId) : project.scenes[0]
  if (!scene) throw new HttpError(400, '请先创建或选择一个场景')
  const { startMinutes } = project.timeSettings ?? DEFAULT_TIME_SETTINGS
  project.play = { sessionId: crypto.randomUUID(), sceneId: scene.id, choices: [], history: [turnFromScene(scene, '', startMinutes)] }
  if (project.variables?.length) project.play.variables = getStoryValues(project)
  await enterScene(project, scene, settings)
  return project
}

export async function redraw(project: Project, settings: ServerSettings) {
  const { play, scene } = current(project)
  if (play.ending) throw new HttpError(409, '此路线已到达结局，请读档或回溯后重选')
  play.choices = await directions(project, scene, settings, play.choices, pinnedChoices(project, scene, play.choices))
  return project
}

export async function advance(project: Project, rawInput: string, settings: ServerSettings, choiceIndex?: number, turnNumber?: number) {
  const input = rawInput.trim()
  if (!input) throw new HttpError(400, '请输入下一步行动')
  const { play, scene } = current(project)
  if (play.ending) throw new HttpError(409, '此路线已到达结局，请读档或回溯后重选')
  if (turnNumber !== undefined && turnNumber !== play.history.length) throw new HttpError(409, '当前回合已改变，请重新选择')
  const choice = choiceIndex === undefined ? play.choices.find(choice => choice.text.trim() === input) : play.choices[choiceIndex]
  if (choiceIndex !== undefined && choice?.text.trim() !== input) throw new HttpError(400, '选项已改变，请重新选择')
  if (!choice) {
    const authored = scene.choices.find(option => option.text.trim() === input && getChoiceLockReason(project, option))
    if (authored) throw new HttpError(409, getChoiceLockReason(project, authored)!)
  }
  if (choice) {
    const reason = getChoiceLockReason(project, choice)
    if (reason) throw new HttpError(409, reason)
  }
  const target = project.scenes.find(scene => scene.id === choice?.targetSceneId)
  if (choice?.targetSceneId && !target) throw new HttpError(409, '这个分支的目标场景已从作品删除，请选择其他行动')
  if (choice?.effects?.length) {
    try { play.variables = applyStoryEffects(project, choice) }
    catch (err) { throw new HttpError(422, err instanceof Error ? err.message : '剧情变量结算失败') }
  }
  const timeMinutes = getNextMinutes(project)
  if (target) {
    play.history.push(turnFromScene(target, input, timeMinutes))
    await enterScene(project, target, settings)
  } else if (settings.provider === 'demo') {
    play.history.push(localTurn(project, scene, input, timeMinutes))
    play.choices = await directions(project, scene, settings, play.choices)
  } else {
    const { turn, choices } = await generateNext(project, input, settings, timeMinutes)
    if (turn.sceneId !== scene.id && getProtectedSceneIds(project).has(turn.sceneId)) turn.sceneId = scene.id
    play.sceneId = turn.sceneId
    play.history.push(turn)
    const backdrop = project.scenes.find(item => item.id === turn.sceneId) ?? scene
    play.choices = await directions(project, backdrop, settings, play.choices, pinnedChoices(project, backdrop), choices)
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
