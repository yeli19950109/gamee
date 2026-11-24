import { createHash } from 'node:crypto'
import type { PackageSnapshot, PlaySave, ProjectPackage, RouteNode } from '@galgame/shared'
import { HttpError } from './errors'
import { unpackSnapshot } from './play-archive'
import { validateSavedEnding } from './story-rules'
import type { StudioStore } from './store'

type Archive = ProjectPackage['archive']

export function readPackedArchive(store: StudioStore, id: string, saveId?: string): Archive {
  const saves = store.db.query<PlaySave, [string, string | null, string | null]>(
    'SELECT id, name, node_id AS nodeId, created_at AS createdAt FROM play_saves WHERE project_id = ? AND (? IS NULL OR id = ?) ORDER BY rowid',
  ).all(id, saveId ?? null, saveId ?? null)
  if (saveId !== undefined && !saves.length) throw new HttpError(404, '找不到本作品中的命名存档')
  type Row = { info: string; snapshot: string }
  const rows = saveId === undefined
    ? store.db.query<Row, [string]>('SELECT info, snapshot FROM route_nodes WHERE project_id = ? ORDER BY rowid').all(id)
    : store.db.query<Row, [string, string, string]>(`
      WITH RECURSIVE ancestry(id, parent_id) AS (
        SELECT id, parent_id FROM route_nodes WHERE project_id = ? AND id = ?
        UNION SELECT n.id, n.parent_id FROM route_nodes n JOIN ancestry a ON n.id = a.parent_id WHERE n.project_id = ?
      )
      SELECT n.info, n.snapshot FROM ancestry a JOIN route_nodes n ON n.id = a.id ORDER BY n.rowid
    `).all(id, saves[0]!.nodeId, id)
  const nodes = rows.map(row => ({ node: JSON.parse(row.info) as RouteNode, snapshot: JSON.parse(row.snapshot) as PackageSnapshot }))
  const hashes = new Set(nodes.flatMap(({ snapshot }) => (snapshot.seenCgs ?? []).flatMap(photo => typeof photo.url === 'string' ? [] : [photo.url.assetHash])))
  const cgAssets = Array.from(hashes, hash => {
    const asset = store.db.query<{ url: string }, [string, string]>('SELECT url FROM route_cg_assets WHERE project_id = ? AND digest = ?').get(id, hash)
    if (!asset) throw new HttpError(409, '路线存档缺少相册图片，无法完整导出')
    return { hash, url: asset.url }
  })
  return { nodes, saves, cgAssets }
}

export function distinct(ids: string[], name: string) {
  if (new Set(ids).size !== ids.length) throw new HttpError(400, `作品包中有重复的${name}编号`)
}

function prepareArchive(archive: Archive, anchorId?: string) {
  distinct(archive.nodes.map(({ node }) => node.id), '路线节点')
  distinct(archive.saves.map(save => save.id), '存档')
  distinct(archive.cgAssets.map(asset => asset.hash), '相册图片')
  const nodes = new Map(archive.nodes.map(({ node }) => [node.id, node]))
  const checked = new Set<string>()
  const ordered: string[] = []
  for (const { node, snapshot } of archive.nodes) {
    validateSavedEnding(snapshot)
    const last = snapshot.history.at(-1)!
    if (node.turnNumber !== snapshot.history.length || node.lineIndex >= Math.max(1, last.dialogue.length) ||
      node.sceneId !== snapshot.sceneId || last.sceneId !== snapshot.sceneId) throw new HttpError(400, '路线节点与试玩快照不一致')
    const path = new Set<string>()
    let parent: string | null = node.id
    while (parent !== null && !checked.has(parent)) {
      if (path.has(parent)) throw new HttpError(400, '路线节点存在循环父级')
      path.add(parent)
      const found = nodes.get(parent)
      if (!found) throw new HttpError(400, '路线节点的父级不存在')
      parent = found.parentId
    }
    for (const id of [...path].reverse()) {
      checked.add(id)
      ordered.push(id)
    }
  }
  if (archive.saves.some(save => !nodes.has(save.nodeId)) || (anchorId && !nodes.has(anchorId))) {
    throw new HttpError(400, '存档引用的路线节点不存在')
  }
  return ordered
}

// The caller owns the import transaction so archive records and bundled media commit together.
export function installPackedArchive(store: StudioStore, projectId: string, archive: Archive, options: { anchorId?: string; reuseNodes?: boolean } = {}) {
  const ordered = prepareArchive(archive, options.anchorId)
  const nodeIds = new Map<string, string>()
  const byId = new Map(archive.nodes.map(row => [row.node.id, row]))
  const photos = store.db.query('INSERT OR IGNORE INTO route_cg_assets(project_id, digest, url) VALUES (?, ?, ?)')
  const hashes = new Set<string>()
  for (const { hash, url } of archive.cgAssets) {
    if (!/^data:image\//i.test(url) || createHash('sha256').update(url).digest('hex') !== hash) throw new HttpError(400, '归档相册内容校验失败')
    hashes.add(hash)
    photos.run(projectId, hash, url)
  }
  const addNode = store.db.query('INSERT INTO route_nodes(id, project_id, parent_id, digest, info, snapshot) VALUES (?, ?, ?, ?, ?, ?)')
  for (const oldId of ordered) {
    const { node: oldNode, snapshot } = byId.get(oldId)!
    const parentId = oldNode.parentId && nodeIds.get(oldNode.parentId)!
    if (snapshot.seenCgs?.some(photo => typeof photo.url !== 'string' && !hashes.has(photo.url.assetHash))) throw new HttpError(400, '作品包缺少快照引用的相册图片')
    const raw = JSON.stringify(snapshot)
    const state = JSON.stringify(unpackSnapshot(store.db, projectId, raw))
    const digest = createHash('sha256').update(String(oldNode.lineIndex)).update('\n').update(state).digest('hex')
    const match = options.reuseNodes && store.db.query<{ id: string }, [string, string | null, string]>(
      'SELECT id FROM route_nodes WHERE project_id = ? AND parent_id IS ? AND digest = ? LIMIT 1',
    ).get(projectId, parentId, digest)
    if (match) nodeIds.set(oldId, match.id)
    else {
      const node = { ...oldNode, id: crypto.randomUUID(), parentId }
      addNode.run(node.id, projectId, parentId, digest, JSON.stringify(node), raw)
      nodeIds.set(oldId, node.id)
    }
  }
  const addSave = store.db.query('INSERT INTO play_saves(id, project_id, node_id, name, created_at) VALUES (?, ?, ?, ?, ?)')
  const saves = archive.saves.map(old => {
    const save = { ...old, id: crypto.randomUUID(), nodeId: nodeIds.get(old.nodeId)! }
    addSave.run(save.id, projectId, save.nodeId, save.name, save.createdAt)
    return save
  })
  return { nodeIds, saves }
}
