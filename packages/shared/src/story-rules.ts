import type { Choice, Project } from './index'

export type StoryValue = boolean | number
export interface StoryVariable {
  id: string
  name: string
  type: 'boolean' | 'number'
  initialValue: StoryValue
}
export interface StoryCondition {
  variableId: string
  operator: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte'
  value: StoryValue
}
export interface StoryEffect {
  variableId: string
  operation: 'set' | 'add'
  value: StoryValue
}
export interface StoryEnding { title: string }

export function getStoryValues(project: Project): Record<string, StoryValue> {
  const stored = project.play?.variables
  return Object.fromEntries((project.variables ?? []).map(def => {
    const saved = stored && Object.hasOwn(stored, def.id) ? stored[def.id] : undefined
    return [def.id, typeof saved === def.type ? saved! : def.initialValue]
  }))
}

const comparison = { eq: '等于', ne: '不等于', gt: '大于', gte: '至少为', lt: '小于', lte: '至多为' } as const

function matches(actual: StoryValue, { operator, value }: StoryCondition): boolean {
  if (typeof actual !== typeof value) return false
  if (operator === 'eq') return actual === value
  if (operator === 'ne') return actual !== value
  if (typeof actual !== 'number' || typeof value !== 'number') return false
  switch (operator) {
    case 'gt': return actual > value
    case 'gte': return actual >= value
    case 'lt': return actual < value
    case 'lte': return actual <= value
    default: return false
  }
}

function display(value: StoryValue) { return typeof value === 'boolean' ? (value ? '开启' : '关闭') : String(value) }

export function getChoiceLockReason(project: Project, choice: Choice): string | undefined {
  const values = getStoryValues(project)
  for (const rule of choice.conditions ?? []) {
    const def = project.variables?.find(entry => entry.id === rule.variableId)
    if (!def) return '所需剧情变量已从作品中删除'
    const actual = values[def.id]!
    if (!matches(actual, rule)) return `需要「${def.name}」${comparison[rule.operator]}${display(rule.value)}（当前${display(actual)}）`
  }
  for (const effect of choice.effects ?? []) {
    const def = project.variables?.find(entry => entry.id === effect.variableId)
    const supported = effect.operation === 'set' || (effect.operation === 'add' && def?.type === 'number')
    if (!def || typeof effect.value !== def.type || !supported) return '此选项使用的剧情变量已改变'
  }
}

export function applyStoryEffects(project: Project, choice: Choice): Record<string, StoryValue> {
  const values = getStoryValues(project)
  const blocked = getChoiceLockReason(project, choice)
  if (blocked) throw new Error(blocked)
  for (const effect of choice.effects ?? []) {
    const old = values[effect.variableId]
    if (effect.operation === 'set') values[effect.variableId] = effect.value
    else if (effect.operation === 'add' && typeof old === 'number' && typeof effect.value === 'number') {
      const total = old + effect.value
      if (!Number.isFinite(total)) throw new Error('剧情变量的计算结果超出数值范围')
      values[effect.variableId] = total
    }
  }
  return values
}

export function getPlayEnding(project: Project) { return project.play?.ending }

export function getProtectedSceneIds(project: Project): Set<string> {
  const ids = new Set<string>()
  for (const scene of project.scenes) {
    if (scene.ending) ids.add(scene.id)
    for (const choice of scene.choices) if (choice.targetSceneId && choice.conditions?.length) ids.add(choice.targetSceneId)
  }
  return ids
}
