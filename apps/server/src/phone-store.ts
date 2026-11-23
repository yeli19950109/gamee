import type { Database } from 'bun:sqlite'
import type { PhoneMessage, PlayState, Project } from '@galgame/shared'

// Existing playthroughs predate session IDs. The first restart always creates a new UUID.
export function phoneSession(play: PlayState) { return play.sessionId ?? '' }

export function projectDocument(project: Project) {
  if (!project.play?.phoneChats) return JSON.stringify(project)
  const { phoneChats: _derived, ...play } = project.play
  return JSON.stringify({ ...project, play })
}

export function loadPhoneChats(db: Database, project: Project) {
  const play = project.play
  if (!play) return project
  const rows = db.query<{ character_id: string; messages: string }, [string, string]>(
    'SELECT character_id, messages FROM phone_threads WHERE project_id = ? AND session_id = ?',
  ).all(project.id, phoneSession(play))
  if (rows.length) play.phoneChats = Object.fromEntries(rows.map(row => [row.character_id, JSON.parse(row.messages) as PhoneMessage[]]))
  else delete play.phoneChats
  return project
}
