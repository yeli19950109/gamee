import { useEffect, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import type { Provider, Settings as ModelSettings } from '@galgame/shared'
import { api } from './api'
import './studio.css'

const providers: { id: Provider; name: string; example: string }[] = [
  { id: 'demo', name: '本地演示', example: '' },
  { id: 'openai', name: 'OpenAI', example: 'gpt-4.1-mini' },
  { id: 'anthropic', name: 'Anthropic', example: 'claude-sonnet-4-5' },
  { id: 'google', name: 'Google Gemini', example: 'gemini-2.5-flash' },
  { id: 'compatible', name: 'OpenAI 兼容接口', example: '填写服务提供的模型 ID' },
]

type Props = { onClose: () => void; onSaved: (settings: ModelSettings) => void }
export default function Settings({ onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [initial, setInitial] = useState<ModelSettings | null>(null)
  const [draft, setDraft] = useState<ModelSettings | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let mounted = true
    const node = dialog.current
    node?.showModal()
    api<ModelSettings>('/settings').then(settings => {
      if (mounted) { setInitial(settings); setDraft(settings) }
    }).catch(cause => { if (mounted) setError(String(cause.message ?? cause)) })
    return () => { mounted = false; node?.close() }
  }, [])

  function selectProvider(provider: Provider) {
    if (!draft) return
    const original = initial?.provider === provider
    setDraft({ ...draft, provider, model: original ? initial.model : '', baseURL: original ? initial.baseURL : '' })
    setApiKey(''); setClearKey(false)
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!draft) return
    setSaving(true); setError('')
    try {
      const saved = await api<ModelSettings>('/settings', 'PUT', {
        provider: draft.provider, model: draft.model.trim(), baseURL: draft.baseURL.trim(),
        imageEndpoint: draft.imageEndpoint.trim(), apiKey: clearKey ? '' : apiKey.trim() || undefined,
      })
      onSaved(saved)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setSaving(false)
    }
  }

  const sameKey = initial?.hasApiKey && draft?.provider === initial.provider && draft?.baseURL.trim() === initial.baseURL
  const keyHint = sameKey ? '已配置，留空保留当前密钥'
    : draft?.provider === 'compatible' ? '服务需要密钥时填写' : '输入密钥，或使用服务端环境变量'
  return <dialog ref={dialog} className="model-settings" aria-labelledby="model-settings-title"
    onCancel={event => { event.preventDefault(); if (!saving) onClose() }}
    onClick={event => {
      if (event.target !== event.currentTarget || saving) return
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
    }}>
    <form onSubmit={save}>
      <header className="model-heading"><h2 id="model-settings-title">模型设置</h2>
        <button type="button" className="edit-icon" aria-label="关闭设置" onClick={onClose} disabled={saving}><X size={16} /></button>
      </header>
      <fieldset className="model-body" disabled={saving}>
        {error && <p className="model-error" role="alert">{error}</p>}
        {!draft && !error && <p role="status">正在读取设置…</p>}
        {draft && <>
          <label className="edit-field"><span>文本模型服务</span>
            <select value={draft.provider} onChange={event => selectProvider(event.target.value as Provider)}>
              {providers.map(provider => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
            </select>
          </label>
          {draft.provider === 'demo'
            ? <p className="edit-hint">本地演示可直接试玩。选择模型服务后，即可使用 AI 创作和自由续写。</p>
            : <>
              <label className="edit-field"><span>模型 ID</span>
                <input required autoComplete="off" value={draft.model} onChange={event => setDraft({ ...draft, model: event.target.value })} placeholder={providers.find(provider => provider.id === draft.provider)?.example} />
              </label>
              <label className="edit-field"><span>API 地址{draft.provider !== 'compatible' && '（可选）'}</span>
                <input type="url" required={draft.provider === 'compatible'} value={draft.baseURL} onChange={event => {
                  setDraft({ ...draft, baseURL: event.target.value })
                  setClearKey(false)
                }} placeholder={draft.provider === 'compatible' ? 'http://localhost:11434/v1' : '留空使用服务默认地址'} />
              </label>
              <label className="edit-field"><span>API 密钥</span>
                <input type="password" autoComplete="new-password" value={apiKey} disabled={clearKey} onChange={event => setApiKey(event.target.value)} placeholder={keyHint} />
              </label>
              {sameKey && <label className="edit-checkbox"><input type="checkbox" checked={clearKey} onChange={event => setClearKey(event.target.checked)} />移除已保存的密钥</label>}
            </>}
          <div className="edit-subsection">
            <label className="edit-field"><span>生图适配器地址（可选）</span>
              <input type="url" value={draft.imageEndpoint} onChange={event => setDraft({ ...draft, imageEndpoint: event.target.value })} placeholder="http://localhost:8000/generate" />
              <small>填写对接 Nano Banana、ComfyUI 等服务的适配器地址。接口接收画面提示词并返回图片地址。</small>
            </label>
          </div>
        </>}
      </fieldset>
      <footer className="model-footer"><button type="button" className="edit-btn" disabled={saving} onClick={onClose}>取消</button>
        <button type="submit" className="edit-btn primary" disabled={saving || !draft}>{saving ? '正在保存…' : '保存设置'}</button>
      </footer>
    </form>
  </dialog>
}
