/**
 * leaderboardWords.test.jsx — opening somebody's row on the Word Hunt board.
 *
 * Two rules, and the second one is the one that can go quietly wrong:
 *
 *   LONGEST FIRST, because Word Hunt's scoring doubles per letter and stored
 *   order is the order the words were FOUND, which buries the good one.
 *
 *   A WORD NOBODY ELSE FOUND IS MARKED, and "nobody else" has to mean the
 *   whole field. Computed against the row, or against the Friends tab, it
 *   would mean "unique among the people I happen to be looking at" — which
 *   marks half a list purple and changes when you press a tab.
 *
 * The model is tested here directly and then THROUGH THE BOARD, because a
 * correct sort that the component never calls is the failure this suite has
 * been bitten by more than once.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';

vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@x.com' } },
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), getDoc: async () => ({ exists: () => false, data: () => ({}) }),
}));
vi.mock('../../../utils/social/friends', () => ({
  sendFriendRequest: vi.fn(),
  listenFriendUids: (uid, cb) => { cb([]); return () => {}; },
  listenOutgoingRequests: (uid, cb) => { cb([]); return () => {}; },
}));
vi.mock('../../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));

const { finderCounts, displayWords } = await import(
  '../../../pages/games/wordHunt/utils/leaderboardWords');
const { default: Board } = await import(
  '../../../pages/games/wordHunt/components/WordHuntLeaderboard');

const entry = (uid, words, points = 100) => ({
  uid, name: uid, points, words: words.length, foundWords: words,
});

describe('the order words come out in', () => {
  it('PUTS THE LONGEST FIRST', () => {
    const rows = displayWords(['CAT', 'QUARTZ', 'DOGS'], new Map());
    expect(rows.map(r => r.word)).toEqual(['QUARTZ', 'DOGS', 'CAT']);
  });

  it('does not simply keep the order they were found in', () => {
    // The stored order — which is what the board used to show.
    const found = ['AN', 'STRANGE', 'IT'];
    expect(displayWords(found, new Map()).map(r => r.word)).toEqual(['STRANGE', 'AN', 'IT']);
  });

  it('BREAKS TIES THE SAME WAY EVERY TIME', () => {
    // Two words of a length must not swap places between renders.
    const once = displayWords(['ZEBRA', 'APPLE', 'MANGO'], new Map()).map(r => r.word);
    const twice = displayWords(['MANGO', 'ZEBRA', 'APPLE'], new Map()).map(r => r.word);
    expect(once).toEqual(['APPLE', 'MANGO', 'ZEBRA']);
    expect(once).toEqual(twice);
  });

  it('survives an empty or missing list', () => {
    expect(displayWords(undefined)).toEqual([]);
    expect(displayWords([])).toEqual([]);
  });
});

describe('which words are somebody\'s alone', () => {
  it('MARKS A WORD NOBODY ELSE FOUND', () => {
    const counts = finderCounts([
      entry('a', ['QUARTZ', 'CAT']),
      entry('b', ['CAT', 'DOG']),
    ]);
    const rows = displayWords(['QUARTZ', 'CAT'], counts);
    expect(rows.find(r => r.word === 'QUARTZ').unique, 'a word only one player found').toBe(true);
    expect(rows.find(r => r.word === 'CAT').unique, 'a word two players found').toBe(false);
  });

  it('COUNTS PLAYERS, NOT ENTRIES — a repeat in one list is still one finder', () => {
    const counts = finderCounts([entry('a', ['ECHO', 'ECHO'])]);
    expect(counts.get('ECHO')).toBe(1);
    expect(displayWords(['ECHO'], counts)[0].unique).toBe(true);
  });

  it('shows a repeated word once', () => {
    expect(displayWords(['ECHO', 'ECHO']).map(r => r.word)).toEqual(['ECHO']);
  });

  it('IGNORES CASE, so an older row is not a second finder', () => {
    const counts = finderCounts([entry('a', ['quartz']), entry('b', ['QUARTZ'])]);
    expect(counts.get('QUARTZ'), 'the same word in two cases counted as two words').toBe(2);
    expect(displayWords(['Quartz'], counts)[0].unique).toBe(false);
  });

  it('marks nothing when there is no field to compare against', () => {
    // Rather than marking everything: an empty count map means the question
    // was not asked, and a whole list in purple is worse than none.
    expect(displayWords(['QUARTZ', 'CAT']).every(r => !r.unique)).toBe(true);
  });

  it('marks everything for the only player who has posted', () => {
    const counts = finderCounts([entry('a', ['QUARTZ', 'CAT'])]);
    expect(displayWords(['QUARTZ', 'CAT'], counts).every(r => r.unique)).toBe(true);
  });
});

describe('the board itself', () => {
  const draw = async (entries, props = {}) => {
    const out = render(
      <Board entries={entries} myUid="me" loaded canReveal {...props} />,
    );
    await act(async () => {});
    return out;
  };

  const open = async (out, name) => {
    const row = [...out.container.querySelectorAll('.dg-lb-row')]
      .find(r => r.textContent.includes(name));
    expect(row, `no row for ${name}`).toBeTruthy();
    await act(async () => { fireEvent.click(row); });
  };

  it('SHOWS THE LONGEST WORD FIRST when a row is opened', async () => {
    const out = await draw([entry('a', ['CAT', 'QUARTZ', 'DOGS'])]);
    await open(out, 'a');
    const chips = [...out.container.querySelectorAll('.wh-found-chip')]
      .filter(c => !c.classList.contains('wh-found-key'));
    expect(chips.map(c => c.textContent)).toEqual(['QUARTZ', 'DOGS', 'CAT']);
  });

  it('PAINTS A WORD NOBODY ELSE FOUND, and leaves shared ones alone', async () => {
    const out = await draw([
      entry('a', ['QUARTZ', 'CAT'], 200),
      entry('b', ['CAT', 'DOG'], 100),
    ]);
    await open(out, 'a');
    const chip = (w) => [...out.container.querySelectorAll('.wh-found-chip')]
      .find(c => c.textContent === w);
    expect(chip('QUARTZ').className, 'a word only this player found is not marked')
      .toMatch(/wh-found-only/);
    expect(chip('CAT').className, 'a word both players found was marked').not.toMatch(/wh-found-only/);
  });

  it('SAYS WHAT THE COLOUR MEANS, since a colour on its own says nothing', async () => {
    const out = await draw([entry('a', ['QUARTZ', 'CAT']), entry('b', ['CAT'])]);
    await open(out, 'a');
    expect(out.container.textContent).toMatch(/nobody else found/i);
  });

  it('JUDGES UNIQUENESS ON THE WHOLE FIELD, not the tab being viewed', async () => {
    // The one that would go wrong silently. `me` and `a` are not friends, so
    // the Friends tab shows only `me` — but WHALE is still a word `a` found,
    // and it must not turn purple just because `a` is off screen.
    const out = await draw([
      entry('me', ['WHALE', 'CAT'], 300),
      entry('a', ['WHALE'], 200),
    ]);
    const friendsTab = [...out.container.querySelectorAll('button')]
      .find(b => b.textContent === 'Friends');
    await act(async () => { fireEvent.click(friendsTab); });
    await open(out, 'me');
    const chip = (w) => [...out.container.querySelectorAll('.wh-found-chip')]
      .find(c => c.textContent === w);
    expect(chip('WHALE').className, 'switching tabs repainted a shared word as unique')
      .not.toMatch(/wh-found-only/);
    expect(chip('CAT').className, 'a genuinely unique word lost its mark on this tab')
      .toMatch(/wh-found-only/);
  });
});
