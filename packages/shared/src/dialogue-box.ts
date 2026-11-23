import type { Character, Dialogue } from './index'
import { SaxesParser } from 'saxes'

export interface DialogueBoxBackground {
  type: 'image' | 'svg'
  value: string
}

export interface DialogueBoxStyle {
  backgroundColor?: string
  textColor?: string
  nameColor?: string
  borderColor?: string
  opacity?: number
  fontFamily?: 'serif' | 'sans' | 'mono'
  fontSize?: number
  borderRadius?: number
  background?: DialogueBoxBackground | null
  imageFit?: 'cover' | 'contain' | 'stretch'
  position?: 'top' | 'center' | 'bottom'
}

export interface DialogueBoxSettings {
  mode: 'shared' | 'character'
  base: DialogueBoxStyle
  characters: Record<string, DialogueBoxStyle>
}

type Speaker = Pick<Dialogue, 'speaker' | 'characterId'>
type Actor = Pick<Character, 'id' | 'name'>

export function resolveDialogueBoxStyle(settings: DialogueBoxSettings | undefined, characters: readonly Actor[], line?: Speaker): DialogueBoxStyle {
  const base = settings?.base ?? {}
  if (settings?.mode !== 'character' || !line) return base
  let id = line.characterId
  if (id) {
    if (!characters.some(actor => actor.id === id)) return base
  } else {
    const name = line.speaker.trim()
    if (!name || /^(旁白|narrator|narration)$/i.test(name)) return base
    const matches = characters.filter(actor => actor.name.trim() === name)
    if (matches.length !== 1) return base
    id = matches[0]!.id
  }
  return Object.hasOwn(settings.characters, id) ? { ...base, ...settings.characters[id] } : base
}

const svgNamespace = 'http://www.w3.org/2000/svg'

function standaloneSvg(source: string) {
  const parser = new SaxesParser({ xmlns: true })
  let rootStart = -1
  let checkedRoot = false
  let normalized = source
  parser.on('opentagstart', () => {
    if (rootStart < 0) rootStart = source.lastIndexOf('<', parser.position - 1)
  })
  parser.on('opentag', tag => {
    if (checkedRoot) return
    checkedRoot = true
    if (tag.local !== 'svg' || (tag.uri && tag.uri !== svgNamespace)) throw new Error('Invalid SVG root')
    if (!tag.uri) {
      if (tag.attributes.xmlns) throw new Error('Empty SVG namespace')
      // HTML fragments may omit the namespace required by standalone images.
      const offset = rootStart + '<svg'.length
      normalized = source.slice(0, offset) + ` xmlns="${svgNamespace}"` + source.slice(offset)
    }
  })
  try { parser.write(source).close() }
  catch { throw new Error('请填写有效的完整 SVG 图像源码，检查标签、属性和命名空间') }
  return normalized
}

/** Return the usable image address or standalone SVG markup, without modifying the author's source. */
export function validateDialogueBoxBackground(background?: DialogueBoxBackground | null) {
  if (!background) return
  const value = background.value.trim()
  if (background.type === 'svg') return standaloneSvg(value)
  if (value && URL.canParse(value, 'https://localhost/')) {
    const url = new URL(value, 'https://localhost/')
    if (url.protocol === 'http:' || url.protocol === 'https:' || /^data:image\/[\w.+-]+[;,]/i.test(value)) return value
  }
  throw new Error('请填写图片地址、上传图片，或选择 SVG 源码')
}
