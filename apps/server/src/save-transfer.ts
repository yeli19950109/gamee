import type { SavePackage } from '@galgame/shared'
import { installPackedArchive, readPackedArchive } from './archive-transfer'
import { HttpError } from './errors'
import { packageDownload } from './package-file'
import { exportModelBundles, installModelBundles } from './package-media'
import { readArchive } from './play-archive'
import { parseSavePackage } from './project-package-schema'
import type { StudioStore } from './store'

export function exportNamedSave(store: StudioStore, projectId: string, saveId: string, origin: string) {
  const pkg: SavePackage = store.db.transaction(() => {
    const { project } = store.read(projectId)
    const archive = readPackedArchive(store, projectId, saveId)
    return {
      format: 'luma-save' as const, version: 1 as const, originId: project.originId ?? project.id,
      projectTitle: project.title, archive, live2dBundles: exportModelBundles(store.db, { archive }, origin),
    }
  })()
  return packageDownload(pkg, pkg.archive.saves[0]!.name + '.luma-save.json')
}

function selectedNode(archive: SavePackage['archive']) {
  if (archive.saves.length !== 1) throw new HttpError(400, '单存档文件必须包含一个命名存档')
  const nodes = new Map(archive.nodes.map(({ node }) => [node.id, node]))
  const selected = nodes.get(archive.saves[0]!.nodeId)
  if (!selected) throw new HttpError(400, '存档缺少对应的剧情节点')
  // A single save carries the choices leading up to it, without sibling timelines.
  const path = new Set<string>()
  let id: string | null = selected.id
  while (id !== null) {
    const node = nodes.get(id)
    if (!node || path.has(id)) throw new HttpError(400, '存档中的回溯路线不完整')
    path.add(id)
    id = node.parentId
  }
  if (path.size !== archive.nodes.length) throw new HttpError(400, '单存档文件包含无关或重复的路线节点')
  return selected
}

export async function importNamedSave(store: StudioStore, projectId: string, file: File, origin: string) {
  const pkg = await parseSavePackage(file)
  const selected = selectedNode(pkg.archive)
  return store.db.transaction(() => {
    const { project } = store.read(projectId)
    if (pkg.originId !== (project.originId ?? project.id)) {
      throw new HttpError(409, `此存档属于《${pkg.projectTitle}》，请切换到原作品或从其作品包导入的副本`)
    }
    if (!project.scenes.some(scene => scene.id === selected.sceneId)) {
      throw new HttpError(409, '当前作品缺少该存档所在场景，请先导入对应版本的作品')
    }
    installModelBundles(store.db, pkg, origin, project)
    installPackedArchive(store, projectId, pkg.archive, { reuseNodes: true })
    return readArchive(store, projectId)
  }).immediate()
}
