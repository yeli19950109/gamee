import { Elysia, t } from 'elysia'
import { createEmptyProject, type AgentResult, type ProjectSummary } from '@galgame/shared'
import { authorWithAI } from './ai'
import { directUnscoredLine } from './auto-performance'
import { runAuthorAgent } from './author-agent'
import { HttpError } from './errors'
import { setStoryVariables } from './story-rules'
import { validateBoxSettings } from './dialogue-box'
import { importFile } from './imports'
import { exportProjectPackage, importProjectPackage } from './project-package'
import { readPhoneThread, sendPhoneMessage } from './phone'
import { importLive2D, readLive2DAsset } from './model-assets'
import { deleteItem, putItem, renderArt } from './items'
import { advance, redraw, setGameTime, startPlay } from './play'
import { exportNamedSave, importNamedSave } from './save-transfer'
import { checkpoint, checkCursor, readArchive, restorePlay, savePlay } from './play-archive'
import { aiBody, itemBody, itemParams, settingsBody, storyVariableSchema } from './schema'
import { publicSettings, readSettings, saveSettings } from './settings'
import { serveWeb } from './static'
import { createStageChats } from './stage-chat'
import type { StudioStore } from './store'

const cursorFields = { lineIndex: t.Optional(t.Integer({ minimum: 0 })), sessionId: t.Optional(t.String()) }

export function createApp(store: StudioStore) {
  const settings = () => readSettings(store.db)
  const chats = createStageChats(store)

  return new Elysia()
    .onError(({ error, set, code }) => {
      if (error instanceof HttpError) set.status = error.status
      else if (code === 'VALIDATION' || code === 'PARSE') {
        set.status = 400
        return { error: '提交的数据格式有误，请检查必填项' }
      } else if (code === 'NOT_FOUND') {
        set.status = 404
        return { error: '接口不存在' }
      } else set.status = 500
      return { error: error instanceof Error ? error.message : '操作失败' }
    })
    .get('/api/projects', () => store.db.query<ProjectSummary, []>(`
      SELECT id, json_extract(document, '$.title') AS title,
        json_extract(document, '$.updatedAt') AS updatedAt FROM projects ORDER BY updatedAt DESC, rowid DESC
    `).all())
    .post('/api/projects', ({ body }) => {
      const title = body.title.trim()
      if (!title) throw new HttpError(400, '请填写作品名')
      return store.insert(createEmptyProject(title))
    }, { body: t.Object({ title: t.String() }) })
    .get('/api/projects/:id/export', ({ params, query, request }) =>
      exportProjectPackage(store, params.id, query.includeProgress !== 'false', new URL(request.url).origin),
    { query: t.Object({ includeProgress: t.Optional(t.Union([t.Literal('true'), t.Literal('false')])) }) })
    .post('/api/projects/import', async ({ body, request, set }) => {
      const project = await importProjectPackage(store, body.file, new URL(request.url).origin)
      set.status = 201
      return project
    }, { body: t.Object({ file: t.File() }) })
    .get('/api/projects/:id', ({ params }) => store.read(params.id).project)
    .patch('/api/projects/:id', ({ params, body }) => store.edit(params.id, project => {
      if (body.title !== undefined) {
        if (!body.title.trim()) throw new HttpError(400, '请填写作品名')
        project.title = body.title.trim()
      }
      if (body.variables !== undefined) setStoryVariables(project, body.variables)
      if (body.synopsis !== undefined) project.synopsis = body.synopsis
      if (body.worldview !== undefined) project.worldview = body.worldview
      if (body.timeSettings) project.timeSettings = body.timeSettings
      if (body.dialogueBox === null) delete project.dialogueBox
      else if (body.dialogueBox !== undefined) project.dialogueBox = validateBoxSettings(project, body.dialogueBox)
      return project
    }), { body: t.Object({
      variables: t.Optional(t.Array(storyVariableSchema)),
      title: t.Optional(t.String()), synopsis: t.Optional(t.String()), worldview: t.Optional(t.String()), dialogueBox: t.Optional(t.Unknown()),
      timeSettings: t.Optional(t.Object({
        startMinutes: t.Integer({ minimum: 0, maximum: 1439 }),
        minutesPerTurn: t.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      })),
    }) })
    .put('/api/projects/:id/items/:kind/:itemId', ({ params, body }) =>
      store.edit(params.id, project => putItem(project, params.kind, params.itemId, body.item)),
    { params: itemParams, body: itemBody })
    .delete('/api/projects/:id/items/:kind/:itemId', ({ params }) =>
      store.edit(params.id, project => deleteItem(project, params.kind, params.itemId)),
    { params: itemParams })
    .post('/api/projects/:id/ai', ({ params, body }) =>
      store.edit(params.id, project => authorWithAI(project, body, settings())), { body: aiBody })
    .post('/api/projects/:id/agent', async ({ params, body, request, server }) => {
      const instruction = body.instruction.trim()
      if (!instruction) throw new HttpError(400, '请填写创作任务')
      server?.timeout(request, 0)
      let result!: AgentResult
      const project = await store.edit(params.id, async draft => {
        result = await runAuthorAgent(draft, instruction, settings(), request.signal)
        request.signal.throwIfAborted()
        return result.steps.some(step => step.changed) ? result.project : undefined
      })
      return { ...result, project }
    }, { body: t.Object({ instruction: t.String() }) })
    .post('/api/projects/:id/play/perform', async ({ params, body, request, server }) => {
      server?.timeout(request, 0)
      const project = await store.edit(params.id, project => {
        checkCursor(project, body)
        return directUnscoredLine(project, body, settings(), request.signal)
      })
      return { updatedAt: project.updatedAt, play: project.play }
    }, { body: t.Object({ sceneId: t.String(), turnNumber: t.Integer({ minimum: 1 }), lineIndex: t.Integer({ minimum: 0 }), sessionId: t.Optional(t.String()) }) })
    .get('/api/projects/:id/play/phone/:characterId', ({ params }) =>
      readPhoneThread(store.read(params.id).project, params.characterId))
    .post('/api/projects/:id/play/phone/:characterId', ({ params, body, request, server }) => {
      server?.timeout(request, 0)
      return sendPhoneMessage(store, params.id, params.characterId, body, settings(), request.signal)
    }, { body: t.Object({
      text: t.String(), sceneId: t.String(), turnNumber: t.Integer({ minimum: 1 }), lineIndex: t.Integer({ minimum: 0 }),
      sessionId: t.Optional(t.String()),
    }) })
    .post('/api/projects/:id/play/chat', ({ params, body, request, server }) => {
      const instruction = body.instruction.trim()
      if (!instruction) throw new HttpError(400, '请输入对话内容')
      server?.timeout(request, 0)
      return chats.start(params.id, instruction, body, settings(), request.signal, body.requestId)
    }, { body: t.Object({ instruction: t.String(), ...cursorFields, requestId: t.Optional(t.String({ minLength: 1 })) }) })
    .post('/api/projects/:id/play/chat/:requestId/cancel', ({ params }) => chats.cancel(params.id, params.requestId))
    .post('/api/projects/:id/import', ({ params, body }) =>
      store.edit(params.id, project => importFile(project, body.file)), { body: t.Object({ file: t.File() }) })
    .post('/api/projects/:id/image', ({ params, body }) =>
      store.edit(params.id, project => renderArt(project, body.kind, body.itemId, settings())),
    { body: t.Object({ kind: t.Union([t.Literal('portrait'), t.Literal('background')]), itemId: t.String() }) })
    .get('/api/projects/:id/play/archive', ({ params }) => readArchive(store, params.id))
    .get('/api/projects/:id/play/saves/:saveId/export', ({ params, request }) =>
      exportNamedSave(store, params.id, params.saveId, new URL(request.url).origin))
    .post('/api/projects/:id/play/saves/import', async ({ params, body, request, set }) => {
      const archive = await importNamedSave(store, params.id, body.file, new URL(request.url).origin)
      set.status = 201
      return archive
    }, { body: t.Object({ file: t.File() }) })
    .post('/api/projects/:id/play/saves', ({ params, body }) => savePlay(store, params.id, body.name, body),
      { body: t.Object({ name: t.String(), ...cursorFields }) })
    .post('/api/projects/:id/play/saves/:saveId/load', ({ params, body }) => restorePlay(store, params.id, 'save', params.saveId, body ?? {}),
      { body: t.Optional(t.Object(cursorFields)) })
    .post('/api/projects/:id/play/route/:nodeId/restore', ({ params, body }) => restorePlay(store, params.id, 'node', params.nodeId, body ?? {}),
      { body: t.Optional(t.Object(cursorFields)) })
    .post('/api/projects/:id/play/start', ({ params, body }) => store.edit(params.id, project => {
      checkCursor(project, body ?? {})
      return startPlay(project, body?.sceneId, settings())
    }, { beforeSave(before) {
      if (before.play?.history.length) checkpoint(store, before, body?.lineIndex ?? 0, 'tip')
    } }), { body: t.Optional(t.Object({ sceneId: t.Optional(t.String()), ...cursorFields })) })
    .post('/api/projects/:id/play/time', ({ params, body }) => store.edit(params.id, project => {
      checkCursor(project, body)
      return setGameTime(project, body.timeMinutes)
    }), { body: t.Object({ timeMinutes: t.Integer({ minimum: 0 }), ...cursorFields }) })
    .post('/api/projects/:id/play/choices', ({ params, body }) => store.edit(params.id, project => {
      checkCursor(project, body ?? {})
      return redraw(project, settings())
    }), { body: t.Optional(t.Object(cursorFields)) })
    .post('/api/projects/:id/play/advance', ({ params, body }) => store.edit(params.id, project => {
      checkCursor(project, body)
      return advance(project, body.input, settings(), body.choiceIndex, body.turnNumber)
    }, { beforeSave(before, updated) {
      updated.play!.routeAnchorId = checkpoint(store, before, body.lineIndex ?? 0, 'decision')
    } }), { body: t.Object({ input: t.String(), choiceIndex: t.Optional(t.Integer({ minimum: 0 })), turnNumber: t.Optional(t.Integer({ minimum: 1 })), ...cursorFields }) })
    .post('/api/assets/live2d', ({ body }) => importLive2D(store.db, body.files, body.paths),
      { body: t.Object({ files: t.Files(), paths: t.Array(t.String()) }) })
    .get('/api/assets/live2d/:bundle/*', ({ params, request }) => readLive2DAsset(store.db, params.bundle, request.url))
    .get('/api/settings', () => publicSettings(settings()))
    .put('/api/settings', ({ body }) => saveSettings(store.db, body), { body: settingsBody })
    .get('/*', ({ request }) => serveWeb(request))
}
