import { cfn, constant, fileURL, inBackground, js, objc, read } from '@dominion/native'
import { use } from './native.ts'

/** Who signed an app, and what it says it is. All of it is covered by the signature. */
export interface Identity { id: string; team: string; version: string }

const code = {
  self: cfn('SecCodeCopySelf', 'iI^v'), staticOf: cfn('SecCodeCopyStaticCode', 'i@I^v'), create: cfn('SecStaticCodeCreateWithPath', 'i@I^v'),
  info: cfn('SecCodeCopySigningInformation', 'i@I^v'), requirement: cfn('SecRequirementCreateWithString', 'i@I^v'), message: cfn('SecCopyErrorMessageString', '+@i^v'),
  validSelf: cfn('SecCodeCheckValidity', 'i@I@'),
}
/** Every architecture, nested code, strict, and no links that lead out of the bundle */
const STRICT = 1 | 1 << 3 | 1 << 4 | 1 << 7
const VALID = 'SecStaticCodeCheckValidity', VALID_TYPES = 'i@I@'
const valid = cfn(VALID, VALID_TYPES)

function check(status: number, what: string): void {
  if (status) throw Object.assign(new Error(`${what}: ${code.message(status, null) ?? status}`), { code: 'ERR_UPDATE_SIGNATURE' })
}
/** The object a function writes to its last argument */
function out(f: (...a: any[]) => number, what: string, ...a: any[]): any {
  const p = new ArrayBuffer(8)
  check(f(...a, p), what)
  return read(p, '@')
}

export class Signer {
  /** The team that signed. An ad-hoc signature has none, and anyone can make one. */
  protected team(info: Record<string, any>): string {
    const team = info[constant('kSecCodeInfoTeamIdentifier')], flags = info[constant('kSecCodeInfoFlags')] ?? 0
    if (typeof team !== 'string' || !team || flags & 2) throw Object.assign(new Error('The app is not signed by a team. An app with an ad-hoc signature cannot update itself'), { code: 'ERR_UPDATE_SIGNATURE' })
    return team
  }
  /** What the code of an update has to fulfil: a certificate from Apple, for the same team and bundle id */
  protected requirement(me: Identity): string | null {
    for (const v of [me.id, me.team]) if (!/^[\w.-]+$/.test(v)) throw new Error(`Unexpected identifier ${v}`)
    return `anchor apple generic and identifier "${me.id}" and certificate leaf[subject.OU] = "${me.team}"`
  }
  #identity(ref: any): Identity {
    const info = js(out(code.info, 'Reading the signature', ref, 2)), plist = info[constant('kSecCodeInfoPList')] ?? {}
    const id = info[constant('kSecCodeInfoIdentifier')], version = plist.CFBundleShortVersionString
    if (!id || plist.CFBundleIdentifier !== id) throw Object.assign(new Error('The signature is for another bundle id'), { code: 'ERR_UPDATE_SIGNATURE' })
    if (typeof version !== 'string' || !version) throw new Error('The app has no version')
    return { id, team: this.team(info), version }
  }
  /** The app that is running */
  running(): Identity {
    use('Security')
    const self = out(code.self, 'Reading the running app', 0)
    check(code.validSelf(self, 0, null), 'The running app has no valid signature')
    return this.#identity(out(code.staticOf, 'Reading the running app', self, 0))
  }
  #prepare(path: string, me: Identity): [any, number, any] {
    use('Security')
    const text = this.requirement(me)
    return [out(code.create, 'Reading the update', fileURL(path), 0), STRICT, text && out(code.requirement, 'Reading the requirement', text, 0)]
  }
  #finish(ref: any, status: number, me: Identity): Identity {
    check(status, 'The update has a wrong signature')
    const it = this.#identity(ref)
    if (it.team !== me.team) throw Object.assign(new Error('The update is signed by another team'), { code: 'ERR_UPDATE_SIGNATURE' })
    if (it.id !== me.id) throw Object.assign(new Error('The update is another app'), { code: 'ERR_UPDATE_SIGNATURE' })
    return it
  }
  /** Reads every file of the app at `path`, and throws unless it is the same app from the same team. */
  verify(path: string, me: Identity): Identity { const a = this.#prepare(path, me); return this.#finish(a[0], valid(...a), me) }
  async verifyInBackground(path: string, me: Identity): Promise<Identity> {
    const a = this.#prepare(path, me)
    return this.#finish(a[0], (await inBackground(VALID, VALID_TYPES, ...a))[0], me)
  }
}
