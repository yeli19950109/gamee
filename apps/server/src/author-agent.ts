import { isDeepStrictEqual } from 'node:util'
import { stepCountIs, tool, ToolLoopAgent } from 'ai'
import { z } from 'zod'
import type { AgentResult, AgentStep, Character, ItemKind, LoreEntry, Project, Scene } from '@galgame/shared'
import { languageModel } from './ai'
import { HttpError } from './errors'
import { putItem, renderArt } from './items'
import type { ServerSettings } from './settings'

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
    characters: project.characters.map(({ portraitUrl, source: _source, ...fields }) => ({ ...fields, hasPortrait: !!portraitUrl })),
    lore: project.lore.map(({ source: _source, ...fields }) => fields),
    scenes: project.scenes.map(({ backgroundUrl, ...fields }) => ({ ...fields, hasBackground: !!backgroundUrl })),
  }
}

export async function runAuthorAgent(project: Project, instruction: string, settings: ServerSettings, signal?: AbortSignal): Promise<AgentResult> {
  const model = languageModel(settings)
  const draft = structuredClone(project)
  const steps: AgentStep[] = []
  const failures: { tool: string; message: string }[] = []
  let queue = Promise.resolve()

  // The SDK can execute a batch concurrently. Let reads and writes see a single ordered draft.
  function execute<T extends { label: string; changed: boolean }>(name: string, action: () => T | Promise<T>) {
    const result = queue.then(async () => {
      signal?.throwIfAborted()
      const receipt = await action()
      signal?.throwIfAborted()
      steps.push({ tool: name, label: receipt.label, changed: receipt.changed })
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
      '你是视觉小说创作工作台的编剧助手。根据作者要求，亲自使用工具读取或编辑当前作品，并依据工具结果决定下一步。',
      '先用 inspectProject 获取设定、素材与 ID。新建素材时 id 传 null，后续引用必须使用工具返回的真实 ID。修改时无关字段传 null。',
      '工具报错时核对资料并用同一工具修正。只在作者要求出图且生图服务已连接时调用 renderImage。已要求实际出图但服务不可用时明确说明。',
      '完成后停止调用工具，用简短中文交代实际结果。只读任务基于实际查询作答。不要声称执行了未调用的工具。',
      `生图服务：${settings.imageEndpoint ? '已连接' : '未配置'}。`,
    ].join('\n'),
    stopWhen: stepCountIs(maxSteps),
    tools: {
      inspectProject: tool({
        description: '读取当前作品草稿，包含所有角色、世界书条目、场景、对话、选项和素材 ID。',
        inputSchema: z.object({}),
        execute: () => execute('inspectProject', () => ({ ...inspect(draft), label: '读取作品草稿', changed: false })),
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
      writeCharacter: tool({
        description: '新建角色或修改角色卡指定字段，包括相遇情境、示例对白及立绘提示词。新建必须填写 name。',
        inputSchema: z.object({
          id, name: editable(nonempty), description: editable(text), personality: editable(text),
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
          portraitCharacterId: editable(text),
          dialogue: editable(z.array(z.object({ speaker: text, text: nonempty }))),
          choices: editable(z.array(z.object({ text: nonempty, targetSceneId: editable(nonempty).describe('指向已有场景的 ID，AI 自由续写用 null') }))),
        }),
        execute: ({ id, choices, ...changes }) => execute('writeScene', () => {
          const before = existing(draft.scenes, id)
          if (changes.portraitCharacterId) existing(draft.characters, changes.portraitCharacterId)
          const scene = applyFields<Scene>(before ?? {
            id: crypto.randomUUID(), title: '', location: '', summary: '', backgroundUrl: '', backgroundPrompt: '', dialogue: [], choices: [],
          }, changes)
          if (changes.portraitCharacterId === '') delete scene.portraitCharacterId
          if (choices) scene.choices = choices.map(({ text, targetSceneId }) => {
            if (targetSceneId) existing(draft.scenes, targetSceneId)
            return targetSceneId ? { text, targetSceneId } : { text }
          })
          return save('scenes', '场景', before, scene)
        }),
      }),
      renderImage: tool({
        description: '根据已保存的提示词实际生成或修改角色立绘、场景背景。',
        inputSchema: z.object({ kind: z.enum(['portrait', 'background']), id: nonempty }),
        execute: ({ kind, id }) => execute('renderImage', async () => {
          await renderArt(draft, kind, id, settings, signal)
          const label = kind === 'portrait' ? `生成「${existing(draft.characters, id)!.name}」立绘` : `生成「${existing(draft.scenes, id)!.title}」背景`
          return { id, label, changed: true }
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
  const result = await agent.generate({ prompt: instruction, abortSignal: signal })
  signal?.throwIfAborted()
  if (failures.length) throw new HttpError(502, `工具 ${failures[0]!.tool} 执行失败：${failures[0]!.message}。本次修改未保存。`)
  if (result.toolCalls.length && result.steps.length >= maxSteps) {
    throw new HttpError(422, `已达到 ${maxSteps} 轮调用上限，修改未保存。请把任务拆小后重试。`)
  }
  if (result.finishReason !== 'stop' || result.toolCalls.length || !result.text.trim()) {
    throw new HttpError(502, '模型提前结束，本次修改未保存。请缩短任务或换用支持工具调用的模型。')
  }
  if (!steps.length) throw new HttpError(422, '模型没有调用创作工具。请使用支持工具调用的模型后重试。')
  return { project: draft, summary: result.text.trim(), steps }
}
