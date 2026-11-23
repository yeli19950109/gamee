import type { Live2DCatalog } from './index'

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Cubism uses motion array positions and expression Names as its playback keys. */
export function parseLive2DCatalog(manifest: unknown): Live2DCatalog {
  if (!record(manifest) || !record(manifest.FileReferences)) throw new Error('请选择有效的 Cubism .model3.json 文件')
  const refs = manifest.FileReferences
  const motions: Live2DCatalog['motions'] = []
  if (record(refs.Motions)) {
    for (const [group, definitions] of Object.entries(refs.Motions)) {
      if (!Array.isArray(definitions)) continue
      definitions.forEach((definition, index) => {
        if (record(definition) && typeof definition.File === 'string' && definition.File) motions.push({ group, index })
      })
    }
  }
  const expressions = new Set<string>()
  if (Array.isArray(refs.Expressions)) {
    for (const definition of refs.Expressions) {
      if (record(definition) && typeof definition.Name === 'string' && definition.Name
        && typeof definition.File === 'string' && definition.File) expressions.add(definition.Name)
    }
  }
  return { motions, expressions: [...expressions] }
}
