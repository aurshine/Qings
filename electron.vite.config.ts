import { readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { appVersion: string }

export default defineConfig({
  main: {
    define: { __dirname: 'import.meta.dirname' },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          'pi-subagent-worker': resolve('src/main/desktop/pi-subagent-worker.ts'),
          'pi-subagent-extension': resolve('src/main/llm/subagents/pi-subagent-extension.ts'),
        },
        output: { format: 'es', entryFileNames: '[name].mjs' },
        // Keep ws optional native accelerators inside its runtime try/catch.
        external: ['bufferutil', 'utf-8-validate'],
      },
    },
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    define: {
      __APP_VERSION__: JSON.stringify(packageJson.appVersion),
    },
    plugins: [react()]
  }
})
