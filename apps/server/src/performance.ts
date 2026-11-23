import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { getSceneCast, getSceneCastIds, hasExpression, hasMotion, resolvePerformance, type Dialogue, type Live2DMotion, type PerformanceCue, type PortraitMedia, type Project, type Scene, type StageActorPlacement } from '@galgame/shared'
import { HttpError } from './errors'
import type { ServerSettings } from './settings'

type ModelPlacement = { characterId: string; visible?: boolean | null; x?: number | null; y?: number | null; scale?: number | null; zIndex?: number | null }
type ModelCue = ModelPlacement & { lookId?: string | null; expressionId?: string | null; motion?: Live2DMotion | null }
export const motionSchema = z.object({
  group: z.string(), index: z.number().refine(value => Number.isInteger(value) && value >= 0, '动作序号须为非负整数'),
})

function optionalField<T extends z.ZodType>(schema: T, settings: ServerSettings) {
  return settings.provider === 'compatible' ? schema.nullish() : schema.nullable()
}

function placementFields(settings: ServerSettings) {
  const percent = z.number().refine(n => n >= 0 && n <= 100, '坐标范围为 0–100')
  return {
    characterId: z.string().describe('出场名单中的角色 ID'),
    visible: optionalField(z.boolean(), settings).describe('true 登场，false 退场，null 沿用'),
    x: optionalField(percent, settings).describe('底部中心的横向位置，占表演区宽度的百分比，向右为正'),
    y: optionalField(percent, settings).describe('底部中心距表演区顶部的百分比，100 在底边'),
    scale: optionalField(z.number().refine(n => n >= 0.1 && n <= 3), settings).describe('缩放倍数，0.1–3'),
    zIndex: optionalField(z.number().refine(n => Number.isInteger(n) && n >= -20 && n <= 20), settings).describe('层级 -20 至 20 的整数，越大越靠前'),
  }
}

export function initialStagingSchema(settings: ServerSettings) {
  return optionalField(z.array(z.object(placementFields(settings))), settings)
    .describe('角色的开场布局。只写需要调整的演员和字段，null 保留已有值，空数组恢复整场默认布局')
}

export function cueFields(settings: ServerSettings) {
  const optional = <T extends z.ZodType>(schema: T) => optionalField(schema, settings)
  return {
    ...placementFields(settings),
    lookId: optional(z.string()).describe('造型 ID；空串为默认造型，null 为继承'),
    expressionId: optional(z.string()).describe('当前造型可用的表情 ID；空串为中性表情，null 为继承'),
    motion: optional(motionSchema).describe('当前造型已登记的动作，仅在此句播放一次'),
  }
}

export function performanceSchema(settings: ServerSettings) {
  const cues = z.array(z.object(cueFields(settings)))
  return settings.provider === 'compatible' ? cues.nullish() : cues.nullable()
}

function normalizePlacement({ characterId, visible, x, y, scale, zIndex }: ModelPlacement): StageActorPlacement {
  return { characterId, ...(visible != null && { visible }), ...(x != null && { x }), ...(y != null && { y }),
    ...(scale != null && { scale }), ...(zIndex != null && { zIndex }) }
}

export function normalizePerformance(cues?: readonly ModelCue[] | null): PerformanceCue[] | undefined {
  return cues?.map(cue => ({
    ...normalizePlacement(cue), ...(cue.lookId != null && { lookId: cue.lookId }),
    ...(cue.expressionId != null && { expressionId: cue.expressionId }), ...(cue.motion && { motion: cue.motion }),
  }))
}

/** AI writes patch only the requested actors' fields. The manual scene editor sends a full replacement. */
export function patchInitialStaging(scene: Scene, patches?: readonly ModelPlacement[] | null) {
  if (patches == null) return
  if (new Set(patches.map(row => row.characterId)).size !== patches.length) throw new HttpError(422, '开场布局中同一角色只能出现一次')
  const rows = new Map((patches.length ? scene.initialStaging ?? [] : []).map(row => [row.characterId, row]))
  for (const patch of patches) rows.set(patch.characterId, { ...rows.get(patch.characterId), ...normalizePlacement(patch) })
  scene.initialStaging = [...rows.values()]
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
  if (scene.initialStaging) {
    const roster = new Set(getSceneCast(scene, project.characters).map(actor => actor.id))
    const previousRoster = previous ? getSceneCastIds(previous) : []
    // An editor may send the old layout alongside a newly shortened cast.
    scene.initialStaging = scene.initialStaging.filter(row => roster.has(row.characterId) || !previousRoster.includes(row.characterId))
    const ids = new Set<string>()
    for (const row of scene.initialStaging) {
      if (!roster.has(row.characterId)) throw new HttpError(422, `角色「${row.characterId}」未在本场出场`)
      if (ids.has(row.characterId)) throw new HttpError(422, '开场布局中同一角色只能出现一次')
      ids.add(row.characterId)
    }
  }
  validatePerformanceEdits(project, scene, scene.dialogue, previous?.dialogue)
}
