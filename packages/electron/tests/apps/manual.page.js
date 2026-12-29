const root = document.body
const link = (text, set) => { const a = document.createElement('a'); a.textContent = text; a.style.display = 'block'; a.style.padding = '8px'; set(a); root.appendChild(a) }
link('Link to example.com', a => { a.href = 'https://example.com/' })
link('window.open example.org', a => { a.onclick = () => window.open('https://example.org/') })
link('Copy "from the page"', a => { a.onclick = () => navigator.clipboard.writeText('from the page') })
const count = document.createElement('p')
root.appendChild(count)
let n = 0
setInterval(() => { count.textContent = `page timer ${++n}` }, 500)
