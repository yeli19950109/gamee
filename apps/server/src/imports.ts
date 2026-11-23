import { Buffer } from 'node:buffer'
import type { Character, LoreEntry, Project } from '@galgame/shared'

import { HttpError } from './errors'

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function strings(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
  return text(value).split(/[,，]/).map(item => item.trim()).filter(Boolean)
}

function parseJson(content: string): unknown {
  try {
    return JSON.parse(content.replace(/^\uFEFF/, ''))
  } catch {
    throw new HttpError(400, '角色卡或世界书中的 JSON 格式有误')
  }
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

/** Tavern PNGs carry a base64 UTF-8 card in a tEXt chunk. V3 takes precedence over the V2 fallback. */
function readPngCard(bytes: Buffer): unknown {
  let fallback: string | undefined
  for (let offset = pngSignature.length; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset)
    const type = bytes.toString('ascii', offset + 4, offset + 8)
    const end = offset + 8 + length
    if (end + 4 > bytes.length) throw new HttpError(400, 'PNG 角色卡数据不完整')
    if (type === 'tEXt') {
      const chunk = bytes.subarray(offset + 8, end)
      const separator = chunk.indexOf(0)
      const key = chunk.toString('ascii', 0, separator).toLowerCase()
      if (key === 'ccv3' || key === 'chara') {
        const json = Buffer.from(chunk.toString('ascii', separator + 1), 'base64').toString('utf8')
        if (key === 'ccv3') return parseJson(json)
        fallback = json
      }
    }
    if (type === 'IEND') break
    offset = end + 4
  }
  if (fallback) return parseJson(fallback)
  throw new HttpError(400, '该 PNG 中没有 SillyTavern 角色卡数据')
}

function iconUrl(card: JsonRecord) {
  if (!Array.isArray(card.assets)) return ''
  const icons = card.assets.filter(isRecord).filter(asset =>
    asset.type === 'icon' && /^(https?:\/\/|data:image\/)/i.test(text(asset.uri)),
  )
  return text((icons.find(asset => asset.name === 'main') ?? icons[0])?.uri)
}

function importEntries(book: JsonRecord): LoreEntry[] {
  const entries = Array.isArray(book.entries) ? book.entries :
    isRecord(book.entries) ? Object.values(book.entries) : undefined
  if (!entries) throw new HttpError(400, '世界书的 entries 应为数组或按 UID 索引的对象')
  return entries.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.content !== 'string') {
      throw new HttpError(400, `世界书第 ${index + 1} 个条目缺少正文`)
    }
    const keys = strings(entry.keys ?? entry.key)
    return {
      id: crypto.randomUUID(),
      title: text(entry.name) || text(entry.comment) || keys[0] || `世界书条目 ${index + 1}`,
      content: entry.content,
      keys,
      enabled: entry.enabled !== false && entry.disable !== true,
      source: entry,
    }
  })
}

/** Older projects kept these two editable fields only in the original Tavern card. */
export function withCardDetails(character: Character): Character {
  const source = character.source
  const data = isRecord(source?.data) ? source.data : source
  return {
    ...character,
    scenario: character.scenario ?? text(data?.scenario),
    dialogueExample: character.dialogueExample ?? text(data?.mes_example),
  }
}

export async function importFile(project: Project, file: File): Promise<Project> {
  const bytes = Buffer.from(await file.arrayBuffer())
  const isPng = bytes.subarray(0, pngSignature.length).equals(pngSignature)
  const root = isPng ? readPngCard(bytes) : parseJson(bytes.toString('utf8'))
  if (!isRecord(root)) throw new HttpError(400, '请选择角色卡 PNG、角色卡 JSON 或世界书 JSON')
  const data = isRecord(root.data) ? root.data : root
  if ('entries' in data) return { ...project, lore: [...project.lore, ...importEntries(data)] }
  const name = text(data.name).trim()
  if (!name || !('description' in data || 'first_mes' in data || 'personality' in data || root.spec)) {
    throw new HttpError(400, '无法识别 SillyTavern 角色卡或世界书')
  }

  const character: Character = {
    id: crypto.randomUUID(),
    name,
    description: text(data.description),
    personality: text(data.personality),
    firstMessage: text(data.first_mes),
    portraitPrompt: '',
    portraitUrl: isPng ? `data:image/png;base64,${bytes.toString('base64')}` : iconUrl(data),
    source: root,
  }
  const embedded = isRecord(data.character_book) ? importEntries(data.character_book) : []
  return {
    ...project,
    characters: [...project.characters, withCardDetails(character)],
    lore: [...project.lore, ...embedded],
  }
}
