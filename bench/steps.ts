// The clicks of one `ops` run on the rows app. Steps without a name set up or warm up and are not reported.
export interface Step {
  /** CSS selector, for Electron */
  click: string
  /** Button text, or a point in the window, for Dominion's automation */
  native: string | [number, number]
  name?: string
}

const button = (id: string, text: string, name?: string): Step => ({ click: `#${id}`, native: text, name })
const run = (name?: string) => button('run', 'Create 1,000 rows', name)
const add = (name?: string) => button('add', 'Append 1,000 rows', name)
const update = (name?: string) => button('update', 'Update every 10th row', name)
const swap = (name?: string) => button('swaprows', 'Swap Rows', name)
const clear = (name?: string) => button('clear', 'Clear', name)
const link = (row: number, cell: string, x: number, name?: string): Step =>
  ({ click: `.row:nth-child(${row}) .${cell} .link`, native: [x, 54 + 37 * (row - 0.5)], name })
const select = (name?: string) => link(2, 'label', 110, name)
const remove = (name?: string) => link(3, 'del', 492, name)

const warmup = [run(), update(), select(), swap(), remove(), add(), clear()]
export const STEPS: Step[] = [
  ...warmup, ...warmup, ...warmup,
  run('create1k'), run('replace1k'), update('update10th'), select('select'), swap('swap'), remove('remove'),
  run(), add('append1k'), run(), clear('clear1k'),
  button('runlots', 'Create 10,000 rows', 'create10k'), clear('clear10k'),
]
export const CREATE: Step[] = [run('create1k')]
export const MEASURED = STEPS.flatMap((s) => s.name ?? [])
