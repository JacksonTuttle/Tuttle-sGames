/**
 * bestWordBoard.test.jsx — the board with the longest word traced on it, and
 * WHERE it appears: for fun and with friends, never on the daily.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'node:fs';
import BestWordBoard from '../../../pages/games/wordHunt/components/BestWordBoard';

const BOARD = ['T', 'R', 'A', 'I', 'X', 'X', 'X', 'L', 'X', 'X', 'S', 'X', 'X', 'X', 'X', 'X'];
const BEST = { word: 'TRAILS', path: [0, 1, 2, 3, 7, 10], points: 1400 };

describe('the card', () => {
  it('LIGHTS THE WORD\'S TILES AND ONLY THOSE, and draws the line through them', () => {
    const { container } = render(<BestWordBoard board={BOARD} best={BEST} found />);
    const tiles = [...container.querySelectorAll('.wh-tile')];
    expect(tiles).toHaveLength(16);
    const lit = tiles.map((t, i) => (t.classList.contains('selected') ? i : -1)).filter(i => i >= 0);
    expect(lit).toEqual([0, 1, 2, 3, 7, 10]);
    // The same geometry the live trace uses: 100 units a tile, centred at 50.
    const line = container.querySelector('polyline');
    expect(line.getAttribute('points')).toBe('50,50 150,50 250,50 350,50 350,150 250,250');
  });

  it('names the word and its points', () => {
    const { container } = render(<BestWordBoard board={BOARD} best={BEST} found={false} />);
    expect(container.querySelector('.wh-best-word').textContent).toMatch(/TRAILS/);
    expect(container.querySelector('.wh-best-word').textContent).toMatch(/\+1400/);
  });

  it('says whether you got it, on a solo board', () => {
    expect(render(<BestWordBoard board={BOARD} best={BEST} found />).container.textContent).toMatch(/You found it/);
    expect(render(<BestWordBoard board={BOARD} best={BEST} found={false} />).container.textContent).toMatch(/You missed this one/);
  });

  it('says who got it, in a room', () => {
    expect(render(<BestWordBoard board={BOARD} best={BEST} foundBy={['Ann', 'Bo']} />).container.textContent)
      .toMatch(/Found by Ann & Bo/);
    expect(render(<BestWordBoard board={BOARD} best={BEST} foundBy={[]} />).container.textContent)
      .toMatch(/Nobody found it/);
  });

  it('is the live grid, shrunk — same classes, so it takes the skin', () => {
    const { container } = render(<BestWordBoard board={BOARD} best={BEST} skin="board_night" found />);
    const grid = container.querySelector('.wh-grid.wh-grid-best');
    expect(grid).not.toBeNull();
    expect(grid.querySelector('.wh-path-svg')).not.toBeNull();
  });

  it('renders nothing without a word', () => {
    expect(render(<BestWordBoard board={BOARD} best={null} />).container.innerHTML).toBe('');
  });
});

describe('where it appears', () => {
  const solo = fs.readFileSync('src/pages/games/wordHunt/WordHuntGame.jsx', 'utf8');
  const room = fs.readFileSync('src/pages/games/wordHunt/WordHuntFriendsGame.jsx', 'utf8');

  it('ON THE FOR-FUN RESULTS, AND NOT THE DAILY', () => {
    // The daily board is the same for everybody all day. Its best word shown
    // to the first finisher is handed to everyone who plays after them.
    expect(solo).toMatch(/\{mode === 'fun' && best && \(\s*<BestWordBoard/);
    expect(solo).toMatch(/bootState === 'results' && mode === 'fun' && board && dict \? longestWord/);
    // Exactly one mount, and it is the gated one.
    expect((solo.match(/<BestWordBoard/g) || []).length).toBe(1);
  });

  it('on the room reveal, once it has finished playing', () => {
    expect(room).toMatch(/\{atEnd && \(\s*<>\s*\{best && \(\s*<BestWordBoard/);
    expect(room).toMatch(/room\?\.phase === 'reveal' && board && dict \? longestWord/);
  });

  it('tells the room who found it from this round\'s entries', () => {
    expect(room).toMatch(/foundBy=\{roundEntries/);
  });
});
