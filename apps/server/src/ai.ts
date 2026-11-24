import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { DEFAULT_TIME_SETTINGS, getChoiceLockReason, getProtectedSceneIds, getPerformanceLines, getSceneCastIds, resolveStagePlacement, getCurrentMinutes, getGameTime, getNextMinutes, type AIRequest, type Character, type Choice, type Dialogue, type LoreEntry, type Project, type Scene, type Turn } from '@galgame/shared'
import { characterContext, sceneContext } from './asset-context'
import { authoredChoiceSchema, resolveAuthoredChoices, routeVariables } from './ai-story-rules'
import { validateSceneRules } from './story-rules'
import { applyDialogueBoxPatch, boxInstructions, dialogueBoxEditContext, dialogueBoxPatchSchema } from './dialogue-box'
import { initialStagingSchema, patchInitialStaging, normalizePerformance, performanceSchema, validatePerformance, validateSceneEdits } from './performance'
import { renderPortrait, renderSceneImage } from './items'
import { HttpError } from './errors'
import type { ServerSettings } from './settings'

const system = '你是 GalGame 编剧和美术设定师。请用作者使用的语言创作，默认使用简体中文。延续当前角色的语言习惯、人物关系、世界观和已发生的事件。台词适合逐句显示在视觉小说的对话框。可用 performance 为任意在场角色编排造型、表情和单次动作，只使用角色 looks 目录中已登记的 ID 和动作。缺省继承，换造型重置表情。为入场、退场和走位编排 visible/x/y/scale/zIndex，仅填写变化字段。坐标为角色底部中心相对于表演区的百分比，y=100 为底边。'
// Keep content constraints local so strict model APIs can share the same wire schema.
const requiredText = z.string().refine(value => value.trim().length > 0, '需要非空文本')
function nullableField<T extends z.ZodType>(field: T, settings: ServerSettings) {
  return settings.provider === 'compatible' ? field.nullish() : field.nullable()
}
function dialogueFields(settings: ServerSettings) {
  return z.array(z.object({
    speaker: z.string().describe('发言角色名，环境或心理描写用“旁白”'),
    text: requiredText,
    characterId: nullableField(z.string(), settings).describe('绑定已有角色 ID；旁白或未绑定时用 null'),
    performance: performanceSchema(settings),
  })).refine(lines => lines.length > 0, '需要至少一句对白').describe('至少一句对白或旁白')
}
function resolveLines(project: Project, lines: z.infer<ReturnType<typeof dialogueFields>>): Dialogue[] {
  return lines.map(({ speaker, text, characterId, performance }) => {
    const line: Dialogue = { speaker, text }
    if (characterId && project.characters.some(person => person.id === characterId)) line.characterId = characterId
    if (performance) line.performance = normalizePerformance(performance)
    return line
  })
}
const characterFields = z.object({
  name: requiredText,
  description: z.string(),
  personality: z.string(),
  firstMessage: z.string(),
  scenario: z.string().describe('角色与玩家相遇的情境、当前处境'),
  dialogueExample: z.string().describe('能体现角色语气的对话示例'),
  portraitPrompt: z.string(),
})
const loreFields = z.object({
  title: requiredText,
  keys: z.array(z.string()).describe('该条目的触发关键词'),
  content: requiredText,
})
function sceneFields(settings: ServerSettings) {
  return z.object({
    title: requiredText,
    location: z.string(),
    summary: z.string(),
    backgroundPrompt: z.string(),
    portraitCharacterId: z.string().nullable().describe('已知的角色 ID，无立绘时用 null'),
    dialogue: dialogueFields(settings),
    visualMode: nullableField(z.enum(['cg', 'layered']), settings),
    castMode: nullableField(z.enum(['together', 'speaking']), settings),
    castIds: nullableField(z.array(z.string()), settings).describe('从左到右的出场角色 ID'),
    initialStaging: initialStagingSchema(settings),
    endingTitle: nullableField(z.string(), settings).describe('结局名称，空字符串表示普通场景'),
    choices: z.array(authoredChoiceSchema(settings)),
  })
}
const playChoices = z.array(requiredText)
  .refine(choices => choices.length === 3 && new Set(choices).size === 3, '需要三个不同的行动选项')
  .describe('三个有实质区别的、玩家可以马上采取的行动')

export function languageModel(settings: ServerSettings) {
  const options = { apiKey: settings.apiKey || undefined, baseURL: settings.baseURL || undefined }
  switch (settings.provider) {
    case 'openai': return createOpenAI(options)(settings.model)
    case 'anthropic': return createAnthropic(options)(settings.model)
    case 'google': return createGoogleGenerativeAI(options)(settings.model)
    case 'compatible':
      if (!settings.baseURL.trim()) throw new HttpError(400, '请在模型设置中填写兼容服务的 Base URL')
      return createOpenAICompatible({ ...options, baseURL: settings.baseURL, name: 'compatible' })(settings.model)
    case 'demo': throw new HttpError(400, '使用 AI 创作需要先在模型设置中连接语言模型')
  }
}

export async function generate<T>(settings: ServerSettings, schema: z.ZodType<T>, prompt: string, signal?: AbortSignal): Promise<T> {
  const model = languageModel(settings)
  if (settings.provider === 'compatible') {
    // Local chat-completions servers do not all implement response_format/json_schema.
    const jsonSchema = JSON.stringify(z.toJSONSchema(schema))
    const { text } = await generateText({
      model, abortSignal: signal,
      system,
      prompt: `${prompt}\n请仅返回符合此 JSON Schema 的 JSON 对象：\n${jsonSchema}`,
    })
    try {
      return schema.parse(JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')))
    } catch {
      throw new HttpError(502, '模型返回的 JSON 与所需格式不符，请重试或更换模型')
    }
  }
  const { output } = await generateText({ model, system, prompt, abortSignal: signal, output: Output.object({ schema }) })
  return output
}

async function revise<Fields extends Record<string, z.ZodType>>(settings: ServerSettings, fields: z.ZodObject<Fields>, prompt: string) {
  // Strict output providers require every property. Null means the original field stays untouched.
  const shape = Object.fromEntries(Object.entries(fields.shape).map(([key, field]) => [key, field.nullable()]))
  const nullable = z.object(shape)
  const patch = await generate(settings, settings.provider === 'compatible' ? nullable.partial() : nullable,
    `${prompt}\n仅填写作者要求变更的字段，其余字段返回 null。作者要求清空文本时返回空字符串。`)
  const changes = Object.entries(patch).filter(([, value]) => value !== null)
  return fields.partial().parse(Object.fromEntries(changes))
}

function bookContext(entry: LoreEntry) {
  return { title: entry.title, keys: entry.keys, content: entry.content, enabled: entry.enabled }
}

function authorContext(project: Project) {
  return {
    title: project.title,
    synopsis: project.synopsis,
    worldview: project.worldview,
    characters: project.characters.map(characterContext),
    lore: project.lore.filter(entry => entry.enabled).map(bookContext),
    variables: project.variables ?? [], scenes: project.scenes.map(sceneContext),
  }
}

function replace<T extends { id: string }>(items: T[], value: T) {
  if (!items.some(item => item.id === value.id)) return [...items, value]
  return items.map(item => item.id === value.id ? value : item)
}

function target<T extends { id: string }>(items: T[], id?: string) {
  if (!id) return undefined
  const found = items.find(item => item.id === id)
  if (!found) throw new HttpError(404, '找不到要修改的素材')
  return found
}

export async function authorWithAI(project: Project, request: AIRequest, settings: ServerSettings): Promise<Project> {
  const { kind, itemId, instruction } = request
  const prompt = (task: string, current?: unknown) => [
    `任务：${task}`,
    `作品资料：${JSON.stringify(authorContext(project))}`,
    current ? `编辑对象：${JSON.stringify(current)}。请保留作者未要求修改的内容。` : '',
    `作者要求：${instruction}`,
  ].filter(Boolean).join('\n')

  switch (kind) {
    case 'dialogueBox': {
      const context = dialogueBoxEditContext(project, itemId)
      const patch = await generate(settings, dialogueBoxPatchSchema(settings),
        `${boxInstructions}\n目标设定：${JSON.stringify(context)}\n作者要求：${instruction}`)
      const updated = { ...project }
      applyDialogueBoxPatch(updated, itemId !== undefined ? 'character' : 'base', itemId, patch)
      return updated
    }
    case 'worldview': {
      const { worldview } = await generate(settings, z.object({ worldview: requiredText }),
        prompt('创作或修改作品的世界观，描述时代、社会、环境和运行规则。', project.worldview))
      return { ...project, worldview }
    }
    case 'plot': {
      const { synopsis } = await generate(settings, z.object({ synopsis: requiredText }),
        prompt('创作或改写作品的剧情大纲，包括主要矛盾和发展方向。', project.synopsis))
      return { ...project, synopsis }
    }
    case 'character': {
      const current = target(project.characters, itemId)
      const task = prompt('创作或修改一张角色卡。', current && characterContext(current))
      const character = current
        ? { ...current, ...await revise(settings, characterFields.extend({ portraitType: z.enum(['image', 'gif', 'live2d']) }), task) }
        : { id: crypto.randomUUID(), portraitUrl: '', ...await generate(settings, characterFields, task) }
      return { ...project, characters: replace(project.characters, character) }
    }
    case 'lore': {
      const current = target(project.lore, itemId)
      const task = prompt('创作或修改一个可用于后续故事创作的世界书条目。', current && bookContext(current))
      const entry = current
        ? { ...current, ...await revise(settings, loreFields.extend({ content: z.string(), enabled: z.boolean() }), task) }
        : { id: crypto.randomUUID(), enabled: true, ...await generate(settings, loreFields, task) }
      return { ...project, lore: replace(project.lore, entry) }
    }
    case 'scene': {
      const current = target(project.scenes, itemId)
      const schema = sceneFields(settings)
      const task = prompt('编排场景。CG 表示整张事件图，layered 表示角色叠在背景之上。按要求使用作品已有的变量设置分支条件和效果；结局填写 endingTitle。', current && sceneContext(current))
      const fields = current ? await revise(settings, schema, task) : await generate(settings, schema, task)
      const scene: Scene = current ? { ...current } : {
        id: crypto.randomUUID(), title: '', location: '', summary: '', backgroundPrompt: '', backgroundUrl: '', choices: [], dialogue: [],
      }
      for (const field of ['title', 'location', 'summary', 'backgroundPrompt'] as const) {
        if (fields[field] != null) scene[field] = fields[field]
      }
      if (fields.visualMode) scene.visualMode = fields.visualMode
      if (fields.castMode) scene.castMode = fields.castMode
      if (fields.castIds) {
        scene.castIds = [...new Set(fields.castIds.filter(id => project.characters.some(person => person.id === id)))]
        scene.portraitCharacterId = scene.castIds[0]
      } else if (!scene.castIds && fields.portraitCharacterId != null) {
        scene.portraitCharacterId = project.characters.find(person => person.id === fields.portraitCharacterId)?.id
      }
      patchInitialStaging(scene, fields.initialStaging)
      if (fields.dialogue) scene.dialogue = resolveLines(project, fields.dialogue)
      validateSceneEdits(project, scene, current)
      if (fields.endingTitle != null) {
        if (fields.endingTitle.trim()) scene.ending = { title: fields.endingTitle.trim() }
        else delete scene.ending
      }
      if (fields.choices) scene.choices = resolveAuthoredChoices(project, fields.choices, current?.choices)
      validateSceneRules(project, scene)
      return { ...project, scenes: replace(project.scenes, scene) }
    }
    case 'dialogue': {
      const scene = target(project.scenes, itemId)
      if (!scene) throw new HttpError(400, '请选择要编写对话的场景')
      const lines = await generate(settings, z.object({ dialogue: dialogueFields(settings) }),
        prompt('根据设定创作或改写这个场景的整段对白。', sceneContext(scene)))
      const updated = { ...scene, dialogue: resolveLines(project, lines.dialogue) }
      validateSceneEdits(project, updated, scene)
      return { ...project, scenes: replace(project.scenes, updated) }
    }
    case 'portrait': {
      const character = target(project.characters, itemId)
      if (!character) throw new HttpError(400, '请选择要绘制立绘的角色')
      const { artPrompt } = await generate(settings, z.object({ artPrompt: requiredText }),
        prompt('写出可直接用于角色立绘的绘图提示词，具体描述外观、姿势、表情和画风。', characterContext(character)))
      const updated = { ...character, portraitPrompt: artPrompt }
      if (settings.imageEndpoint) await renderPortrait(updated, settings)
      return { ...project, characters: replace(project.characters, updated) }
    }
    case 'background': {
      const scene = target(project.scenes, itemId)
      if (!scene) throw new HttpError(400, '请选择要绘制背景的场景')
      const { artPrompt } = await generate(settings, z.object({ artPrompt: requiredText }),
        prompt(scene.visualMode === 'cg'
          ? '为事件 CG 编写完整插画提示词，描述人物动作、地点、构图、光线与氛围。'
          : '为分层舞台编写背景图提示词，描述地点、构图、光线与氛围，为独立角色立绘留出空间。', sceneContext(scene)))
      const updatedScene = { ...scene, backgroundPrompt: artPrompt }
      if (settings.imageEndpoint) await renderSceneImage(updatedScene, settings)
      return { ...project, scenes: replace(project.scenes, updatedScene) }
    }
  }
}

function playContext(project: Project, input: string) {
  const play = project.play
  if (!play) throw new HttpError(400, '请先开始试玩')
  const current = project.scenes.find(scene => scene.id === play.sceneId)
  const turn = play.history.at(-1)
  const protectedScenes = getProtectedSceneIds(project)
  const timeline = turn ? getPerformanceLines(play, turn, turn.dialogue.length - 1) : { lines: [], index: -1 }
  const currentPlacement = current && getSceneCastIds(current).map(characterId => ({
    characterId, ...resolveStagePlacement(current, characterId, timeline.lines, timeline.index),
  }))
  const recent = [current?.title, current?.location, current?.summary, ...play.history.slice(-3).flatMap(turn =>
    [turn.input, ...turn.dialogue.flatMap(line => [line.speaker, line.text])]), input].join('\n')
  const lore = project.lore.filter(entry => {
    if (!entry.enabled) return false
    if (entry.source?.constant || !entry.keys.length) return true
    const ignoreCase = !(entry.source?.case_sensitive ?? entry.source?.caseSensitive)
    const haystack = ignoreCase ? recent.toLowerCase() : recent
    return entry.keys.some(key => haystack.includes(ignoreCase ? key.toLowerCase() : key))
  })
  return {
    title: project.title,
    synopsis: project.synopsis,
    worldview: project.worldview,
    characters: project.characters.map(characterContext),
    lore: lore.map(bookContext),
    locations: project.scenes.filter(scene => scene.id === current?.id || !protectedScenes.has(scene.id)).map(scene => ({ id: scene.id, title: scene.title, location: scene.location, summary: scene.summary, castIds: getSceneCastIds(scene), castMode: scene.castMode, initialStaging: scene.initialStaging })),
    currentScene: current && { ...sceneContext(current), choices: current.choices.filter(choice => !getChoiceLockReason(project, choice)) }, currentPlacement,
    storyVariables: routeVariables(project),
    currentTime: getGameTime(getCurrentMinutes(project)),
    minutesPerTurn: (project.timeSettings ?? DEFAULT_TIME_SETTINGS).minutesPerTurn,
    history: play.history,
    previousChoices: play.choices.filter(choice => !choice.hideWhenLocked || !getChoiceLockReason(project, choice)).map(choice => choice.text),
    playerInput: input,
  }
}

export async function generateChoices(project: Project, settings: ServerSettings): Promise<Choice[]> {
  const context = playContext(project, '')
  const { choices } = await generate(settings, z.object({ choices: playChoices }),
    `根据当前路线的 storyVariables 和已发生的剧情提出三个新的可行行动，避开刚出现的选项。重抽不改变变量、时间或结局。\n${JSON.stringify(context)}`)
  return choices.map(text => ({ text }))
}

export async function generateNext(project: Project, input: string, settings: ServerSettings, timeMinutes = getNextMinutes(project)): Promise<{ turn: Turn; choices: Choice[] }> {
  const context = { ...playContext(project, input), arrivalTime: getGameTime(timeMinutes) }
  const schema = z.object({
    sceneId: z.string().describe('可最贴切呈现新剧情的已有场景 ID'),
    title: requiredText, location: z.string(), dialogue: dialogueFields(settings), choices: playChoices,
  })
  const next = await generate(settings, schema,
    `依据 currentTime 与 arrivalTime 推进剧情。以 storyVariables 为当前路线已结算的事实，避免猜测或更改变量及宣告结局。请从 locations 选择背景，续写 2 至 5 句对白或旁白，并提供三个可行的行动。\n${JSON.stringify(context)}`)
  const sceneId = context.locations.find(scene => scene.id === next.sceneId)?.id ?? project.play!.sceneId
  const dialogue = resolveLines(project, next.dialogue)
  const scene = project.scenes.find(entry => entry.id === sceneId)!
  const prior = project.play!.history.at(-1)
  const preceding = prior?.sceneId === sceneId ? getPerformanceLines(project.play, prior, prior.dialogue.length - 1).lines : []
  validatePerformance(project, scene, dialogue, preceding)
  return {
    turn: { sceneId, title: next.title, location: next.location, dialogue, input, timeMinutes },
    choices: next.choices.map(text => ({ text })),
  }
}
