import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, LoaderCircle, MessageCircle, Send, Settings2, Square, X } from 'lucide-react'
import type { AgentStep, Project, StagePreview } from '@galgame/shared'
import { sendStageMessage } from './stage-chat-stream'
import './stage-chat.css'

type Props = {
  project: Project
  onProject: (next: Project) => void
  onPreview: (preview: StagePreview | null) => void
  modelConnected: boolean
  onOpenSettings: () => void
  onClose: () => void
  lineIndex: number
}

export default function StageChat({project, onProject, onPreview, modelConnected, onOpenSettings, onClose, lineIndex}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const active = useRef<AbortController | null>(null)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState('')
  const [steps, setSteps] = useState<AgentStep[]>([])
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const history = project.play?.directorChat ?? []
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => { active.current?.abort(); node.close(); onPreview(null) }
  }, [onPreview])
  useEffect(() => {
    const container = log.current
    if (container) container.scrollTop = container.scrollHeight
  }, [history.length, sending, steps.length, error])
  async function submit(event: FormEvent) {
    event.preventDefault()
    const message = input.trim()
    if (!message || !modelConnected || active.current) return
    const controller = new AbortController()
    active.current = controller
    setSending(message)
    setError('')
    setStatus('')
    setSteps([])
    try {
      const result = await sendStageMessage(project.id, message, lineIndex, controller.signal, event => {
        setSteps(existing => [...existing, event.step])
        if (event.preview) onPreview(event.preview)
      })
      onProject(result.project)
      setInput('')
    } catch (cause) {
      if (controller.signal.aborted) setStatus('已停止请求。')
      else setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      onPreview(null)
      active.current = null
      setSending('')
    }
  }
  return <dialog className="director-chat" ref={dialog} aria-labelledby="director-name" onCancel={e => { e.preventDefault(); onClose() }}>
    <header className="director-header">
      <div className="director-icon"><MessageCircle size={18}/></div>
      <div><h2 id="director-name">舞台 AI 对话</h2><span>{project.play?.history.at(-1)?.title ?? project.title}</span></div>
      <button className="director-close" aria-label={sending ? '停止并关闭对话' : '关闭 AI 对话'} onClick={onClose}><X size={19}/></button>
    </header>
    <div className="director-log" ref={log} role="log" aria-label="舞台对话记录">
      {!history.length && !sending && <p className="director-intro">可以问我刚发生了什么，也可以告诉我想怎样改写眼前这一幕。</p>}
      {history.map((message, i) => <article key={i} className={'director-message ' + message.role}>
        <strong>{message.role === 'user' ? '你' : '舞台 AI'}</strong><p>{message.text}</p>
      </article>)}
      {sending && <><article className="director-message user"><strong>你</strong><p>{sending}</p></article>
        <div className="director-progress" role="status"><LoaderCircle className="spin" size={15}/>正在处理…</div>
        {steps.length > 0 && <ol className="director-steps">{steps.map((step,i) => <li key={i}><Check size={13}/>{step.label}</li>)}</ol>}
      </>}
      {error && <p role="alert" className="director-error">{error}</p>}
      {status && <p role="status" className="director-intro">{status}</p>}
    </div>
    <form className="director-composer" onSubmit={submit}>
      <textarea aria-label="给舞台 AI 的消息" placeholder="例如：把时间改到晚上九点，让她轻声提到灯塔。" rows={3} value={input} readOnly={!!sending}
        onChange={e => setInput(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }
        }}/>
      <div>{!modelConnected && <span>需要支持工具调用的模型</span>}
        {sending ? <button type="button" onClick={() => active.current?.abort()}><Square size={13}/>停止</button>
        : modelConnected ? <button disabled={!input.trim()}><Send size={14}/>发送</button>
        : <button type="button" onClick={onOpenSettings}><Settings2 size={15}/>连接模型</button>}
      </div>
    </form>
  </dialog>
}
