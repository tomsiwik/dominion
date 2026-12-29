import { useState, useOptimistic, useActionState, useTransition, useRef } from 'react'
import { useFormStatus, requestFormReset } from 'react-dom'
import { log, deferred, type Cases } from '../harness/case.ts'

const Status = () => { const s = useFormStatus(); log('status', s.pending, s.data ? [...s.data.keys()] : null, s.method); return <i>{s.pending ? 'sending' : 'ready'}</i> }

export const cases: Cases = {
  'useOptimistic': async t => {
    const d = deferred<string>()
    function App() {
      const [items, set] = useState(['a']), [opt, add] = useOptimistic(items, (s, x: string) => [...s, x + '?']), [, start] = useTransition()
      log('render', items, opt)
      return <><button id="go" onClick={() => start(async () => { add('b'); const v = await d.promise; start(() => set(s => [...s, v])) })} />{opt.join()}</>
    }
    t.render(<App />); await t.step('mount'); t.click('go'); await t.step('optimistic'); d.resolve('b'); await t.step('settled')
  },
  'useOptimistic: reverts on failure': async t => {
    const d = deferred()
    function App() {
      const [likes] = useState(1), [opt, set] = useOptimistic(likes), [, start] = useTransition(), [err, setErr] = useState('')
      return <button id="go" onClick={() => start(async () => { set(2); try { await d.promise } catch (e) { setErr('failed') } })}>{opt}{err}</button>
    }
    t.render(<App />); await t.step('mount'); t.click('go'); await t.step('optimistic'); d.reject(new Error('x')); await t.step('reverted')
  },
  'useActionState': async t => {
    const ds = [deferred<number>(), deferred<number>()]; let i = 0
    function App() {
      const [s, run, pending] = useActionState(async (prev: number, add: number) => { log('action', prev, add); return prev + add + await ds[i++].promise }, 0), [, start] = useTransition()
      log('render', s, pending)
      return <button id="go" onClick={() => { start(() => run(1)); start(() => run(10)) }}>{s}{pending ? ' pending' : ''}</button>
    }
    t.render(<App />); await t.step('mount'); t.click('go'); await t.step('first runs, second queued'); ds[0].resolve(100); await t.step('second runs'); ds[1].resolve(1000); await t.step('done')
  },
  'useActionState: thrown error': async t => {
    function App() { const [s, run] = useActionState(async () => { throw new Error('bad action') }, 0), [, start] = useTransition(); return <button id="go" onClick={() => start(() => run())}>{String(s)}</button> }
    t.render(<App />); await t.step('mount'); t.click('go'); await t.step('thrown')
  },
  'form action with FormData, useFormStatus and reset': async t => {
    const d = deferred()
    const App = () => <form id="f" action={async (fd: FormData) => { log('submit', [...fd.entries()]); await d.promise; log('sent') }}>
      <input id="i" name="name" defaultValue="x" /><input name="hidden" type="hidden" value="h" /><button id="b" type="submit">Send</button><Status /></form>
    t.render(<App />); await t.step('mount'); t.type('i', 'typed'); await t.step('typed'); t.click('b'); await t.step('pending'); d.resolve(); await t.step('done and reset')
  },
  'form with useActionState and a submit button formAction': async t => {
    function App() {
      const [s, save] = useActionState(async (p: string, fd: FormData) => p + fd.get('v') + ';', '')
      return <form id="f" action={save}><input name="v" id="v" defaultValue="1" /><button id="save">save</button><button id="del" formAction={fd => log('delete', fd.get('v'))}>del</button><p>{s}</p></form>
    }
    t.render(<App />); await t.step('mount'); t.click('save'); await t.step('save'); t.click('del'); await t.step('formAction')
  },
  'onSubmit preventDefault stops the action': async t => {
    t.render(<form id="f" onSubmit={e => { log('submit', e.type, e.target); e.preventDefault() }} action={() => log('action')}><button id="b">go</button></form>)
    await t.step('mount'); t.click('b'); await t.step('click')
  },
  'form action that throws': async t => {
    t.render(<form id="f" action={async () => { throw new Error('form failed') }}><button id="b">go</button></form>); await t.step('mount'); t.click('b'); await t.step('click')
  },
  'requestFormReset': async t => {
    function App() { const r = useRef<HTMLFormElement>(null), [, start] = useTransition(); return <form ref={r}><input id="i" defaultValue="d" /><button type="button" id="b" onClick={() => start(() => requestFormReset(r.current!))} /></form> }
    t.render(<App />); await t.step('mount'); t.type('i', 'changed'); await t.step('typed'); t.click('b'); await t.step('reset')
  },
  'transition action errors reach a boundary': async t => {
    function App() { const [, start] = useTransition(); return <button id="b" onClick={() => start(async () => { throw new Error('async') })} /> }
    t.render(<App />); await t.step('mount'); t.click('b'); await t.step('click')
  },
}
