/**
 * lobbyReadyLook.test.jsx — the Golf, Five Crowns and Grand Prix lobbies read
 * "who is ready" the way Word Hunt does.
 *
 * ── THE REPORT, AND WHAT IT WAS REALLY ABOUT ───────────────────────────────
 *
 * "Five Crowns, Golf the card game, and racing should all have the similar
 * look / ready-up system like how it is in Word Hunt."
 *
 * The ready-up SYSTEM was already in all three: a `ready` map on the room,
 * every member allowed by the rules to write their own entry, and the host's
 * Start gated on it. So this is about the LOOK, and the look is not a matter
 * of taste — it is the fix for a report Word Hunt had and these three did not
 * get: "in the lobbies it is hard to tell who is ready and who is not."
 *
 * Word Hunt's answer was that a coloured caption is not enough. Four faces in
 * a row look identical at arm's length and the caption is the smallest text on
 * the screen, so readiness moved onto the FACE — a ring when ready, dimmed and
 * desaturated when not — with the pill kept as the label for anyone who cannot
 * see green. These three kept the caption alone.
 *
 * ── WHAT IS ASSERTED ────────────────────────────────────────────────────────
 *
 * The state CLASS on the row and on the face, not the colour: colour lives in
 * a stylesheet jsdom does not apply, and asserting the class is asserting the
 * hook the stylesheet hangs on. The stylesheet's half is checked by reading it
 * back, which is what stops the class being decoration.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'node:fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'host' } } }));
vi.mock('../../components/PlayerAvatar', () => ({
  // The real one always carries this class, which is what the ring hangs on.
  default: () => <span className="golf-player-avatar" />,
}));
vi.mock('../../hooks/useWinStreaks', () => ({ useWinStreaks: () => ({}) }));
vi.mock('../../hooks/useFriendStatus', () => ({
  useFriendStatus: () => ({ friendUids: ['a', 'b'], pendingUids: new Set() }),
}));
vi.mock('../../hooks/useGuestFlags', () => ({ useGuestFlags: () => ({}) }));
vi.mock('../../utils/social/friends', () => ({ sendFriendRequest: vi.fn() }));

const { default: LobbyPlayerList } = await import('../../components/LobbyPlayerList');

const players = [
  { uid: 'host', name: 'Jackson T' },
  { uid: 'a', name: 'Brayden A' },
  { uid: 'b', name: 'Lillian J' },
];
const show = (ready) => render(
  <LobbyPlayerList players={players} numAI={0} currentUid="host" ready={ready} />,
).container;

const rowFor = (c, uid) => [...c.querySelectorAll('.golf-player-item')]
  .find(r => r.textContent.includes(uid === 'a' ? 'Brayden' : uid === 'b' ? 'Lillian' : 'Jackson'));

describe('a lobby roster shows readiness on the face', () => {
  it('MARKS A READY PLAYER AND A WAITING ONE DIFFERENTLY', () => {
    /**
     * Sabotage: drop the state class from the row and this fails — which is
     * what these three lobbies shipped, with the pill as the only signal.
     */
    const c = show({ a: true });
    expect(rowFor(c, 'a').className, 'a ready player is not marked ready')
      .toMatch(/\bready\b/);
    expect(rowFor(c, 'b').className, 'a waiting player is not marked waiting')
      .toMatch(/\bwaiting\b/);
  });

  it('HANGS THE RING ON THE AVATAR ITSELF, with no wrapper in between', () => {
    // It had a wrapper span and a rule of its own to carry a ring the avatar
    // could already carry — which cost bytes in the entry chunk for nothing.
    const c = show({ a: true });
    expect(rowFor(c, 'a').querySelector('.golf-player-avatar'), 'no face to ring')
      .toBeTruthy();
    expect(c.querySelector('.lobby-face'), 'the redundant wrapper came back').toBeNull();
  });

  it('KEEPS THE PILL AS THE LABEL, for anyone who cannot see green', () => {
    // Colour alone was the first mistake in Word Hunt. The ring is the glance;
    // the word is the answer.
    const c = show({ a: true });
    expect(rowFor(c, 'a').querySelector('.lobby-ready-pip.on')).toBeTruthy();
    expect(rowFor(c, 'b').querySelector('.lobby-ready-pip.off')).toBeTruthy();
  });

  it('GIVES THE HOST A PILL TOO, because the host readies up now', () => {
    /**
     * ── THIS CASE USED TO ASSERT THE OPPOSITE ─────────────────────────────
     *
     * It read "GIVES THE HOST NO READY PILL, because their Start is their
     * ready", on the argument that a "Not ready" pill the host could never
     * clear would make the lobby look stuck to the one person who could
     * unstick it. That was correct for as long as the host had no button.
     *
     * "For the racing, five crowns and golf there is no ready up system even
     * for the host." They have one now (ReadyUpButton), so the pill IS
     * clearable, and leaving it off would make the host the only face in the
     * room whose state nobody could read — including the host, who would be
     * pressing a button with nothing anywhere confirming it had landed.
     *
     * The HOST badge stays beside it, exactly as Word Hunt has always drawn
     * it: the badge says who runs the room, the pill says whether they are
     * ready, and they are different questions.
     */
    const c = show({ host: true, a: true });
    expect(rowFor(c, 'host').querySelector('.lobby-ready-pip.on'),
      'the host has no readiness anywhere on their row').toBeTruthy();
    expect(rowFor(c, 'host').textContent, 'the HOST badge was dropped').toMatch(/Host/);
    expect(rowFor(c, 'host').className, 'a ready host is not marked ready').toMatch(/\bready\b/);

    // And an un-readied host is dimmed like anybody else, which is the whole
    // point: the roster has to answer "are we waiting on the host?".
    const c2 = show({ a: true });
    expect(rowFor(c2, 'host').querySelector('.lobby-ready-pip.off'),
      'a host who has not readied looks ready').toBeTruthy();
    expect(rowFor(c2, 'host').className).toMatch(/\bwaiting\b/);
  });

  it('AND THE STYLESHEET ACTUALLY DRESSES THOSE CLASSES', () => {
    /**
     * The half jsdom cannot see. Without this the classes above are a hook
     * with nothing on the other end — which is a test that passes while the
     * screen looks exactly as it did before.
     */
    const css = fs.readFileSync('src/pages/games/golf/css/Golf.css', 'utf8');
    expect(css, 'a ready face has no ring')
      .toMatch(/\.golf-player-item\.ready \.golf-player-avatar/);
    expect(css, 'a waiting face is not dimmed')
      .toMatch(/\.golf-player-item\.waiting \.golf-player-avatar/);
    expect(css, 'the ready pill has no style').toMatch(/\.lobby-ready-pip\.on/);
    expect(css, 'the not-ready pill has no style').toMatch(/\.lobby-ready-pip\.off/);
    // The ring is the glance, so it has to be a ring rather than a tint.
    const ring = /\.golf-player-item\.ready \.golf-player-avatar \{[^}]*\}/.exec(css);
    expect(ring[0], 'the ready state is a colour change rather than a ring')
      .toMatch(/box-shadow/);
  });
});
