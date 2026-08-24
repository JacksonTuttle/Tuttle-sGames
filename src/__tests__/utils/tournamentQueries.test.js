/**
 * tournamentQueries.test.js — the queries have to be ones Firestore will
 * actually serve.
 *
 * WHY THIS FILE EXISTS. The tournament shipped and the board stayed empty
 * while people were playing. The scores were written fine; the READ was
 * `where(tournament ==) + where(round ==) + orderBy(totalStrokes)`, which
 * Firestore can only serve from a COMPOSITE INDEX — and this project has no
 * way to deploy one. There is no firestore.indexes.json, firebase.json has no
 * indexes entry, and the workflow ships rules and nothing else.
 *
 * The query threw, a `catch` turned that into `[]`, and the screen rendered
 * "nobody has posted a round yet". Two separate mistakes stacked: a query that
 * could not run, and an error swallowed into a value that looks like a normal
 * empty result.
 *
 * The same constraint is written down in baseStore.js, where a strength-ordered
 * query was rejected for exactly this reason — so this was a lesson already
 * learned in this codebase and not applied here.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';

const src = fs.readFileSync('src/utils/golf/golfTournamentStore.js', 'utf8');

describe('this project cannot deploy composite indexes', () => {
  it('HAS NO INDEX CONFIG, which is the fact everything below rests on', () => {
    // If somebody adds one, these constraints can be relaxed — but they should
    // be relaxed deliberately, not discovered to be relaxable.
    expect(fs.existsSync('firestore.indexes.json'),
      'there is an index config now — the query rules below can be revisited')
      .toBe(false);
    const firebase = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
    expect(firebase.firestore?.indexes, 'firebase.json now deploys indexes')
      .toBeUndefined();
  });
});

describe('the tournament board queries', () => {
  /** The body of one exported function, so each query is checked on its own. */
  const bodyOf = (name) => {
    const i = src.indexOf(`export function ${name}`) >= 0
      ? src.indexOf(`export function ${name}`)
      : src.indexOf(`export async function ${name}`);
    expect(i, `${name} is gone`).toBeGreaterThan(-1);
    const rest = src.slice(i);
    return rest.slice(0, rest.indexOf('\n}\n') + 2);
  };

  for (const fn of ['listenRound', 'fetchRound']) {
    it(`${fn} USES ONE EQUALITY FILTER — no composite index needed`, () => {
      const body = bodyOf(fn);
      const equalities = body.match(/where\(/g) || [];
      expect(equalities.length,
        `${fn} filters on more than one field; Firestore needs a composite `
        + 'index for that and this project cannot deploy one')
        .toBeLessThanOrEqual(1);
    });

    it(`${fn} DOES NOT ORDER IN THE QUERY`, () => {
      // An orderBy on a field other than the filtered one is the other half of
      // the same requirement — and it is redundant here, because standingsFor
      // sorts the table itself.
      expect(bodyOf(fn), `${fn} orders in the query`).not.toMatch(/orderBy\(/);
    });
  }

  it('DOES NOT SWALLOW A FAILED READ INTO AN EMPTY BOARD', () => {
    // The second half of the bug. `catch { return []; }` makes a query that
    // cannot run indistinguishable from a tournament nobody entered, which is
    // how this went a day without being noticed.
    const body = bodyOf('fetchRound');
    expect(body, 'a failed read still returns an empty list')
      .not.toMatch(/catch\s*(\([^)]*\))?\s*\{\s*return \[\];/);
    expect(body, 'a failed read is not reported anywhere').toMatch(/console\.error|throw/);
  });

  it('reads enough rows to hold every round of a tournament', () => {
    // The limit is per tournament now rather than per round, so a limit sized
    // for one round would silently drop the later ones.
    const m = src.match(/const ROUND_LIMIT = (\d+);/);
    expect(m, 'the read limit is no longer named').toBeTruthy();
    expect(Number(m[1])).toBeGreaterThanOrEqual(300);
  });
});
