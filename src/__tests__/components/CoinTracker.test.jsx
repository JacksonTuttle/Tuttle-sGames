/**
 * CoinTracker.test.jsx — the admin screen, rendered.
 *
 * Grepping the file for "moneyFlow" would pass with the component returning
 * null, so this renders it and reads what an admin would actually see. The
 * money view gets the most attention because it is the one whose numbers can
 * be wrong while still LOOKING right — a transfer counted as a faucet gives
 * you a screen full of plausible figures that all say the wrong thing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({
  lines: [], users: [], pruned: 0, actions: [],
  /**
   * THE AUDIT'S OWN READ, which is a different thing from the feed and has to
   * be stubbed separately — that separation is the fix. The audit used to be
   * handed `lines` (the 400-line live feed) while computing "baseline plus
   * every line since", so any baseline older than that window produced a gap
   * the size of what it could not see, next to a Fix button that sets the
   * balance to the figure it had just got wrong.
   *
   * `audited` is what fetchLinesSince returns, and `coverFrom` is how far back
   * it got. Separate from `lines` on purpose: a test can now hand the feed one
   * thing and the audit another, which is the only way to tell the two apart.
   */
  audited: [], coverFrom: 0, complete: true,
}));

vi.mock('../../utils/economy/coinAudit', async (importOriginal) => {
  // The real arithmetic, a stubbed transport — the point is that the screen's
  // numbers come from summarize()/moneyFlow()/reconcile() and not from a
  // second copy of the same sums written inline in the JSX.
  const real = await importOriginal();
  return {
    ...real,
    listenCoinLog: (cb) => { cb(h.lines); return () => {}; },
    pruneCoinLog: async () => h.pruned,
    fetchLinesSince: async () => ({
      lines: h.audited, coverFrom: h.coverFrom, complete: h.complete,
    }),
  };
});

vi.mock('../../utils/economy/coins', () => ({
  adminListUsers: async () => h.users,
  setAuditBaseline: async (uid) => { h.actions.push(['baseline', uid]); },
  correctPlayerCoins: async (uid, n) => { h.actions.push(['correct', uid, n]); },
}));

const { default: CoinTracker } = await import('../../components/CoinTracker');
const { normalizeLine } = await import('../../utils/economy/coinAudit');
const { gambDayNumber } = await import('../../utils/economy/gamblingLedger');

let n = 0;
const line = (over = {}) => normalizeLine(`l${n++}`, {
  uid: 'u1', name: 'Ann', source: 'slots', amount: -100, stake: 100, detail: '',
  at: { toMillis: () => Date.UTC(2026, 7, 12, 15, 4, 5) }, ...over,
});

beforeEach(() => {
  h.lines = []; h.users = []; h.pruned = 0; h.actions = [];
  h.audited = []; h.coverFrom = 0; h.complete = true;
  // The Fix and Baseline buttons confirm first; auto-accept so the test drives
  // the action rather than the dialog.
  window.confirm = () => true;
});

const body = () => document.body.textContent;

describe('the money view', () => {
  it('shows created, destroyed and the net minted', () => {
    h.lines = [
      line({ source: 'dailyBonus', amount: 1000, stake: 0 }),
      line({ source: 'shop', amount: -400, stake: 400 }),
    ];
    render(<CoinTracker />);
    const money = document.querySelector('.ct-money').textContent;
    expect(money).toContain('1,000');   // created
    expect(money).toContain('400');     // destroyed
    expect(money).toContain('+600');    // minted
  });

  it('DOES NOT count a marketplace trade as coins created', () => {
    // The failure this whole view is arranged to prevent: a busy trading day
    // reading as inflation. Both halves of a sale are on screen and the
    // economy has to come out flat.
    h.lines = [
      line({ uid: 'u1', source: 'marketBuy', amount: -50000, stake: 50000 }),
      line({ uid: 'u2', name: 'Bo', source: 'marketSale', amount: 50000, stake: 0 }),
    ];
    render(<CoinTracker />);
    const money = document.querySelector('.ct-money').textContent;
    expect(money).toMatch(/Net minted\D*0/);
    expect(money).toContain('50,000');  // ...but the movement is still shown
    expect(body()).toMatch(/held out/i);
  });

  it('says in words why transfers are held out', () => {
    // The number is only trustworthy if the reader knows what it excludes.
    h.lines = [line({ source: 'dailyBonus', amount: 100, stake: 0 })];
    render(<CoinTracker />);
    expect(body()).toMatch(/Minted is what the economy actually gained/i);
  });
});

describe('the sources view', () => {
  beforeEach(() => {
    h.lines = [
      line({ source: 'dailyBonus', amount: 100, stake: 0 }),
      line({ source: 'golf', amount: 45, stake: 0 }),
      line({ source: 'lootBox', amount: -2000, stake: 20000 }),
    ];
  });

  it('names every faucet and sink that moved', () => {
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Sources'));
    expect(body()).toContain('Daily Bonus');
    expect(body()).toContain('Golf');
    expect(body()).toContain('Loot Boxes');
  });

  it('keeps the house edge for anything staked, and omits it otherwise', () => {
    // The casino tracker's one genuinely useful number, kept. A daily bonus
    // has no edge, and printing 0.0% next to one would be a lie with a
    // decimal point on it.
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Sources'));
    const rows = [...document.querySelectorAll('.ct-row')].map(r => r.textContent);
    expect(rows.find(r => r.includes('Loot Boxes'))).toMatch(/edge/);
    expect(rows.find(r => r.includes('Daily Bonus'))).not.toMatch(/edge/);
  });

  it('narrows the feed to one source when a row is tapped', () => {
    const { container } = render(<CoinTracker />);
    fireEvent.click(screen.getByText('Sources'));
    fireEvent.click(screen.getByText('Loot Boxes'));
    expect(container.querySelectorAll('.ct-row:not(.ct-head)').length).toBe(1);
  });
});

describe('the feed and the players view', () => {
  it('shows a line per movement: who, source, stake and change', () => {
    h.lines = [line({ name: 'Ann', source: 'craps', amount: -250, stake: 250, detail: '3+4 = 7' })];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Feed'));
    expect(body()).toContain('Ann');
    expect(body()).toContain('Craps');
    expect(body()).toContain('250');
    expect(body()).toContain('3+4 = 7');
  });

  it('signs money in and money out differently', () => {
    h.lines = [line({ amount: 900, stake: 0, source: 'golf' }), line({ amount: -100 })];
    const { container } = render(<CoinTracker />);
    fireEvent.click(screen.getByText('Feed'));
    const cells = [...container.querySelectorAll('.ct-num')].map(c => c.textContent);
    expect(cells).toContain('+900');
    expect(cells).toContain('−100');
  });

  it('lists one row per player with what they earned and spent', () => {
    h.lines = [
      line({ uid: 'u1', name: 'Ann', source: 'golf', amount: 450, stake: 0 }),
      line({ uid: 'u2', name: 'Bo', source: 'shop', amount: -9000, stake: 9000 }),
    ];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Players'));
    expect(body()).toContain('Ann');
    expect(body()).toContain('9,000');
  });

  it('says so plainly when nothing has been logged', () => {
    render(<CoinTracker />);
    expect(body()).toMatch(/Nothing logged yet/i);
  });
});

describe('the balance audit', () => {
  const hour = 3600000;
  const at = (ms) => ({ toMillis: () => ms });
  const player = (over = {}) => ({
    uid: 'u1', displayName: 'Ann', coins: 1000,
    auditBase: 1000, auditAt: at(Date.now() - hour), ...over,
  });

  it('names a player holding coins their ledger cannot explain, and by how much', async () => {
    h.users = [player({ coins: 999000 })];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Audit every balance'));
    await waitFor(() => expect(body()).toContain('Ann'));
    expect(body()).toContain('999,000');   // has
    expect(body()).toContain('+998,000');  // gap
  });

  it('CORRECTS the balance when Fix is pressed', async () => {
    // The other half of what was asked for: spotting it is no use if putting
    // it right means going somewhere else to do it.
    h.users = [player({ coins: 999000 })];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Audit every balance'));
    await waitFor(() => expect(screen.getByText('Fix')).toBeTruthy());
    fireEvent.click(screen.getByText('Fix'));
    await waitFor(() => expect(h.actions).toContainEqual(['correct', 'u1', 1000]));
  });

  it('asks before moving somebody\'s coins', async () => {
    let asked = '';
    window.confirm = (m) => { asked = m; return false; };
    h.users = [player({ coins: 999000 })];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Audit every balance'));
    await waitFor(() => expect(screen.getByText('Fix')).toBeTruthy());
    fireEvent.click(screen.getByText('Fix'));
    expect(asked).toMatch(/999,000/);
    expect(h.actions, 'it moved coins without asking').toEqual([]);
  });

  it('shows an unbaselined player as unaudited, with a way to start', async () => {
    // Not a finding, and it must not read as one — every balance predates the
    // ledger, so flagging them would fill the screen with meaningless red.
    h.users = [player({ auditBase: undefined, auditAt: undefined })];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Audit every balance'));
    await waitFor(() => expect(screen.getByText('Baseline')).toBeTruthy());
    expect(body()).toMatch(/never baselined/i);
    expect(body()).toMatch(/is not a finding/i);
    fireEvent.click(screen.getByText('Baseline'));
    await waitFor(() => expect(h.actions).toContainEqual(['baseline', 'u1']));
  });

  it('says so when every balance adds up', async () => {
    h.users = [player()];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Audit every balance'));
    await waitFor(() => expect(body()).toMatch(/matches its ledger/i));
  });

  it('is honest that a gap is not proof', async () => {
    h.users = [player({ coins: 5000 })];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Audit every balance'));
    await waitFor(() => expect(body()).toMatch(/not proof/i));
  });

  /**
   * ── IT MUST NOT ADD UP THE FEED ───────────────────────────────────────────
   *
   * The audit was handed the same 400-line array the Feed tab renders. Its sum
   * is "baseline plus every line since", so every line older than that window
   * was missing from it and the player showed a gap the size of the shortfall
   * — with a Fix button beside it that sets a balance to the figure the audit
   * had just got wrong. That is not a tool reporting coins missing; it is the
   * thing that makes them missing, and it cannot be undone from the page.
   */
  describe('and the lines it adds up', () => {
    it('COME FROM ITS OWN READ, NOT THE FEED', async () => {
      /**
       * The feed holds nothing; the audit's read holds the 4,000 this player
       * actually earned. A build that summed the feed reports a −4,000 gap and
       * offers to take 4,000 coins off somebody who earned them.
       *
       * Sabotage: pass `all` to auditBalances instead of the fetched lines and
       * this fails.
       */
      h.lines = [];
      h.users = [player({ coins: 5000 })];
      // Dated AFTER the baseline, because a line from before it is already
      // inside the baseline and counting it again would invent a gap.
      h.audited = [line({
        uid: 'u1', source: 'golf', amount: 4000, stake: 0, at: at(Date.now() - 60000),
      })];
      render(<CoinTracker />);
      fireEvent.click(screen.getByText('Audit every balance'));
      await waitFor(() => expect(body()).toMatch(/matches its ledger/i));
      expect(body(), 'it offered to move coins it had mis-counted')
        .not.toContain('Fix');
    });

    it('WILL NOT JUDGE A BASELINE OLDER THAN THE READ REACHED', async () => {
      /**
       * The read got back to an hour ago; this baseline is a week old. Every
       * line in between is missing, so there is no honest expected balance —
       * and the only safe answer for a tool whose action is irreversible is to
       * say it cannot tell.
       *
       * Sabotage: drop the `coverFrom` guard from auditBalances and this
       * player is reported with a gap and a Fix button.
       */
      h.users = [player({ coins: 900000, auditAt: at(Date.now() - 7 * 24 * hour) })];
      h.coverFrom = Date.now() - hour;
      render(<CoinTracker />);
      fireEvent.click(screen.getByText('Audit every balance'));
      await waitFor(() => expect(body()).toMatch(/before the log reaches/i));
      expect(screen.queryByText('Fix'), 'it offered to correct a balance it could not compute')
        .toBeNull();
      expect(body(), 'no gap should be shown for a reading it does not have')
        .not.toContain('+899,000');
      // And the way out is offered, so the row is not a dead end.
      fireEvent.click(screen.getByText('Re-baseline'));
      await waitFor(() => expect(h.actions).toContainEqual(['baseline', 'u1']));
    });

    it('still audits a baseline the read DID reach', async () => {
      // The control: the guard must not swallow the finding it exists to keep
      // honest. Same shape as above with a baseline inside the covered range.
      h.users = [player({ coins: 900000, auditAt: at(Date.now() - hour) })];
      h.coverFrom = Date.now() - 2 * hour;
      render(<CoinTracker />);
      fireEvent.click(screen.getByText('Audit every balance'));
      await waitFor(() => expect(screen.getByText('Fix')).toBeTruthy());
      expect(body()).toContain('+899,000');
    });

    it('says so when the log is longer than it can read', async () => {
      // An admin has to know the difference between "everything adds up" and
      // "I could not see all of it".
      h.complete = false;
      h.coverFrom = Date.now() - hour;
      h.users = [player()];
      render(<CoinTracker />);
      fireEvent.click(screen.getByText('Audit every balance'));
      await waitFor(() => expect(body()).toMatch(/longer than this audit reads/i));
    });
  });
});

describe('the gambling ledger check', () => {
  it('names a player whose gambling coins moved further than their bets explain', async () => {
    h.lines = [line({ uid: 'u1', name: 'Ann', source: 'slots', amount: -100 })];
    h.users = [{ uid: 'u2', displayName: 'Mallory', gambDay: gambDayNumber(), gambNet: 750000 }];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Check the gambling ledger'));
    await waitFor(() => expect(body()).toContain('Mallory'));
    expect(body()).toContain('+750,000');
  });

  it('does not flag somebody whose coins came from golf', async () => {
    // Golf never touches gambNet, so a big golf day must not read as a gap.
    h.lines = [line({ uid: 'u1', name: 'Ann', source: 'golf', amount: 4500, stake: 0 })];
    h.users = [{ uid: 'u1', displayName: 'Ann', gambDay: gambDayNumber(), gambNet: 0 }];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Check the gambling ledger'));
    await waitFor(() => expect(body()).toMatch(/matches the bets they logged/i));
  });

  it('states its own scope next to every result, clean or not', () => {
    // A clean result means "the casino ledger adds up", not "nobody is
    // cheating" — and this page now shows a dozen sources the check cannot
    // see, which makes reading the smaller claim as the larger one much
    // easier than it used to be.
    h.users = [{ uid: 'u1', displayName: 'Ann', gambDay: gambDayNumber(), gambNet: 0 }];
    render(<CoinTracker />);
    fireEvent.click(screen.getByText('Check the gambling ledger'));
    return waitFor(() => {
      expect(body()).toMatch(/Slots, Craps, Roulette, Blackjack, Slots Mini\/Minor\/Major only/i);
      expect(body()).toMatch(/golf/i);
      expect(body()).toMatch(/marketplace/i);
    });
  });

  it('is honest on screen about what a line is worth', () => {
    render(<CoinTracker />);
    expect(body()).toMatch(/what a client/i);
  });
});
