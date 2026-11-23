import { expect, test } from 'bun:test'
import { createDemoProject } from '@galgame/shared'
import { restorePlay, savePlay } from '../src/play-archive'
import { StudioStore } from '../src/store'

test('checkpoints share embedded CG images and can still restore legacy inline albums', async () => {
  const project = createDemoProject()
  const url = 'data:image/png;base64,' + 'a'.repeat(150_000)
  project.play!.seenCgs = [{ sceneId: 'old', title: '一张照片', location: '', timeMinutes: 5, url }]
  const store = new StudioStore(':memory:', project)
  try {
    let savedId = ''
    for (let i = 0; i < 5; i++) {
      await store.edit(project.id, p => { p.play!.choices = [{ text: '方向' + i }]; return p })
      const archive = await savePlay(store, project.id, '存档' + i, { lineIndex: 0 })
      savedId ||= archive.saves[0]!.id
    }
    expect(store.db.query<{ n: number }, []>('SELECT count(*) n FROM route_cg_assets').get()!.n).toBe(1)
    const nodes = store.db.query<{ id: string; snapshot: string }, []>('SELECT id, snapshot FROM route_nodes ORDER BY rowid').all()
    expect(nodes.length).toBe(5)
    expect(nodes.every(node => !node.snapshot.includes('data:image/'))).toBe(true)
    expect((await restorePlay(store, project.id, 'save', savedId, {})).project.play!.seenCgs![0]!.url).toBe(url)

    const again = await savePlay(store, project.id, '同一位置', {})
    expect(again.nodes.length).toBe(5)
    expect(again.saves[0]!.nodeId).toBe(nodes[0]!.id)

    const legacy = JSON.parse(nodes[0]!.snapshot)
    legacy.seenCgs = project.play!.seenCgs
    store.db.query('UPDATE route_nodes SET snapshot = ? WHERE id = ?').run(JSON.stringify(legacy), nodes[0]!.id)
    expect((await restorePlay(store, project.id, 'save', savedId, {})).project.play!.seenCgs).toEqual(legacy.seenCgs)
  } finally { store.db.close() }
})
