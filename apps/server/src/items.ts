import type { Character, GamePhase, ItemKind, LoreEntry, Project, Scene } from '@galgame/shared'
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
      if (scene.castIds) scene.castIds = scene.castIds.filter(member => member !== id)
      for (const line of scene.dialogue) if (line.characterId === id) delete line.characterId
    }
    for (const turn of project.play?.history ?? []) {
      for (const line of turn.dialogue) if (line.characterId === id) delete line.characterId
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

export async function renderPortrait(character: Character, settings: ServerSettings, signal?: AbortSignal) {
  if (!character.portraitPrompt.trim()) throw new HttpError(400, '请先填写立绘提示词')
  const previous = character.portraitUrl
  const url = await generateImage({ kind: 'portrait', prompt: character.portraitPrompt, referenceUrl: previous || undefined }, settings, signal)
  if (character.portraitType === 'gif' && !character.gifUrl && /^(data:image\/gif[;,])|\.gif(?:$|[?#])/i.test(previous)) {
    character.gifUrl = previous
  }
  character.portraitUrl = url
}

export async function renderSceneImage(scene: Scene, settings: ServerSettings, signal?: AbortSignal, phase?: GamePhase) {
  if (!scene.backgroundPrompt.trim()) throw new HttpError(400, '请先填写画面提示词')
  const base = scene.visualMode === 'cg' ? 'cgUrl' : 'backgroundUrl'
  const variants = scene.visualMode === 'cg' ? 'phaseCgs' : 'phaseBackgrounds'
  const variant = phase && scene[variants]?.[phase]
  const url = await generateImage({ kind: 'background', prompt: scene.backgroundPrompt, referenceUrl: variant || scene[base] || undefined }, settings, signal)
  if (variant && phase) scene[variants] = { ...scene[variants], [phase]: url }
  else scene[base] = url
}

export async function renderArt(project: Project, kind: 'portrait' | 'background', itemId: string, settings: ServerSettings, signal?: AbortSignal, phase?: GamePhase) {
  if (!settings.imageEndpoint) throw new HttpError(400, '请先在模型设置中填写生图服务地址')
  if (kind === 'portrait') {
    const character = project.characters.find(item => item.id === itemId)
    if (!character) throw new HttpError(404, '找不到这位角色')
    await renderPortrait(character, settings, signal)
  } else {
    const scene = project.scenes.find(item => item.id === itemId)
    if (!scene) throw new HttpError(404, '找不到这个场景')
    await renderSceneImage(scene, settings, signal, phase)
  }
  return project
}
