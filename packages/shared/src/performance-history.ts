import type { Dialogue, PlayState, StagePortrait, Turn } from './index'

/** Reconstruct the visible line and its preceding cues since entering this scene. */
export function getPerformanceLines(play: PlayState | null | undefined, currentTurn: Turn, lineIndex: number) {
  const history = play?.history ?? []
  let start = history.length - 1
  if (history[start]?.sceneId === currentTurn.sceneId) {
    while (start > 0 && history[start - 1]!.sceneId === currentTurn.sceneId) start--
  }
  const lines: Dialogue[] = history.slice(start, -1).flatMap(turn => turn.dialogue)
  lines.push(...currentTurn.dialogue.slice(0, Math.max(0, lineIndex + 1)))
  return { lines, index: lines.length - 1 }
}

export function hasPerformanceOptions(actor: StagePortrait) {
  if (actor.portraitUrl || actor.gifUrl || actor.live2dModelUrl || actor.looks?.length) return true
  if (actor.portraitType === 'live2d') {
    return !!(actor.live2dCatalog?.expressions.length || actor.live2dCatalog?.motions.length)
  }
  return !!actor.imageExpressions?.length
}
