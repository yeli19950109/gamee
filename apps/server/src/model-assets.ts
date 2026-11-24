import { parseLive2DCatalog } from '@galgame/shared'
import type { Database } from 'bun:sqlite'
import { posix } from 'node:path'
import { HttpError } from './errors'

const types: Record<string, string> = {
  '.json': 'application/json', '.moc3': 'application/octet-stream',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
}

export function isModelAssetPath(path: string) {
  return Object.hasOwn(types, posix.extname(path).toLowerCase())
}

export function modelEntry(paths: Set<string>): string {
  const entries = [...paths].filter(path => path.toLowerCase().endsWith('.model3.json'))
  if (entries.length !== 1) throw new HttpError(400, '请选择包含一个 .model3.json 入口和配套资源的模型目录')
  const entry = entries[0]!
  return entry
}

export function validateModelManifest(entry: string, manifestText: string, paths: Set<string>) {
  let manifest
  try { manifest = JSON.parse(manifestText) }
  catch { throw new HttpError(400, '无法解析 .model3.json 文件') }
  const refs = manifest?.FileReferences
  if (typeof refs?.Moc !== 'string' || !Array.isArray(refs.Textures) || !refs.Textures.length) {
    throw new HttpError(400, '模型入口缺少 Moc 或 Textures 引用')
  }
  const catalog = parseLive2DCatalog(manifest)
  for (const ref of [refs.Moc, ...refs.Textures]) {
    if (typeof ref !== 'string') throw new HttpError(400, '模型资源路径格式不正确')
    if (!/^https?:\/\//i.test(ref) && !paths.has(posix.join(posix.dirname(entry), ref))) {
      throw new HttpError(400, '模型目录缺少资源：' + ref)
    }
  }
  return catalog
}

export async function importLive2D(db: Database, files: File[], paths: string[]) {
  if (paths.length !== files.length) throw new HttpError(400, '模型文件与相对路径不匹配')
  const assets = new Map<string, File>()
  for (const [i, path] of paths.entries()) {
    if (path.startsWith('/') || path.includes('\\') || path.split('/').includes('..')) {
      throw new HttpError(400, '请选择模型目录内的文件')
    }
    if (isModelAssetPath(path)) assets.set(posix.normalize(path), files[i]!)
  }
  const pathsInBundle = new Set(assets.keys())
  const entry = modelEntry(pathsInBundle)
  const catalog = validateModelManifest(entry, await assets.get(entry)!.text(), pathsInBundle)
  const bundle = crypto.randomUUID()
  const rows = await Promise.all([...assets].map(async ([path, file]) => ({
    path, bytes: new Uint8Array(await file.arrayBuffer()),
  })))
  const insert = db.query('INSERT INTO live2d_assets (bundle, path, bytes) VALUES (?, ?, ?)')
  db.transaction(() => {
    for (const row of rows) insert.run(bundle, row.path, row.bytes)
  })()
  return { modelUrl: '/api/assets/live2d/' + bundle + '/' + entry.split('/').map(encodeURIComponent).join('/'), catalog }
}

export function readLive2DAsset(db: Database, bundle: string, url: string) {
  const prefix = '/api/assets/live2d/' + bundle + '/'
  const path = decodeURIComponent(new URL(url).pathname.slice(prefix.length))
  const row = db.query<{bytes: Uint8Array<ArrayBuffer>}, [string, string]>(
    'SELECT bytes FROM live2d_assets WHERE bundle = ? AND path = ?',
  ).get(bundle, path)
  if (!row) throw new HttpError(404, '模型资源不存在')
  return new Response(row.bytes, { headers: {
    'Content-Type': types[posix.extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': 'private, max-age=31536000, immutable',
  } })
}
