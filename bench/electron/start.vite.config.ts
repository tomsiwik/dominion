// The example's own plugins, with TanStack Start's SPA mode on: Electron has no server to render on.
import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  // Without this the server build's CSS gets another hash, and the prerendered shell links a file that does not exist.
  environments: { ssr: { build: { cssMinify: true } } },
  plugins: [devtools(), tailwindcss(), tanstackStart({ spa: { enabled: true } }), viteReact()],
})
