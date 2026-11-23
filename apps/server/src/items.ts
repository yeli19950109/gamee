import type { Character, ItemKind, LoreEntry, Project, Scene } from '@galgame/shared'
import { HttpError } from './errors'
import { generateImage } from './images'
import type { ServerSettings } from './settings'

type Item = Character | LoreEntry | Scene

function upsert<T extends Item>(items: T[], item: T) {
  const index = items.findIndex(entry => entry.id === item.id)
  if (index < 0) items.push(item)
  else items[index] = item
}

export function putItem(project: Project, kind: ItemKind, id: string, item: Item) {
  if (item.id !== id) throw new HttpError(400, '素材编号与请求不一致')
  if (kind === 'characters' && 'name' in item) upsert(project.characters, item)
  else if (kind === 'lore' && 'keys' in item) upsert(project.lore, item)
  else if (kind === 'scenes' && 'dialogue' in item) upsert(project.scenes, item)
  else throw new HttpError(400, '素材类别与内容不一致')
  return project
}

export function deleteItem(project: Project, kind: ItemKind, id: string) {
  const items = project[kind]
  const index = items.findIndex(item => item.id === id)
  if (index === -1) throw new HttpError(404, '找不到这份素材')
  items.splice(index, 1)
  if (kind === 'characters') {
    for (const scene of project.scenes) {
      if (scene.portraitCharacterId === id) delete scene.portraitCharacterId
    }
  }
  if (kind === 'scenes') {
    for (const scene of project.scenes) {
      scene.choices = scene.choices.filter(choice => choice.targetSceneId !== id)
    }
    if (project.play?.sceneId === id) project.play = null
    else if (project.play) project.play.choices = project.play.choices.filter(choice => choice.targetSceneId !== id)
  }
  return project
}

export async function renderArt(project: Project, kind: 'portrait' | 'background', itemId: string, settings: ServerSettings, signal?: AbortSignal) {
  if (!settings.imageEndpoint) throw new HttpError(400, '请先在模型设置中填写生图服务地址')
  if (kind === 'portrait') {
    const character = project.characters.find(item => item.id === itemId)
    if (!character) throw new HttpError(404, '找不到这位角色')
    if (!character.portraitPrompt.trim()) throw new HttpError(400, '请先填写立绘提示词')
    character.portraitUrl = await generateImage({
      kind, prompt: character.portraitPrompt, referenceUrl: character.portraitUrl || undefined,
    }, settings, signal)
  } else {
    const scene = project.scenes.find(item => item.id === itemId)
    if (!scene) throw new HttpError(404, '找不到这个场景')
    if (!scene.backgroundPrompt.trim()) throw new HttpError(400, '请先填写背景提示词')
    scene.backgroundUrl = await generateImage({
      kind, prompt: scene.backgroundPrompt, referenceUrl: scene.backgroundUrl || undefined,
    }, settings, signal)
  }
  return project
}
