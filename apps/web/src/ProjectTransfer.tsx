import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { CheckCircle2, Download, LoaderCircle, Upload } from 'lucide-react'
import type { Project, ProjectSummary } from '@galgame/shared'
import { downloadProject, importProject, type PackageProgress } from './project-transfer'

type Props = {
  project: ProjectSummary | null
  dirty: boolean
  disabled: boolean
  canLeave: () => boolean
  onBusyChange: (busy: boolean) => void
  onImported: (project: Project) => void
}

function byteSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return Number((bytes / 1024).toFixed(1)) + ' KiB'
  return Number((bytes / 1024 / 1024).toFixed(1)) + ' MiB'
}

const phases = {
  pack: '正在准备作品包…', download: '正在接收作品包…', upload: '正在上传作品包…', import: '上传完成，正在导入作品…',
}

export default function ProjectTransfer({ project, dirty, disabled, canLeave, onBusyChange, onImported }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  const [includeProgress, setIncludeProgress] = useState(true)
  const [progress, setProgress] = useState<PackageProgress | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => () => {
    const pending = active.current
    active.current = null
    pending?.abort()
    if (pending) onBusyChange(false)
  }, [onBusyChange])

  async function transfer(file?: File) {
    if (active.current || disabled || (!file && !project) || (file && !canLeave())) return
    const controller = new AbortController()
    active.current = controller
    onBusyChange(true)
    setProgress({ phase: file ? 'upload' : 'pack' })
    setError('')
    setMessage('')
    const options = { signal: controller.signal, progress: (next: PackageProgress) => {
      if (active.current === controller) setProgress(next)
    } }
    try {
      if (file) {
        const next = await importProject(file, options)
        if (active.current === controller) onImported(next)
      } else if (project) {
        const name = await downloadProject(project, includeProgress, options)
        if (active.current === controller) setMessage('已开始下载「' + name + '」。')
      }
    } catch (cause) {
      if (active.current === controller) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (active.current === controller) {
        active.current = null
        setProgress(null)
        onBusyChange(false)
      }
    }
  }

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0]
    event.target.value = ''
    if (selected) void transfer(selected)
  }

  return <section className="project-transfer" aria-labelledby="project-transfer-title">
    <h3 id="project-transfer-title">作品包</h3>
    <p className="project-transfer-hint">导入 .luma.json 会新增一部作品，并在工作台打开。</p>
    <label className="project-progress-option"><input type="checkbox" checked={includeProgress} disabled={!!progress || disabled}
      onChange={event => setIncludeProgress(event.target.checked)} />包含试玩进度和存档</label>
    <p className="project-transfer-hint">{includeProgress ? '导出时一并保存命名存档、剧情路线、相册和手机私聊。' : '仅导出作品设定、剧本和素材，适合分享给其他作者。'}</p>
    {dirty && <p className="project-transfer-draft">当前有未保存的编辑，导出包使用已保存的版本。</p>}
    <div className="project-package-actions">
      <input ref={input} hidden type="file" aria-label="选择作品包" accept=".luma.json,.json,application/json" onChange={selectFile} />
      <button className="button" type="button" disabled={!!progress || disabled} onClick={() => input.current?.click()}><Upload size={15} />导入作品包</button>
      <button className="button" type="button" disabled={!project || !!progress || disabled} onClick={() => void transfer()}><Download size={15} />导出当前作品</button>
    </div>
    {progress && <div className="project-package-progress">
      <p role="status"><LoaderCircle size={14} className="spin" />{phases[progress.phase]}</p>
      {progress.loaded !== undefined && <>
        <progress aria-label="作品包传输进度" value={progress.total ? progress.loaded : undefined} max={progress.total || undefined} />
        <small>{byteSize(progress.loaded)}{progress.total ? ' / ' + byteSize(progress.total) : ''}</small>
      </>}
    </div>}
    {message && <p className="project-package-success" role="status"><CheckCircle2 size={15} />{message}</p>}
    {error && <p className="notice project-package-error" role="alert">{error}</p>}
  </section>
}
