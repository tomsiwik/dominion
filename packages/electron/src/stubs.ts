import EventEmitter from './node/events.ts'

export function notImplemented(api: string): never {
  throw Object.assign(new Error(`${api} is not implemented in Dominion`), { code: 'ERR_DOMINION_NOT_IMPLEMENTED' })
}

/**
 * A type's missing members, separated by spaces: `name` is a method, `=name` a property, `=name:Type` a property
 * that holds a Type, `=name:&Type` one that holds the class. `*` marks an event emitter, `<Type` the parent class.
 * The key `Type#` holds static members.
 */
export type Table = Record<string, string>

export function stubs(table: Table) {
  const classes: Record<string, any> = {}
  const objects: Record<string, any> = {}

  /** Adds what is missing from `name` to `target`. Reading a missing property gives undefined, setting it throws. */
  function fill<T extends object>(target: T, name: string, label = name): T {
    for (const token of (table[name] ?? '').split(' ')) {
      if (!token || token[0] === '*' || token[0] === '<') continue
      const method = token[0] !== '='
      const [key, type] = method ? [token] : token.slice(1).split(':')
      const api = `${label}.${key}`
      Object.defineProperty(target, key, method
        ? { configurable: true, writable: true, value: () => notImplemented(api) }
        : { configurable: true, get: () => type && (type[0] === '&' ? klass(type.slice(1)) : object(type)), set: () => notImplemented(`Setting ${api}`) })
    }
    return target
  }

  /** The class `name`. Only a subclass can be constructed. `label` names its static members. */
  function klass(name: string, label = name): any {
    if (classes[name]) return classes[name]
    const spec = table[name] ?? ''
    const parent = /<(\w+)/.exec(spec)?.[1]
    const Base: any = parent ? klass(parent) : spec[0] === '*' ? EventEmitter : Object
    const C = { [name]: class extends Base {
      constructor() {
        if (new.target === C) notImplemented(`new ${name}`)
        super()
      }
    } }[name]
    fill(C.prototype, name)
    fill(C, name + '#', label)
    return (classes[name] = C)
  }

  /** A shared instance, for modules and properties such as app.commandLine. */
  function object(name: string): any {
    return (objects[name] ??= fill(table[name]?.[0] === '*' ? new EventEmitter() : {}, name))
  }
  return { fill, klass, object }
}
