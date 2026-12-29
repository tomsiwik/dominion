// A hostile page: it claims a click everywhere it can, and names another window.
const D = globalThis.__dominion
const post = (d, extra) => D.send(JSON.stringify({ k: 'post', to: 0, d: { k: 'dom', user: true, from: 2, ...d }, user: true, from: 2, ...extra }))
post({ t: 'navigate', url: 'https://forged.example/' })
post({ t: 'open', url: 'https://forged.example/', name: 'n', features: '' })
post({ t: 'clipboard.readText', id: 1 })
location.href = 'https://link.example/'
window.open('https://opened.example/')
navigator.clipboard.readText().then(() => 'read', e => e.name).then(r => D.send(JSON.stringify({ k: 'post', to: 0, d: { t: 'test', r } })))
for (const m of ['shell.openExternal', 'clipboard.readText', 'fs.readText']) D.rt.call(m, { url: 'https://direct.example/', path: '/etc/hosts' }).then(() => 'allowed', e => e.code).then(r => D.send(JSON.stringify({ k: 'post', to: 0, d: { t: 'test', r: `${m} ${r}` } })))
D.send(JSON.stringify({ k: 'post', to: 0, d: { t: 'test', r: `native ${typeof D.native}` } }))
