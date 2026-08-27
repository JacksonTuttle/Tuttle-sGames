import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // `dist-shots` (the screenshot harness) and `dist-e2e` (the browser check's
  // build of the real app) are build output — same reason as
  // `dist`. Linting a bundle reports several hundred problems about minified
  // code nobody wrote, which is enough to bury the ones that matter.
  globalIgnores(['dist', 'dist-shots', 'dist-e2e', 'functions/node_modules']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      // __APP_VERSION__ is substituted at build time by Vite's `define` (see
      // vite.config.js), so it is a real global everywhere — eslint just has
      // no way to know that.
      globals: { ...globals.browser, __APP_VERSION__: 'readonly' },
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      /*
       * `ignoreRestSiblings` is the one that needs explaining, because it looks
       * like a rule being softened and is not.
       *
       * `const { justDrawn, ...rest } = card` is the idiom for COPYING AN
       * OBJECT WITHOUT A FIELD, and the whole point of it is that the named
       * binding is never used — that is what removing the field means. Without
       * this, every such omission is reported as a mistake, which trains
       * everybody to ignore the rule's output. The alternative spellings are
       * all worse: a manual rebuild that silently drops any field added later,
       * or a `delete` on a fresh copy.
       *
       * `caughtErrors: 'none'` is NOT set, deliberately. An unused `catch (e)`
       * really is worth flagging: it means an error object was captured and
       * then dropped, and the fix — `catch {` plus a comment saying why — is
       * the same work as reading the warning.
       */
      'no-unused-vars': ['error', {
        varsIgnorePattern: '^[A-Z_]',
        ignoreRestSiblings: true,
      }],
    },
  },

  /*
   * ── THE 3D SCENES, WHERE MUTATION IS THE API ──────────────────────────────
   *
   * react-hooks/immutability exists to catch a React value being changed in
   * place. Three.js objects are not React values: a camera, a material and a
   * texture are long-lived mutable handles onto GPU state, and
   * `camera.fov = 62; camera.updateProjectionMatrix()` is not a workaround for
   * the immutable way — it IS the way, straight out of the react-three-fiber
   * documentation. There is no `setFov`.
   *
   * So this is not a rule being softened where it is inconvenient. It is off in
   * the four files that drive Three.js directly, and on everywhere else,
   * because outside those files a mutated object really is a bug.
   *
   * NARROW ON PURPOSE. Scene files hold React state too, and the rest of the
   * hooks rules still apply to them — only the one that cannot distinguish a
   * GPU handle from a React value is disabled.
   */
  {
    files: [
      'src/pages/games/**/[A-Z]*Scene.jsx',
      'src/pages/games/**/scene/**/*.jsx',
    ],
    rules: { 'react-hooks/immutability': 'off' },
  },

  /*
   * ── THE SCREENSHOT HARNESS ────────────────────────────────────────────────
   *
   * screenshots/ is a build-time tool, not part of the app: a second tiny Vite
   * entry that mounts one game component so a browser can photograph it. Two
   * rules there are asking about something that does not exist.
   *
   * react-refresh/only-export-components is about Fast Refresh, which needs a
   * module to export only components so it can swap them without losing state.
   * This is an ENTRY POINT — it renders into the DOM and exports nothing — and
   * is never hot-reloaded by the app.
   *
   * react-hooks/refs fires on `if (!ref.current) ref.current = build()`, which
   * is React's own documented idiom for a lazily-created value that must not be
   * rebuilt every render. The race state it builds calls into the physics
   * module; making it a hundred times a second to throw ninety-nine away is
   * exactly what the idiom avoids.
   */
  {
    files: ['screenshots/**/*.{js,jsx}'],
    rules: {
      'react-refresh/only-export-components': 'off',
      'react-hooks/refs': 'off',
    },
  },
])
