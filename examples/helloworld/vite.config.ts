import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { vessel } from '@dominion/vite-plugin-vessel'

export default defineConfig({ plugins: [tailwindcss(), vessel()] })
