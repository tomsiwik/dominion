// A hostile page: it sends IPC by itself, and claims to be another window with a preload script.
const post = d => __dominion.send(JSON.stringify({ k: 'post', to: 0, from: 1, d: { from: 1, hasPreload: true, ...d } }))
post({ t: 'ipc', c: 'secret', a: ['sent by the page'] })
post({ t: 'ipc', c: 'ask', i: 7, a: [] })
__dominion.rt.on('post', d => post({ t: 'test', r: d.err ?? 'answered' }))
