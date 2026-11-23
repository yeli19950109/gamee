import { getGameTime, getCurrentMinutes, getPerformanceLines, getSceneCast, hasExpression, hasMotion, hasPerformanceOptions, resolvePerformance, resolveStagePlacement, type PerformanceCue, type PortraitMedia, type Project } from '@galgame/shared'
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

// An automatic costume change must still allow the next scripted reaction on that costume.
function canInherit(actorId: string, original: PortraitMedia, proposed: PortraitMedia, future: PerformanceCue[]) {
  for (const cue of future) {
    if (cue.characterId !== actorId) continue
    if (cue.lookId !== undefined) break
    if (cue.expressionId && hasExpression(original, cue.expressionId) && !hasExpression(proposed, cue.expressionId)) return false
    if (cue.motion && hasMotion(original, cue.motion) && !hasMotion(proposed, cue.motion)) return false
  }
  return true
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
  const future = turn.dialogue.slice(visible.lineIndex + 1).flatMap(line => line.performance ?? [])
  const context = {
    story: project.synopsis, worldview: project.worldview, scene: turn.title, location: turn.location,
    time: getGameTime(getCurrentMinutes(project)), action: turn.input, previousLines: preceding.slice(-6), currentLine: line, upcomingCues: future,
    cast: cast.map(actor => {
      const { id, name, looks, personality } = characterContext(actor)
      const { lookId, expressionId } = resolvePerformance(actor, preceding, preceding.length - 1)
      return { id, name, personality, looks, current: { lookId, expressionId, ...resolveStagePlacement(scene, id, preceding, preceding.length - 1) } }
    }),
  }
  const { performance } = await generate(settings, z.object({ performance: z.array(z.object(cueFields(settings))) }),
    '为当前这一句视觉小说对白安排演出，可按剧情编排演员入场、退场、走位、远近或前后层级，也可从 cast 目录选择造型、表情或动作。结合上一句、说话者和听众的反应。' +
    '只给需要变化的在场角色指派指令，每人最多一条，只填写相对于当前状态变化的字段。自然延续时返回空数组。普通情绪变化优先用表情，有剧情依据才换装。' +
    '\n舞台资料：' + JSON.stringify(context), signal)
  signal.throwIfAborted()
  const next = { ...line, performance: normalizePerformance(performance) ?? [] }
  validatePerformance(project, scene, [next], preceding)
  next.performance = next.performance.flatMap(cue => {
    if (cue.lookId === undefined) return [cue]
    const actor = cast.find(actor => actor.id === cue.characterId)!
    const original = resolvePerformance(actor, preceding, preceding.length - 1).look
    const proposed = actor.looks?.find(look => look.id === cue.lookId) ?? actor
    if (canInherit(actor.id, original, proposed, future)) return [cue]
    // Preserve independent blocking when the outfit would break a later authored expression.
    const { lookId: _look, expressionId: _expression, motion: _motion, ...placement } = cue
    return Object.keys(placement).length > 1 ? [placement] : []
  })
  turn.dialogue[visible.lineIndex] = next
  return project
}
