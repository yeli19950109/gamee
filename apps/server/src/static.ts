import { extname, resolve, sep } from 'node:path'
import { HttpError } from './errors'
import { webDist } from './paths'

export async function serveWeb(request: Request) {
  const pathname = decodeURIComponent(new URL(request.url).pathname)
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    throw new HttpError(404, '接口不存在')
  }
  const path = resolve(webDist, '.' + pathname)
  if (path !== webDist && !path.startsWith(webDist + sep)) {
    throw new HttpError(404, '文件不存在')
  }
  if (extname(pathname)) {
    const file = Bun.file(path)
    if (!await file.exists()) throw new HttpError(404, '文件不存在')
    return new Response(file)
  }
  const index = Bun.file(resolve(webDist, 'index.html'))
  if (!await index.exists()) throw new HttpError(404, '请先构建前端，或通过开发服务器打开工作台')
  return new Response(index)
}
