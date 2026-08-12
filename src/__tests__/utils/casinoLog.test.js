/**
 * casinoLog.test.js — the bet log, and what it is worth.
 *
 * The tracker exists to answer questions the daily ledger cannot: which game,
 * at what stake, and how often. Everything below is about keeping the answers
 * honest, in two senses.
 *
 * ARITHMETIC. The totals strip, the per-player rows and the per-game rows are
 * all one summarize() so they cannot disagree, and a row that quietly drops
 * the pushes or counts a stake twice would make the whole screen misleading
 * in a way nobody would notice — the numbers would still look like numbers.
 *
 * PROVENANCE. A line is client-reported and proves nothing on its own. The one
 * claim the tracker can actually stand behind is reconcile(): the rule-stamped
 * daily ledger against the lines logged beside it. Most of what follows is
 * about that comparison staying meaningful — which mostly means NOT crying
 * wolf, since an integrity check that flags honest players is one an admin
 * stops reading within a week.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const h = vi.hoisted(() => ({ added: [], guest: false, fail: false }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { displayName: 'Signed In' } } }));
vi.mock('../../utils/guest', () => ({ isGuest: () => h.guest }));
vi.mock('firebase/firestore', () => ({
  addDoc: async (ref, data) => {
    if (h.fail) throw new Error('offline');
    h.added.push({ ref, data });
    return { id: `bet${h.added.length}` };
  },
  collection: (_db, name) => ({ name }),
  doc: (_db, col, id) => ({ col, id }),
  deleteDoc: vi.fn(),
  getDocs: async () => ({ docs: [] }),
  onSnapshot: vi.fn(),
  orderBy: (f, d) => ({ orderBy: f, d }),
  limit: (n) => ({ limit: n }),
  query: (...parts) => parts,
  where: (f, op, v) => ({ f, op, v }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

const log = await import('../../utils/casinoLog');
const { gambDayNumber } = await import('../../utils/gamblingLedger');

const line = (over = {}) => ({
  id: 'x', uid: 'u1', name: 'Ann', game: 'slots',
  stake: 100, net: -100, won: 0, detail: '', ledger: true, atMs: 1, pending: false, ...over,
});

beforeEach(() => { h.added.length = 0; h.guest = false; h.fail = false; });

describe('writing a line', () => {
  it('marks a line on-ledger only if that game writes the ledger', async () => {
    // Derived from the game rather than passed in, so a game wired up later
    // and forgotten defaults to NOT counted — showing nothing, rather than
    // showing its players as cheats.
    for (const [game, expected] of [['craps', true], ['slots', true],
      ['roulette', true], ['blackjack', false], ['somethingNew', false]]) {
      h.added.length = 0;
      await log.logCasinoBet({ uid: 'u1', game, stake: 10, net: -10 });
      expect(h.added[0].data.ledger, `${game} was marked wrong`).toBe(expected);
    }
  });

  it('still lets a caller opt a line out, which the Slots jackpot needs', async () => {
    await log.logCasinoBet({ uid: 'u1', game: 'slots', stake: 0, net: 500000, ledger: false });
    expect(h.added[0].data.ledger).toBe(false);
  });

  it('records who, which game, what was risked and what it came to', async () => {
    await log.logCasinoBet({ uid: 'u1', name: 'Ann', game: 'craps', stake: 250, net: -250, detail: '3+4 = 7' });
    expect(h.added[0].data).toMatchObject({
      uid: 'u1', name: 'Ann', game: 'craps', stake: 250, net: -250, detail: '3+4 = 7', ledger: true,
    });
  });

  it('stamps SERVER time, not the device clock', async () => {
    // A client clock could file a round into a quiet stretch of the night, or
    // past the next prune. The rule requires request.time; this is the client
    // half of the same promise.
    await log.logCasinoBet({ uid: 'u1', game: 'slots', stake: 10, net: 5 });
    expect(h.added[0].data.at).toEqual({ __serverTimestamp: true });
  });

  it('falls back to the signed-in name, since a player logs their own rounds', async () => {
    await log.logCasinoBet({ uid: 'u1', game: 'slots', stake: 10, net: 5 });
    expect(h.added[0].data.name).toBe('Signed In');
  });

  it('records a push — net zero on a real stake is a round that happened', async () => {
    // Dropping pushes would report an even session as a losing one.
    await log.logCasinoBet({ uid: 'u1', game: 'blackjack', stake: 500, net: 0 });
    expect(h.added).toHaveLength(1);
  });

  it('ignores a non-round: nothing staked and nothing won', async () => {
    await log.logCasinoBet({ uid: 'u1', game: 'craps', stake: 0, net: 0 });
    expect(h.added).toHaveLength(0);
  });

  it('logs nothing for a guest, who has no balance to bet from', async () => {
    h.guest = true;
    await log.logCasinoBet({ uid: 'u1', game: 'slots', stake: 10, net: 5 });
    expect(h.added).toHaveLength(0);
  });

  it('refuses a number too large to be a round, rather than wrecking every total', async () => {
    for (const bad of [{ stake: log.MAX_BET_RECORD + 1 }, { net: -log.MAX_BET_RECORD - 1 }, { stake: -5 }]) {
      h.added.length = 0;
      await log.logCasinoBet({ uid: 'u1', game: 'slots', stake: 10, net: 5, ...bad });
      expect(h.added, `${JSON.stringify(bad)} was logged`).toHaveLength(0);
    }
  });

  it('trims a detail somebody could have typed anything into', async () => {
    await log.logCasinoBet({ uid: 'u1', game: 'slots', stake: 10, net: 5, detail: 'z'.repeat(500) });
    expect(h.added[0].data.detail.length).toBe(log.MAX_DETAIL_LEN);
  });

  it('NEVER THROWS — a failed log must not cost somebody their payout', async () => {
    // The settlement and the log run on the same handler. A log that can
    // reject is a log that can take a win down with it.
    h.fail = true;
    await expect(log.logCasinoBet({ uid: 'u1', game: 'slots', stake: 10, net: 5 })).resolves.toBe(false);
  });
});

describe('reading the totals', () => {
  const bets = [
    line({ id: 'a', stake: 100, net: 300 }),
    line({ id: 'b', stake: 100, net: -100 }),
    line({ id: 'c', stake: 200, net: 0 }),
    line({ id: 'd', stake: 100, net: -100 }),
  ];

  it('counts rounds, wagered, net and the win/loss/push split', () => {
    const s = log.summarize(bets);
    expect(s).toMatchObject({ rounds: 4, wagered: 500, net: 100, wins: 1, losses: 2, pushes: 1 });
  });

  it('keeps the biggest swing in each direction', () => {
    const s = log.summarize(bets);
    expect(s.biggestWin).toBe(300);
    expect(s.biggestLoss).toBe(-100);
  });

  it('reads the edge from the HOUSE side, which is the point of the column', () => {
    // Players up 100 on 500 wagered means the house is down 20%. A game
    // running negative here is one paying out more than it takes, and that is
    // the single most useful number on the page.
    expect(log.summarize(bets).edge).toBeCloseTo(-0.2, 6);
    expect(log.summarize([]).edge).toBe(0);
  });

  it('groups by player and by game, dearest first', () => {
    const mixed = [
      line({ uid: 'u1', name: 'Ann', game: 'slots', stake: 50, net: -50 }),
      line({ uid: 'u2', name: 'Bo', game: 'craps', stake: 900, net: 100 }),
      line({ uid: 'u2', name: 'Bo', game: 'slots', stake: 100, net: -100 }),
    ];
    const players = log.groupBy(mixed, 'uid');
    expect(players.map(p => p.key)).toEqual(['u2', 'u1']);
    expect(players[0]).toMatchObject({ name: 'Bo', rounds: 2, wagered: 1000, net: 0 });
    expect(log.groupBy(mixed, 'game').map(g => g.key)).toEqual(['craps', 'slots']);
  });
});

describe('the one check that is not self-reported', () => {
  // gambNet is written on the same code path as these lines and is bounded by
  // firestore.rules. If it moved further than the lines account for, coins
  // arrived without a round behind them — and neither side of that comparison
  // can be forged alone.
  const today = gambDayNumber();
  const user = (over = {}) => ({ uid: 'u1', displayName: 'Ann', gambDay: today, gambNet: 0, ...over });

  it('flags a ledger that moved further than the bets explain', () => {
    const out = log.reconcile([user({ gambNet: 400000 })], [line({ uid: 'u1', net: -100 })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: 'Ann', ledger: 400000, logged: -100, gap: 400100 });
  });

  it('says nothing when the two agree', () => {
    expect(log.reconcile([user({ gambNet: -250 })],
      [line({ uid: 'u1', net: -100 }), line({ uid: 'u1', net: -150 })])).toEqual([]);
  });

  it('LEAVES BLACKJACK OUT — its coins never touch the gambling ledger', () => {
    // Shipped counted, and it was wrong: a Blackjack round settles through
    // tick()'s payout transaction, which writes `coins` and
    // `bjLastSettledRound` and never `gambNet`. Counted, every player who sat
    // at the table showed up as a discrepancy.
    const out = log.reconcile([user({ gambNet: 0 })], [
      line({ uid: 'u1', game: 'blackjack', stake: 500, net: -500 }),
    ]);
    expect(out).toEqual([]);
  });

  it('ignores every OTHER way coins move, because none of them are on the ledger', () => {
    // The daily login bonus, Word Hunt, Daily Golf, the weekly games, a
    // marketplace sale, a shop resell. All of them move `coins` and none of
    // them move `gambNet`, so a player who did nothing but collect them has
    // an untouched ledger and cannot be flagged. Asserted at the source
    // rather than trusted: gamblingLedger.js must remain the ONLY writer.
    const src = fs.readFileSync('src/utils/gamblingLedger.js', 'utf8');
    const writers = ['coins.js', 'dailyWordHunt.js', 'marketplace.js', 'shop.js', 'lootBox.js']
      .filter(f => fs.readFileSync(`src/utils/${f}`, 'utf8').includes('gambNet'));
    expect(writers, 'something outside the casino now writes the ledger').toEqual([]);
    expect(src).toContain('gambNet:');
  });

  it('counts only the three games that actually write the ledger', () => {
    expect(log.LEDGER_GAMES).toEqual(['slots', 'craps', 'roulette']);
  });

  it('leaves the Slots jackpot out of it, since those coins take another path', () => {
    // The jackpot is credited by slotsJackpot.js's own batch and never touches
    // gambNet. Counting its line here would report every jackpot winner as a
    // cheat — which is exactly how an integrity check stops being read.
    const out = log.reconcile([user({ gambNet: -100 })], [
      line({ uid: 'u1', net: -100 }),
      line({ uid: 'u1', net: 500000, ledger: false }),
    ]);
    expect(out).toEqual([]);
  });

  it('ignores players whose ledger is from another day', () => {
    // Only today's lines are loaded, so only today's ledger can be compared
    // against them. Yesterday's would look like a gap the size of yesterday.
    expect(log.reconcile([user({ gambDay: today - 1, gambNet: 900000 })], [])).toEqual([]);
  });

  it('has a tolerance, because the log is best-effort and drops lines', () => {
    const users = [user({ gambNet: 400 })];
    expect(log.reconcile(users, [line({ uid: 'u1', net: 300 })], { tolerance: 200 })).toEqual([]);
    expect(log.reconcile(users, [line({ uid: 'u1', net: 300 })], { tolerance: 50 })).toHaveLength(1);
  });

  it('sorts the worst gap to the top', () => {
    const out = log.reconcile(
      [user({ uid: 'u1', gambNet: 500 }), user({ uid: 'u2', displayName: 'Bo', gambNet: 90000 })], []);
    expect(out.map(r => r.uid)).toEqual(['u2', 'u1']);
  });
});

describe('one line per round, in every game', () => {
  // A tracker missing a game is worse than no tracker: it reads as "nobody
  // played Craps today" rather than "Craps was never wired up".
  const src = (f) => fs.readFileSync(f, 'utf8');

  it('is called from all four casino games', () => {
    const files = {
      slots: 'src/pages/games/slots/SlotsGame.jsx',
      craps: 'src/pages/games/craps/CrapsGame.jsx',
      roulette: 'src/pages/games/roulette/RouletteGame.jsx',
      blackjack: 'src/pages/games/blackjack/BlackjackTable.jsx',
    };
    for (const [game, f] of Object.entries(files)) {
      const s = src(f);
      expect(s, `${f} never imports the log`).toMatch(/import \{ logCasinoBet \}/);
      expect(s, `${f} logs no line`).toContain(`game: '${game}'`);
    }
    expect(Object.keys(files).sort()).toEqual(Object.keys(log.CASINO_GAMES).sort());
  });

  it('logs the Slots jackpot separately and off the ledger', () => {
    expect(src('src/pages/games/slots/SlotsGame.jsx')).toContain('ledger: false');
  });

  it('logs a round whose net came out level, unlike the settlement', () => {
    // settleCrapsRoll/settleRouletteRoll are guarded by `netPayout !== 0`,
    // because a zero delta is nothing to write. The LOG has no such guard —
    // a resolved round that came out level still happened.
    for (const f of ['src/pages/games/craps/CrapsGame.jsx', 'src/pages/games/roulette/RouletteGame.jsx']) {
      const after = src(f).slice(src(f).indexOf('netPayout !== 0'));
      expect(after.slice(0, 800), `${f} guards its log the same way`).toMatch(/if \(myUid\) logCasinoBet/);
    }
  });
});
