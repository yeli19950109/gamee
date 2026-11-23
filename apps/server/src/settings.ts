import type { Settings } from '@galgame/shared'
import type { Database } from 'bun:sqlite'
import { HttpError } from './errors'

export type ServerSettings = Omit<Settings, 'hasApiKey'> & { apiKey: string }
export type SettingsUpdate = Omit<ServerSettings, 'apiKey'> & { apiKey?: string }

export function readSettings(db: Database): ServerSettings {
  const row = db.query<{ document: string }, []>('SELECT document FROM settings WHERE id = 1').get()
  return row ? JSON.parse(row.document) : {
    provider: 'demo', model: '', baseURL: '', apiKey: '', imageEndpoint: '',
  }
}

export function publicSettings({ apiKey, ...settings }: ServerSettings): Settings {
  return { ...settings, hasApiKey: Boolean(apiKey) }
}

export function saveSettings(db: Database, body: SettingsUpdate) {
  const old = readSettings(db)
  const model = body.model.trim()
  if (body.provider !== 'demo' && !model) throw new HttpError(400, '请填写模型名称')
  const baseURL = body.baseURL.trim()
  if (body.provider === 'compatible' && !baseURL) throw new HttpError(400, '请填写兼容服务的 API 地址')
  const sameEndpoint = body.provider === old.provider && baseURL === old.baseURL
  const settings: ServerSettings = {
    provider: body.provider, model, baseURL,
    imageEndpoint: body.imageEndpoint.trim(),
    apiKey: body.apiKey?.trim() ?? (sameEndpoint ? old.apiKey : ''),
  }
  db.query('INSERT OR REPLACE INTO settings(id, document) VALUES (1, ?)').run(JSON.stringify(settings))
  return publicSettings(settings)
}
