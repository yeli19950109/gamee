import type { Character, Dialogue, Scene } from './index'

export function getSceneCastIds(scene: Scene): string[] {
  if (scene.castIds) return [...new Set(scene.castIds)]
  return scene.portraitCharacterId ? [scene.portraitCharacterId] : []
}

export function getSceneCast(scene: Scene, characters: readonly Character[]): Character[] {
  const byId = new Map(characters.map(character => [character.id, character]))
  return getSceneCastIds(scene).flatMap(id => byId.get(id) ?? [])
}

export function getSpeakingCharacterId(
  cast: readonly Pick<Character, 'id' | 'name'>[], dialogue: readonly Dialogue[], lineIndex: number,
): string | undefined {
  const first = cast[0]?.id
  for (let i = Math.min(lineIndex, dialogue.length - 1); i >= 0; i--) {
    const line = dialogue[i]!
    const named = cast.find(character => character.id === line.characterId)
      ?? cast.find(character => character.name === line.speaker.trim())
    if (named) return named.id
    if (line.speaker.trim() && !/^(旁白|narrator|narration)$/i.test(line.speaker.trim())) return first
  }
  return first
}
