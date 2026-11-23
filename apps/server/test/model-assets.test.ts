import { expect, test } from 'bun:test'
import { createEmptyProject } from '@galgame/shared'
import { createApp } from '../src/app'
import { StudioStore } from '../src/store'

test('model folder imports retain nested and escaped paths and reject incomplete uploads', async () => {
  const store = new StudioStore(':memory:', createEmptyProject('模型库'))
  const app = createApp(store)
  const prefix = '模型 01/'
  const manifest = JSON.stringify({ Version: 3, FileReferences: { Moc: 'main.moc3', Textures: ['textures/face 1.png'] } })
  const entries = [
    ['entry.model3.json', manifest],
    ['main.moc3', 'test moc bytes'],
    ['textures/face 1.png', 'test texture bytes'],
  ]
  async function upload(entries: string[][]) {
    const form = new FormData()
    form.set('paths', JSON.stringify(entries.map(([path]) => prefix + path)))
    for (const [path, body] of entries) form.append('files', new File([body!], path!.split('/').at(-1)!))
    return app.handle(new Request('http://localhost/api/assets/live2d', {method:'POST',body:form}))
  }
  try {
    const response = await upload(entries)
    expect(response.status).toBe(200)
    const { modelUrl } = await response.json()
    const url = new URL(modelUrl, 'http://localhost')
    expect(url.pathname.endsWith('/entry.model3.json')).toBe(true)
    expect(await (await app.handle(new Request(url))).json()).toEqual(JSON.parse(manifest))
    const image = await app.handle(new Request(new URL('textures/face 1.png', url)))
    expect(image.headers.get('content-type')).toContain('image/png')
    expect(await image.text()).toBe('test texture bytes')
    expect((await upload(entries.slice(0, 2))).status).toBe(400)
    expect(store.db.query('SELECT COUNT(*) AS n FROM live2d_assets').get()).toEqual({ n: 3 })
  } finally { store.db.close() }
})
