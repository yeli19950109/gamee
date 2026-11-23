import { resolve, sep } from 'node:path'
import { HttpError } from './errors'
import { webDist } from './paths'

/** An adapter can call an image model directly, or submit and await a ComfyUI workflow. */
export interface ImageProvider {
  generate(request: ImageRequest, signal?: AbortSignal): Promise<string>
}

export interface ImageRequest {
  kind: 'portrait' | 'background'
  prompt: string
  referenceUrl?: string
}

async function bridgeReference(url: string | undefined) {
  if (!url || /^(https?:\/\/|data:image\/)/i.test(url)) return url
  if (url.startsWith('//')) return 'https:' + url
  const reference = new URL(url, 'http://studio.local')
  if (reference.origin !== 'http://studio.local') throw new HttpError(400, '参考图需要使用图片网址或本地素材路径')
  const pathname = decodeURIComponent(reference.pathname)
  for (const root of [webDist, resolve(webDist, '../public')]) {
    const path = resolve(root, '.' + pathname)
    if (!path.startsWith(root + sep)) break
    const file = Bun.file(path)
    if (file.type.startsWith('image/') && await file.exists()) {
      return `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`
    }
  }
  throw new HttpError(400, `找不到参考图素材：${url}`)
}

/** HTTP bridge: POST the request and return { "url": "<absolute URL or image data URL>" }. */
export function httpImageProvider(endpoint: string): ImageProvider {
  return {
    async generate(request, signal) {
      const response = await fetch(endpoint, {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...request, referenceUrl: await bridgeReference(request.referenceUrl) }),
      })
      if (!response.ok) throw new HttpError(502, `生图服务返回 ${response.status}：${(await response.text()).slice(0, 240)}`)
      const { url } = await response.json() as { url?: string }
      if (typeof url !== 'string' || !/^(https?:\/\/|data:image\/)/i.test(url)) {
        throw new HttpError(502, '生图服务需要返回包含图片绝对地址或 data URL 的 url 字段')
      }
      return url
    },
  }
}

export async function generateImage(request: ImageRequest, settings: { imageEndpoint: string }, signal?: AbortSignal) {
  if (!settings.imageEndpoint) throw new HttpError(400, '请先在模型设置中填写生图服务地址')
  return httpImageProvider(settings.imageEndpoint).generate(request, signal)
}
