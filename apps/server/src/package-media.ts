import type { Database } from 'bun:sqlite'
import { posix } from 'node:path'
import type { PortraitMedia, Project, ProjectPackage } from '@galgame/shared'
import { HttpError } from './errors'
import { isModelAssetPath, modelEntry, validateModelManifest } from './model-assets'

type Bundle = ProjectPackage['live2dBundles'][number]
type MediaPackage = { project?: Project; archive: ProjectPackage['archive'] }
type MediaRef = { bundle: string; path: string; suffix: string }
type BlobRow = { path: string; bytes: Uint8Array }

const prefix = '/api/assets/live2d/'
function localReference(value: string, origin: string): MediaRef | undefined {
  if (!value.startsWith(prefix) && !/^https?:\/\//i.test(value)) return
  const url = URL.parse(value, origin)
  if (!url || url.origin !== origin || !url.pathname.startsWith(prefix)) return
  const [bundle, ...parts] = url.pathname.slice(prefix.length).split('/')
  try {
    if (bundle && parts.length) return { bundle, path: decodeURIComponent(parts.join('/')), suffix: url.search + url.hash }
  } catch { /* Malformed URL escaping. */ }
  throw new HttpError(400, '作品内的本地模型资源地址不完整')
}

// Traverse media slots, including inactive costumes and archived photos. Dialogue and imported source metadata are author text.
function mapMedia(pkg: MediaPackage, map: (url: string) => string) {
  const { project } = pkg
  function portrait(media: PortraitMedia) {
    media.portraitUrl = map(media.portraitUrl)
    if (media.gifUrl) media.gifUrl = map(media.gifUrl)
    if (media.live2dModelUrl) media.live2dModelUrl = map(media.live2dModelUrl)
    for (const expression of media.imageExpressions ?? []) expression.url = map(expression.url)
  }
  for (const actor of project?.characters ?? []) {
    portrait(actor)
    for (const look of actor.looks ?? []) portrait(look)
  }
  for (const scene of project?.scenes ?? []) {
    scene.backgroundUrl = map(scene.backgroundUrl)
    if (scene.cgUrl) scene.cgUrl = map(scene.cgUrl)
    for (const collection of [scene.phaseBackgrounds, scene.phaseCgs]) {
      if (!collection) continue
      for (const phase of ['dawn', 'day', 'dusk', 'night'] as const) {
        const url = collection[phase]
        if (url) collection[phase] = map(url)
      }
    }
  }
  if (project?.dialogueBox) for (const style of [project.dialogueBox.base, ...Object.values(project.dialogueBox.characters)]) {
    if (style.background?.type === 'image') style.background.value = map(style.background.value)
  }
  for (const photo of project?.play?.seenCgs ?? []) photo.url = map(photo.url)
  for (const { snapshot } of pkg.archive.nodes) {
    for (const photo of snapshot.seenCgs ?? []) if (typeof photo.url === 'string') photo.url = map(photo.url)
  }
}

function localUrl(ref: MediaRef, id: string) {
  return prefix + id + '/' + ref.path.split('/').map(encodeURIComponent).join('/') + ref.suffix
}

export function exportModelBundles(db: Database, pkg: MediaPackage, origin: string): Bundle[] {
  const refs = new Map<string, Set<string>>()
  mapMedia(pkg, value => {
    const ref = localReference(value, origin)
    if (!ref) return value
    let paths = refs.get(ref.bundle)
    if (!paths) {
      paths = new Set()
      refs.set(ref.bundle, paths)
    }
    paths.add(ref.path)
    return localUrl(ref, ref.bundle)
  })
  const bundles: Bundle[] = []
  for (const [id, needed] of refs) {
    const rows = db.query<BlobRow, [string]>('SELECT path, bytes FROM live2d_assets WHERE bundle = ? ORDER BY path').all(id)
    const included = new Set(rows.map(row => row.path))
    for (const path of needed) if (!included.has(path)) throw new HttpError(409, `作品引用的本地模型资源已丢失：${path}`)
    bundles.push({ id, files: rows.map(row => ({ path: row.path, base64: Buffer.from(row.bytes).toString('base64') })) })
  }
  return bundles
}

function targetBundles(db: Database, project: Project, origin: string) {
  const ids = new Set<string>()
  const collect = (value: string) => {
    const ref = localReference(value, origin)
    if (ref) ids.add(ref.bundle)
    return value
  }
  mapMedia({ project, archive: { nodes: [], saves: [], cgAssets: [] } }, collect)
  const photos = db.query<{ url: string }, [string]>(`
    SELECT DISTINCT json_extract(photo.value, '$.url') AS url
    FROM route_nodes, json_each(route_nodes.snapshot, '$.seenCgs') AS photo
    WHERE project_id = ? AND json_type(photo.value, '$.url') = 'text'
      AND instr(json_extract(photo.value, '$.url'), '/api/assets/live2d/') > 0
  `).all(project.id)
  for (const { url } of photos) collect(url)
  return ids
}

function matchingBundle(db: Database, candidates: Set<string>, originalId: string, files: Map<string, Buffer>) {
  const preferred = candidates.has(originalId) ? [originalId, ...[...candidates].filter(id => id !== originalId)] : candidates
  for (const bundle of preferred) {
    const sizes = db.query<{ path: string; size: number }, [string]>('SELECT path, length(bytes) AS size FROM live2d_assets WHERE bundle = ?').all(bundle)
    if (sizes.length !== files.size || sizes.some(row => files.get(row.path)?.length !== row.size)) continue
    const rows = db.query<BlobRow, [string]>('SELECT path, bytes FROM live2d_assets WHERE bundle = ?').all(bundle)
    if (rows.every(row => files.get(row.path)?.equals(row.bytes))) return bundle
  }
}

export function installModelBundles(db: Database, pkg: MediaPackage & { live2dBundles: Bundle[] }, origin: string, reuseFor?: Project) {
  const installed = new Map<string, { newId: string; paths: Set<string> }>()
  const candidates = reuseFor && pkg.live2dBundles.length ? targetBundles(db, reuseFor, origin) : undefined
  const insert = db.query('INSERT INTO live2d_assets(bundle, path, bytes) VALUES (?, ?, ?)')
  for (const bundle of pkg.live2dBundles) {
    if (installed.has(bundle.id)) throw new HttpError(400, '作品包内的模型编号重复')
    const files = new Map<string, Buffer>()
    for (const { path, base64 } of bundle.files) {
      if (path.startsWith('/') || path.includes('\\') || path.split('/').includes('..') || posix.normalize(path) !== path || !isModelAssetPath(path) || files.has(path)) {
        throw new HttpError(400, '模型包内存在无效或重复的文件路径')
      }
      if (base64.length % 4 || !/^[a-z0-9+/]*={0,2}$/i.test(base64)) throw new HttpError(400, '模型文件数据不是有效 Base64')
      files.set(path, Buffer.from(base64, 'base64'))
    }
    const paths = new Set(files.keys())
    const entry = modelEntry(paths)
    validateModelManifest(entry, files.get(entry)!.toString('utf8'), paths)
    let newId = candidates && matchingBundle(db, candidates, bundle.id, files)
    if (!newId) {
      newId = crypto.randomUUID()
      for (const [path, bytes] of files) insert.run(newId, path, bytes)
      candidates?.add(newId)
    }
    installed.set(bundle.id, { newId, paths })
  }
  const used = new Set<string>()
  mapMedia(pkg, value => {
    const ref = localReference(value, origin)
    if (!ref) return value
    const bundle = installed.get(ref.bundle)
    if (!bundle?.paths.has(ref.path)) throw new HttpError(400, `作品包缺少本地模型资源：${ref.path}`)
    used.add(ref.bundle)
    return localUrl(ref, bundle.newId)
  })
  if (used.size !== installed.size) throw new HttpError(400, '作品包含未被该作品引用的模型包')
}
