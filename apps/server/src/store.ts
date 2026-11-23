import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { restoreGameTime, type Project } from '@galgame/shared'
import { HttpError } from './errors'
import { withCardDetails } from './imports'
import { upgradeDemoStage } from './demo-upgrade'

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
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, document TEXT NOT NULL);
    `)
    if (!this.db.query('SELECT id FROM projects LIMIT 1').get()) this.insert(demo)
  }

  insert(project: Project) {
    this.db.query('INSERT INTO projects(id, document) VALUES (?, ?)')
      .run(project.id, JSON.stringify(project))
    return project
  }

  read(id: string) {
    const row = this.db.query<ProjectRow, [string]>(
      'SELECT document, revision FROM projects WHERE id = ?',
    ).get(id)
    if (!row) throw new HttpError(404, '找不到这个作品')
    const project = JSON.parse(row.document) as Project
    upgradeDemoStage(project, this.demo)
    restoreGameTime(project)
    project.worldview ??= ''
    project.characters = project.characters.map(withCardDetails)
    return { project, revision: row.revision }
  }

  async edit(id: string, change: (project: Project) => Project | undefined | Promise<Project | undefined>) {
    const { project, revision } = this.read(id)
    const updated = await change(project)
    if (updated === undefined) return this.read(id).project
    updated.updatedAt = new Date().toISOString()
    const result = this.db.query(`
      UPDATE projects SET document = ?, revision = revision + 1 WHERE id = ? AND revision = ?
    `).run(JSON.stringify(updated), id, revision)
    if (!result.changes) throw new HttpError(409, '作品已在其他操作中更新，请重新打开作品后重试')
    return updated
  }
}
