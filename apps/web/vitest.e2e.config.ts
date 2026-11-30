import { fileURLToPath } from 'node:url'
import path from 'node:path'

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '../..')
const webNodeModules = path.resolve(__dirname, 'node_modules')

export default defineConfig({
  root: rootDir,
  plugins: [vue()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@vue/test-utils': path.resolve(webNodeModules, '@vue/test-utils'),
      pinia: path.resolve(webNodeModules, 'pinia'),
      'vue-router': path.resolve(webNodeModules, 'vue-router'),
      'vue-i18n': path.resolve(webNodeModules, 'vue-i18n'),
      vue: path.resolve(webNodeModules, 'vue'),
      zod: path.resolve(webNodeModules, 'zod'),
    },
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    include: ['tests/e2e/**/*.e2e.spec.ts'],
    setupFiles: [path.resolve(rootDir, 'tests/e2e/setup.ts')],
    css: false,
    restoreMocks: true,
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
})
