/**
 * joinEntryPoint.test.jsx — there is exactly one Join a Game.
 *
 * Three separate join buttons meant a friend saying "join my game, code
 * ABC123" left you picking the game yourself, and picking wrong just said
 * "Room not found" — the code was fine, the door was. This guards the fix:
 * one entry point on the Games page, and nothing that quietly re-adds a
 * per-game one next to it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { GAME_INFO } from '../../utils/gameInfo';

const gamesPage = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');
const app = fs.readFileSync('src/App.jsx', 'utf8');
const joinAny = fs.readFileSync('src/pages/games/JoinAnyGame.jsx', 'utf8');

describe('the Games page', () => {
  it('sends players to the shared join screen', () => {
    expect(gamesPage).toContain("navigate('/join-game')");
  });

  it('offers no per-game join button', () => {
    const perGame = Object.values(GAME_INFO)
      .map(i => `${i.route}/join`)
      .filter(route => gamesPage.includes(route));
    expect(perGame, `per-game join buttons are back: ${perGame.join(', ')}`).toEqual([]);
  });
});

describe('the join route', () => {
  it('is registered and signed-in only', () => {
    expect(app).toContain('path="/join-game"');
    expect(app).toContain('<JoinAnyGame />');
    // Sits inside ProtectedRoute — joining writes you into the players array.
    const protectedStart = app.indexOf('<ProtectedRoute />');
    expect(protectedStart).toBeGreaterThan(-1);
    expect(app.indexOf('path="/join-game"')).toBeGreaterThan(protectedStart);
  });

  it('keeps each game its own join route for shared links', () => {
    // JoinByLinkPage and old shared URLs still land on /golf/join etc.
    for (const info of Object.values(GAME_INFO)) {
      expect(app, `${info.route}/join went missing`).toContain(`path="${info.route}/join"`);
    }
  });

  it('checks the game is switched on before adding you to the room', () => {
    // Without this, joining a disabled game would write you into the room and
    // then bounce you home from its GameGate with nothing said.
    expect(joinAny).toContain('gameAvailable');
    expect(joinAny).toContain('HIDDEN_FOR_NON_ADMIN');
  });
});
