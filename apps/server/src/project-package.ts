import type { ProjectPackage } from '@galgame/shared'
import { HttpError } from './errors'
import { validateBoxSettings } from './dialogue-box'
import { exportModelBundles, installModelBundles } from './package-media'
import { distinct, installPackedArchive, readPackedArchive } from './archive-transfer'
import { packageDownload } from './package-file'
import { validateSavedEnding, validateSceneRules, validateVariableDefinitions } from './story-rules'
import { parseProjectPackage } from './project-package-schema'
import type { StudioStore } from './store'

export function exportProjectPackage(store: StudioStore, id: string, includeProgress: boolean, origin: string) {
  const pkg = store.db.transaction((): ProjectPackage => {
    const project = store.read(id).project
    const archive = includeProgress ? readPackedArchive(store, id) : { nodes: [], saves: [], cgAssets: [] }
    if (!includeProgress) project.play = null
    const pkg: ProjectPackage = { format: 'luma-project', version: 1, project, archive, live2dBundles: [] }
    pkg.live2dBundles = exportModelBundles(store.db, pkg, origin)
    return pkg
  })()
  return packageDownload(pkg, pkg.project.title + '.luma.json')
}

export async function importProjectPackage(store: StudioStore, file: File, origin: string) {
  const pkg = await parseProjectPackage(file)
  const { project, archive } = pkg
  if (!project.title.trim()) throw new HttpError(400, '作品包缺少作品名称')
  distinct(project.characters.map(actor => actor.id), '角色')
  distinct(project.lore.map(entry => entry.id), '世界书条目')
  distinct(project.scenes.map(scene => scene.id), '场景')
  try {
    validateVariableDefinitions(project.variables ?? [])
    for (const scene of project.scenes) validateSceneRules(project, scene)
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : '剧情规则格式不正确')
  }
  if (project.play && (project.play.history.at(-1)!.sceneId !== project.play.sceneId || !project.scenes.some(scene => scene.id === project.play!.sceneId))) {
    throw new HttpError(400, '当前试玩引用的场景不存在或与历史不符')
  }
  if (project.dialogueBox !== undefined) project.dialogueBox = validateBoxSettings(project, project.dialogueBox)
  if (project.play) validateSavedEnding(project.play)
  if (!project.id.trim() || (project.originId !== undefined && !project.originId.trim())) throw new HttpError(400, '无效的作品来源编号')
  project.originId = project.originId ?? project.id
  project.id = crypto.randomUUID()
  project.updatedAt = new Date().toISOString()
  if (project.play) project.play.sessionId = crypto.randomUUID()
  const chats = project.play?.phoneChats
  return store.db.transaction(() => {
    installModelBundles(store.db, pkg, origin)
    const { nodeIds } = installPackedArchive(store, project.id, archive, { anchorId: project.play?.routeAnchorId })
    if (project.play?.routeAnchorId) project.play.routeAnchorId = nodeIds.get(project.play.routeAnchorId)!
    store.insert(project)
    if (chats && project.play) {
      const insert = store.db.query('INSERT INTO phone_threads(project_id, session_id, character_id, messages) VALUES (?, ?, ?, ?)')
      for (const [actorId, messages] of Object.entries(chats)) insert.run(project.id, project.play.sessionId!, actorId, JSON.stringify(messages))
    }
    return store.read(project.id).project
  })()
}
