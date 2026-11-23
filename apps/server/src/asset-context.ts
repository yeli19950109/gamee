import { getSceneCastIds, type Character, type Scene } from '@galgame/shared'

export function characterContext(character: Character) {
  const source = character.source?.data ?? character.source
  const original = source && typeof source === 'object' ? source as Record<string, unknown> : {}
  return {
    id: character.id, name: character.name, description: character.description,
    portraitType: character.portraitType ?? 'image', hasPortrait: !!character.portraitUrl, hasGif: !!character.gifUrl, hasLive2d: !!character.live2dModelUrl,
    personality: character.personality, firstMessage: character.firstMessage, portraitPrompt: character.portraitPrompt,
    scenario: character.scenario, dialogueExample: character.dialogueExample, alternateGreetings: original.alternate_greetings,
  }
}

export function sceneContext(scene: Scene) {
  const { backgroundUrl, phaseBackgrounds, cgUrl, phaseCgs, ...context } = scene
  return {
    ...context, castIds: getSceneCastIds(scene), hasBackground: !!backgroundUrl, backgroundPhases: Object.keys(phaseBackgrounds ?? {}),
    hasCg: !!cgUrl, cgPhases: Object.keys(phaseCgs ?? {}),
  }
}
