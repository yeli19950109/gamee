import { isDeepStrictEqual } from 'node:util'
import { stepCountIs, tool, ToolLoopAgent } from 'ai'
import { z } from 'zod'
import { getCurrentMinutes, getGameTime, type AgentResult, type AgentStep, type Character, type ItemKind, type LoreEntry, type Project, type Scene, type StagePreview } from '@galgame/shared'
import { languageModel } from './ai'
import { HttpError } from './errors'
import { putItem, renderArt } from './items'
import { characterContext, sceneContext } from './asset-context'
import { authoredChoiceSchema, resolveAuthoredChoices, storyValueSchema } from './ai-story-rules'
import { setStoryVariables, validateSceneRules } from './story-rules'
import { applyDialogueBoxPatch, boxInstructions, dialogueBoxContext, dialogueBoxPatchSchema } from './dialogue-box'
import { setGameTime } from './play'
import { cueFields, initialStagingSchema, patchInitialStaging, normalizePerformance, performanceSchema, validateSceneEdits } from './performance'
import type { ServerSettings } from './settings'
import { editCurrentTurn, editStagePerformance, stageContext, stagePreview } from './stage-context'

const maxSteps = 12
const text = z.string()
const nonempty = text.refine(value => value.trim().length > 0, '文本不能为空')
const projectFields = { title: '作品名', synopsis: '剧情大纲', worldview: '世界观' } as const
type Item = Character | LoreEntry | Scene

function existing<T extends Item>(items: T[], id: string | null | undefined) {
  if (id == null) return undefined
  const match = items.find(item => item.id === id)
  if (!match) throw new Error(`素材 ID「${id}」不存在，请通过 inspectProject 核对。`)
  return match
}

function applyFields<T extends object>(original: T, fields: { [K in keyof T]?: T[K] | null }) {
  const changes = Object.entries(fields).filter(([, value]) => value != null)
  return { ...original, ...Object.fromEntries(changes) } as T
}

function inspect(project: Project) {
  return {
    id: project.id, title: project.title, worldview: project.worldview, synopsis: project.synopsis,
    dialogueBox: dialogueBoxContext(project), characters: project.characters.map(characterContext),
    lore: project.lore.map(({ source: _source, ...fields }) => fields),
    variables: project.variables ?? [], scenes: project.scenes.map(sceneContext),
  }
}

interface StageMode {
  lineIndex: number
  onStep: (step: AgentStep, preview?: StagePreview) => void
}

export async function runAuthorAgent(project: Project, instruction: string, settings: ServerSettings, signal?: AbortSignal, stage?: StageMode): Promise<AgentResult> {
  const model = languageModel(settings)
  const draft = structuredClone(project)
  const steps: AgentStep[] = []
  const failures: { tool: string; message: string }[] = []
  let queue = Promise.resolve()
  let previousPreview = stage && stagePreview(draft, stage.lineIndex)

  // The SDK can execute a batch concurrently. Let reads and writes see a single ordered draft.
  function execute<T extends { label: string; changed: boolean }>(name: string, action: () => T | Promise<T>) {
    const result = queue.then(async () => {
      signal?.throwIfAborted()
      const receipt = await action()
      signal?.throwIfAborted()
      const step = { tool: name, label: receipt.label, changed: receipt.changed }
      steps.push(step)
      if (stage) {
        const next = receipt.changed ? stagePreview(draft, stage.lineIndex) : previousPreview
        stage.onStep(step, isDeepStrictEqual(previousPreview, next) ? undefined : next)
        previousPreview = next
      }
      return receipt
    })
    queue = result.then(() => {}, () => {})
    return result
  }

  // Strict function calling uses explicit nulls; compatible models may omit unedited fields.
  function editable<T extends z.ZodType>(field: T) {
    return settings.provider === 'compatible' ? field.nullish() : field.nullable()
  }
  const id = editable(nonempty).describe('新建时为 null，修改时填写素材 ID')
  const lines = editable(z.array(z.object({ speaker: text, text: nonempty, characterId: editable(nonempty), performance: performanceSchema(settings) })))
  function resolveLines(value: z.infer<typeof lines>) {
    return value?.map(({ characterId, speaker, text, performance }) => {
      if (characterId) existing(draft.characters, characterId)
      return { speaker, text, ...(characterId && { characterId }), ...(performance && { performance: normalizePerformance(performance) }) }
    })
  }
  const options = editable(z.array(authoredChoiceSchema(settings)))
  function save(kind: ItemKind, category: string, before: Item | undefined, item: Item) {
    const title = 'name' in item ? item.name : item.title
    if (!title.trim()) throw new Error(`请填写${category}名称`)
    const changed = !isDeepStrictEqual(before, item)
    if (changed) putItem(draft, kind, item.id, item)
    const verb = !before ? '创建' : changed ? '修改' : '保留'
    return { id: item.id, label: `${verb}${category}「${title}」`, changed }
  }

  const agent = new ToolLoopAgent({
    model,
    instructions: [
      '使用 performance 可为任何在场角色编排造型、表情及仅本句的一次动作。只能引用角色 looks 目录中的 ID/动作，未指定的造型和表情会继承。用 visible/x/y/scale/zIndex 控制指定演员进退场、底部中心位置、缩放及层级；未指明的字段继承。只调整当前这一句用 setStagePerformance，调整场景开场布局用 writeScene.initialStaging。',
      'visualMode=cg 使用整张事件图，layered 使用背景与独立立绘。castIds 按从左到右排列；castMode=together 为同时出场，speaking 只显示发言者。对白可用 characterId 绑定角色。',
      '你是视觉小说创作工作台的编剧助手。根据作者要求，亲自使用工具读取或编辑当前作品，并依据工具结果决定下一步。',
      stage
        ? '正在与试玩舞台上的作者多轮交谈。依据舞台资料可直接回答普通问题；需要额外资料时用 inspectProject，要求修改时实际调用工具。用 writeCurrentLine 改当前这句，writeCurrentTurn 调整这一回合，作者要求改剧本时用 writeScene。setStageTime 设置存档中的故事时间。'
        : '先用 inspectProject 获取设定、素材与 ID。',
      '新建素材时 id 传 null，后续引用必须使用工具返回的真实 ID。修改时无关字段传 null。',
      '故事开关和数值用 writeStoryVariable 定义，在 writeScene 的 choices 中引用返回的 variableId 编排 conditions（全部满足）和 effects（玩家真正选中时执行）。布尔只用 eq、ne 和 set，数值可以比较和加减。结局场景填写 endingTitle。作品变量定义与当前路线的已结算值分别保存。',
      '工具报错时核对资料并用同一工具修正。只在作者要求出图且生图服务已连接时调用 renderImage。已要求实际出图但服务不可用时明确说明。',
      '完成后停止调用工具，用简短中文交代实际结果。只读任务基于实际查询作答。不要声称执行了未调用的工具。',
      `生图服务：${settings.imageEndpoint ? '已连接' : '未配置'}。`,
    ].join('\n'),
    stopWhen: stepCountIs(maxSteps),
    tools: {
      inspectProject: tool({
        description: '读取当前作品草稿，包含所有角色、世界书条目、场景、对话、选项和素材 ID。',
        inputSchema: z.object({}),
        execute: () => execute('inspectProject', () => ({
          ...inspect(draft), currentStage: stage && stageContext(draft, stage.lineIndex), label: '读取作品草稿', changed: false,
        })),
      }),
      setDialogueBox: tool({
        description: '编排作品对白框。base 改全员默认，character 按角色 ID 改专属覆盖，mode 仅切换共用/角色模式。' + boxInstructions,
        inputSchema: dialogueBoxPatchSchema(settings).extend({
          target: z.enum(['base', 'character', 'mode']), characterId: editable(nonempty),
        }),
        execute: ({ target, characterId, ...patch }) => execute('setDialogueBox', () => {
          const changed = applyDialogueBoxPatch(draft, target, characterId, patch)
          const label = target === 'mode' ? '切换对白框模式'
            : target === 'base' ? '调整全局对白框' : `调整「${existing(draft.characters, characterId)!.name}」对白框`
          return { label, changed }
        }),
      }),
      writeProject: tool({
        description: '写入指定的作品名、世界观或剧情大纲。',
        inputSchema: z.object({ field: z.enum(['title', 'worldview', 'synopsis']), value: text }),
        execute: ({ field, value }) => execute('writeProject', () => {
          if (field === 'title' && !value.trim()) throw new Error('请填写作品名')
          const changed = draft[field] !== value
          draft[field] = value
          return { id: draft.id, label: (changed ? '修改' : '保留') + projectFields[field], changed }
        }),
      }),
      writeStoryVariable: tool({
        description: '定义一个剧情开关或数值。新建时返回可用于条件和效果的 ID；编辑已有定义时传其 ID。initialValue 是新路线的初始值。',
        inputSchema: z.object({ id, name: nonempty, type: z.enum(['boolean', 'number']), initialValue: storyValueSchema }),
        execute: ({ id, ...fields }) => execute('writeStoryVariable', () => {
          const variables = draft.variables ?? []
          if (id != null && !variables.some(definition => definition.id === id)) throw new Error('找不到要修改的剧情变量')
          const definition = { id: id ?? crypto.randomUUID(), ...fields }
          const next = id == null ? [...variables, definition] : variables.map(item => item.id === id ? definition : item)
          const changed = !isDeepStrictEqual(variables, next)
          if (changed) setStoryVariables(draft, next)
          return { id: definition.id, label: `编排剧情变量「${definition.name}」`, changed }
        }),
      }),
      writeCharacter: tool({
        description: '新建角色或修改角色卡指定字段，包括相遇情境、示例对白及立绘提示词。新建必须填写 name。',
        inputSchema: z.object({
          id, name: editable(nonempty), description: editable(text), personality: editable(text),
          portraitType: editable(z.enum(['image', 'gif', 'live2d'])),
          firstMessage: editable(text), scenario: editable(text), dialogueExample: editable(text), portraitPrompt: editable(text),
        }),
        execute: ({ id, ...changes }) => execute('writeCharacter', () => {
          const before = existing(draft.characters, id)
          const character = applyFields<Character>(before ?? {
            id: crypto.randomUUID(), name: '', description: '', personality: '', firstMessage: '', scenario: '', dialogueExample: '', portraitPrompt: '', portraitUrl: '',
          }, changes)
          return save('characters', '角色', before, character)
        }),
      }),
      writeLore: tool({
        description: '新建或修改世界书条目、关键词和启用状态。新建必须填写 title。',
        inputSchema: z.object({ id, title: editable(nonempty), content: editable(text), keys: editable(z.array(text)), enabled: editable(z.boolean()) }),
        execute: ({ id, ...changes }) => execute('writeLore', () => {
          const before = existing(draft.lore, id)
          const entry = applyFields<LoreEntry>(before ?? { id: crypto.randomUUID(), title: '', keys: [], content: '', enabled: true }, changes)
          return save('lore', '世界书条目', before, entry)
        }),
      }),
      writeScene: tool({
        description: '新建或修改场景、背景提示词、立绘角色、对白和分支。新建需 title，空字符串移除立绘，空数组清空对白或选项。',
        inputSchema: z.object({
          id, title: editable(nonempty), location: editable(text), summary: editable(text), backgroundPrompt: editable(text),
          portraitCharacterId: editable(text), castIds: editable(z.array(nonempty)), initialStaging: initialStagingSchema(settings),
          visualMode: editable(z.enum(['cg', 'layered'])), castMode: editable(z.enum(['together', 'speaking'])),
          dialogue: lines, choices: options, endingTitle: editable(text).describe('设置结局名称；空字符串取消结局'),
        }),
        execute: ({ id, choices, dialogue, castIds, initialStaging, endingTitle, ...changes }) => execute('writeScene', () => {
          const before = existing(draft.scenes, id)
          if (changes.portraitCharacterId) existing(draft.characters, changes.portraitCharacterId)
          const scene = applyFields<Scene>(before ?? {
            id: crypto.randomUUID(), title: '', location: '', summary: '', backgroundUrl: '', backgroundPrompt: '', dialogue: [], choices: [],
          }, changes)
          if (changes.portraitCharacterId === '') delete scene.portraitCharacterId
          if (castIds) {
            for (const id of castIds) existing(draft.characters, id)
            scene.castIds = [...new Set(castIds)]
            scene.portraitCharacterId = scene.castIds[0]
          }
          patchInitialStaging(scene, initialStaging)
          const resolvedLines = resolveLines(dialogue)
          if (resolvedLines) scene.dialogue = resolvedLines
          const resolved = choices && resolveAuthoredChoices(draft, choices, before?.choices)
          if (resolved) scene.choices = resolved
          if (endingTitle != null) {
            if (endingTitle.trim()) scene.ending = { title: endingTitle.trim() }
            else delete scene.ending
          }
          validateSceneRules(draft, scene)
          let synced = false
          if (stage && scene.id === draft.play?.sceneId) {
            validateSceneEdits(draft, scene, before)
            synced = editCurrentTurn(draft, { title: changes.title, location: changes.location, dialogue: resolvedLines, choices: resolved,
              ...(endingTitle != null && { ending: scene.ending ?? null }) }, scene)
          }
          const receipt = save('scenes', '场景', before, scene)
          return synced && !receipt.changed ? { ...receipt, changed: true, label: '同步当前舞台内容' } : receipt
        }),
      }),
      renderImage: tool({
        description: '根据已保存的提示词生成静态立绘或当前模式的场景画面。GIF 和 Live2D 角色只更新静态备用图。',
        inputSchema: z.object({ kind: z.enum(['portrait', 'background']), id: nonempty }),
        execute: ({ kind, id }) => execute('renderImage', async () => {
          const phase = stage && kind === 'background' && id === draft.play?.sceneId
            ? getGameTime(getCurrentMinutes(draft)).phase : undefined
          await renderArt(draft, kind, id, settings, signal, phase)
          if (kind === 'portrait') {
            const character = existing(draft.characters, id)!
            const asset = character.portraitType === 'gif' || character.portraitType === 'live2d' ? '备用静态立绘' : '立绘'
            return { id, label: `生成「${character.name}」${asset}`, changed: true }
          }
          const scene = existing(draft.scenes, id)!
          return { id, label: `生成「${scene.title}」${scene.visualMode === 'cg' ? '事件 CG' : '背景'}`, changed: true }
        }),
      }),
      ...(stage && {
        writeCurrentLine: tool({
          description: '仅修改舞台当前句。可写入整句的完整 performance 列表；修改单个角色的演出请用 setStagePerformance。',
          inputSchema: z.object({ speaker: editable(text), text: editable(nonempty), characterId: editable(text).describe('指定发言角色 ID；空字符串解除绑定'), performance: performanceSchema(settings) }),
          execute: ({ speaker, text, characterId, performance }) => execute('writeCurrentLine', () => {
            const turn = draft.play!.history.at(-1)!
            const index = Math.min(stage.lineIndex, Math.max(0, turn.dialogue.length - 1))
            const dialogue = [...turn.dialogue]
            const content = text ?? dialogue[index]?.text
            if (!content) throw new Error('请填写这一句对白')
            const previous = dialogue[index]
            const name = speaker ?? previous?.speaker ?? '旁白'
            const member = characterId ?? (name === previous?.speaker ? previous.characterId : undefined)
            if (member) existing(draft.characters, member)
            dialogue[index] = { ...previous, text: content, speaker: name }
            if (member) dialogue[index].characterId = member
            else delete dialogue[index].characterId
            if (performance) dialogue[index].performance = normalizePerformance(performance)
            const changed = editCurrentTurn(draft, { dialogue })
            return { id: turn.sceneId, label: `调整当前回合第 ${index + 1} 句对白`, changed }
          }),
        }),
        setStagePerformance: tool({
          description: '仅修改舞台当前这一句中指定演员的造型、表情、动作、显隐或站位。其余角色和对白保持。空字符串恢复默认；clearMotion 为 true 移除本句动作。',
          inputSchema: z.object({ ...cueFields(settings), clearMotion: editable(z.boolean()) }),
          execute: ({ clearMotion, ...fields }) => execute('setStagePerformance', () => {
            const cue = normalizePerformance([fields])![0]!
            const changed = editStagePerformance(draft, stage.lineIndex, cue, clearMotion === true)
            const name = existing(draft.characters, fields.characterId)!.name
            return { id: fields.characterId, label: `编排「${name}」当前演出`, changed }
          }),
        }),
        writeCurrentTurn: tool({
          description: '仅更新当前试玩回合的标题、地点、对白和选项。sceneId 可切换画面使用的已有场景。保留剧本与历史回合。',
          inputSchema: z.object({ sceneId: editable(nonempty), title: editable(nonempty), location: editable(text), dialogue: lines, choices: options }),
          execute: ({ choices, dialogue, ...fields }) => execute('writeCurrentTurn', () => {
            const changed = editCurrentTurn(draft, { ...fields, dialogue: resolveLines(dialogue),
              choices: choices && resolveAuthoredChoices(draft, choices, draft.play!.choices) })
            return { id: draft.play!.sceneId, label: changed ? '调整当前舞台回合' : '保留当前舞台回合', changed }
          }),
        }),
        setStageTime: tool({
          description: '立即设置当前回合的故事时间。day 从 1 起算，hour 为 0–23，minute 为 0–59。',
          inputSchema: z.object({
            day: z.number().refine(n => Number.isSafeInteger(n) && n >= 1, '天数须为正整数'),
            hour: z.number().refine(n => Number.isInteger(n) && n >= 0 && n < 24, '小时范围为 0–23'),
            minute: z.number().refine(n => Number.isInteger(n) && n >= 0 && n < 60, '分钟范围为 0–59'),
          }),
          execute: ({ day, hour, minute }) => execute('setStageTime', () => {
            const minutes = (day - 1) * 1440 + hour * 60 + minute
            const changed = minutes !== getCurrentMinutes(draft)
            setGameTime(draft, minutes)
            return { id: draft.play!.sceneId, label: `设置时间为第 ${day} 天 ${getGameTime(minutes).clock}`, changed }
          }),
        }),
      }),
    },
    onStepFinish({ content }) {
      // Only a successful retry on a later model turn can resolve an earlier failure.
      for (const part of content) {
        if (part.type !== 'tool-result') continue
        const index = failures.findIndex(failure => failure.tool === part.toolName)
        if (index !== -1) failures.splice(index, 1)
      }
      for (const part of content) {
        if (part.type === 'tool-error') failures.push({
          tool: part.toolName, message: part.error instanceof Error ? part.error.message : String(part.error),
        })
      }
    },
  })
  const result = stage
    ? await agent.generate({
      messages: [
        ...(draft.play?.directorChat ?? []).map(({ role, text }) => ({ role, content: text })),
        { role: 'user', content: `当前舞台资料：${JSON.stringify(stageContext(draft, stage.lineIndex))}\n我的问题或指令：${instruction}` },
      ],
      abortSignal: signal,
    })
    : await agent.generate({ prompt: instruction, abortSignal: signal })
  signal?.throwIfAborted()
  if (failures.length) throw new HttpError(502, `工具 ${failures[0]!.tool} 执行失败：${failures[0]!.message}。本次修改未保存。`)
  if (result.toolCalls.length && result.steps.length >= maxSteps) {
    throw new HttpError(422, `已达到 ${maxSteps} 轮调用上限，修改未保存。请把任务拆小后重试。`)
  }
  if (result.finishReason !== 'stop' || result.toolCalls.length || !result.text.trim()) {
    throw new HttpError(502, '模型提前结束，本次修改未保存。请缩短任务或换用支持工具调用的模型。')
  }
  if (!stage && !steps.length) throw new HttpError(422, '模型没有调用创作工具。请使用支持工具调用的模型后重试。')
  return { project: draft, summary: result.text.trim(), steps }
}
