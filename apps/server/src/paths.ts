import { resolve } from 'node:path'

const root = resolve(import.meta.dir, '../../..')
export const databasePath = resolve(process.env.DATA_DIR || resolve(root, 'data'), 'studio.sqlite')
export const webDist = resolve(root, 'apps/web/dist')
