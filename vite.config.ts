import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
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
