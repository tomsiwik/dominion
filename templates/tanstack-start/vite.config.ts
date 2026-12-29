import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Pages are rendered by TanStack Start's server, which runs in the app's main process: see src/main/index.ts.
export default defineConfig({ plugins: [tanstackStart(), react()] });
