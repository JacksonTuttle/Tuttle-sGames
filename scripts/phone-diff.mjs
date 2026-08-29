#!/usr/bin/env node
/**
 * phone-diff.mjs — did the phone change?
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * "The main thing is, I don't want Mobile to change, I believe Mobile is in a
 * good spot."
 *
 * Every desktop change in this repo is a change to a stylesheet the phone also
 * loads, and the honest form of "the phone is untouched" is a picture of the
 * phone before and a picture after. Everything else is an argument.
 *
 * browser-check.mjs already renders every screen at 390px, but it asks a
 * different question — does anything OVERFLOW — and a screen can move,
 * re-wrap, change colour or lose a border without overflowing anything. It
 * would have passed all fourteen screens on a layout that had visibly changed.
 *
 * ── THE NOISE FLOOR, WHICH IS THE WHOLE TRICK ───────────────────────────────
 *
 * A naive before/after pixel diff is unusable here: Blackjack deals random
 * cards, the slot reels are mid-spin, and Friends renders a "last seen"
 * timestamp. Three screens differ every run no matter what the code says, so
 * a plain comparison cries wolf three times and gets ignored.
 *
 * So the current build is captured TWICE and each screen is compared against
 * ITSELF to learn how much it moves on its own. A screen counts as changed
 * only when the before/after difference exceeds its own noise. When this was
 * written by hand the numbers were unambiguous — Slots and Friends differed by
 * exactly the same pixel count either way, and Blackjack differed FOUR TIMES
 * MORE between two runs of identical code than it did across the change.
 *
 * Usage:
 *   node scripts/phone-diff.mjs                 # against HEAD~1
 *   node scripts/phone-diff.mjs origin/main
 *   node scripts/phone-diff.mjs HEAD~3 settings friends
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';

const argv = process.argv.slice(2);
const BASE = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'HEAD~1';
const SCREENS = argv.slice(argv[0] === BASE ? 1 : 0);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-diff-'));
const WORKTREE = path.join(TMP, 'base');

const sh = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });

/**
 * One capture of every screen at a real 390px viewport.
 *
 * `--width 390` is honoured by sizing the IFRAME, not the window — headless
 * Chromium clamps a window to about 500px wide and would otherwise hand back a
 * tablet while reporting a phone. See e2e/widths.html.
 */
function capture(cwd, out) {
  sh('node', ['scripts/desktop-widths.mjs', '--width', '390', '--shots', out, ...SCREENS],
    { cwd, stdio: ['ignore', 'ignore', 'ignore'] });
  return fs.readdirSync(out).filter(f => f.endsWith('.png'));
}

/** An 8-bit non-interlaced PNG, as Chromium writes them, without a library. */
function decode(file) {
  const raw = fs.readFileSync(file);
  let pos = 8, idat = [], w = 0, h = 0, channels = 0;
  while (pos < raw.length) {
    const len = raw.readUInt32BE(pos);
    const type = raw.toString('ascii', pos + 4, pos + 8);
    if (type === 'IHDR') {
      w = raw.readUInt32BE(pos + 8);
      h = raw.readUInt32BE(pos + 12);
      channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[raw[pos + 17]];
    } else if (type === 'IDAT') idat.push(raw.subarray(pos + 8, pos + 8 + len));
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const buf = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  const out = Buffer.alloc(stride * h);
  let prev = Buffer.alloc(stride), p = 0;
  for (let y = 0; y < h; y++) {
    const ft = buf[p++];
    const line = Buffer.from(buf.subarray(p, p + stride)); p += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      if (ft === 1) line[i] = (line[i] + a) & 255;
      else if (ft === 2) line[i] = (line[i] + b) & 255;
      else if (ft === 3) line[i] = (line[i] + ((a + b) >> 1)) & 255;
      else if (ft === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        line[i] = (line[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    line.copy(out, y * stride);
    prev = line;
  }
  return { w, h, channels, data: out };
}

/** Pixels whose colour differs. Alpha is ignored — these are opaque shots. */
function differing(fileA, fileB) {
  const A = decode(fileA), B = decode(fileB);
  if (A.w !== B.w || A.h !== B.h) return { size: `${A.w}x${A.h} → ${B.w}x${B.h}` };
  if (A.data.equals(B.data)) return { px: 0, total: A.w * A.h, top: 0, bottom: 0 };
  let n = 0, top = Infinity, bottom = -1;
  for (let i = 0; i < A.data.length; i += A.channels) {
    if (A.data[i] !== B.data[i] || A.data[i + 1] !== B.data[i + 1]
      || A.data[i + 2] !== B.data[i + 2]) {
      n++;
      // WHERE it changed, not just how much. "207 pixels differ" sends
      // somebody hunting; "rows 812-826 of 844" says it is the line at the
      // very bottom of the page, which on this screen is the version number.
      const row = Math.floor((i / A.channels) / A.w);
      if (row < top) top = row;
      if (row > bottom) bottom = row;
    }
  }
  return { px: n, total: A.w * A.h, top, bottom, h: A.h };
}

console.log(`── comparing the phone against ${BASE}`);
sh('git', ['worktree', 'add', '-q', '--detach', WORKTREE, BASE]);
process.on('exit', () => {
  try { sh('git', ['worktree', 'remove', '--force', WORKTREE]); } catch { /* best effort */ }
});
fs.symlinkSync(path.resolve('node_modules'), path.join(WORKTREE, 'node_modules'));
// The harness itself travels to the old commit: what is being compared is the
// APP at two revisions, not the measuring tool, which may not exist back there.
for (const f of ['e2e/widths.html', 'scripts/desktop-widths.mjs']) {
  fs.copyFileSync(f, path.join(WORKTREE, f));
}

console.log('   capturing base…');
capture(WORKTREE, path.join(TMP, 'base-shots'));
console.log('   capturing now…');
const names = capture(process.cwd(), path.join(TMP, 'now-a'));
console.log('   capturing now again, to measure the noise…');
capture(process.cwd(), path.join(TMP, 'now-b'));

console.log('');
const changed = [];
for (const f of names.sort()) {
  const id = f.replace(/\.png$/, '');
  const base = path.join(TMP, 'base-shots', f);
  if (!fs.existsSync(base)) { console.log(`  ?  ${id.padEnd(14)} not on ${BASE}`); continue; }
  const noise = differing(path.join(TMP, 'now-a', f), path.join(TMP, 'now-b', f));
  const delta = differing(base, path.join(TMP, 'now-a', f));
  if (delta.size) { changed.push(id); console.log(`  ✗  ${id.padEnd(14)} ${delta.size}`); continue; }
  // Its own run-to-run variation is the floor. A screen that redraws itself
  // differently every time cannot be held to zero, so it is held to itself.
  const floor = Math.max(noise.px * 1.5, 40);
  const pct = (delta.px / delta.total * 100).toFixed(3);
  if (delta.px > floor) {
    changed.push(id);
    console.log(`  ✗  ${id.padEnd(14)} ${delta.px} px (${pct}%) in rows `
      + `${delta.top}–${delta.bottom} of ${delta.h} — its own noise is ${noise.px}`);
  } else if (delta.px === 0) {
    console.log(`  ✓  ${id.padEnd(14)} identical`);
  } else {
    // The rows are printed even when a screen PASSES, because "within its own
    // noise" is a judgement and the reader should be able to check it. On the
    // settings screen the difference is the version number at the very bottom,
    // which changes on every ship and would otherwise look like a mystery.
    console.log(`  ✓  ${id.padEnd(14)} ${delta.px} px in rows ${delta.top}–${delta.bottom} `
      + `of ${delta.h}, within its own noise of ${noise.px}`);
  }
}

console.log('');
if (changed.length) {
  console.log(`✗ the phone changed on ${changed.length} screen(s): ${changed.join(', ')}`);
  process.exit(1);
}
console.log(`✓ the phone is unchanged across ${names.length} screens at 390px`);
