import { useId, useRef, useState, type ReactNode } from 'react'
import { Image as ImageIcon, Upload } from 'lucide-react'

export type UploadArt = (file: File, applyUrl: (url: string) => void) => void

export function Field({ label, value, onChange, rows, placeholder, action }: {
  label: string; value: string; onChange: (value: string) => void; rows?: number; placeholder?: string; action?: ReactNode
}) {
  const id = useId()
  return <div className="edit-field">
    <div className="edit-subhead"><label className="edit-label" htmlFor={id}>{label}</label>{action}</div>
    {rows
      ? <textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
      : <input id={id} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />}
  </div>
}

export function ImageField({ label, url, onUrl, onUpload, defaultUrl, accept = 'image/*' }: {
  label: string; url: string; onUrl: (url: string) => void; onUpload: UploadArt; defaultUrl?: string; accept?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const embedded = url.startsWith('data:')
  const [failedUrl, setFailedUrl] = useState<string>()
  const source = url || defaultUrl
  const preview = source === failedUrl ? (defaultUrl !== failedUrl ? defaultUrl : undefined) : source
  return <div className="art-editor">
    {preview ? <img className="edit-art-preview" src={preview} alt={label} onError={preview === source ? () => setFailedUrl(source) : undefined} /> : <div className="edit-art-preview edit-art-empty"><ImageIcon size={24} /></div>}
    <div className="art-editor-content">
      <Field label={label.endsWith('CG') ? label + ' 地址' : label + '地址'} value={embedded ? '' : url} onChange={onUrl} placeholder={embedded ? '已嵌入本地文件，可填写地址替换' : 'https://…'} />
      <div className="art-editor-tools">
        <input hidden type="file" ref={input} aria-label={'上传' + label} accept={accept} onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onUpload(file, onUrl)
        }} />
        <button className="edit-btn" type="button" onClick={() => input.current?.click()}><Upload size={13} />上传{label}</button>
        {url && <button className="edit-btn" type="button" onClick={() => onUrl('')}>移除{label}</button>}
      </div>
    </div>
  </div>
}
