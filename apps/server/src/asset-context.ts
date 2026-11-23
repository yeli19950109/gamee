import { getSceneCastIds, resolveStagePlacement, type Character, type PortraitMedia, type Scene } from '@galgame/shared'

function lookOptions(look: PortraitMedia, id: string, name: string) {
  const live = look.portraitType === 'live2d'
  return {
    id, name, portraitType: look.portraitType ?? 'image',
    expressions: live ? (look.live2dCatalog?.expressions ?? []).map(id => ({ id, name: id }))
      : (look.imageExpressions ?? []).map(({ id, name }) => ({ id, name })),
    motions: live ? look.live2dCatalog?.motions ?? [] : [],
  }
}

export function characterContext(character: Character) {
  const source = character.source?.data ?? character.source
  const original = source && typeof source === 'object' ? source as Record<string, unknown> : {}
  return {
    id: character.id, name: character.name, description: character.description,
    portraitType: character.portraitType ?? 'image', hasPortrait: !!character.portraitUrl, hasGif: !!character.gifUrl, hasLive2d: !!character.live2dModelUrl,
    looks: [lookOptions(character, '', '默认造型'), ...(character.looks ?? []).map(look => lookOptions(look, look.id, look.name))],
    personality: character.personality, firstMessage: character.firstMessage, portraitPrompt: character.portraitPrompt,
    scenario: character.scenario, dialogueExample: character.dialogueExample, alternateGreetings: original.alternate_greetings,
  }
}

export function sceneContext(scene: Scene) {
  const { backgroundUrl, phaseBackgrounds, cgUrl, phaseCgs, ...context } = scene
  return {
    ...context, castIds: getSceneCastIds(scene),
    openingPlacement: getSceneCastIds(scene).map(characterId => ({ characterId, ...resolveStagePlacement(scene, characterId, [], -1) })), hasBackground: !!backgroundUrl, backgroundPhases: Object.keys(phaseBackgrounds ?? {}),
    hasCg: !!cgUrl, cgPhases: Object.keys(phaseCgs ?? {}),
  }
}
