import { afterEach, expect, test } from 'bun:test'
import { createDemoProject, createEmptyProject, type Live2DCatalog, type PlayArchive, type PlayRestore, type Project, type ProjectPackage, type SavePackage } from '@galgame/shared'
import { createApp } from '../src/app'
import { StudioStore } from '../src/store'

const donorId = 'island-original'
const foreignId = 'other-game-do-not-export'
const privateKey = 'test-only-source-key'
const galleryPhoto = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6V8AAAAASUVORK5CYII='
const rootSms = '来信前的私信'
const routeASms = '值班室专属的私信'
const routeBSms = '第二条路线的私信'
const directorText = '存档独有的导演讨论'
const stores: StudioStore[] = []

function studio(project = createEmptyProject('已经存在的作品')) {
  const store = new StudioStore(':memory:', project)
  stores.push(store)
  return { app: createApp(store), store }
}
type Studio = ReturnType<typeof studio>
afterEach(() => { for (const store of stores.splice(0)) store.db.close() })

function http(env: Studio, path: string, method = 'GET', body?: object) {
  const form = body instanceof FormData
  return env.app.handle(new Request(new URL(path, 'http://localhost'), {
    method, body: form ? body : body && JSON.stringify(body),
    headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
  }))
}

async function json<T>(response: Promise<Response>): Promise<T> {
  const res = await response
  const value = await res.json()
  expect(res.ok, res.ok ? undefined : JSON.stringify(value)).toBe(true)
  return value as T
}

function route(env: Studio, id: string, path = '', method = 'GET', body?: object) {
  return http(env, '/api/projects/' + id + path, method, body)
}

function attachPackage(pack: unknown, name = 'story.luma.json') {
  const form = new FormData()
  form.set('file', new File([typeof pack === 'string' ? pack : JSON.stringify(pack)], name, { type: 'application/json' }))
  return form
}

async function importCopy(env: Studio, pack: ProjectPackage) {
  const res = await http(env, '/api/projects/import', 'POST', attachPackage(pack))
  const result = await res.json()
  expect(res.status, res.ok ? undefined : JSON.stringify(result)).toBe(201)
  return result as Project
}

async function download(env: Studio, includeProgress = true) {
  const res = await route(env, donorId, '/export' + (includeProgress ? '' : '?includeProgress=false'))
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toContain('application/json')
  expect(res.headers.get('content-disposition')).toMatch(/attachment;.*\.luma\.json/i)
  const body = await res.text()
  expect(body).not.toContain(privateKey)
  expect(body).not.toContain(foreignId)
  const pack = JSON.parse(body) as ProjectPackage
  expect(pack).toMatchObject({ format: 'luma-project', version: 1 })
  return pack
}

const manifest = { Version: 3, FileReferences: { Moc: 'body.moc3', Textures: ['纹理/face 1.png'], Motions: { Tap: [{ File: 'tap.motion3.json' }] }, Expressions: [{ Name: 'smile', File: 'smile.exp3.json' }] } }
function texture(marker: number) { return new Uint8Array([137, 80, 78, 71, 0, marker, 252, 255]) }

async function uploadRig(env: Studio, name: string, marker: number) {
  const files = [
    new File([JSON.stringify(manifest)], 'entry.model3.json'),
    new File([new Uint8Array([77, 79, 67, 51, marker])], 'body.moc3'),
    new File([texture(marker)], 'face 1.png'),
    new File(['{"Version":3}'], 'tap.motion3.json'),
    new File(['{"Type":"Live2D Expression","Parameters":[]}'], 'smile.exp3.json'),
  ]
  const form = new FormData()
  form.set('paths', JSON.stringify(['entry.model3.json', 'body.moc3', '纹理/face 1.png', 'tap.motion3.json', 'smile.exp3.json'].map(path => name + '/' + path)))
  files.forEach(file => form.append('files', file))
  return json<{ modelUrl: string; catalog: Live2DCatalog }>(http(env, '/api/assets/live2d', 'POST', form))
}

async function sms(env: Studio, id: string, text: string) {
  const { play } = await json<Project>(route(env, id))
  return json(route(env, id, '/play/phone/mio', 'POST', {
    text, sceneId: play!.sceneId, turnNumber: play!.history.length, lineIndex: 0, sessionId: play!.sessionId,
  }))
}

async function fixture() {
  const doc = createDemoProject()
  doc.id = donorId
  doc.dialogueBox = { mode: 'character', base: { background: { type: 'svg', value: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><rect width="3" height="2" fill="#244"/></svg>' } }, characters: { mio: { position: 'top' } } }
  doc.play!.directorChat = [{ role: 'user', text: directorText }]
  doc.play!.seenCgs = [{ sceneId: 'platform', title: '旧图', location: '旧站', timeMinutes: 620, url: galleryPhoto }]
  const env = studio(doc)
  await json(http(env, '/api/settings', 'PUT', { provider: 'demo', model: '', baseURL: '', apiKey: privateKey, imageEndpoint: '' }))
  const rig = await uploadRig(env, '基础模型', 17)
  const costumeRig = await uploadRig(env, '晚装模型', 26)
  const actor = doc.characters[0]!
  await json(route(env, donorId, '/items/characters/' + actor.id, 'PUT', { item: {
    ...actor, portraitType: 'live2d', live2dModelUrl: rig.modelUrl, live2dCatalog: rig.catalog,
    looks: [...actor.looks ?? [], { id: 'late-shift', name: '夜班', portraitType: 'live2d', portraitUrl: '',
      live2dModelUrl: costumeRig.modelUrl, live2dCatalog: costumeRig.catalog }],
    source: { spec: 'chara_card_v2', data: { name: actor.name, extensions: { creatorNote: '随作品完整带走' } } },
  } }))
  const other = { ...createDemoProject(), id: foreignId, title: foreignId }
  env.store.insert(other)
  const otherRig = await uploadRig(env, foreignId, 33)
  await json(route(env, foreignId, '/items/characters/mio', 'PUT', { item: {
    ...other.characters[0]!, portraitType: 'live2d', live2dModelUrl: otherRig.modelUrl,
  } }))
  await json(route(env, foreignId, '/play/saves', 'POST', { name: foreignId, lineIndex: 0 }))

  await sms(env, donorId, rootSms)
  const root = await json<PlayArchive>(route(env, donorId, '/play/saves', 'POST', { name: '岔路前', lineIndex: 1 }))
  await json(route(env, donorId, '/play/advance', 'POST', { input: '接过她手中的信', choiceIndex: 0, lineIndex: 1 }))
  await sms(env, donorId, routeASms)
  await json(route(env, donorId, '/play/saves', 'POST', { name: '值班室', lineIndex: 2 }))
  const branchA = await json<Project>(route(env, donorId))
  await json(route(env, donorId, '/play/saves/' + root.saves[0]!.id + '/load', 'POST', { lineIndex: 2 }))
  await json(route(env, donorId, '/play/advance', 'POST', { input: '问她在等什么人', choiceIndex: 1, lineIndex: 1 }))
  await json(route(env, donorId, '/play/time', 'POST', { timeMinutes: 1320 }))
  await sms(env, donorId, routeBSms)
  await json(route(env, donorId, '/play/saves', 'POST', { name: '夜间月台', lineIndex: 0 }))
  return { env, original: await json<Project>(route(env, donorId)), branchA }
}

function playData(project: Project) {
  const { sessionId: _session, routeAnchorId: _anchor, ...story } = project.play!
  return story
}

function rigUrls(project: Project) {
  const actor = project.characters.find(person => person.id === 'mio')!
  return [actor.live2dModelUrl!, actor.looks!.find(look => look.id === 'late-shift')!.live2dModelUrl!]
}

test('a whole story migrates into another SQLite library with working model resources, choice links, saves, forks and phone threads', async () => {
  const { env, original, branchA } = await fixture()
  const pack = await download(env)
  expect(pack.live2dBundles).toHaveLength(2)
  const destination = studio()
  await json(http(destination, '/api/settings', 'PUT', { provider: 'compatible', model: 'local-test', baseURL: 'http://model.test/v1', imageEndpoint: '' }))
  const copy = await importCopy(destination, pack)
  expect(copy.id).not.toBe(original.id)
  expect(copy.title).toBe(original.title)
  expect(copy.scenes).toEqual(original.scenes)
  expect(copy.lore).toEqual(original.lore)
  expect(copy.dialogueBox).toEqual(original.dialogueBox)
  const expectedCast = structuredClone(original.characters)
  const [newRig, newCostumeRig] = rigUrls(copy)
  expectedCast[0]!.live2dModelUrl = newRig
  expectedCast[0]!.looks!.find(look => look.id === 'late-shift')!.live2dModelUrl = newCostumeRig
  expect(copy.characters).toEqual(expectedCast)
  expect(copy.worldview).toBe(original.worldview)
  expect(copy.synopsis).toBe(original.synopsis)
  expect(copy.timeSettings).toEqual(original.timeSettings)
  expect(playData(copy)).toEqual(playData(original))
  expect(copy.play!.sessionId).not.toBe(original.play!.sessionId)
  expect((await json<{model: string}>(http(destination, '/api/settings'))).model).toBe('local-test')
  for (const [index, url] of rigUrls(copy).entries()) {
    expect(url).not.toBe(rigUrls(original)[index])
    expect(await json(http(destination, url))).toEqual(manifest)
    const bytes = await http(destination, new URL('纹理/face 1.png', new URL(url, 'http://localhost')).pathname)
    expect(bytes.status).toBe(200)
    expect(new Uint8Array(await bytes.arrayBuffer())).toEqual(texture(index === 0 ? 17 : 26))
  }
  const sourceTree = await json<PlayArchive>(route(env, donorId, '/play/archive'))
  const tree = await json<PlayArchive>(route(destination, copy.id, '/play/archive'))
  expect(tree.saves.map(save => save.name)).toEqual(sourceTree.saves.map(save => save.name))
  expect(tree.nodes.some(node => sourceTree.nodes.some(old => old.id === node.id))).toBe(false)
  expect(tree.saves.some(save => sourceTree.saves.some(old => old.id === save.id))).toBe(false)
  const root = tree.saves.find(save => save.name === '岔路前')!
  const twoBranches = tree.nodes.filter(node => node.parentId === root.nodeId)
  expect(twoBranches.map(node => node.sceneId).sort()).toEqual(['archive', 'promise'])
  expect(tree.anchorId).toBe(tree.saves.find(save => save.name === '夜间月台')!.nodeId)
  const slot = tree.saves.find(save => save.name === '值班室')!
  const readA = await json<PlayRestore>(route(destination, copy.id, '/play/saves/' + slot.id + '/load', 'POST', { lineIndex: 0 }))
  expect(readA.lineIndex).toBe(2)
  expect(playData(readA.project)).toEqual(playData(branchA))
  const returnB = await json<PlayRestore>(route(destination, copy.id, '/play/route/' + tree.anchorId + '/restore', 'POST', { lineIndex: 2 }))
  expect(playData(returnB.project)).toEqual(playData(original))
  expect((await route(destination, donorId)).status).toBe(404)
})

test('repeated imports in the source library are independent copies, including archives, active sessions and local model bundles', async () => {
  const { env, original } = await fixture()
  const pack = await download(env)
  const first = await importCopy(env, pack)
  const second = await importCopy(env, pack)
  expect(new Set([original.id, first.id, second.id]).size).toBe(3)
  expect(new Set([original, first, second].map(p => p.play!.sessionId)).size).toBe(3)
  expect(new Set([original, first, second].flatMap(rigUrls)).size).toBe(6)
  const [a, b] = await Promise.all([first, second].map(p => json<PlayArchive>(route(env, p.id, '/play/archive'))))
  expect((await route(env, second.id, '/play/saves/' + a.saves[0]!.id + '/load', 'POST', {})).status).toBe(404)
  expect(a.saves[0]!.nodeId).not.toBe(b.saves[0]!.nodeId)
  await json(route(env, first.id, '', 'PATCH', { title: '改编本' }))
  await sms(env, first.id, '仅第一份副本收到')
  for (const unchanged of [original, second]) {
    const reloaded = await json<Project>(route(env, unchanged.id))
    expect(reloaded.title).toBe(original.title)
    expect(playData(reloaded)).toEqual(playData(original))
  }
})

test('exporting without progress contains only authored material and lets the imported copy start a fresh playthrough', async () => {
  const { env, original } = await fixture()
  const pack = await download(env, false)
  expect(pack.project.play).toBeNull()
  expect(pack.archive).toEqual({ nodes: [], saves: [], cgAssets: [] })
  expect(pack.live2dBundles).toHaveLength(2)
  const serialized = JSON.stringify(pack)
  for (const privateData of [rootSms, routeASms, routeBSms, directorText, galleryPhoto, '岔路前']) expect(serialized).not.toContain(privateData)
  const dst = studio()
  const copy = await importCopy(dst, pack)
  expect(copy.play).toBeNull()
  expect(copy.scenes).toEqual(original.scenes)
  expect(copy.dialogueBox).toEqual(original.dialogueBox)
  const started = await json<Project>(route(dst, copy.id, '/play/start', 'POST', { sceneId: 'platform' }))
  expect(started.play?.history).toHaveLength(1)
  expect(started.play?.choices).toEqual(original.scenes[0]!.choices)
  expect(started.play?.phoneChats).toBeUndefined()
  expect(started.play?.directorChat ?? []).toEqual([])
  const next = await json<Project>(route(dst, copy.id, '/play/advance', 'POST', { input: '接过她手中的信', choiceIndex: 0 }))
  expect(next.play!.sceneId).toBe('archive')
  expect(next.play!.history.at(-1)!.dialogue[1]!.characterId).toBe('kirishima-stationmaster')
})

test('unsupported, incomplete and inconsistent packages leave no partial projects, snapshots, messages or assets', async () => {
  const { env } = await fixture()
  const pack = await download(env)
  const dst = studio()
  const counts = () => ['projects', 'live2d_assets', 'route_nodes', 'route_cg_assets', 'play_saves', 'phone_threads'].map(table =>
    dst.store.db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n)
  const before = counts()
  const missingSlotTarget = structuredClone(pack)
  missingSlotTarget.archive.saves[0]!.nodeId = 'node-not-in-this-package'
  const unreadableDate = structuredClone(pack)
  unreadableDate.archive.saves[0]!.createdAt = '无效的保存时间'
  const invalid = [
    'invalid JSON', { ...pack, version: pack.version + 1 }, { ...pack, live2dBundles: [] }, missingSlotTarget, unreadableDate,
    { ...pack, archive: { ...pack.archive, cgAssets: [] } },
  ]
  for (const bad of invalid) {
    const res = await http(dst, '/api/projects/import', 'POST', attachPackage(bad))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBeTruthy()
    expect(counts()).toEqual(before)
  }
  expect((await route(env, 'unknown', '/export')).status).toBe(404)
})

async function downloadSlot(env: Studio, projectId: string, slotId: string) {
  const response = await route(env, projectId, '/play/saves/' + slotId + '/export')
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('application/json')
  expect(response.headers.get('content-disposition')).toMatch(/attachment;.*\.luma-save\.json/i)
  return await response.json() as SavePackage
}

function uploadSlot(env: Studio, projectId: string, pack: unknown) {
  return route(env, projectId, '/play/saves/import', 'POST', attachPackage(pack, 'chapter.luma-save.json'))
}

async function importSlot(env: Studio, projectId: string, pack: SavePackage) {
  const before = await json<PlayArchive>(route(env, projectId, '/play/archive'))
  const oldIds = new Set(before.saves.map(slot => slot.id))
  const response = await uploadSlot(env, projectId, pack)
  const archive = await response.json() as PlayArchive
  expect(response.status, response.ok ? undefined : JSON.stringify(archive)).toBe(201)
  expect(archive.saves.filter(slot => oldIds.has(slot.id))).toEqual(before.saves)
  const added = archive.saves.filter(slot => !oldIds.has(slot.id))
  expect(added).toHaveLength(1)
  return added[0]!
}

test('one named save carries its own history and media, can travel between an original and its independent copy, and never switches play on import', async () => {
  const { env, original, branchA } = await fixture()
  const archive = await json<PlayArchive>(route(env, donorId, '/play/archive'))
  const selected = archive.saves.find(slot => slot.name === '值班室')!
  const pack = await downloadSlot(env, donorId, selected.id)
  expect(pack).toMatchObject({ format: 'luma-save', version: 1, originId: donorId, projectTitle: original.title })
  expect(pack.archive.saves).toEqual([selected])
  const ancestry: string[] = []
  for (let id: string | null = selected.nodeId; id; id = archive.nodes.find(node => node.id === id)!.parentId) ancestry.push(id)
  expect(pack.archive.nodes.map(row => row.node.id).sort()).toEqual(ancestry.sort())
  const serialized = JSON.stringify(pack)
  for (const excluded of [routeBSms, privateKey, foreignId]) expect(serialized).not.toContain(excluded)

  const first = await importSlot(env, donorId, pack)
  const second = await importSlot(env, donorId, pack)
  expect(new Set([selected.id, first.id, second.id]).size).toBe(3)
  expect(first.nodeId).toBe(selected.nodeId)
  expect(second.nodeId).toBe(selected.nodeId)
  expect((await json<PlayArchive>(route(env, donorId, '/play/archive'))).nodes).toEqual(archive.nodes)
  expect([first.name, second.name]).toEqual([selected.name, selected.name])
  expect((await json<Project>(route(env, donorId))).play).toEqual(original.play)

  // A copy containing only the work can receive a save without starting or replacing a run.
  const dst = studio()
  const copy = await importCopy(dst, await download(env, false))
  const portable = await importSlot(dst, copy.id, pack)
  expect((await json<Project>(route(dst, copy.id))).play).toBeNull()
  const loaded = await json<PlayRestore>(route(dst, copy.id, '/play/saves/' + portable.id + '/load', 'POST', { lineIndex: 0 }))
  expect(loaded.lineIndex).toBe(2)
  expect(playData(loaded.project)).toEqual(playData(branchA))
  expect(loaded.project.play!.phoneChats!.mio!.some(message => message.text === routeASms)).toBe(true)
  expect(loaded.project.play!.seenCgs!.some(photo => photo.url === galleryPhoto)).toBe(true)

  const returning = await downloadSlot(dst, copy.id, portable.id)
  expect(returning.originId).toBe(donorId)
  const back = await importSlot(env, donorId, returning)
  expect(back.name).toBe(selected.name)
  expect((await json<Project>(route(env, donorId))).play).toEqual(original.play)

  // An imported standalone slot remains a functioning slot in a subsequent whole-work export.
  const studioForReimport = studio()
  const wholeCopy = await importCopy(studioForReimport, await download(env))
  const wholeTree = await json<PlayArchive>(route(studioForReimport, wholeCopy.id, '/play/archive'))
  const imported = wholeTree.saves.find(slot => slot.name === selected.name)!
  expect(wholeTree.saves.filter(slot => slot.name === selected.name)).toHaveLength(4)
  const reread = await json<PlayRestore>(route(studioForReimport, wholeCopy.id, '/play/saves/' + imported.id + '/load', 'POST', {}))
  expect(reread.lineIndex).toBe(2)
  expect(playData(reread.project)).toEqual(playData(branchA))
})

test('a save cannot be imported into an unrelated story, even when title, cast and scene IDs match', async () => {
  const { env, original } = await fixture()
  const archive = await json<PlayArchive>(route(env, donorId, '/play/archive'))
  const selected = archive.saves[0]!
  const pack = await downloadSlot(env, donorId, selected.id)
  const unrelatedDoc = { ...createDemoProject(), id: 'different-origin', title: original.title }
  const dst = studio(unrelatedDoc)
  const before = await json<Project>(route(dst, unrelatedDoc.id))
  expect((await uploadSlot(dst, unrelatedDoc.id, pack)).status).toBe(409)
  expect(await json<PlayArchive>(route(dst, unrelatedDoc.id, '/play/archive'))).toEqual({ nodes: [], saves: [], anchorId: null })
  expect((await json<Project>(route(dst, unrelatedDoc.id))).play).toEqual(before.play)
  expect((await uploadSlot(env, donorId, { ...pack, version: 999 })).status).toBe(400)
  expect((await uploadSlot(env, donorId, 'not JSON')).status).toBe(400)
  expect((await route(env, donorId, '/play/saves/missing-save/export')).status).toBe(404)
  expect((await uploadSlot(env, 'missing-project', pack)).status).toBe(404)
  expect(await json<PlayArchive>(route(env, donorId, '/play/archive'))).toEqual(archive)
})

test('a single save brings its historical local CG image to a pure copy even after the author replaces that artwork', async () => {
  const doc = { ...createDemoProject(), id: donorId }
  const src = studio(doc), dst = studio()
  const rig = await uploadRig(src, '旧图包', 57)
  const historicalUrl = new URL('纹理/face 1.png', new URL(rig.modelUrl, 'http://localhost')).pathname
  const scene = doc.scenes[0]!
  await json(route(src, donorId, '/items/scenes/platform', 'PUT', { item: { ...scene, cgUrl: historicalUrl } }))
  const tree = await json<PlayArchive>(route(src, donorId, '/play/saves', 'POST', { name: '旧月台', lineIndex: 1 }))
  await json(route(src, donorId, '/items/scenes/platform', 'PUT', { item: scene }))
  const pure = await download(src, false)
  expect(pure.live2dBundles).toEqual([])
  const copy = await importCopy(dst, pure)
  const file = await downloadSlot(src, donorId, tree.saves[0]!.id)
  const slot = await importSlot(dst, copy.id, file)
  const assetCount = () => dst.store.db.query<{ n: number }, []>('SELECT count(*) n FROM live2d_assets').get()!.n
  const before = assetCount()
  const duplicate = await importSlot(dst, copy.id, file)
  expect(duplicate.id).not.toBe(slot.id)
  expect(duplicate.nodeId).toBe(slot.nodeId)
  expect(assetCount()).toBe(before)
  const read = await json<PlayRestore>(route(dst, copy.id, '/play/saves/' + slot.id + '/load', 'POST', {}))
  const migrated = read.project.play!.seenCgs!.find(cg => cg.url.startsWith('/api/assets/live2d/'))!
  expect(migrated.url).not.toBe(historicalUrl)
  const image = await http(dst, migrated.url)
  expect(image.status).toBe(200)
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(texture(57))
})
