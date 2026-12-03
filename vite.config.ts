import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// Cache-busting version for the JSON data files (?v=…). The build also writes
// it into index.html as <meta name="build-time">, so scripts/prerender.js can
// preload the exact URL the client fetches; prerender strips the tag again.
const BUILD_TIME = Date.now()

export default defineConfig({
  base: '/pokemon-tcg/',
  define: {
    __BUILD_TIME__: JSON.stringify(BUILD_TIME),
  },
  plugins: [
    vue(),
    tailwindcss(),
    {
      name: 'build-time-meta',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { name: 'build-time', content: String(BUILD_TIME) }, injectTo: 'head' },
      ],
    },
  ],
  server: {
    port: 5174,
  },
  test: {
    environment: 'node',
  },
})
