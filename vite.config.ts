import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react-vendor'
          if (id.includes('/node_modules/@supabase/')) return 'supabase-vendor'
        },
      },
      input: [
        fileURLToPath(new URL('./index.html', import.meta.url)),
        fileURLToPath(new URL('./__device-preview.html', import.meta.url)),
        fileURLToPath(new URL('./privacy-policy.html', import.meta.url)),
        fileURLToPath(new URL('./terms.html', import.meta.url)),
        fileURLToPath(new URL('./refund-policy.html', import.meta.url)),
      ],
    },
  },
})
