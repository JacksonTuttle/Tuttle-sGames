/**
 * hostReadyUp.test.jsx — the host of a Golf, Five Crowns or Grand Prix room
 * readies up like everybody else.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "For the racing, five crowns and golf there is no ready up system even for
 * the host."
 *
 * Every one of those rooms carried a `ready` map, and a joiner sitting in the
 * waiting room had a button. The HOST did not. Their readiness was implicit
 * in pressing Start, and the gate they pressed it against —
 * `nonHostPlayers.every(...)` — exempted them by construction.
 *
 * Two things were wrong with that, and only the second is obvious. The first
 * is that the host was the one face in the room whose state nobody could
 * read, which is the same complaint ("it is hard to tell who is ready")
 * these three screens were given a ring and a pill for a fortnight ago. The
 * second is Grand Prix's gate: `(nonHostPlayers.length === 0 || allNonHostReady)`
 * meant a host racing only AI could start a grid with nothing readied at all.
 *
 * ── WHAT IS ASSERTED, AND WHERE ─────────────────────────────────────────────
 *
 * The screens themselves need a live Firestore room to render a lobby, so
 * the three cases that need one read the SOURCE and fail on the shapes that
 * were wrong. Everything that can be exercised for real — the button, the
 * gate, the sentence — is exercised for real.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import fs from 'node:fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'host' } } }));

const { default: ReadyUpButton } = await import('../../components/ReadyUpButton');
const { everyoneReady, waitingOn, waitingLabel } = await import('../../utils/social/lobbyReady');

const HOSTS = [
  'src/pages/games/golf/GolfHostGame.jsx',
  'src/pages/games/fivecrowns/FiveCrownsHostGame.jsx',
  'src/pages/games/grandPrix/GrandPrixHostGame.jsx',
];
const LOBBIES = [
  'src/pages/games/golf/GolfLobby.jsx',
  'src/pages/games/fivecrowns/FiveCrownsLobby.jsx',
  'src/pages/games/grandPrix/GrandPrixLobby.jsx',
];
const src = (f) => fs.readFileSync(f, 'utf8');

describe('the shared ready button', () => {
  it('SAYS WHICH STATE YOU ARE IN, not which button you are being offered', () => {
    /**
     * It was two classes swapped by the caller: a green "Ready Up" that
     * became an amber "Not Ready". Genuinely ambiguous — the amber one is
     * offering to un-ready you while LOOKING like the warning state of a
     * player who is not ready. One button, one state, and the word is the
     * answer rather than the instruction.
     */
    const { rerender, container } = render(<ReadyUpButton isReady={false} onToggle={() => {}} />);
    expect(screen.getByRole('button').textContent).toBe("I'm ready");
    expect(container.querySelector('.lobby-ready-btn.on'), 'unpressed, but drawn pressed').toBeNull();
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('false');

    rerender(<ReadyUpButton isReady onToggle={() => {}} />);
    expect(screen.getByRole('button').textContent).toBe("✓ You're ready");
    expect(container.querySelector('.lobby-ready-btn.on'), 'pressed, but not drawn pressed').toBeTruthy();
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('true');
  });

  it('TOGGLES, so a player who changed their mind is not stuck ready', () => {
    const onToggle = vi.fn();
    render(<ReadyUpButton isReady onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('AND THE STYLESHEET DRESSES THE PRESSED STATE', () => {
    // The half jsdom cannot see. Without a rule on `.on` the class is a hook
    // with nothing on the other end, and the toggle looks identical pressed.
    const css = src('src/pages/games/golf/css/Golf.css');
    const on = /\.lobby-ready-btn\.on \{[^}]*\}/.exec(css);
    expect(on, 'the pressed ready button has no style of its own').toBeTruthy();
    expect(on[0], 'the pressed state is not a fill').toMatch(/background/);
    expect(css, 'the two-button version came back').not.toMatch(/\.lobby-not-ready-btn/);
  });
});

describe('who the room waits for', () => {
  it('COUNTS THE HOST, which is the whole report', () => {
    /**
     * Sabotage: go back to `players.slice(1).every(...)` and this fails —
     * a room where only the host is unready reported itself ready to go.
     */
    const players = [{ uid: 'host', name: 'Jackson T' }, { uid: 'a', name: 'Brayden A' }];
    expect(everyoneReady(players, { a: true }), 'an unready host counted as ready').toBe(false);
    expect(everyoneReady(players, { host: true, a: true })).toBe(true);
    expect(waitingOn(players, { a: true }).map(p => p.uid)).toEqual(['host']);
    expect(waitingLabel(players, { a: true })).toMatch(/Jackson/);
  });

  it('REFUSES AN EMPTY ROOM, where `every` would otherwise say yes', () => {
    // A lobby with nobody in it is not ready to start, and `[].every(...)`
    // is true — which is how a vacuous gate gets written by accident.
    expect(everyoneReady([], {})).toBe(false);
    expect(everyoneReady(undefined, {})).toBe(false);
  });

  it('TREATS A HOST RACING ONLY AI AS SOMEBODY WHO MUST READY UP', () => {
    // Grand Prix's gate short-circuited when nobody else had joined, so a
    // solo-vs-AI grid could start with nothing readied at all. The host is
    // the whole of `players` there, so the rule is simply the same rule.
    const soloHost = [{ uid: 'host', name: 'Jackson T' }];
    expect(everyoneReady(soloHost, {}), 'a solo host was waved through').toBe(false);
    expect(everyoneReady(soloHost, { host: true })).toBe(true);
  });
});

describe('all three host screens, and all three waiting rooms', () => {
  it('GIVE THE HOST THE BUTTON, and gate Start on everybody', () => {
    /**
     * These render nothing without a live room, so this reads them. Each
     * expectation is one of the shapes that was actually wrong, named so a
     * failure says which screen regressed rather than just "no match".
     */
    for (const f of HOSTS) {
      const s = src(f);
      expect(s, `${f} does not render the shared ready button`).toContain('<ReadyUpButton');
      expect(s, `${f} still exempts the host from the ready gate`)
        .not.toMatch(/nonHostPlayers/);
      expect(s, `${f} does not gate Start on everybody`).toContain('everyoneReady(players, ready)');
      /**
       * The gate with NOTHING ELSE IN IT. Grand Prix's old one carried an
       * escape — `(nonHostPlayers.length === 0 || allNonHostReady)` — so a
       * host racing only AI skipped the gate entirely. Any `||` back in this
       * line is that escape returning under a new name, and `everyoneReady`
       * being present somewhere in the file would not notice.
       */
      const gate = /const canStart = [^;]+;/.exec(s);
      expect(gate, `${f} has no canStart gate to read`).toBeTruthy();
      expect(gate[0], `${f} has an escape hatch in its start gate`).not.toContain('||');
      expect(gate[0], `${f} does not require everybody ready`).toMatch(/allReady/);
      expect(s, `${f} does not say how many it is waiting on`).toMatch(/Waiting on \$\{/);
      // Born ready would put the host's own button in its pressed state
      // before they had touched it.
      expect(s, `${f} still seeds the host as ready at room creation`)
        .not.toMatch(/ready: \{ \[user\.uid\]: true \}/);
    }
  });

  it('AND ALL SIX SCREENS USE THE ONE BUTTON, so the wording cannot drift', () => {
    // The waiting SENTENCE was written out in three files and drifted; that
    // is what lobbyReady.js was created to stop. Two spellings of the ready
    // button already existed before this ("Ready Up" here, "I'm ready" in
    // Word Hunt), so adding three more by hand was the same mistake queued up.
    for (const f of [...HOSTS, ...LOBBIES]) {
      const s = src(f);
      expect(s, `${f} does not import the shared button`).toContain('ReadyUpButton');
      expect(s, `${f} still writes its own ready button`).not.toMatch(/'Ready Up'/);
    }
  });
});
