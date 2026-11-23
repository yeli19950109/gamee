import { createDemoProject } from '@galgame/shared'
import { createApp } from './app'
import { databasePath } from './paths'
import { StudioStore } from './store'

const store = new StudioStore(databasePath, createDemoProject())
const port = Number(process.env.PORT || 3001)
const app = createApp(store).listen({ hostname: process.env.HOST || '127.0.0.1', port, idleTimeout: 255 })
console.log(`GalGame Studio · ${app.server?.url}`)
