import { isDeepStrictEqual } from 'node:util'
import type { Project } from '@galgame/shared'

function upgradePostmarkRoute(project: Project, demo: Project) {
  const endingId = 'postmark-ending'
  if (project.title !== demo.title || project.variables !== undefined || !demo.variables?.length || project.scenes.some(scene => scene.id === endingId)) return
  const ending = demo.scenes.find(scene => scene.id === endingId)
  const opening = project.scenes.find(scene => scene.id === 'platform')
  const office = project.scenes.find(scene => scene.id === 'archive')
  const newOpening = demo.scenes.find(scene => scene.id === 'platform')
  const newOffice = demo.scenes.find(scene => scene.id === 'archive')
  if (!ending || !opening || !office || !newOpening || !newOffice) return
  if (ending.castIds?.some(id => !project.characters.some(actor => actor.id === id))) return
  for (const [saved, template] of [[opening, newOpening], [office, newOffice]] as const) {
    if (saved.ending || saved.title !== template.title || saved.summary !== template.summary || saved.dialogue.length !== template.dialogue.length ||
      saved.dialogue.some((line, i) => line.speaker !== template.dialogue[i]!.speaker || line.text !== template.dialogue[i]!.text)) return
  }
  const oldOpening = newOpening.choices.map(({ effects: _effects, ...choice }) => choice)
  const oldOffice = newOffice.choices.filter(choice => choice.targetSceneId !== endingId)
  if (!isDeepStrictEqual(opening.choices, oldOpening) || !isDeepStrictEqual(office.choices, oldOffice)) return

  project.variables = structuredClone(demo.variables)
  opening.choices = structuredClone(newOpening.choices)
  office.choices = structuredClone(newOffice.choices)
  project.scenes.push(structuredClone(ending))
  const play = project.play
  if (play?.sceneId === opening.id && play.history.length === 1 && isDeepStrictEqual(play.choices, oldOpening)) {
    play.choices = structuredClone(opening.choices)
  }
}

/** Upgrade stock demo scenes only while they still use the original artwork and staging. */
export function upgradeDemoStage(project: Project, demo: Project) {
  if (project.id !== 'kirishima-letters' || project.id !== demo.id) return
  upgradeStockStaging(project, demo)
  upgradePostmarkRoute(project, demo)
}

function upgradeStockStaging(project: Project, demo: Project) {
  const mio = project.characters.find(actor => actor.id === 'mio')
  const keeper = demo.characters.find(actor => actor.id === 'kirishima-stationmaster')
  for (const scene of project.scenes) {
    if (scene.visualMode || scene.castIds || scene.portraitCharacterId) continue
    const template = demo.scenes.find(s => s.id === scene.id)
    if (!template) continue
    if (template.visualMode === 'cg' && scene.backgroundUrl === template.cgUrl) {
      scene.visualMode = 'cg'
      scene.cgUrl = scene.backgroundUrl
      scene.phaseCgs = scene.phaseBackgrounds ?? (project.timeSettings ? undefined : template.phaseCgs)
      scene.backgroundUrl = ''
      delete scene.phaseBackgrounds
      continue
    }
    if (!keeper || !mio || mio.name !== '星野澪' || scene.backgroundUrl !== template.backgroundUrl || !template.castIds?.includes(keeper.id)) continue
    const oldLines = template.dialogue.filter(line => line.characterId !== keeper.id)
    if (oldLines.length !== scene.dialogue.length || !oldLines.every((line, i) =>
      line.speaker === scene.dialogue[i]!.speaker && line.text === scene.dialogue[i]!.text)) continue
    if (!project.characters.some(actor => actor.id === keeper.id)) project.characters.push({ ...keeper })
    if (mio.portraitUrl === '/art/mio.webp') mio.portraitUrl = '/art/mio-standing.webp'
    scene.visualMode = 'layered'
    scene.castIds = [...template.castIds]
    scene.castMode = template.castMode
    if (template.initialStaging) scene.initialStaging = structuredClone(template.initialStaging)
    scene.dialogue = template.dialogue.map(line => ({ ...line }))
  }
  // Only seed performance for the stock card that predates the cast's look library.
  const original = demo.characters.find(actor => actor.id === 'mio')
  if (mio && original?.looks && mio.name === original.name && (mio.portraitType ?? 'image') === 'image'
      && mio.portraitUrl === original.portraitUrl && mio.looks === undefined && mio.imageExpressions === undefined) {
    mio.looks = structuredClone(original.looks)
    mio.imageExpressions = structuredClone(original.imageExpressions)
    for (const scene of project.scenes) {
      const template = demo.scenes.find(s => s.id === scene.id)
      if (scene.visualMode !== 'layered' || !scene.castIds?.includes(mio.id) || !template) continue
      for (const [i, line] of scene.dialogue.entries()) {
        const stock = template.dialogue[i]
        if (!line.performance && stock?.performance && stock.speaker === line.speaker && stock.text === line.text) {
          line.performance = structuredClone(stock.performance)
        }
      }
    }
  }
  // The pre-blocking archive had three beats, with just Mio's smile on the second.
  const archive = project.scenes.find(scene => scene.id === 'archive')
  const stock = demo.scenes.find(scene => scene.id === 'archive')
  if (!archive || !stock?.initialStaging || archive.initialStaging !== undefined || archive.visualMode !== 'layered'
    || archive.castMode !== stock.castMode || archive.backgroundUrl !== stock.backgroundUrl || !isDeepStrictEqual(archive.castIds, stock.castIds)) return
  const previousCues = [undefined, [{ characterId: 'mio', expressionId: 'smile' }], undefined]
  const stockDialogue = archive.dialogue.length === stock.dialogue.length && archive.dialogue.every((line, i) => {
    const reference = stock.dialogue[i]!
    return line.text === reference.text && line.speaker === reference.speaker && line.characterId === reference.characterId
      && (isDeepStrictEqual(line.performance, previousCues[i]) || isDeepStrictEqual(line.performance, reference.performance))
  })
  if (stockDialogue) {
    archive.initialStaging = structuredClone(stock.initialStaging)
    archive.dialogue = structuredClone(stock.dialogue)
  }
}
