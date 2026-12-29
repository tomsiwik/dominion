import { createRoot } from 'react-dom/client'
import Page from './page'
import './page.css'
import styles from './box.module.css'

const extra = import('./lazy').then(m => m.lazy)
createRoot(document.getElementById('root')!).render(<Page className={styles.box} title={extra} />)
