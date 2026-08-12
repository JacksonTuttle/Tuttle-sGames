/**
 * Separate config for the rules tests, because they need something the rest
 * of the suite doesn't: a running Firestore emulator.
 *
 * They are NOT part of `npm run test:run`. That suite has to stay runnable on
 * any machine with just node, and these need Java and a downloaded emulator
 * jar. `npm run test:rules` starts the emulator, runs these, and shuts it
 * down — see the script in package.json and the step in
 * .github/workflows/deploy-firestore-rules.yml, which runs them before any
 * ruleset is allowed to reach production.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/__tests__/rules/**/*.test.js'],
    environment: 'node',
    // The emulator is a real server and each case does real writes; the
    // default 5s is not enough for the first case while it warms up.
    testTimeout: 30000,
    hookTimeout: 60000,
    // One emulator, one ruleset, shared state — running files in parallel
    // would have them clobbering each other's seeded documents.
    fileParallelism: false,
  },
});
