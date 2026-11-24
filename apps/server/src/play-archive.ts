import type { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { getCurrentMinutes, type PlayArchive, type PlayRestore, type PlaySave, type PlayState, type Project, type RouteNode, type SeenCg } from '@galgame/shared'
import { HttpError } from './errors'
import type { StudioStore } from './store'

export interface Cursor { lineIndex?: number; sessionId?: string }

export function initArchiveTables(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS route_nodes (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, parent_id TEXT, digest TEXT NOT NULL,
      info TEXT NOT NULL, snapshot TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS route_children ON route_nodes(project_id, parent_id, digest);
    CREATE TABLE IF NOT EXISTS route_cg_assets (
      project_id TEXT NOT NULL, digest TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY (project_id, digest)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS play_saves (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, node_id TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS project_saves ON play_saves(project_id);
  `)
}

export function checkCursor(project: Project, cursor: Cursor) {
  if (cursor.sessionId !== undefined && cursor.sessionId !== (project.play?.sessionId ?? '')) throw new HttpError(409, '试玩已切换，请刷新舞台')
  const lineIndex = cursor.lineIndex ?? 0
  const lastLine = Math.max(0, (project.play?.history.at(-1)?.dialogue.length ?? 0) - 1)
  if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex > lastLine) throw new HttpError(400, '当前对白页码无效')
  return lineIndex
}

type StoredCg = Omit<SeenCg, 'url'> & { url: string | { assetHash: string } }
type StoredPlay = Omit<PlayState, 'seenCgs'> & { seenCgs?: StoredCg[] }

function packAlbum(db: Database, projectId: string, state: PlayState, raw: string) {
  if (!state.seenCgs?.some(photo => /^data:image\//i.test(photo.url))) return raw
  const seenCgs: StoredCg[] = state.seenCgs.map(photo => {
    if (!/^data:image\//i.test(photo.url)) return photo
    const { url } = photo
    const assetHash = createHash('sha256').update(url).digest('hex')
    const exists = db.query('SELECT 1 FROM route_cg_assets WHERE project_id = ? AND digest = ?').get(projectId, assetHash)
    if (!exists) db.query('INSERT INTO route_cg_assets(project_id, digest, url) VALUES (?, ?, ?)').run(projectId, assetHash, url)
    return { ...photo, url: { assetHash } }
  })
  return JSON.stringify({ ...state, seenCgs })
}

export function unpackSnapshot(db: Database, projectId: string, raw: string): PlayState {
  const state = JSON.parse(raw) as StoredPlay
  if (!state.seenCgs) return state as PlayState
  return { ...state, seenCgs: state.seenCgs.map(photo => {
    if (typeof photo.url === 'string') return { ...photo, url: photo.url }  // Legacy snapshots or ordinary URLs.
    const asset = db.query<{ url: string }, [string, string]>(
      'SELECT url FROM route_cg_assets WHERE project_id = ? AND digest = ?',
    ).get(projectId, photo.url.assetHash)
    if (!asset) throw new HttpError(409, '存档的相册图片缺失，无法恢复')
    return { ...photo, url: asset.url }
  }) }
}

/** Call inside the story commit transaction, before replacing the old playthrough and its phone threads. */
export function checkpoint(store: StudioStore, before: Project, lineIndex: number, kind: RouteNode['kind']) {
  const play = before.play
  const turn = play?.history.at(-1)
  if (!play || !turn) throw new HttpError(400, '请先开始试玩')
  const { sessionId: _session, routeAnchorId, ...state } = play
  const snapshot = JSON.stringify(state)
  const digest = createHash('sha256').update(String(lineIndex)).update('\n').update(snapshot).digest('hex')
  const anchor = routeAnchorId && store.db.query<{ id: string; digest: string }, [string, string]>(
    'SELECT id, digest FROM route_nodes WHERE id = ? AND project_id = ?',
  ).get(routeAnchorId, before.id)
  if (anchor && anchor.digest === digest) return anchor.id
  const parentId = (anchor && anchor.id) || null
  const matching = store.db.query<{ id: string }, [string, string | null, string]>(
    'SELECT id FROM route_nodes WHERE project_id = ? AND parent_id IS ? AND digest = ? LIMIT 1',
  ).get(before.id, parentId, digest)
  if (matching) return matching.id
  const node: RouteNode = {
    id: crypto.randomUUID(), parentId, kind, sceneId: turn.sceneId, title: turn.title, location: turn.location,
    input: turn.input, choiceIndex: turn.choiceIndex, turnNumber: play.history.length, lineIndex,
    timeMinutes: getCurrentMinutes(before), createdAt: new Date().toISOString(),
  }
  store.db.query('INSERT INTO route_nodes(id, project_id, parent_id, digest, info, snapshot) VALUES (?, ?, ?, ?, ?, ?)')
    .run(node.id, before.id, parentId, digest, JSON.stringify(node), packAlbum(store.db, before.id, state, snapshot))
  return node.id
}

export function readArchive(store: StudioStore, id: string): PlayArchive {
  const { project } = store.read(id)
  const rows = store.db.query<{ info: string }, [string]>('SELECT info FROM route_nodes WHERE project_id = ? ORDER BY rowid').all(id)
  const saves = store.db.query<PlaySave, [string]>(
    'SELECT id, name, node_id AS nodeId, created_at AS createdAt FROM play_saves WHERE project_id = ? ORDER BY rowid DESC',
  ).all(id)
  return { nodes: rows.map(({ info }) => JSON.parse(info) as RouteNode), saves, anchorId: project.play?.routeAnchorId ?? null }
}

export async function savePlay(store: StudioStore, id: string, name: string, cursor: Cursor): Promise<PlayArchive> {
  const label = name.trim()
  if (!label) throw new HttpError(400, '请填写存档名称')
  await store.edit(id, project => project, {
    preserveAlbum: true,
    beforeSave(before, updated) {
      const nodeId = checkpoint(store, before, checkCursor(before, cursor), 'manual')
      updated.play!.routeAnchorId = nodeId
      store.db.query('INSERT INTO play_saves(id, project_id, node_id, name, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), id, nodeId, label, new Date().toISOString())
    },
  })
  return readArchive(store, id)
}

export async function restorePlay(store: StudioStore, id: string, source: 'save' | 'node', targetId: string, cursor: Cursor): Promise<PlayRestore> {
  let lineIndex = 0
  const project = await store.edit(id, project => {
    checkCursor(project, cursor)
    const nodeId = source === 'node' ? targetId : store.db.query<{ nodeId: string }, [string, string]>(
      'SELECT node_id AS nodeId FROM play_saves WHERE project_id = ? AND id = ?',
    ).get(id, targetId)?.nodeId
    const row = nodeId && store.db.query<{ snapshot: string; info: string }, [string, string]>(
      'SELECT snapshot, info FROM route_nodes WHERE project_id = ? AND id = ?',
    ).get(id, nodeId)
    if (!row) throw new HttpError(404, '找不到本作品的存档或路线节点')
    const play = unpackSnapshot(store.db, id, row.snapshot)
    if (!project.scenes.some(scene => scene.id === play.sceneId)) throw new HttpError(409, '存档所在场景已从作品删除，无法恢复')
    lineIndex = (JSON.parse(row.info) as RouteNode).lineIndex
    project.play = { ...play, routeAnchorId: nodeId, sessionId: crypto.randomUUID() }
    return project
  }, {
    preserveAlbum: true,
    beforeSave(before) {
      if (before.play?.history.length) checkpoint(store, before, checkCursor(before, cursor), 'tip')
    },
  })
  return { project, lineIndex }
}
