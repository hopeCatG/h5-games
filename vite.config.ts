import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  server: {
    // 本地联调沿用同源 API 路径。线上由反代同时提供 /games/ 与 /api/v1/。
    proxy: {
      '/api': process.env.GAMES_PROXY_TARGET || 'http://127.0.0.1:8000',
    },
  },
  build: {
    target: ['chrome80', 'safari13.1'],
    // Android WeChat WebView may not support hexadecimal CSS colors with alpha.
    cssTarget: ['chrome61', 'safari13.1'],
  },
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [vue()],
})
