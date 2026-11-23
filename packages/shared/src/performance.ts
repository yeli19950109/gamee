import type { Dialogue, Live2DMotion, PortraitMedia, StagePortrait } from './index'

export function hasExpression(look: PortraitMedia, id: string): boolean {
  if (!id) return true
  if (look.portraitType === 'live2d') return !!look.live2dCatalog?.expressions.includes(id)
  return !!look.imageExpressions?.some(expression => expression.id === id)
}

export function hasMotion(look: PortraitMedia, motion: Live2DMotion): boolean {
  return look.portraitType === 'live2d'
    && !!look.live2dCatalog?.motions.some(entry => entry.group === motion.group && entry.index === motion.index)
}

export function resolvePerformance(actor: StagePortrait, dialogue: readonly Dialogue[], lineIndex: number) {
  let lookId = '', expressionId = ''
  let look: PortraitMedia = actor
  let motion: Live2DMotion | undefined
  for (let i = 0; i <= lineIndex && i < dialogue.length; i++) {
    for (const cue of dialogue[i]!.performance ?? []) {
      if (cue.characterId !== actor.id) continue
      if (cue.lookId !== undefined && cue.lookId !== lookId) {
        const costume = actor.looks?.find(item => item.id === cue.lookId)
        lookId = costume?.id ?? ''
        look = costume ?? actor
        expressionId = ''
      }
      if (cue.expressionId !== undefined) expressionId = hasExpression(look, cue.expressionId) ? cue.expressionId : ''
      if (i === lineIndex && cue.motion && hasMotion(look, cue.motion)) motion = cue.motion
    }
  }
  return { lookId, expressionId, look, motion }
}
