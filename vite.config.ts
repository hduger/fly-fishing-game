import { defineConfig } from 'vite'

// Relative base so the build works on any host or sub-path (GitHub Pages included).
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1200 } })
