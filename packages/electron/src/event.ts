/** The first argument of a listener. The caller reads defaultPrevented afterwards. */
export function event<T extends object>(extra?: T): T & { preventDefault(): void; readonly defaultPrevented: boolean } {
  let prevented = false
  return Object.defineProperties(extra ?? {}, {
    preventDefault: { value: () => { prevented = true }, enumerable: true },
    defaultPrevented: { get: () => prevented, enumerable: true },
  }) as any
}
