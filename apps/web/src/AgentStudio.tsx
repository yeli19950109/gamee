import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LoaderCircle, Sparkles, Square } from 'lucide-react'
import type { AgentResult, Project } from '@galgame/shared'
import { api } from './api'
import './studio.css'

type Props = {
  project: Project
  onProject: (project: Project) => void
  modelConnected: boolean
  onOpenModelSettings: () => void
  onRunningChange?: (running: boolean) => void
}

type RunReport = Pick<AgentResult, 'summary' | 'steps'> & { goal: string }

export default function AgentStudio({ project, onProject, modelConnected, onOpenModelSettings, onRunningChange }: Props) {
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [report, setReport] = useState<RunReport | null>(null)
  const activeRun = useRef<AbortController | null>(null)

  useEffect(() => () => activeRun.current?.abort(), [])
  useEffect(() => {
    onRunningChange?.(busy)
    return () => { if (busy) onRunningChange?.(false) }
  }, [busy, onRunningChange])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const goal = instruction.trim()
    if (!goal || !modelConnected || activeRun.current) return
    const controller = new AbortController()
    activeRun.current = controller
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api<AgentResult>('/projects/' + project.id + '/agent', 'POST', { instruction: goal }, controller.signal)
      onProject(result.project)
      setReport({ goal, summary: result.summary, steps: result.steps })
      setInstruction('')
    } catch (cause) {
      if (controller.signal.aborted) setNotice('已停止本次请求，可以调整目标后重试。')
      else setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      activeRun.current = null
      setBusy(false)
    }
  }

  return <section className="studio agent-studio">
    <header className="studio-heading"><h1>AI 多步创作</h1></header>
    <form className="edit-form project-form" onSubmit={submit}>
      <label className="edit-field">
        <span>创作目标</span>
        <textarea rows={5} value={instruction} readOnly={busy} onChange={event => setInstruction(event.target.value)}
          placeholder="给故事加入一位隐瞒身份的向导。写好她的角色卡，在世界书里埋下一条识破她的线索，再写一个她与主角相遇的分支场景。" />
      </label>
      <div className="edit-footer">
        <span className="edit-hint">{modelConnected
          ? 'AI 会查阅作品，按目标调用工具，完成后将改动保存到《' + project.title + '》。'
          : '连接支持工具调用的语言模型后，即可执行创作目标。'}</span>
        <div className="edit-actions">
          {busy ? <>
            <span role="status" className="agent-running"><LoaderCircle size={15} className="spin" />正在执行创作任务…</span>
            <button type="button" className="edit-btn" onClick={() => activeRun.current?.abort()}><Square size={12} />停止</button>
          </> : modelConnected
            ? <button type="submit" className="edit-btn primary" disabled={!instruction.trim()}><Sparkles size={15} />执行创作</button>
            : <button type="button" className="edit-btn primary" onClick={onOpenModelSettings}>连接模型</button>}
        </div>
      </div>
      {error && <p className="edit-error" role="alert">{error}</p>}
      {notice && <p className="edit-notice" role="status">{notice}</p>}
    </form>
    {report && <section className="edit-form project-form agent-report" aria-labelledby="agent-result-title">
      <div className="edit-form-heading"><h2 id="agent-result-title">最近一次执行结果</h2></div>
      <blockquote className="agent-goal">{report.goal}</blockquote>
      {report.summary && <p className="agent-summary">{report.summary}</p>}
      <div className="edit-subsection">
        <div className="edit-subhead"><h3>工具执行记录</h3></div>
        {report.steps.length
          ? <ol className="agent-steps">{report.steps.map((step, index) =>
            <li key={index}>
              <div className="agent-step">
                <div><strong>{step.label}</strong><code>{step.tool}</code></div>
                <small>{step.changed ? '有改动' : '无改动'}</small>
              </div>
            </li>
          )}</ol>
          : <p className="edit-hint">本次没有调用工具。</p>}
      </div>
    </section>}
  </section>
}
