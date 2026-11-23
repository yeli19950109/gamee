import type { GamePhase, Scene } from './index'

export function getSceneCg(scene: Scene, phase: GamePhase) {
  if (scene.visualMode === 'cg') return scene.phaseCgs?.[phase] || scene.cgUrl
}
