import type { Project, ProjectSummary } from '@galgame/shared'

export type PackageProgress = {
  phase: 'pack' | 'download' | 'upload' | 'import'
  loaded?: number
  total?: number
}

export type PackageTransferOptions = {
  signal: AbortSignal
  progress?: (progress: PackageProgress) => void
}

async function responseError(xhr: XMLHttpRequest, uploading: boolean) {
  if (uploading && xhr.status === 413) {
    return new Error('文件超过上传大小限制。请提高服务端 LUMA_MAX_UPLOAD_MB 并重启服务，再重新导入。')
  }
  let body = xhr.response
  if (body instanceof Blob) {
    const text = await body.text()
    try { body = JSON.parse(text) } catch { body = null }
  }
  return new Error(body?.error || body?.message || `文件传输失败（HTTP ${xhr.status}）`)
}

function requestFile(path: string, body: FormData | null, { signal, progress }: PackageTransferOptions): Promise<XMLHttpRequest> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(body ? 'POST' : 'GET', path)
    xhr.responseType = body ? 'json' : 'blob'
    const abort = () => xhr.abort()
    const report = (phase: PackageProgress['phase'], event: ProgressEvent) => {
      progress?.({ phase, loaded: event.loaded, total: event.lengthComputable ? event.total : undefined })
    }
    if (body) {
      xhr.upload.onprogress = event => report('upload', event)
      xhr.upload.onload = () => progress?.({ phase: 'import' })
    } else {
      xhr.onprogress = event => report('download', event)
    }
    xhr.onload = async () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr)
      else reject(await responseError(xhr, !!body))
    }
    xhr.onerror = () => reject(new Error(body
      ? '上传中断，请检查服务连接。若文件超过 LUMA_MAX_UPLOAD_MB，请调高该值并重启服务后重试。'
      : '下载中断，请检查与本地服务的连接后重试。'))
    xhr.onabort = () => reject(new DOMException('传输已停止', 'AbortError'))
    xhr.onloadend = () => signal.removeEventListener('abort', abort)
    signal.throwIfAborted()
    signal.addEventListener('abort', abort, { once: true })
    xhr.send(body)
  })
}

function attachmentName(xhr: XMLHttpRequest, fallbackName: string) {
  const header = xhr.getResponseHeader('Content-Disposition') ?? ''
  const encoded = /filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i.exec(header)?.[1]
  if (encoded) {
    try { return decodeURIComponent(encoded.trim()) } catch { /* Fall back to the project title. */ }
  }
  return fallbackName
}

/** Use a complete /api path. The browser receives the server's UTF-8 filename when supplied. */
export async function downloadPackage(path: string, fallbackName: string, options: PackageTransferOptions) {
  const xhr = await requestFile(path, null, options)
  options.signal.throwIfAborted()
  const name = attachmentName(xhr, fallbackName)
  const url = URL.createObjectURL(xhr.response)
  const download = document.createElement('a')
  download.href = url
  download.download = name
  document.body.append(download)
  download.click()
  download.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
  return name
}

/** Upload the package as the multipart field "file" and return the endpoint's JSON result. */
export async function uploadPackage<T>(path: string, file: File, options: PackageTransferOptions): Promise<T> {
  const body = new FormData()
  body.set('file', file)
  const xhr = await requestFile(path, body, options)
  options.signal.throwIfAborted()
  if (xhr.response == null) throw new Error('导入响应缺少结果，请重新打开列表检查。')
  return xhr.response
}

export function downloadProject(project: ProjectSummary, includeProgress: boolean, options: PackageTransferOptions) {
  const path = '/api/projects/' + encodeURIComponent(project.id) + '/export' + (includeProgress ? '' : '?includeProgress=false')
  return downloadPackage(path, (project.title.trim() || '作品') + '.luma.json', options)
}

export function importProject(file: File, options: PackageTransferOptions) {
  return uploadPackage<Project>('/api/projects/import', file, options)
}
