import { mainStubs, sharedStubs } from '../api.gen.ts'
import { stubs } from '../stubs.ts'

export const main = stubs({ ...sharedStubs, ...mainStubs })
