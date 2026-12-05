import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Only used by the later-phase dock pages: `npm run server` in a second terminal.
  server: { proxy: { '/api': 'http://localhost:8787' } },
})
