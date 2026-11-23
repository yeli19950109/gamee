import { getGameTime, getCurrentMinutes, getPerformanceLines, getSceneCast, hasPerformanceOptions, resolvePerformance, type Project } from '@galgame/shared'
import { z } from 'zod'
import { generate } from './ai'
import { characterContext } from './asset-context'
import { HttpError } from './errors'
import { cueFields, normalizePerformance, validatePerformance } from './performance'
import type { ServerSettings } from './settings'

interface VisibleLine {
  sceneId: string
  turnNumber: number
  lineIndex: number
}

export async function directUnscoredLine(project: Project, visible: VisibleLine, settings: ServerSettings, signal: AbortSignal) {
  const play = project.play
  const turn = play?.history.at(-1)
  if (!turn || !play || turn.sceneId !== visible.sceneId || play.history.length !== visible.turnNumber) {
    throw new HttpError(409, '舞台已切换到其他回合')
  }
  const line = turn.dialogue[visible.lineIndex]
  if (!line) throw new HttpError(400, '找不到当前对白')
  const scene = project.scenes.find(item => item.id === turn.sceneId)
  if (!scene || scene.visualMode === 'cg' || line.performance !== undefined) return
  const cast = getSceneCast(scene, project.characters)
  if (!cast.some(hasPerformanceOptions)) return

  const { lines, index } = getPerformanceLines(play, turn, visible.lineIndex)
  const preceding = lines.slice(0, index)
  const context = {
    story: project.synopsis, worldview: project.worldview, scene: turn.title, location: turn.location,
    time: getGameTime(getCurrentMinutes(project)), action: turn.input, previousLines: preceding.slice(-6), currentLine: line,
    cast: cast.map(actor => {
      const { id, name, looks, personality } = characterContext(actor)
      const { lookId, expressionId } = resolvePerformance(actor, preceding, preceding.length - 1)
      return { id, name, personality, looks, current: { lookId, expressionId } }
    }),
  }
  const { performance } = await generate(settings, z.object({ performance: z.array(z.object(cueFields(settings))) }),
    '为当前这一句视觉小说对白安排演出，从 cast 的实际目录选择造型、表情或动作。结合上一句、说话者和听众的反应。' +
    '只给需要变化的在场角色指派指令，每人最多一条。自然延续时返回空数组。普通情绪变化优先用表情，有剧情依据才换装。' +
    '\n舞台资料：' + JSON.stringify(context), signal)
  signal.throwIfAborted()
  const next = { ...line, performance: normalizePerformance(performance) ?? [] }
  validatePerformance(project, scene, [next], preceding)
  turn.dialogue[visible.lineIndex] = next
  return project
}
