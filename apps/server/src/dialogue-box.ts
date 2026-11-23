import { isDeepStrictEqual } from 'node:util'
import { validateDialogueBoxBackground, type DialogueBoxSettings, type DialogueBoxStyle, type Project } from '@galgame/shared'
import { z } from 'zod'
import { HttpError } from './errors'
import type { ServerSettings } from './settings'

const color = z.string().refine(value => /^#[0-9a-f]{6}$/i.test(value), '颜色格式为 #RRGGBB').describe('#RRGGBB')
const mode = z.enum(['shared', 'character'])
const scalars = {
  backgroundColor: color, textColor: color, nameColor: color, borderColor: color,
  opacity: z.number().refine(n => n >= 0 && n <= 1).describe('仅背景层的不透明度，0 到 1'),
  fontFamily: z.enum(['serif', 'sans', 'mono']),
  fontSize: z.number().refine(n => Number.isInteger(n) && n >= 14 && n <= 36).describe('整数字号，14 到 36 像素'),
  borderRadius: z.number().refine(n => Number.isInteger(n) && n >= 0 && n <= 32).describe('圆角半径，0 到 32 整数像素'),
  imageFit: z.enum(['cover', 'contain', 'stretch']), position: z.enum(['top', 'center', 'bottom']),
}
const style = z.object({
  ...scalars, background: z.object({ type: z.enum(['image', 'svg']), value: z.string() }).strict().nullable(),
}).partial().strict()
const settingsSchema = z.object({ mode, base: style, characters: z.record(z.string(), style) }).strict()
const defaultSettings: DialogueBoxSettings = { mode: 'shared', base: {}, characters: {} }

export function validateBoxSettings(project: Project, data: unknown): DialogueBoxSettings {
  const result = settingsSchema.safeParse(data)
  if (!result.success) {
    const issue = result.error.issues[0]!
    throw new HttpError(400, `对白框配置无效，请检查 ${issue.path.join('.') || '配置格式'}`)
  }
  for (const id of Object.keys(result.data.characters)) {
    if (!project.characters.some(actor => actor.id === id)) throw new HttpError(400, `找不到对白框对应的角色「${id}」`)
  }
  try {
    for (const entry of [result.data.base, ...Object.values(result.data.characters)]) validateDialogueBoxBackground(entry.background)
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : '对白框背景无效')
  }
  return result.data
}

export function describeBoxStyle(entry: DialogueBoxStyle) {
  const { background, ...fields } = entry
  if (background === undefined) return fields
  return { ...fields, background: background === null ? null : { type: background.type } }
}

export function dialogueBoxContext(project: Project) {
  const config = project.dialogueBox ?? defaultSettings
  return { mode: config.mode, base: describeBoxStyle(config.base),
    characters: Object.fromEntries(Object.entries(config.characters).map(([id, entry]) => [id, describeBoxStyle(entry)])) }
}

function overrideFor(settings: DialogueBoxSettings, id: string) {
  return Object.hasOwn(settings.characters, id) ? settings.characters[id] : undefined
}

export function dialogueBoxEditContext(project: Project, characterId?: string) {
  const config = project.dialogueBox ?? defaultSettings
  const actor = characterId !== undefined ? project.characters.find(actor => actor.id === characterId) : undefined
  if (characterId !== undefined && !actor) throw new HttpError(404, '找不到要修改对白框的角色')
  const current = actor ? overrideFor(config, actor.id) ?? {} : config.base
  const art = actor && current.background === undefined ? config.base.background : current.background
  const editableSvg = art?.type === 'svg' && Buffer.byteLength(art.value) <= 8192 && !/data\s*:|<(?:[\w-]+:)?(?:image|feImage|foreignObject|script)\b/i.test(art.value)
    ? art.value : undefined
  return { story: project.title, synopsis: project.synopsis, mode: config.mode,
    target: actor ? { characterId: actor.id, name: actor.name, description: actor.description,
      personality: actor.personality, dialogueExample: actor.dialogueExample } : '全局默认',
    inherited: actor ? describeBoxStyle(config.base) : undefined, current: describeBoxStyle(current), editableSvg }
}

export function dialogueBoxPatchSchema(settings: ServerSettings) {
  const background = z.object({
    type: z.enum(['image', 'svg', 'none']),
    value: settings.provider === 'compatible' ? z.string().nullish() : z.string().nullable(),
  }).describe('image 填作者提供的图片地址；svg 填完整 SVG 源码；none 表示显式无图')
  const patch = z.object({
    mode: mode.nullable(), backgroundColor: color.nullable(), textColor: color.nullable(),
    nameColor: color.nullable(), borderColor: color.nullable(), opacity: scalars.opacity.nullable(),
    fontFamily: scalars.fontFamily.nullable(), fontSize: scalars.fontSize.nullable(), borderRadius: scalars.borderRadius.nullable(),
    imageFit: scalars.imageFit.nullable(), position: scalars.position.nullable(), background: background.nullable(),
    inheritFields: z.array(style.keyof()).nullable().describe('清除指定样式属性，恢复继承'),
    reset: z.boolean().nullable().describe('清空当前目标原有的样式属性'),
  })
  return settings.provider === 'compatible' ? patch.partial() : patch
}

export const boxInstructions = '为视觉小说对白框设计样式。根据角色身份和语气选色，保证文字与背景有足够对比。只填需要更改的属性，其余返回 null。局部恢复继承用 inheritFields，显式无图用 background.type=none。绘制装饰请使用带 viewBox 的完整独立 SVG 源码，留出正文空间，保留作者未要求变更的装饰。图片地址须由作者提供。设置角色专属样式会启用 character 模式；作者要求所有人共用时指定 mode=shared。'

type BoxPatch = z.infer<ReturnType<typeof dialogueBoxPatchSchema>>
export type BoxTarget = 'base' | 'character' | 'mode'

export function applyDialogueBoxPatch(project: Project, target: BoxTarget, characterId: string | null | undefined, patch: BoxPatch) {
  const previous = project.dialogueBox ?? defaultSettings
  const next: DialogueBoxSettings = { ...previous, mode: patch.mode ?? previous.mode }
  if (target === 'mode') {
    if (!patch.mode) throw new HttpError(400, '请选择共用或角色独立模式')
  } else {
    const actor = target === 'character' ? project.characters.find(person => person.id === characterId) : undefined
    if (target === 'character' && !actor) throw new HttpError(404, '找不到要修改对白框的角色')
    const old = actor ? overrideFor(previous, actor.id) : previous.base
    const entry: DialogueBoxStyle = patch.reset ? {} : { ...old }
    for (const field of patch.inheritFields ?? []) delete entry[field]
    for (const key of Object.keys(scalars) as (keyof typeof scalars)[]) {
      if (patch[key] != null) Object.assign(entry, { [key]: patch[key] })
    }
    if (patch.background) {
      const { type, value } = patch.background
      entry.background = type === 'none' ? null : { type, value: value ?? '' }
    }
    if (actor) {
      next.characters = { ...previous.characters, [actor.id]: entry }
      if (!Object.keys(entry).length) delete next.characters[actor.id]
      else next.mode = patch.mode ?? 'character'
    } else next.base = entry
  }
  const validated = validateBoxSettings(project, next)
  if (isDeepStrictEqual(previous, validated)) return false
  project.dialogueBox = validated
  return true
}
