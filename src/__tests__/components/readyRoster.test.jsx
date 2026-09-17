/**
 * readyRoster.test.jsx — who is ready in a Word Hunt lobby is on the face.
 *
 * "It is hard to tell who is ready and who is not." The old roster said so in
 * a seven-pixel caption. The new one puts a state class on each player, which
 * the stylesheet turns into a green ring or a dimmed face, and a pill with a
 * background. jsdom cannot see the ring, so this pins the two halves the
 * picture depends on: the class the row carries, and the rule in the
 * stylesheet that draws from it. Remove either and the lobby is back to four
 * identical faces while the caption still reads "ready".
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../components/PlayerAvatar', () => ({ default: ({ name }) => <i className="golf-player-avatar">{name[0]}</i> }));

const { default: ReadyRoster } = await import('../../pages/games/wordHunt/components/ReadyRoster');
const css = fs.readFileSync('src/pages/games/wordHunt/css/WordHuntFriends.css', 'utf8');

const players = [{ uid: 'a', name: 'Jackson' }, { uid: 'b', name: 'Brayden' }];

describe('the roster', () => {
  it('MARKS EACH FACE READY OR WAITING, and says which in words', () => {
    const { container } = render(<ReadyRoster players={players} ready={{ a: true }} hostUid="a" />);
    const rows = [...container.querySelectorAll('.wh-friends-player')];
    expect(rows.map(r => r.className)).toEqual(['wh-friends-player ready', 'wh-friends-player waiting']);
    expect(rows[0].querySelector('.wh-ready-pip').className).toBe('wh-ready-pip on');
    expect(rows[0].textContent).toMatch(/ready/i);
    expect(rows[1].querySelector('.wh-ready-pip').className).toBe('wh-ready-pip off');
    expect(rows[1].textContent).toMatch(/not ready/i);
    expect(rows[0].textContent).toContain('HOST');
    expect(rows[1].textContent).not.toContain('HOST');
  });

  it('wraps the avatar in the face the ring is drawn on', () => {
    const { container } = render(<ReadyRoster players={players} ready={{}} />);
    expect(container.querySelectorAll('.wh-friends-face .golf-player-avatar').length).toBe(2);
  });

  it('AND THE STYLESHEET DRAWS FROM THOSE CLASSES: a ring for ready, dimming for waiting', () => {
    // The selector may sit in a comma list with the final-table's twin.
    const rule = (sel) => {
      const esc = sel.replace(/[.\s]/g, c => (c === '.' ? '\\.' : '\\s+'));
      const m = new RegExp('[^{}]*' + esc + '[^{]*\\{([^}]*)\\}').exec(css);
      return m ? m[1] : '';
    };
    expect(rule('.wh-friends-player.ready .wh-friends-face'), 'no ring on a ready face').toMatch(/box-shadow/);
    expect(rule('.wh-friends-player.waiting .wh-friends-face'), 'a waiting face is not dimmed').toMatch(/opacity/);
    expect(rule('.wh-ready-pip.on'), 'the ready pill has no fill').toMatch(/background/);
    expect(rule('.wh-ready-pip.off'), 'the waiting pill has no outline').toMatch(/border/);
    expect(rule('.wh-final-row.ready .wh-friends-face'), 'the results table has no ring').toMatch(/box-shadow/);
    expect(rule('.wh-final-row.waiting .wh-friends-face'), 'the results table does not dim').toMatch(/opacity/);
  });

  it('AND THE RESULTS TABLE USES THE SAME FACE AND PILL', () => {
    // The second report was the reveal screen, not the lobby. The final
    // table is its own component now (it moved out of the screen when that
    // file crossed its size ceiling) and still needs a live room's data, so
    // this reads the source: every final row carries the state class and
    // renders the shared face and pill.
    const src = fs.readFileSync('src/pages/games/wordHunt/components/FinalTable.jsx', 'utf8');
    expect(src).toMatch(/className=\{`wh-final-row \$\{ready\[r\.uid\] \? 'ready' : 'waiting'\}`\}/);
    const finalRow = src.slice(src.indexOf('wh-final-row'), src.indexOf('wh-final-count'));
    expect(finalRow).toMatch(/<ReadyFace /);
    expect(finalRow).toMatch(/<ReadyPill /);
  });
});
