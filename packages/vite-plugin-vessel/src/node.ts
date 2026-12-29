/** What main and preload scripts can use from Node, all from packages/electron. Any other Node module fails the build. */
import { fileURLToPath } from 'node:url'

const own = (name: string) => fileURLToPath(import.meta.resolve(`@dominion/electron/node/${name}`))
export const nodeModules: Record<string, string> = {
  events: own('events'), 'fs/promises': own('fs-promises'), path: own('path'), process: own('process'), url: own('url'),
}

const appPath = 'globalThis.__dominion.info.appPath'
export const nodeDefines: Record<string, string> = {
  __dirname: appPath,
  'import.meta.dirname': appPath,
  'import.meta.url': `('file://' + ${appPath} + '/main.js')`,
}
