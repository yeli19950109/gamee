import { getSceneCastIds } from './cast'
import type { Dialogue, Scene, StagePlacement } from './index'

export function getDefaultStagePlacement(scene: Scene, characterId: string): Required<StagePlacement> {
  const roster = getSceneCastIds(scene)
  const slot = roster.indexOf(characterId)
  const x = scene.castMode === 'speaking' || roster.length < 2 || slot < 0
    ? 50 : 7 + 86 * (slot + 0.5) / roster.length
  return { visible: true, x, y: 100, scale: 1, zIndex: 0 }
}

export function resolveStagePlacement(scene: Scene, characterId: string, lines: readonly Dialogue[], lineIndex: number): Required<StagePlacement> {
  const placement = getDefaultStagePlacement(scene, characterId)
  function apply(patch?: StagePlacement) {
    if (!patch) return
    placement.visible = patch.visible ?? placement.visible
    placement.x = patch.x ?? placement.x
    placement.y = patch.y ?? placement.y
    placement.scale = patch.scale ?? placement.scale
    placement.zIndex = patch.zIndex ?? placement.zIndex
  }
  apply(scene.initialStaging?.find(entry => entry.characterId === characterId))
  for (let i = 0; i <= lineIndex && i < lines.length; i++) {
    apply(lines[i]!.performance?.find(cue => cue.characterId === characterId))
  }
  return placement
}
