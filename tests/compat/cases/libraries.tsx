import { useState, useEffect, StrictMode, Suspense, memo } from 'react'
import { create, useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { useShallow } from 'zustand/react/shallow'
import { persist, createJSONStorage } from 'zustand/middleware'
import { QueryClient, QueryClientProvider, useQuery, useMutation, useQueryClient, useSuspenseQuery, useInfiniteQuery } from '@tanstack/react-query'
import { useForm, useFieldArray, Controller, useWatch, FormProvider, useFormContext } from 'react-hook-form'
import { createBrowserHistory, createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider, Outlet, Link, useNavigate, useParams, useRouterState, redirect, notFound } from '@tanstack/react-router'
import { log, sleep, deferred, settle, type Cases } from '../harness/case.ts'

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })

export const cases: Cases = {
  'zustand: selectors and actions': async t => {
    const use = create<any>(set => ({ n: 0, other: 0, inc: () => set((s: any) => ({ n: s.n + 1 })), poke: () => set((s: any) => ({ other: s.other + 1 })) }))
    const N = () => { const n = use(s => s.n); log('N', n); return <b>{n}</b> }, O = () => { const o = use(s => s.other); log('O', o); return <u>{o}</u> }
    const Btn = () => { const { inc, poke } = use(useShallow(s => ({ inc: s.inc, poke: s.poke }))); log('Btn'); return <><button id="i" onClick={inc} /><button id="p" onClick={() => { poke(); inc() }} /></> }
    t.render(<StrictMode><N /><O /><Btn /></StrictMode>); await t.step('mount'); t.click('i'); await t.step('inc'); t.click('p'); await t.step('both'); use.setState({ n: 50 }); await t.step('from outside')
  },
  'zustand: vanilla store and persist': async t => {
    const mem = new Map<string, string>(), store = createStore<any>()(persist(set => ({ v: 'a', set: (v: string) => set({ v }) }), { name: 'k', storage: createJSONStorage(() => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v) }, removeItem: k => { mem.delete(k) } })) }))
    const App = () => { const s = useStore(store); return <button id="b" onClick={() => s.set('b')}>{s.v}</button> }
    t.render(<App />); await t.step('mount'); t.click('b'); await t.step('set'); log(mem.get('k'))
  },
  'react-query: query lifecycle': async t => {
    const c = client(); let n = 0; const ds = [deferred<string>(), deferred<string>()]
    function App() { const q = useQuery({ queryKey: ['a'], queryFn: () => { log('fetch'); return ds[n++].promise } }); log('render', q.status, q.fetchStatus, q.data); return <button id="r" onClick={() => q.refetch()}>{q.isPending ? 'loading' : q.data}{q.isFetching && '…'}</button> }
    t.render(<QueryClientProvider client={c}><App /></QueryClientProvider>); await t.step('loading'); ds[0].resolve('one'); await t.step('data'); t.click('r'); await t.step('refetching'); ds[1].resolve('two'); await t.step('new data')
  },
  'react-query: error, mutation and invalidation': async t => {
    const c = client(); let db = ['x'], fail = false
    function App() {
      const qc = useQueryClient(), q = useQuery({ queryKey: ['l'], queryFn: async () => { if (fail) throw new Error('down'); return db } })
      const m = useMutation({ mutationFn: async (v: string) => { db = [...db, v] }, onMutate: v => log('mutate', v), onSuccess: () => qc.invalidateQueries({ queryKey: ['l'] }) })
      return <><button id="add" onClick={() => m.mutate('y')}>{m.status}</button><button id="bad" onClick={() => { fail = true; q.refetch() }} />{q.error ? q.error.message : null}<ul>{q.data?.map(x => <li key={x}>{x}</li>)}</ul></>
    }
    t.render(<QueryClientProvider client={c}><App /></QueryClientProvider>); await t.step('mount', 20); t.click('add'); await t.step('added', 20); t.click('bad'); await t.step('error', 20)
  },
  'react-query: suspense and infinite': async t => {
    const c = client(), d = deferred<string>()
    const S = () => <i>{useSuspenseQuery({ queryKey: ['s'], queryFn: () => d.promise }).data}</i>
    const I = () => { const q = useInfiniteQuery({ queryKey: ['i'], initialPageParam: 0, queryFn: async ({ pageParam }) => [pageParam, pageParam + 1], getNextPageParam: (l: number[]) => l[1] < 4 ? l[1] + 1 : undefined }); return <button id="more" onClick={() => q.fetchNextPage()}>{q.data?.pages.flat().join()}{q.hasNextPage ? '+' : '.'}</button> }
    t.render(<QueryClientProvider client={c}><Suspense fallback="wait"><S /></Suspense><I /></QueryClientProvider>); await t.step('fallback', 20); d.resolve('ok'); await t.step('data', 350); t.click('more'); await t.step('page 2', 20); t.click('more'); await t.step('page 3', 20)
  },
  'react-hook-form: register, validate, submit': async t => {
    function App() {
      const { register, handleSubmit, formState: { errors, isSubmitted, dirtyFields }, reset } = useForm({ defaultValues: { name: '', age: '3', ok: false, kind: 'b' } })
      return <form id="f" onSubmit={handleSubmit(v => log('valid', v), e => log('invalid', Object.keys(e)))}><input id="name" {...register('name', { required: 'needed', minLength: { value: 2, message: 'short' } })} /><input id="age" {...register('age')} /><input id="ok" type="checkbox" {...register('ok')} /><select id="kind" {...register('kind')}><option>a</option><option>b</option></select>
        <button id="go">go</button><button id="reset" type="button" onClick={() => reset()} />{errors.name && <em>{errors.name.message}</em>}{String(isSubmitted)}{Object.keys(dirtyFields).join()}</form>
    }
    t.render(<App />); await t.step('mount'); t.click('go'); await t.step('invalid', 10); t.type('name', 'a'); await t.step('still short', 10); t.type('name', 'ann'); t.click('ok'); t.select('kind', 'a'); await t.step('fixed', 10); t.click('go'); await t.step('submitted', 10); t.click('reset'); await t.step('reset', 10)
  },
  'react-hook-form: Controller, watch, field array, context': async t => {
    const Total = ({ control }: any) => { const items = useWatch({ control, name: 'items' }) as any[]; return <b>{items.map(i => i.v).join('+')}</b> }
    const Nested = () => { const { register } = useFormContext(); return <input id="n" {...register('note')} /> }
    function App() {
      const form = useForm({ defaultValues: { items: [{ v: 'a' }], c: 'x', note: '' } }), { fields, append, remove, move } = useFieldArray({ control: form.control, name: 'items' })
      return <FormProvider {...form}><Nested />{fields.map((f, i) => <input key={f.id} id={'i' + i} {...form.register(`items.${i}.v`)} />)}<button id="add" onClick={() => append({ v: 'new' })} /><button id="del" onClick={() => remove(0)} /><button id="mv" onClick={() => move(0, 1)} /><Controller control={form.control} name="c" render={({ field }) => <input id="c" {...field} />} /><Total control={form.control} /></FormProvider>
    }
    t.render(<App />); await t.step('mount'); t.type('i0', 'edited'); await t.step('typed', 10); t.click('add'); await t.step('append', 10); t.click('mv'); await t.step('move', 10); t.click('del'); await t.step('remove', 10); t.type('c', 'y'); await t.step('controller', 10)
  },
  'react-router: navigation, params, loaders': async t => {
    const root = createRootRoute({ component: () => { const p = useRouterState({ select: s => s.location.pathname }); return <><nav><Link id="home" to="/" activeOptions={{ exact: true }} activeProps={{ className: 'active' }}>Home</Link><Link id="post" to="/posts/$id" params={{ id: '7' }} activeProps={{ className: 'active' }}>Post</Link></nav><p>{p}</p><Outlet /></> }, notFoundComponent: () => <h1>nothing here</h1> })
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => { const go = useNavigate(); useEffect(() => { log('home in'); return () => log('home out') }, []); return <button id="go" onClick={() => go({ to: '/posts/$id', params: { id: '9' }, search: { q: 'z' } as any })}>go</button> } })
    const post = createRoute({ getParentRoute: () => root, path: '/posts/$id', loader: async ({ params }) => { log('load', params.id); await sleep(5); if (params.id === '404') throw notFound(); return 'post ' + params.id }, component: function Post() { const d = post.useLoaderData(), { id } = useParams({ from: '/posts/$id' }); return <article>{d} {id}</article> } })
    const old = createRoute({ getParentRoute: () => root, path: '/old', beforeLoad: () => { throw redirect({ to: '/' }) } })
    const bad = createRoute({ getParentRoute: () => root, path: '/bad', loader: () => { throw new Error('loader') }, errorComponent: ({ error }) => <h2>{error.message}</h2> })
    const history = createMemoryHistory({ initialEntries: ['/'] }), router = createRouter({ routeTree: root.addChildren([home, post, old, bad]), history, defaultPendingMinMs: 0 })
    t.render(<RouterProvider router={router} />); await t.step('home', 60)
    t.click('post', { button: 0 }); await t.step('link', 60); history.back(); await t.step('back', 60); t.click('go'); await t.step('navigate', 60); log(router.state.location.href)
    await router.navigate({ to: '/old' }); await t.step('redirect', 60); await router.navigate({ to: '/nope' as any }); await t.step('not found', 60); await router.navigate({ to: '/bad' }); await t.step('loader error', 60); await router.navigate({ to: '/posts/$id', params: { id: '404' } }); await t.step('notFound()', 60)
  },
  'react-router: lazy layout routes and search': async t => {
    const root = createRootRoute({ component: Outlet }), lay = createRoute({ getParentRoute: () => root, id: '_lay', component: () => { const [n, s] = useState(0); return <section><button id="n" onClick={() => s(n + 1)}>{n}</button><Outlet /></section> } })
    const a = createRoute({ getParentRoute: () => lay, path: '/a', validateSearch: (s: any) => ({ page: Number(s.page ?? 1) }), component: memo(function A() { const { page } = a.useSearch(); return <><i>a{page}</i><Link id="next" from="/a" to="/a" search={(p: any) => ({ page: p.page + 1 })}>next</Link><Link id="b" to="/b">b</Link></> }) })
    const b = createRoute({ getParentRoute: () => lay, path: '/b', component: () => <i>b</i> })
    const router = createRouter({ routeTree: root.addChildren([lay.addChildren([a, b])]), history: createMemoryHistory({ initialEntries: ['/a?page=2'] }) })
    t.render(<StrictMode><RouterProvider router={router} /></StrictMode>); await t.step('a', 60); t.click('n'); await settle(); t.click('next'); await t.step('search', 60); t.click('b'); await t.step('layout state kept', 60)
  },
  'react-router: browser history': async t => browser(t),
  'react-router: browser history under a base path': async t => browser(t, '/app'),
}
async function browser(t: any, basepath?: string) {
  const root = createRootRoute({ component: () => <><Link id="home" to="/">home</Link><Link id="list" to="/list" search={{ q: 'a b', page: 2 } as any}>list</Link><a id="hash" href="#part">part</a><Outlet /></> })
  const home = createRoute({ getParentRoute: () => root, path: '/', component: () => <i>home</i> })
  const list = createRoute({ getParentRoute: () => root, path: '/list', component: function L() { const s: any = list.useSearch(); return <i>{s.q}:{s.page}</i> } })
  const old = createRoute({ getParentRoute: () => root, path: '/old', beforeLoad: () => { throw redirect({ href: location.origin + (basepath ?? '') + '/list?q=r&page=4' }) } })
  const at = () => log(location.pathname + location.search + location.hash, new URL('/x', location.href).origin === location.origin, new URL(document.querySelector<HTMLAnchorElement>('#list')!.href).pathname)
  if (basepath) history.replaceState(null, '', basepath)
  const router = createRouter({ routeTree: root.addChildren([home, list, old]), basepath, history: createBrowserHistory(), defaultPendingMinMs: 0 })
  t.render(<RouterProvider router={router} />); await t.step('home', 60); at()
  t.click('list', { button: 0 }); await t.step('list', 60); at(); t.click('home', { button: 0 }); await t.step('home again', 60); at()
  router.history.back(); await t.step('back', 80); at(); router.history.forward(); await t.step('forward', 80); at()
  await router.navigate({ to: '/list', search: { q: 'z', page: 3 } as any, replace: true }); await t.step('replace', 60); at()
  await router.navigate({ to: '/old' }); await t.step('redirect to an absolute address of the app', 80); at()
}
