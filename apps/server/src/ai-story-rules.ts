import { getStoryValues, type Choice, type Project } from '@galgame/shared'
import { z } from 'zod'
import { HttpError } from './errors'
import type { ServerSettings } from './settings'
import { validateChoiceRules } from './story-rules'

export const storyValueSchema = z.union([z.boolean(), z.number()])
const variableId = z.string().refine(value => !!value.trim(), '请填写剧情变量 ID')
const conditions = z.array(z.object({ variableId, operator: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte']), value: storyValueSchema }))
const effects = z.array(z.object({ variableId, operation: z.enum(['set', 'add']), value: storyValueSchema }))

export function authoredChoiceSchema(settings: ServerSettings) {
  const editable = <T extends z.ZodType>(field: T) => settings.provider === 'compatible' ? field.nullish() : field.nullable()
  return z.object({
    text: z.string().refine(value => !!value.trim(), '请填写选项文字'),
    targetSceneId: editable(z.string()).describe('已创建的目标场景 ID；自由续写用 null'),
    conditions: editable(conditions).describe('全部满足时才可选。使用已定义的 variableId，清空用 []'),
    effects: editable(effects).describe('真正选中时按顺序赋值或加减。清空用 []'),
    hideWhenLocked: editable(z.boolean()).describe('条件不满足时 true 隐藏选项，false 显示锁定提示'),
  })
}

type ModelChoice = z.infer<ReturnType<typeof authoredChoiceSchema>>

export function resolveAuthoredChoices(project: Project, input: ModelChoice[], previous: Choice[] = []): Choice[] {
  const choices = input.map((choice, index) => {
    if (choice.targetSceneId && !project.scenes.some(scene => scene.id === choice.targetSceneId)) {
      throw new HttpError(422, '找不到目标场景，请先创建场景并使用它的 ID')
    }
    const sameBranch = (item: Choice) => item.text === choice.text && (item.targetSceneId ?? '') === (choice.targetSceneId ?? '')
    const old = previous[index] && sameBranch(previous[index]) ? previous[index] : previous.find(sameBranch)
    const conditions = choice.conditions ?? old?.conditions
    const effects = choice.effects ?? old?.effects
    const hideWhenLocked = choice.hideWhenLocked ?? old?.hideWhenLocked
    return { text: choice.text, ...(choice.targetSceneId && { targetSceneId: choice.targetSceneId }),
      ...(conditions?.length && { conditions }), ...(effects?.length && { effects }),
      ...(hideWhenLocked !== undefined && { hideWhenLocked }) }
  })
  validateChoiceRules(project, choices)
  return choices
}

export function routeVariables(project: Project) {
  const values = getStoryValues(project)
  return (project.variables ?? []).map(({ id, name, type }) => ({ id, name, type, value: values[id] }))
}
