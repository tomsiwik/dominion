import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

function App() {
  const [n, setN] = useState(0)
  return (
    <div className="app">
      <button id="inc" type="button" className="btn" onClick={() => setN(n + 1)}>Clicked {n} times</button>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
