import { getGameTime, getSceneCg, type Project } from '@galgame/shared'

export function recordStageCgs(project: Project) {
  const play = project.play
  if (!play) return
  // Older saves contain turn timestamps but no snapshots of the artwork.
  const turns = play.seenCgs ? play.history.slice(-1) : play.history
  const album = play.seenCgs ??= []
  const urls = new Set(album.map(photo => photo.url))
  for (const turn of turns) {
    const scene = project.scenes.find(candidate => candidate.id === turn.sceneId)
    if (!scene || turn.timeMinutes === undefined) continue
    const url = getSceneCg(scene, getGameTime(turn.timeMinutes).phase)
    if (url && !urls.has(url)) {
      album.push({ sceneId: scene.id, title: turn.title, location: turn.location, url, timeMinutes: turn.timeMinutes })
      urls.add(url)
    }
  }
}
