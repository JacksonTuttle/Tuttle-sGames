import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'fs'

const { version } = JSON.parse(readFileSync('./package.json', 'utf-8'))

/**
 * Publishes the running build number as a plain file next to index.html.
 *
 * Everything else Vite emits is content-hashed, which is what makes a stale
 * index.html so dangerous: it goes on requesting the old hashes forever and
 * every one of them still answers, so an out-of-date phone looks perfectly
 * healthy. This file is the one thing with a STABLE name, so the app can ask
 * what the server is actually serving. See src/utils/appVersion.js.
 */
const emitVersion = () => ({
  name: 'emit-version',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({ version }),
    });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), emitVersion()],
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
