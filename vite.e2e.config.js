/**
 * vite.e2e.config.js — the REAL app, built for a browser to be pointed at.
 *
 * ── HOW THIS DIFFERS FROM vite.shots.config.js, WHICH IS THE POINT ──────────
 *
 * The screenshot harness has its own entry and imports every scene eagerly. It
 * is excellent for looking at one component and completely blind to anything
 * about LOADING, because its bundle always contains every stylesheet in the
 * app. That blindness is not theoretical: the Friends screen shipped with no
 * CSS at all, twice, and the harness photographed it as perfect both times —
 * verified by shooting a deliberately broken build and getting a byte-identical
 * picture.
 *
 * So this builds the actual app. Same entry, same App.jsx, same lazy routes,
 * same code splitting, same per-chunk CSS. Whatever a phone would download for
 * a given route is what a browser downloads here.
 *
 * The ONLY substitution is Firebase, aliased to the inert stubs the screenshot
 * harness already uses: no network, no live data, and a signed-in fake user so
 * screens render their content instead of a sign-in redirect. Everything that
 * decides which stylesheet ends up in which chunk is untouched, because that is
 * the thing under test.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
// Explicit rather than relying on a global: this file is linted with the
// browser config, where `process` is not defined.
import process from 'node:process';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  /**
   * 'e2e' by default, which keeps every screenshot run's version string
   * constant — phone-diff compares two builds and a real version would differ
   * between them on every settings screen.
   *
   * Overridable because 'e2e' is NOT A VERSION: compareVersions parses it,
   * gets NaN, and correctly refuses to call anything newer than it. That is the
   * right rule (a malformed version must never trigger a reload) and it makes
   * this build unable to exercise the update banner at all — update-check.mjs
   * sets a real one so the stale-build path can be driven end to end.
   */
  define: { __APP_VERSION__: JSON.stringify(process.env.E2E_APP_VERSION || 'e2e') },
  resolve: {
    alias: [
      { find: /^.*\/src\/firebase(\.js)?$/, replacement: path.resolve('screenshots/firebaseStub.js') },
      { find: 'firebase/firestore', replacement: path.resolve('screenshots/firestoreStub.js') },
      { find: 'firebase/app', replacement: path.resolve('screenshots/firebaseAppStub.js') },
      { find: 'firebase/auth', replacement: path.resolve('screenshots/firebaseAuthStub.js') },
      { find: 'firebase/functions', replacement: path.resolve('screenshots/firebaseFunctionsStub.js') },
    ],
  },
  build: {
    outDir: path.resolve('dist-e2e'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 100000,
  },
});
