import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { getSceneCast, hasExpression, hasMotion, resolvePerformance, type Dialogue, type Live2DMotion, type PerformanceCue, type PortraitMedia, type Project, type Scene } from '@galgame/shared'
import { HttpError } from './errors'
import type { ServerSettings } from './settings'

type ModelCue = { characterId: string; lookId?: string | null; expressionId?: string | null; motion?: Live2DMotion | null }
export const motionSchema = z.object({
  group: z.string(), index: z.number().refine(value => Number.isInteger(value) && value >= 0, '动作序号须为非负整数'),
})

export function cueFields(settings: ServerSettings) {
  const optional = <T extends z.ZodType>(schema: T) => settings.provider === 'compatible' ? schema.nullish() : schema.nullable()
  return {
    characterId: z.string().describe('在场角色 ID'),
    lookId: optional(z.string()).describe('造型 ID；空串为默认造型，null 为继承'),
    expressionId: optional(z.string()).describe('当前造型可用的表情 ID；空串为中性表情，null 为继承'),
    motion: optional(motionSchema).describe('当前造型已登记的动作，仅在此句播放一次'),
  }
}

export function performanceSchema(settings: ServerSettings) {
  const cues = z.array(z.object(cueFields(settings)))
  return settings.provider === 'compatible' ? cues.nullish() : cues.nullable()
}

export function normalizePerformance(cues?: readonly ModelCue[] | null): PerformanceCue[] | undefined {
  return cues?.map(({ characterId, lookId, expressionId, motion }) => ({
    characterId, ...(lookId != null && { lookId }), ...(expressionId != null && { expressionId }), ...(motion && { motion }),
  }))
}

/** Validate model references against the cast and the look actually active when the cue runs. */
export function validatePerformance(project: Project, scene: Scene, lines: readonly Dialogue[], preceding: readonly Dialogue[] = []) {
  const cast = getSceneCast(scene, project.characters)
  const currentLooks = new Map<string, PortraitMedia>()
  for (const line of lines) {
    const actors = new Set<string>()
    for (const cue of line.performance ?? []) {
      const actor = cast.find(person => person.id === cue.characterId)
      if (!actor) throw new HttpError(422, `角色「${cue.characterId}」未在本场出场`)
      if (actors.has(actor.id)) throw new HttpError(422, `同一句中有重复的「${actor.name}」演出指令`)
      actors.add(actor.id)
      let look = currentLooks.get(actor.id) ?? resolvePerformance(actor, preceding, preceding.length - 1).look
      if (cue.lookId !== undefined) {
        const selected = cue.lookId === '' ? actor : actor.looks?.find(entry => entry.id === cue.lookId)
        if (!selected) throw new HttpError(422, `角色「${actor.name}」没有造型「${cue.lookId}」`)
        look = selected
      }
      currentLooks.set(actor.id, look)
      if (cue.expressionId !== undefined && !hasExpression(look, cue.expressionId)) {
        throw new HttpError(422, `角色「${actor.name}」当前造型没有表情「${cue.expressionId}」`)
      }
      if (cue.motion && !hasMotion(look, cue.motion)) {
        throw new HttpError(422, `角色「${actor.name}」当前造型没有动作「${cue.motion.group} / ${cue.motion.index}」`)
      }
    }
  }
}

/** Keep old snapshots editable when an asset in an unchanged cue has since been removed. */
export function validatePerformanceEdits(project: Project, scene: Scene, lines: readonly Dialogue[], previous?: readonly Dialogue[], preceding: readonly Dialogue[] = []) {
  if (!previous) return validatePerformance(project, scene, lines, preceding)
  lines.forEach((line, index) => {
    const old = previous[index]?.performance
    if (!line.performance?.length || isDeepStrictEqual(old, line.performance)) return
    const changed = line.performance.filter(cue => !old?.some(entry => isDeepStrictEqual(cue, entry)))
    if (new Set(line.performance.map(cue => cue.characterId)).size !== line.performance.length) throw new HttpError(422, '同一句中有重复的角色演出指令')
    validatePerformance(project, scene, [{ ...line, performance: changed }], [...preceding, ...lines.slice(0, index)])
  })
}

export function validateSceneEdits(project: Project, scene: Scene, previous?: Scene) {
  validatePerformanceEdits(project, scene, scene.dialogue, previous?.dialogue)
}
