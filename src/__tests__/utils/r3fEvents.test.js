/**
 * r3fEvents.test.js — the canvas that was torn down while it was still booting.
 *
 * The app reported, from /home:
 *
 *     null is not an object (evaluating 't.addEventListener')
 *     connect ← onCreated ← (react commit internals)
 *
 * react-three-fiber's <Canvas> connects its pointer events to the wrapper div
 * it rendered, via `divRef.current`, once the WebGL root has finished booting.
 * Booting is asynchronous. A preview that is unmounted in that window — and
 * ItemPreview3D unmounts them constantly, to hand its eight WebGL context
 * slots to whatever scrolled into view — leaves `divRef.current` null, and
 * `connect` calls `addEventListener` on it without looking.
 *
 * These tests drive the REAL r3f event manager rather than a stand-in, because
 * the bug is in what r3f does with the target and a stand-in would simply not
 * have it. The first test is the bug itself, kept so that this file fails
 * loudly if a future r3f fixes it upstream and the wrapper becomes dead weight.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { events as createPointerEvents } from '@react-three/fiber';
import { safePointerEvents } from '../../utils/r3fEvents';

/**
 * The smallest thing that behaves like an r3f store for `connect`: it reads
 * `set` and `events` off `getState()`, and `configure()` puts the manager it
 * was handed into `events` — which is what makes `events.handlers` reachable
 * and is the only reason `connect` attaches anything at all.
 */
function fakeStore() {
  let state = {};
  const store = { getState: () => state };
  state.set = (next) => {
    state = { ...state, ...(typeof next === 'function' ? next(state) : next) };
  };
  return {
    store,
    install(manager) { state = { ...state, events: manager }; return manager; },
    connected: () => state.events.connected,
  };
}

describe('the pointer events a <Canvas> connects', () => {
  it('stock r3f throws when the canvas div has already gone — the reported crash', () => {
    const s = fakeStore();
    const stock = s.install(createPointerEvents(s.store));
    // Exactly what Canvas does: connect(divRef.current), unchecked.
    expect(() => stock.connect(null)).toThrow(TypeError);
  });

  it('ours does not throw when the canvas div has already gone', () => {
    const s = fakeStore();
    const safe = s.install(safePointerEvents(s.store));
    expect(() => safe.connect(null)).not.toThrow();
  });

  it('leaves `connected` unset for a null target, so r3f falls back to the canvas', () => {
    // This is why skipping is a fix and not a swallowed error. r3f's Provider
    // does `if (!events.connected) connect(rootElement)` on the line after the
    // one that threw, and rootElement is the <canvas> itself — so the scene
    // still gets its pointer events, on a target that definitely exists.
    const s = fakeStore();
    const safe = s.install(safePointerEvents(s.store));
    safe.connect(null);
    expect(s.connected()).toBeFalsy();

    const canvas = document.createElement('canvas');
    const spy = vi.spyOn(canvas, 'addEventListener');
    safe.connect(canvas);
    expect(spy).toHaveBeenCalled();
    expect(s.connected()).toBe(canvas);
  });

  it('attaches every handler a real target would have got, and nothing less', () => {
    // Guards the other direction: a `connect` that quietly attached fewer
    // listeners than stock r3f would break dragging a golf shot and pass every
    // test above, because every test above only asks whether it threw.
    const attachedBy = (manager) => {
      const el = document.createElement('div');
      const seen = [];
      vi.spyOn(el, 'addEventListener').mockImplementation((name) => seen.push(name));
      manager.connect(el);
      return seen.sort();
    };
    const a = fakeStore();
    const b = fakeStore();
    const stock = attachedBy(a.install(createPointerEvents(a.store)));
    const safe = attachedBy(b.install(safePointerEvents(b.store)));
    expect(stock.length).toBeGreaterThan(0);
    expect(safe).toEqual(stock);
  });
});

describe('every <Canvas> in the app', () => {
  // A guard that is worth more than the unit tests above: the wrapper only
  // fixes anything for a canvas that actually passes it. Deferring it in one
  // file does nothing while another file still mounts a stock <Canvas>.
  const walk = (dir, out = []) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== '__tests__') walk(p, out); }
      else if (/\.jsx?$/.test(entry.name)) out.push(p);
    }
    return out;
  };

  it('passes events={safePointerEvents}', () => {
    const offenders = [];
    let total = 0;
    // Relative to the repo root, the same way repoIntegrity walks the tree.
    for (const file of walk('src')) {
      // Comments go first. Half the files that mount a canvas also TALK about
      // <Canvas> in the note explaining why, and counting those as call sites
      // made this scan fail on its own documentation.
      const src = fs.readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
      for (const m of src.matchAll(/<Canvas(\s[^>]*)?>/g)) {
        total++;
        if (!/events=\{safePointerEvents\}/.test(m[0])) offenders.push(`${file}: ${m[0].slice(0, 60)}`);
      }
    }
    expect(total, 'no <Canvas> found at all — this scan has stopped scanning').toBeGreaterThanOrEqual(6);
    expect(offenders, 'a <Canvas> can still crash on a null event target').toEqual([]);
  });
});
