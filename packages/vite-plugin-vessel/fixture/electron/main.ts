import path from 'node:path'
import { app } from 'electron'
console.log(app, path.join(__dirname, 'preload.js'), process.platform)
