import { rt, run } from './host.ts'
import { sharedStubs } from './api.gen.ts'
import { stubs } from './stubs.ts'

const shared = stubs(sharedStubs)

export const shell = shared.fill({
  openExternal: async (url: string, _options?: object): Promise<void> => { await rt.call('shell.openExternal', { url }) },
  showItemInFolder: (path: string): void => run('shell.showItem', { path }),
}, 'shell')
export const crashReporter = shared.object('crashReporter')
export const nativeImage = shared.klass('NativeImage', 'nativeImage')
export const sharedTexture = shared.object('sharedTexture')
