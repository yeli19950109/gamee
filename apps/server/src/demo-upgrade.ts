import type { Project } from '@galgame/shared'

/** Upgrade stock demo scenes only while they still use the original artwork and staging. */
export function upgradeDemoStage(project: Project, demo: Project) {
  if (project.id !== 'kirishima-letters' || project.id !== demo.id) return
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
    scene.dialogue = template.dialogue.map(line => ({ ...line }))
  }
}
