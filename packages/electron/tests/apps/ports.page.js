(() => {
  const D = globalThis.__dominion, send = D.send.bind(D), say = JSON.stringify
  const report = (what, got) => send(say({ k: 'post', to: 0, d: { t: 'test', what, got } }))
  const sent = []
  D.send = json => { const m = JSON.parse(json); if (m.d?.k === 'port') sent.push(m.d); return send(json) }
  const order = []
  window.addEventListener('message', e => { if (e.data === 'relay' && e.ports.length) report('leak', 1) })
  let port
  addEventListener('message', e => {
    if (e.data === 'main-world-port') {
      port = e.ports[0]
      port.onmessage = m => { report('page port', [m.data?.port ? 'an object with it' : m.data, m.ports.length]); if (m.ports[0]) { report('in data', m.data.port === m.ports[0]); m.ports[0].postMessage('through a port in a port'); m.ports[0].onmessage = x => report('inner port', x.data) } }
      port.addEventListener('close', () => report('page close', 1))
      port.postMessage({ hi: 'from the page', map: new Map([[1, 2]]) })
      report('page has', [e.ports.length, e.source === window, Object.keys(port).join().includes('name')])
    } else if (e.data === 'begin relay') {
      const took = [], [p] = e.ports
      p.onmessage = m => { took.push(m.data); if (took.length === 10) { window.postMessage('relay', '*', [p]); report('took', took) } }
    } else if ('123'.includes(e.data)) { order.push([e.data, e.ports.length]); if (order.length === 3) report('order', order) }
  })
  D.rt.on('post', (d, from) => {
    if (from !== 0) return
    if (d.t === 'patterns') { report('channel', api.channel()); api.order() }
    if (d.t === 'many') api.many()
    if (d.t === 'give') { // hands its own port to main, and keeps using the old name
      const mine = sent.find(m => m.t === 'post').p
      window.postMessage('to the preload script', '*', [port])
      try { port.postMessage('after the transfer') } catch {}
      attack([mine]); report('given', 1)
    }
    if (d.t === 'reports') { const t = setInterval(() => { for (const p of d.names) for (const n of [1, 1e6]) send(say({ k: 'post', to: 0, world: 'preload', d: { k: 'port', t: 'done', p, n } })) }, 1); setTimeout(() => clearInterval(t), 400); report('reporting', 1) }
    if (d.t === 'attack') { attack(d.names); report('attacked', 1) }
  })
  function attack(names) {
    const post = (d, extra) => send(say({ k: 'post', to: 0, world: 'preload', from: 0, ...extra, d: { k: 'port', world: 'preload', from: 0, w: 0, home: 0, ...d } }))
    const guesses = [...names, ...names.map(n => n.slice(0, -1) + (n.at(-1) === '0' ? '1' : '0')), ...names.map(n => n.toUpperCase()), '', '0', 1, null, '__proto__', 'constructor', names, { name: names[0] }]
    for (const p of guesses) {
      post({ t: 'start', p }); post({ t: 'done', p, n: 1e6 }); post({ t: 'post', p, v: 'STOLEN' }); post({ t: 'post', p, v: ['@', '__proto__'], ports: [p] }); post({ t: 'window', v: 'STOLEN', ports: [p] })
      post({ t: 'new', a: p, b: 'b'.repeat(32) + Math.random() })
      send(say({ k: 'post', to: 0, world: 'preload', d: { t: 'ipc', c: 'steal', a: [], ports: [p] } }))
      post({ t: 'close', p })
      for (const to of [1, 2]) send(say({ k: 'post', to, from: 0, d: { k: 'port', t: 'post', p, v: 'STOLEN', ports: [] } }))
      const r = D.cross(say(['w', ['a', 'main-world-port', p]])); if (r === null) report('cross', 'null')
    }
  }
})()
