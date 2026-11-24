import { createDemoProject } from '@galgame/shared'
import { createApp } from './app'
import { databasePath } from './paths'
import { StudioStore } from './store'

const port = Number(process.env.PORT || 3001)
const uploadLimit = Number(process.env.LUMA_MAX_UPLOAD_MB ?? 128) * 1024 * 1024
if (!Number.isSafeInteger(uploadLimit) || uploadLimit <= 0) throw new Error('LUMA_MAX_UPLOAD_MB 需要填写正数（MiB）')
const store = new StudioStore(databasePath, createDemoProject())
const app = createApp(store).listen({
  hostname: process.env.HOST || '127.0.0.1', port, idleTimeout: 255, maxRequestBodySize: uploadLimit,
})
console.log(`GalGame Studio · ${app.server?.url}`)
