import { useState } from 'react'
import { GitBranch, Plus, Trash2, X } from 'lucide-react'
import type { Choice, Scene, StoryCondition, StoryEffect, StoryValue, StoryVariable } from '@galgame/shared'
import './story-rules.css'

const comparisons: { value: StoryCondition['operator']; label: string }[] = [
  { value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'gte', label: '大于等于 ≥' },
  { value: 'gt', label: '大于 >' }, { value: 'lte', label: '小于等于 ≤' }, { value: 'lt', label: '小于 <' },
]

function ValueInput({ label, value, set }: { label: string; value: StoryValue; set: (value: StoryValue) => void }) {
  const [text, setText] = useState<string | null>(null)
  if (typeof value === 'boolean') return <select aria-label={label} value={String(value)} onChange={event => set(event.target.value === 'true')}>
    <option value="true">开启</option><option value="false">关闭</option>
  </select>
  return <input type="number" step="any" aria-label={label} value={text ?? value} onChange={event => {
    setText(event.target.value)
    const next = event.target.valueAsNumber
    if (Number.isFinite(next)) set(next)
  }} onBlur={() => setText(null)} />
}

export function VariableEditor({ variables, scenes, onChange }: {
  variables: StoryVariable[]; scenes: Scene[]; onChange: (variables: StoryVariable[]) => void
}) {
  function add(type: StoryVariable['type']) {
    const base = type === 'boolean' ? '新开关' : '新数值'
    let name = base
    for (let suffix = 2; variables.some(variable => variable.name === name); suffix++) name = base + suffix
    onChange([...variables, { id: crypto.randomUUID(), name, type, initialValue: type === 'boolean' ? false : 0 }])
  }
  function replace(id: string, fields: Partial<Pick<StoryVariable, 'name' | 'initialValue'>>) {
    onChange(variables.map(variable => variable.id === id ? { ...variable, ...fields } : variable))
  }
  function remove(variable: StoryVariable) {
    const used = scenes.some(scene => scene.choices.some(choice =>
      choice.conditions?.some(rule => rule.variableId === variable.id) || choice.effects?.some(rule => rule.variableId === variable.id)))
    if (used && !window.confirm('保存后会同时移除各选项中引用「' + variable.name + '」的条件与效果。继续移除？')) return
    onChange(variables.filter(entry => entry.id !== variable.id))
  }
  return <section className="edit-subsection" aria-label="剧情变量">
    <div className="edit-subhead"><h3>剧情变量</h3><div className="story-variable-actions">
      <button type="button" className="edit-btn" onClick={() => add('boolean')}><Plus size={13} />新增开关</button>
      <button type="button" className="edit-btn" onClick={() => add('number')}><Plus size={13} />新增数值</button>
    </div></div>
    <p className="edit-hint story-variable-hint">开关记录是否发生过一件事，数值可以累加好感度等进展。保存后即可在场景选项中使用。</p>
    {variables.map((variable, i) => <div className="story-variable-row" key={variable.id}>
      <label className="edit-field"><span>{variable.type === 'boolean' ? '开关名称' : '数值名称'}</span>
        <input aria-label={`第 ${i + 1} 个剧情变量名称`} value={variable.name} onChange={event => replace(variable.id, { name: event.target.value })} /></label>
      <label className="edit-field"><span>开局值</span><ValueInput label={variable.name + '的开局值'} value={variable.initialValue} set={initialValue => replace(variable.id, { initialValue })} /></label>
      <button type="button" className="edit-icon danger" title={'移除' + variable.name} aria-label={'移除变量「' + variable.name + '」'} onClick={() => remove(variable)}><Trash2 size={14} /></button>
    </div>)}
  </section>
}

function newCondition(variable: StoryVariable): StoryCondition {
  return { variableId: variable.id, operator: variable.type === 'boolean' ? 'eq' : 'gte', value: variable.type === 'boolean' ? true : 1 }
}
function newEffect(variable: StoryVariable): StoryEffect {
  return { variableId: variable.id, operation: variable.type === 'boolean' ? 'set' : 'add', value: variable.type === 'boolean' ? true : 1 }
}

function VariableSelect({ variables, selected, label, onSelect }: {
  variables: StoryVariable[]; selected?: StoryVariable; label: string; onSelect: (variable: StoryVariable) => void
}) {
  return <label className="edit-field"><span>变量</span>
    <select value={selected?.id ?? ''} aria-label={label} onChange={event => {
      const variable = variables.find(entry => entry.id === event.target.value)
      if (variable) onSelect(variable)
    }}>
      {!selected && <option value="" disabled>变量已移除</option>}
      {variables.map(variable => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
    </select>
  </label>
}

export function ChoiceRules({ choice, index, variables, onChange }: {
  choice: Choice; index: number; variables: StoryVariable[]; onChange: (fields: Partial<Pick<Choice, 'conditions' | 'effects' | 'hideWhenLocked'>>) => void
}) {
  const conditions = choice.conditions ?? []
  const effects = choice.effects ?? []
  function updateConditions(next: StoryCondition[]) { onChange({ conditions: next.length ? next : undefined }) }
  function updateEffects(next: StoryEffect[]) { onChange({ effects: next.length ? next : undefined }) }
  function changeCondition(at: number, next: StoryCondition) { updateConditions(conditions.map((rule, i) => i === at ? next : rule)) }
  function changeEffect(at: number, next: StoryEffect) { updateEffects(effects.map((rule, i) => i === at ? next : rule)) }
  return <details className="story-choice-rules">
    <summary aria-label={`第 ${index + 1} 个选项的条件与效果`}><span><GitBranch size={13} />条件与效果</span>
      {(conditions.length > 0 || effects.length > 0) && <small> · {conditions.length} 项条件 / {effects.length} 项效果</small>}
    </summary>
    <div className="story-rule-body">
      {!variables.length && <p className="edit-hint">先在「剧本工坊 → 剧情变量」添加开关或数值。</p>}
      <section className="story-rule-group">
        <div className="edit-subhead"><h4>可选条件 <small>全部满足才可选择</small></h4>
          <button type="button" className="edit-btn" disabled={!variables.length} onClick={() => updateConditions([...conditions, newCondition(variables[0])])}><Plus size={13} />添加条件</button></div>
        {conditions.map((rule, i) => {
          const variable = variables.find(entry => entry.id === rule.variableId)
          const label = `选项 ${index + 1} 条件 ${i + 1}`
          return <div className="story-rule-row" key={i}>
            <VariableSelect label={label + '变量'} variables={variables} selected={variable} onSelect={next =>
              changeCondition(i, variable?.type === next.type ? { ...rule, variableId: next.id } : newCondition(next))} />
            <label className="edit-field"><span>比较方式</span><select aria-label={label + '比较方式'} value={rule.operator} onChange={event => changeCondition(i, { ...rule, operator: event.target.value as StoryCondition['operator'] })}>
              {comparisons.filter(op => variable?.type !== 'boolean' || op.value === 'eq' || op.value === 'ne').map(op => <option key={op.value} value={op.value}>{op.label}</option>)}
            </select></label>
            <label className="edit-field"><span>所需值</span><ValueInput key={rule.variableId} label={label + '所需值'} value={rule.value} set={value => changeCondition(i, { ...rule, value })} /></label>
            <button type="button" className="edit-icon" title="移除条件" aria-label={'移除' + label} onClick={() => updateConditions(conditions.filter((_, n) => n !== i))}><X size={14} /></button>
          </div>
        })}
        <label className="edit-checkbox story-rule-visibility"><input type="checkbox" checked={choice.hideWhenLocked ?? false}
          onChange={event => onChange({ hideWhenLocked: event.target.checked || undefined })} />未满足时隐藏选项</label>
      </section>
      <section className="story-rule-group">
        <div className="edit-subhead"><h4>选择后效果 <small>按顺序结算</small></h4>
          <button type="button" className="edit-btn" disabled={!variables.length} onClick={() => updateEffects([...effects, newEffect(variables[0])])}><Plus size={13} />添加效果</button></div>
        {effects.map((rule, i) => {
          const variable = variables.find(entry => entry.id === rule.variableId)
          const label = `选项 ${index + 1} 效果 ${i + 1}`
          return <div className="story-rule-row" key={i}>
            <VariableSelect label={label + '变量'} variables={variables} selected={variable} onSelect={next =>
              changeEffect(i, variable?.type === next.type ? { ...rule, variableId: next.id } : newEffect(next))} />
            <label className="edit-field"><span>修改方式</span><select aria-label={label + '修改方式'} value={rule.operation} onChange={event => changeEffect(i, { ...rule, operation: event.target.value as StoryEffect['operation'] })}>
              <option value="set">设为</option>{variable?.type === 'number' && <option value="add">加上</option>}
            </select></label>
            <label className="edit-field"><span>{rule.operation === 'add' ? '增量（可为负）' : '新值'}</span><ValueInput key={rule.variableId} label={label + '数值'} value={rule.value} set={value => changeEffect(i, { ...rule, value })} /></label>
            <button type="button" className="edit-icon" title="移除效果" aria-label={'移除' + label} onClick={() => updateEffects(effects.filter((_, n) => n !== i))}><X size={14} /></button>
          </div>
        })}
      </section>
    </div>
  </details>
}
