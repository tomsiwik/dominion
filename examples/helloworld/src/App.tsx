import { useState } from 'react'

const button = 'rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500'

export function App() {
  const [count, setCount] = useState(0)
  const [name, setName] = useState('')
  const [reply, setReply] = useState('')

  return (
    <main className="flex min-h-screen flex-col gap-6 bg-slate-50 p-8 text-slate-900">
      <h1 className="text-3xl font-bold">Hello, {name || 'world'}</h1>

      <section className="flex items-center gap-4">
        <button className={button} onClick={() => setCount(count + 1)}>Add one</button>
        <p>Count: {count}</p>
      </section>

      <section className="flex items-center gap-4">
        <input
          className="w-64 rounded-lg border border-slate-300 bg-white px-3 py-2"
          placeholder="Your name"
          value={name}
          onChange={event => setName(event.target.value)}
        />
        <button className={button} onClick={async () => setReply(await window.api.greet(name))}>Ask main</button>
      </section>

      {reply && <p className="rounded-lg border border-slate-200 bg-white p-4">{reply}</p>}
    </main>
  )
}
