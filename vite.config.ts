import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// Served from https://m-mounesi.github.io/toolpool/
export default defineConfig({
  base: '/toolpool/',
  plugins: [vue()],
})
