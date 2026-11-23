import { HttpError } from './errors'

/** An adapter can call an image model directly, or submit and await a ComfyUI workflow. */
export interface ImageProvider {
  generate(request: ImageRequest): Promise<string>
}

export interface ImageRequest {
  kind: 'portrait' | 'background'
  prompt: string
  referenceUrl?: string
}

/** HTTP bridge: POST the request and return { "url": "<absolute URL or image data URL>" }. */
export function httpImageProvider(endpoint: string): ImageProvider {
  return {
    async generate(request) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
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

export async function generateImage(request: ImageRequest, settings: { imageEndpoint: string }) {
  if (!settings.imageEndpoint) throw new HttpError(400, '请先在模型设置中填写生图服务地址')
  return httpImageProvider(settings.imageEndpoint).generate(request)
}
