import {
  getSceneCastIds, getSpeakingCharacterId, getPerformanceLines, resolvePerformance, resolveStagePlacement,
  type Dialogue, type Project, type Turn,
} from '@galgame/shared'

export function phoneCharacters(project: Project, lineIndex: number) {
  const play = project.play
  const turn = play?.history.at(-1)
  const scene = project.scenes.find(item => item.id === turn?.sceneId)
  const roster = scene ? getSceneCastIds(scene) : []
  const cast = roster.flatMap(id => project.characters.find(person => person.id === id) ?? [])
  const index = turn ? Math.max(0, Math.min(lineIndex, turn.dialogue.length - 1)) : 0
  const speaker = turn && getSpeakingCharacterId(cast, turn.dialogue, index)
  const performance = turn && getPerformanceLines(play, turn, index)
  const latest = new Map<string, { line: Dialogue; turn: Turn }>()
  const byName = new Map<string, string | undefined>()
  for (const person of project.characters) {
    const name = person.name.trim()
    byName.set(name, byName.has(name) ? undefined : person.id)
  }
  const authorId = (line?: Dialogue) => line && (line.characterId || byName.get(line.speaker.trim()))

  for (const entry of play?.history ?? []) {
    const lines = entry === turn ? entry.dialogue.slice(0, index + 1) : entry.dialogue
    for (const line of lines) {
      const id = authorId(line)
      if (id) latest.set(id, { line, turn: entry })
    }
  }

  return project.characters.map(character => {
    const inCast = !!scene && scene.visualMode !== 'cg' && roster.includes(character.id)
    const visible = !!(inCast && performance && resolveStagePlacement(scene, character.id, performance.lines, performance.index).visible
      && (scene.castMode !== 'speaking' || character.id === speaker))
    const talking = authorId(turn?.dialogue[index]) === character.id
    const last = latest.get(character.id)
    const chat = play?.phoneChats?.[character.id]?.at(-1)
    const status = talking ? '正在发言' : visible ? '在场' : inCast ? '候场' :
      last ? (last.turn === turn ? '本幕有对白' : '已相遇') : chat ? '已联系' : '暂无对白记录'
    const costume = inCast && performance ? resolvePerformance(character, performance.lines, performance.index) : undefined
    const look = costume?.look ?? character
    const expression = look.imageExpressions?.find(item => item.id === costume?.expressionId)
    const portrait = expression?.url || (look.portraitType === 'gif' && look.gifUrl) || look.portraitUrl || character.portraitUrl
    const sceneRecord = (visible || talking || inCast) ? turn : last?.turn
    return {
      character, status, onStage: visible || talking, portrait, last, chat, sceneRecord,
      sceneLabel: visible || talking || inCast ? '当前场景' : '最近对白场景',
      lookName: visible && costume?.lookId ? character.looks?.find(item => item.id === costume.lookId)?.name : undefined,
      expression: visible && costume?.expressionId ? expression?.name || costume.expressionId : undefined,
    }
  })
}

export type PhoneCharacter = ReturnType<typeof phoneCharacters>[number]
