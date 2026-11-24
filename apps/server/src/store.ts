import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { restoreGameTime, type Project } from '@galgame/shared'
import { HttpError } from './errors'
import { withCardDetails } from './imports'
import { restoreStoryValues } from './story-rules'
import { upgradeDemoStage } from './demo-upgrade'
import { recordStageCgs } from './cg-album'
import { loadPhoneChats, phoneSession, projectDocument } from './phone-store'
import { initArchiveTables } from './play-archive'

type ProjectRow = { document: string; revision: number }

export class StudioStore {
  readonly db: Database

  constructor(path: string, private readonly demo: Project) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new Database(path, { create: true })
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        document TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS live2d_assets (
        bundle TEXT NOT NULL, path TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (bundle, path)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS phone_threads (
        project_id TEXT NOT NULL, session_id TEXT NOT NULL, character_id TEXT NOT NULL, messages TEXT NOT NULL,
        PRIMARY KEY (project_id, session_id, character_id)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, document TEXT NOT NULL);
    `)
    initArchiveTables(this.db)
    if (!this.db.query('SELECT id FROM projects LIMIT 1').get()) this.insert(demo)
  }

  insert(project: Project) {
    this.db.query('INSERT INTO projects(id, document) VALUES (?, ?)')
      .run(project.id, projectDocument(project))
    return loadPhoneChats(this.db, project)
  }

  read(id: string) {
    const row = this.db.query<ProjectRow, [string]>(
      'SELECT document, revision FROM projects WHERE id = ?',
    ).get(id)
    if (!row) throw new HttpError(404, '找不到这个作品')
    const project = JSON.parse(row.document) as Project
    upgradeDemoStage(project, this.demo)
    restoreGameTime(project)
    restoreStoryValues(project)
    if (project.play && !project.play.seenCgs) recordStageCgs(project)
    project.worldview ??= ''
    project.characters = project.characters.map(withCardDetails)
    return { project: loadPhoneChats(this.db, project), revision: row.revision }
  }

  async edit(id: string, change: (project: Project) => Project | undefined | Promise<Project | undefined>, options?: {
    beforeSave?: (before: Project, updated: Project) => void
    preserveAlbum?: boolean
  }) {
    const { project, revision } = this.read(id)
    const previousSession = project.play && phoneSession(project.play)
    const previousContacts = project.characters.map(character => character.id)
    const updated = await change(project)
    if (updated === undefined) return this.read(id).project
    restoreStoryValues(updated)
    if (!options?.preserveAlbum) recordStageCgs(updated)
    updated.updatedAt = new Date().toISOString()
    return this.db.transaction(() => {
      if (options?.beforeSave) {
        // SMS can arrive during model generation without changing the story revision.
        const before = this.read(id)
        if (before.revision !== revision) throw new HttpError(409, '作品已在其他操作中更新，请重新打开作品后重试')
        options.beforeSave(before.project, updated)
      }
      const result = this.db.query(`
        UPDATE projects SET document = ?, revision = revision + 1 WHERE id = ? AND revision = ?
      `).run(projectDocument(updated), id, revision)
      if (!result.changes) throw new HttpError(409, '作品已在其他操作中更新，请重新打开作品后重试')
      if (previousSession !== (updated.play && phoneSession(updated.play))) {
        this.db.query('DELETE FROM phone_threads WHERE project_id = ?').run(id)
        if (updated.play?.phoneChats) {
          const insert = this.db.query('INSERT INTO phone_threads(project_id, session_id, character_id, messages) VALUES (?, ?, ?, ?)')
          for (const [characterId, thread] of Object.entries(updated.play.phoneChats)) {
            insert.run(id, phoneSession(updated.play), characterId, JSON.stringify(thread))
          }
        }
      } else {
        const contacts = new Set(updated.characters.map(character => character.id))
        for (const contact of previousContacts) {
          if (!contacts.has(contact)) this.db.query('DELETE FROM phone_threads WHERE project_id = ? AND character_id = ?').run(id, contact)
        }
      }
      return loadPhoneChats(this.db, updated)
    })()
  }
}
