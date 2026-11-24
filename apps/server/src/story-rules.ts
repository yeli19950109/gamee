import { getStoryValues, type Choice, type PlayState, type Project, type Scene, type StoryVariable, type StoryValue } from '@galgame/shared'
import { HttpError } from './errors'

function validValue(type: StoryVariable['type'], value: StoryValue) {
  return typeof value === type && (type !== 'number' || Number.isFinite(value))
}

export function validateChoiceRules(project: Project, choices: readonly Choice[]) {
  const definitions = new Map(project.variables?.map(entry => [entry.id, entry]))
  for (const choice of choices) {
    for (const condition of choice.conditions ?? []) {
      const def = definitions.get(condition.variableId)
      if (!def) throw new HttpError(422, `分支条件引用了不存在的变量「${condition.variableId}」`)
      const allowed = def.type === 'boolean' ? ['eq', 'ne'] : ['eq', 'ne', 'gt', 'gte', 'lt', 'lte']
      if (!validValue(def.type, condition.value) || !allowed.includes(condition.operator)) {
        throw new HttpError(422, `「${def.name}」的条件值或比较方式与变量类型不符`)
      }
    }
    for (const effect of choice.effects ?? []) {
      const def = definitions.get(effect.variableId)
      if (!def) throw new HttpError(422, `选项效果引用了不存在的变量「${effect.variableId}」`)
      if (!validValue(def.type, effect.value) || !(effect.operation === 'set' || (def.type === 'number' && effect.operation === 'add'))) {
        throw new HttpError(422, `「${def.name}」的效果值或操作与变量类型不符`)
      }
    }
  }
}

export function validateSceneRules(project: Project, scene: Scene) {
  if (scene.ending && !scene.ending.title.trim()) throw new HttpError(422, '请填写结局名称')
  validateChoiceRules(project, scene.choices)
}

export function validateSavedEnding(play: Pick<PlayState, 'ending' | 'sceneId' | 'choices'>) {
  if (play.ending && (!play.ending.title.trim() || play.ending.sceneId !== play.sceneId || play.choices.length)) {
    throw new HttpError(400, '存档的结局与所在场景或选项不一致')
  }
}

export function validateVariableDefinitions(definitions: StoryVariable[], previous: StoryVariable[] = []) {
  const old = new Map(previous.map(entry => [entry.id, entry]))
  const ids = new Set<string>()
  for (const entry of definitions) {
    if (!entry.id.trim() || !entry.name.trim()) throw new HttpError(422, '剧情变量需要编号和名称')
    if (ids.has(entry.id)) throw new HttpError(422, '剧情变量编号不能重复')
    if (!['number', 'boolean'].includes(entry.type) || !validValue(entry.type, entry.initialValue)) throw new HttpError(422, '初始值与剧情变量类型不符')
    const prior = old.get(entry.id)
    if (prior && prior.type !== entry.type) throw new HttpError(422, '已存在的变量不能直接更改类型，请新建所需类型的变量')
    ids.add(entry.id)
  }
}

export function setStoryVariables(project: Project, definitions: StoryVariable[]): Project {
  validateVariableDefinitions(definitions, project.variables)
  const oldValues = getStoryValues(project)
  const ids = new Set(definitions.map(entry => entry.id))
  const removed = new Set((project.variables ?? []).map(entry => entry.id).filter(id => !ids.has(id)))
  if (removed.size) {
    const clear = (choices: Choice[]) => {
      for (const choice of choices) {
        if (choice.conditions) choice.conditions = choice.conditions.filter(rule => !removed.has(rule.variableId))
        if (choice.effects) choice.effects = choice.effects.filter(effect => !removed.has(effect.variableId))
      }
    }
    for (const scene of project.scenes) clear(scene.choices)
    if (project.play) clear(project.play.choices)
  }
  project.variables = definitions
  if (project.play) {
    project.play.variables = Object.fromEntries(definitions.map(def =>
      [def.id, Object.hasOwn(oldValues, def.id) ? oldValues[def.id] : def.initialValue]))
  }
  return project
}

export function restoreStoryValues(project: Project) {
  if (!project.play) return
  if (project.variables?.length) project.play.variables = { ...project.play.variables, ...getStoryValues(project) }
  if (project.play.ending) project.play.choices = []
}
