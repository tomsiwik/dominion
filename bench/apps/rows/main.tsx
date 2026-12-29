// The table from js-framework-benchmark (krausest/js-framework-benchmark): same operations, button ids and word lists.
import { memo, useReducer } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

const A = ['pretty', 'large', 'big', 'small', 'tall', 'short', 'long', 'handsome', 'plain', 'quaint', 'clean', 'elegant', 'easy', 'angry', 'crazy', 'helpful', 'mushy', 'odd', 'unsightly', 'adorable', 'important', 'inexpensive', 'cheap', 'expensive', 'fancy']
const C = ['red', 'yellow', 'blue', 'green', 'pink', 'brown', 'purple', 'brown', 'white', 'black', 'orange']
const N = ['table', 'chair', 'house', 'bbq', 'desk', 'car', 'pony', 'cookie', 'sandwich', 'burger', 'pizza', 'mouse', 'keyboard']

interface Item { id: number; label: string }
interface State { data: Item[]; selected: number }
type Action = { type: 'run' | 'runlots' | 'add' | 'update' | 'clear' | 'swaprows' } | { type: 'remove' | 'select'; id: number }

// Seeded instead of Math.random, so every run on both sides draws the same labels.
let seed = 1
const pick = (list: string[]) => {
  seed = (seed * 48271) % 2147483647
  return list[seed % list.length]
}
let nextId = 1
const build = (count: number): Item[] =>
  Array.from({ length: count }, () => ({ id: nextId++, label: `${pick(A)} ${pick(C)} ${pick(N)}` }))

function reduce(state: State, action: Action): State {
  const { data, selected } = state
  switch (action.type) {
    case 'run': return { data: build(1000), selected: 0 }
    case 'runlots': return { data: build(10000), selected: 0 }
    case 'add': return { data: data.concat(build(1000)), selected }
    case 'update': return { data: data.map((r, i) => (i % 10 ? r : { id: r.id, label: r.label + ' !!!' })), selected }
    case 'clear': return { data: [], selected: 0 }
    case 'swaprows': {
      if (data.length < 999) return state
      const next = data.slice()
      next[1] = data[998]
      next[998] = data[1]
      return { data: next, selected }
    }
    case 'remove': return { data: data.filter((r) => r.id !== action.id), selected }
    case 'select': return { data, selected: action.id }
  }
}

const Row = memo(function Row({ item, selected, dispatch }: { item: Item; selected: boolean; dispatch: (a: Action) => void }) {
  return (
    <tr className={selected ? 'row danger' : 'row'}>
      <td className="cell id">{item.id}</td>
      <td className="cell label"><a className="link" onClick={() => dispatch({ type: 'select', id: item.id })}>{item.label}</a></td>
      <td className="cell del"><a className="link" onClick={() => dispatch({ type: 'remove', id: item.id })}>x</a></td>
    </tr>
  )
})

const BUTTONS = [
  ['run', 'Create 1,000 rows'], ['runlots', 'Create 10,000 rows'], ['add', 'Append 1,000 rows'],
  ['update', 'Update every 10th row'], ['clear', 'Clear'], ['swaprows', 'Swap Rows'],
] as const

function App() {
  const [{ data, selected }, dispatch] = useReducer(reduce, { data: [], selected: 0 })
  return (
    <div className="app">
      <div className="bar">
        {BUTTONS.map(([id, text]) => (
          <button key={id} id={id} type="button" className="btn" onClick={() => dispatch({ type: id })}>{text}</button>
        ))}
      </div>
      <div className="scroll">
        <table className="table">
          <tbody className="body">
            {data.map((item) => <Row key={item.id} item={item} selected={item.id === selected} dispatch={dispatch} />)}
          </tbody>
        </table>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
