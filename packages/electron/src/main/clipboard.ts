import { js, objc, type NativeObject } from '@dominion/native'
import { main } from './stubs.ts'
import { nativeImage } from './image.ts'
import { use } from './native.ts'

const types: Record<string, string> = {
  'text/plain': 'public.utf8-plain-text', 'text/html': 'public.html', 'text/rtf': 'public.rtf', 'image/png': 'public.png', 'image/jpeg': 'public.jpeg', 'text/uri-list': 'public.file-url',
}
const BOOKMARK = 'electron application/bookmark', FIND = 'electron application/findtext', MAP = 'org.w3.web-custom-format.map'
/** The name on the pasteboard: a known type, a raw one, or what macOS makes of any other MIME type */
function uti(mime: string): string {
  const raw = /^electron application\/osclipboard;\s*format="(.+)"$/.exec(mime)?.[1]
  if (raw || types[mime]) return raw ?? types[mime]
  use('UniformTypeIdentifiers')
  const t = objc.UTType.typeWithMIMEType(mime)
  if (!t) throw new TypeError(`Unsupported clipboard type: ${mime}`)
  return t.identifier()
}
/** The other way. A type without a MIME type goes by its raw name. */
function mimeOf(name: string): string {
  use('UniformTypeIdentifiers')
  return objc.UTType.typeWithIdentifier(name)?.preferredMIMEType() ?? `electron application/osclipboard;format="${name}"`
}
/** "web " formats are numbered, and a map says which is which, as the W3C proposal has it. */
function customs(item: NativeObject): Record<string, string> {
  try { return JSON.parse(item.stringForType(MAP) ?? '{}') } catch { return {} }
}
const find = (): NativeObject => objc.NSPasteboard.pasteboardWithName('Apple CFPasteboard find')
let board: NativeObject | undefined
/** Tests use a pasteboard of their own instead of the user's. */
export function useBoard(b: NativeObject | undefined): void { board = b }
const pasteboard = (): NativeObject => board ?? objc.NSPasteboard.generalPasteboard()
const items = (): NativeObject[] => [...(pasteboard().pasteboardItems() ?? []) as Iterable<NativeObject>]

type Value = string | Blob | { title: string; url: string }
export class ClipboardItem extends main.klass('ClipboardItem') {
  #items: Record<string, any>
  constructor(items: Record<string, Value | Promise<Blob | string>>) {
    super()
    if (!items || !Object.keys(items).length) throw new TypeError('ClipboardItem needs at least one type')
    this.#items = { ...items }
  }
  get types(): string[] { return Object.keys(this.#items) }
  async getType(type: string): Promise<any> {
    if (!Object.hasOwn(this.#items, type)) throw Object.assign(new Error(`The type '${type}' was not found`), { name: 'NotFoundError' })
    const v = await this.#items[type]
    return type === BOOKMARK || v instanceof Blob ? v : new Blob([v], { type })
  }
}
main.fill(ClipboardItem.prototype, 'ClipboardItem')

export const clipboard = main.fill({
  clear(): void { pasteboard().clearContents() },
  async has(mime: string): Promise<boolean> {
    if (mime === FIND) return !!find().availableTypeFromArray([types['text/plain']])
    if (mime.startsWith('web ')) return items().some(i => Object.hasOwn(customs(i), mime.slice(4)))
    return !!pasteboard().availableTypeFromArray(mime === 'image/png' ? ['public.png', 'public.tiff'] : [mime === BOOKMARK ? 'public.url' : uti(mime)])
  },
  async readText(): Promise<string> { return pasteboard().stringForType(types['text/plain']) ?? '' },
  async writeText(text: string): Promise<void> {
    if (typeof text !== 'string') throw new TypeError('text must be a string')
    pasteboard().clearContents()
    pasteboard().setString_forType(text, types['text/plain'])
  },
  async read(): Promise<ClipboardItem[]> {
    const all = items(), files = all.map(i => i.stringForType('public.file-url')).filter(Boolean)
    return all.map((item, n) => {
      const out: Record<string, any> = {}, custom = customs(item)
      const data = (t: string): Uint8Array<ArrayBuffer> => js(item.dataForType(t)) ?? new Uint8Array(0)
      const put = (mime: string, bytes: Uint8Array<ArrayBuffer> | string) => { out[mime] = new Blob([bytes], { type: mime }) }
      for (const name of js(item.types()) as string[]) {
        const known = Object.keys(types).find(k => types[k] === name)
        if (name === 'public.file-url') { if (item.stringForType(name) === files[0]) put('text/uri-list', files.join('\r\n')) }
        else if (known) put(known, data(name))
        // Screenshots and many apps offer TIFF only.
        else if (name === 'public.tiff') out['image/png'] ??= new Blob([(nativeImage as any).createFromBuffer(data(name)).toPNG()], { type: 'image/png' })
        else if (name === 'public.url') out[BOOKMARK] = { title: item.stringForType('public.url-name') ?? '', url: item.stringForType(name) }
        else if (name !== 'public.url-name' && !name.startsWith('org.w3.web-custom-format.')) put(mimeOf(name), data(name))
      }
      for (const mime in custom) put(`web ${mime}`, data(custom[mime]))
      const text = n === 0 && find().stringForType(types['text/plain'])
      if (text) put(FIND, text)
      return Object.keys(out).length ? new ClipboardItem(out) : undefined
    }).filter(i => i !== undefined)
  },
  async write(list: ClipboardItem[]): Promise<void> {
    if (!Array.isArray(list) || !list.every(i => i instanceof ClipboardItem)) throw new TypeError('write takes an array of ClipboardItem')
    const all: NativeObject[] = []
    let search: string | undefined
    // Every value first, so that a failing one leaves the clipboard as it was.
    for (const item of list) {
      const ns = objc.NSPasteboardItem.alloc().init(), custom: Record<string, string> = {}
      all.push(ns)
      for (const type of item.types) {
        const v = await item.getType(type)
        if (type === BOOKMARK) { ns.setString_forType(v.url, 'public.url'); ns.setString_forType(v.title, 'public.url-name') }
        else if (type === FIND) search = await v.text()
        else if (type === 'text/uri-list') {
          // Files are one item each. Lines with # are comments.
          (await v.text()).split(/\r?\n/).filter((l: string) => l && !l.startsWith('#')).forEach((line: string, i: number) => {
            const to = i ? objc.NSPasteboardItem.alloc().init() : ns
            if (i) all.push(to)
            to.setString_forType(line, 'public.file-url')
          })
        } else {
          const name = type.startsWith('web ') ? custom[type.slice(4)] = `org.w3.web-custom-format.type-${Object.keys(custom).length}` : uti(type)
          ns.setData_forType(new Uint8Array(await v.arrayBuffer()), name)
        }
      }
      if (Object.keys(custom).length) ns.setString_forType(JSON.stringify(custom), MAP)
    }
    if (search !== undefined) { find().clearContents(); find().setString_forType(search, types['text/plain']) }
    const full = all.filter(i => i.types().count())
    if (!full.length) return
    pasteboard().clearContents()
    pasteboard().writeObjects(full)
  },
}, 'clipboard')
