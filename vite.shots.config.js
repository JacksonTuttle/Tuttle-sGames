/**
 * vite.shots.config.js — builds the screenshot harness, not the app.
 *
 * Separate root, separate output. `screenshots/` is never part of the site
 * bundle and cannot be reached from it; this config exists only so
 * scripts/shots.mjs has something to serve.
 *
 * THE FIREBASE ALIAS IS THE POINT. Several game screens import `db` or `auth`
 * at module scope even when the part being photographed never reads a
 * document, so without this the harness would initialise the real SDK, try to
 * reach the network, and — far worse — be one mistake away from a screenshot
 * run writing to live data. Pointed at a stub, that is not possible.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  root: 'screenshots',
  base: './',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify('shots') },
  resolve: {
    alias: [
      {
        find: /^.*\/src\/firebase(\.js)?$/,
        replacement: path.resolve('screenshots/firebaseStub.js'),
      },
      // And the SDK itself, so a screen that renders nothing until a snapshot
      // arrives gets one. See screenshots/firestoreStub.js — the Blackjack
      // table hung the first run waiting for a callback that never came.
      { find: 'firebase/firestore', replacement: path.resolve('screenshots/firestoreStub.js') },
      { find: 'firebase/app', replacement: path.resolve('screenshots/firebaseAppStub.js') },
      { find: 'firebase/auth', replacement: path.resolve('screenshots/firebaseAuthStub.js') },
      { find: 'firebase/functions', replacement: path.resolve('screenshots/firebaseFunctionsStub.js') },
      // The DM view draws nothing until its listener fires, and there is no
      // thread behind it here. See screenshots/dmsStub.js.
      {
        find: /^.*\/utils\/social\/dms(\.js)?$/,
        replacement: path.resolve('screenshots/dmsStub.js'),
      },
      // Friends draws itself from live listeners. See screenshots/friendsStub.js
      // for why this screen is photographed at all.
      {
        find: /^.*\/utils\/social\/friends(\.js)?$/,
        replacement: path.resolve('screenshots/friendsStub.js'),
      },
    ],
  },
  build: {
    outDir: path.resolve('dist-shots'),
    emptyOutDir: true,
    // Nothing here ships, so the chunk-size advice is noise.
    chunkSizeWarningLimit: 100000,
  },
});
