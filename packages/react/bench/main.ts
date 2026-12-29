/** Runs in Node, and in the system's jsc after bundling. The bridge only counts. */
import { compileCss } from '../../css/src/next/compile.ts'
import { addStyleSheet } from '../src/index.ts'
import { start } from './host.ts'
addStyleSheet(compileCss('.row { display: flex; gap: 8px; padding: 4px 8px; border-bottom: 1px solid #ddd } .row:hover { background: #eee } .on { background: #def } .id { width: 60px; color: #888 }', 'bench.css'))
start(() => performance.now(), console.log)
