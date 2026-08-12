import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'fs'

const { version } = JSON.parse(readFileSync('./package.json', 'utf-8'))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/',
  // Inject the version from package.json as a global compile-time constant.
  // Use __APP_VERSION__ anywhere in the source — no runtime import needed.
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    // The rules tests need a running Firestore emulator (and Java), which
    // this suite must not require — it has to stay runnable anywhere with
    // just node. They have their own config and their own script:
    // `npm run test:rules`, which starts the emulator around them.
    exclude: ['node_modules/**', 'dist/**', 'src/__tests__/rules/**'],
  },
})
