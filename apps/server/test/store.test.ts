import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEmptyProject } from '@galgame/shared'
import { StudioStore } from '../src/store'

let directory: string
let store: StudioStore

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'galgame-db-'))
  store = new StudioStore(join(directory, 'game.sqlite'), { ...createEmptyProject('初稿'), id: 'one' })
})

afterEach(() => {
  store.db.close()
  rmSync(directory, { recursive: true, force: true })
})

test('a slow model response cannot overwrite an edit made while it was generating', async () => {
  const prompt = Promise.withResolvers<void>()
  const generation = store.edit('one', async project => {
    await prompt.promise
    return { ...project, title: '模型草稿' }
  })
  await store.edit('one', project => ({ ...project, title: '作者的修订' }))
  prompt.resolve()
  await expect(generation).rejects.toThrow('已在其他操作中更新')
  expect(store.read('one').project.title).toBe('作者的修订')
})

test('the SQLite file restores the saved project on a new connection', async () => {
  await store.edit('one', project => ({ ...project, title: '修订稿' }))
  store.db.close()
  store = new StudioStore(join(directory, 'game.sqlite'), { ...createEmptyProject('另一作品'), id: 'two' })
  expect(store.read('one').project.title).toBe('修订稿')
  expect(() => store.read('two')).toThrow('找不到')
})
