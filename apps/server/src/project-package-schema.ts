import { getSchemaValidator, t } from 'elysia'
import type { ProjectPackage, SavePackage } from '@galgame/shared'
import { character, choiceSchema, lineSchema, lore, scene, storyValueSchema, storyVariableSchema } from './schema'
import { HttpError } from './errors'

const text = t.String()
const id = t.String({ minLength: 1 })
const index = t.Integer({ minimum: 0 })
const timestamp = t.String({ format: 'date-time' })
const role = t.Union([t.Literal('user'), t.Literal('assistant')])
const turn = t.Object({
  sceneId: id, title: text, location: text, dialogue: t.Array(lineSchema), input: text,
  choiceIndex: t.Optional(index), timeMinutes: t.Optional(index),
})
const photo = { sceneId: id, title: text, location: text, timeMinutes: index }
const progress = {
  sceneId: id, history: t.Array(turn, { minItems: 1 }), choices: t.Array(choiceSchema),
  variables: t.Optional(t.Record(t.String(), storyValueSchema)), ending: t.Optional(t.Object({ title: id, sceneId: id })),
  directorChat: t.Optional(t.Array(t.Object({ role, text }))),
  phoneChats: t.Optional(t.Record(t.String(), t.Array(t.Object({ id, role, text, timeMinutes: index, createdAt: timestamp })))),
}
const play = t.Object({
  ...progress, sessionId: t.Optional(text), routeAnchorId: t.Optional(id),
  seenCgs: t.Optional(t.Array(t.Object({ ...photo, url: text }))),
}, { additionalProperties: false })
const snapshot = t.Object({
  ...progress, seenCgs: t.Optional(t.Array(t.Object({ ...photo, url: t.Union([text, t.Object({ assetHash: id })]) }))),
}, { additionalProperties: false })
const routeNode = t.Object({
  id, parentId: t.Union([id, t.Null()]), kind: t.Union([t.Literal('decision'), t.Literal('tip'), t.Literal('manual')]),
  sceneId: id, title: text, location: text, input: text, choiceIndex: t.Optional(index),
  turnNumber: t.Integer({ minimum: 1 }), lineIndex: index, timeMinutes: index, createdAt: timestamp,
})
const packedArchiveSchema = t.Object({
  nodes: t.Array(t.Object({ node: routeNode, snapshot })),
  saves: t.Array(t.Object({ id, name: id, nodeId: id, createdAt: timestamp })),
  cgAssets: t.Array(t.Object({ hash: id, url: id })),
})
const modelBundlesSchema = t.Array(t.Object({ id, files: t.Array(t.Object({ path: id, base64: text }), { minItems: 1 }) }))

const projectValidator = getSchemaValidator(t.Object({
  format: t.Literal('luma-project'), version: t.Literal(1),
  project: t.Object({
    variables: t.Optional(t.Array(storyVariableSchema)),
    id, originId: t.Optional(id), title: id, updatedAt: text, synopsis: text, worldview: text, dialogueBox: t.Optional(t.Unknown()),
    timeSettings: t.Optional(t.Object({ startMinutes: t.Integer({ minimum: 0, maximum: 1439 }), minutesPerTurn: index })),
    characters: t.Array(character), lore: t.Array(lore), scenes: t.Array(scene), play: t.Union([play, t.Null()]),
  }, { additionalProperties: false }),
  archive: packedArchiveSchema, live2dBundles: modelBundlesSchema,
}))

const saveValidator = getSchemaValidator(t.Object({
  format: t.Literal('luma-save'), version: t.Literal(1), originId: id, projectTitle: text,
  archive: packedArchiveSchema, live2dBundles: modelBundlesSchema,
}))

async function parsePackage<T extends ProjectPackage | SavePackage>(
  file: File, format: T['format'], validator: { Check(value: unknown): boolean },
): Promise<T> {
  const label = format === 'luma-project' ? '作品包' : '存档文件'
  let data
  try { data = JSON.parse((await file.text()).replace(/^\uFEFF/, '')) }
  catch { throw new HttpError(400, label + '不是有效的 JSON 文件') }
  if (data?.format !== format) {
    if (data?.format === 'luma-save') throw new HttpError(400, '这是单个存档，请在对应作品的舞台「我的存档」中导入')
    if (data?.format === 'luma-project') throw new HttpError(400, '这是整部作品包，请在工作台「我的作品」中导入')
    throw new HttpError(400, '请选择星幕导出的' + label + (format === 'luma-project' ? '（.luma.json）' : '（.luma-save.json）'))
  }
  if (data.version !== 1) throw new HttpError(400, '当前引擎不支持此' + label + '版本')
  if (!validator.Check(data)) throw new HttpError(400, label + '内的作品、进度或资源数据格式不正确')
  return data as T
}

export function parseProjectPackage(file: File) {
  return parsePackage<ProjectPackage>(file, 'luma-project', projectValidator)
}

export function parseSavePackage(file: File) {
  return parsePackage<SavePackage>(file, 'luma-save', saveValidator)
}
