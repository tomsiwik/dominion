import { objc } from '@dominion/native'

export const exists = (path: string): boolean => objc.NSFileManager.defaultManager().fileExistsAtPath(path)
