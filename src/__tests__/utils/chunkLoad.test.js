/**
 * chunkLoad.test.js — a screen that did not download is told apart from a
 * screen that has a bug.
 *
 * THE LOG ENTRY: "Importing a module script failed." twelve times in a minute
 * on /turtle and /daily-racer, on a build that had been live for ten hours.
 * A phone with no signal, reported as a crash — with React's "#520" recovery
 * notice filed beside it as a second fault.
 */
import { describe, it, expect } from 'vitest';
import { isChunkLoadError, chunkLoadReport } from '../../utils/chunkLoad';

describe('recognising a chunk that did not arrive', () => {
  it('KNOWS ALL THREE ENGINES', () => {
    // Safari is the one in the log; the other two are the same failure with
    // different words, and a family is not all on one phone forever.
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/y.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/y.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 12 failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading CSS chunk 3 failed.'))).toBe(true);
  });

  it('does NOT mistake a bug for a download', () => {
    expect(isChunkLoadError(new Error("Cannot read properties of undefined (reading 'map')"))).toBe(false);
    expect(isChunkLoadError(new Error('Minified React error #520'))).toBe(false);
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
  });

  it('survives not being handed an Error at all', () => {
    expect(isChunkLoadError('Importing a module script failed.')).toBe(true);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
    expect(isChunkLoadError({})).toBe(false);
  });
});

describe('what gets written down', () => {
  const safari = new Error('Importing a module script failed.');

  it('NOTHING WHILE OFFLINE — a phone with no signal is not a bug', () => {
    expect(chunkLoadReport(safari, false)).toBeNull();
  });

  it('one normalised line while online, so every browser groups as one fault', () => {
    const a = chunkLoadReport(new Error('Importing a module script failed.'), true);
    const b = chunkLoadReport(new TypeError('Failed to fetch dynamically imported module: https://x/y.js'), true);
    expect(a).toBeInstanceOf(Error);
    expect(a.message).toMatch(/^A screen's code failed to download while online/);
    expect(b.message).toMatch(/^A screen's code failed to download while online/);
    // The browser's own words are kept, after the shared prefix.
    expect(a.message).toContain('Importing a module script failed.');
  });

  it('says ONLINE in the message, because that is the whole finding', () => {
    // A chunk missing on a working connection is a deploy that lost a file or
    // a host that is down; the row has to be readable as that at a glance.
    expect(chunkLoadReport(safari, true).message).toMatch(/while online/);
  });
});
