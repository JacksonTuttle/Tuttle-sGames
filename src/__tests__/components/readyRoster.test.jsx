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
    const rule = (sel) => {
      const m = new RegExp(sel.replace(/[.\s]/g, c => (c === '.' ? '\\.' : '\\s+')) + '\\s*\\{([^}]*)\\}').exec(css);
      return m ? m[1] : '';
    };
    expect(rule('.wh-friends-player.ready .wh-friends-face'), 'no ring on a ready face').toMatch(/box-shadow/);
    expect(rule('.wh-friends-player.waiting .wh-friends-face'), 'a waiting face is not dimmed').toMatch(/opacity/);
    expect(rule('.wh-ready-pip.on'), 'the ready pill has no fill').toMatch(/background/);
    expect(rule('.wh-ready-pip.off'), 'the waiting pill has no outline').toMatch(/border/);
  });
});
