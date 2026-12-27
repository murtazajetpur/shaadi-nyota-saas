import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import marketPrices from './src/data/paddleMarketPrices.json'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'local-paddle-pricing',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/paddle-market', (request, response) => {
        const requested = new URL(request.url ?? '/', 'http://localhost').searchParams.get('currency');
        response.setHeader('Content-Type', 'application/json');
        response.setHeader('Cache-Control', 'no-store');
        if (requested != null && requested !== 'INR' && requested !== 'USD') {
          response.statusCode = 503;
          response.end(JSON.stringify({ error: 'Select a currency for the local preview.' }));
          return;
        }
        const currency = requested === 'INR' ? 'INR' : 'USD';
        response.end(JSON.stringify({ currency, amounts: marketPrices[currency] }));
      });
    },
  }],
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
        fileURLToPath(new URL('./app-shell.html', import.meta.url)),
        fileURLToPath(new URL('./__device-preview.html', import.meta.url)),
        fileURLToPath(new URL('./privacy-policy.html', import.meta.url)),
        fileURLToPath(new URL('./terms.html', import.meta.url)),
        fileURLToPath(new URL('./refund-policy.html', import.meta.url)),
      ],
    },
  },
})
