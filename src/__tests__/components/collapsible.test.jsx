/**
 * collapsible.test.jsx — the fold-away panels on the Games page.
 *
 * ── WHAT IS ACTUALLY AT RISK ────────────────────────────────────────────────
 *
 * Not that it opens and shuts. Two things:
 *
 *   A FOLD THAT SPRINGS BACK. If the choice is not remembered, folding is more
 *   work than scrolling past, and the feature is worse than not having it.
 *
 *   A FOLD THAT HIDES MONEY. Tuttle's Challenges pay loot boxes. A collapsed
 *   card that says nothing would quietly bury a box somebody had earned —
 *   tidier screen, worse off player, and they would never know.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

const Collapsible = (await import('../../components/Collapsible')).default;

const click = async (el) => { await act(async () => { fireEvent.click(el); }); };
const body = () => document.querySelector('.clps-body');

beforeEach(() => { try { localStorage.clear(); } catch { /* ignore */ } });

describe('a collapsible panel', () => {
  it('opens and shuts, and unmounts what it hides', async () => {
    render(
      <Collapsible id="x" title="Panel"><p>the contents</p></Collapsible>,
    );
    expect(screen.getByText('the contents')).toBeTruthy();
    await click(screen.getByRole('button', { name: /Panel/ }));
    expect(screen.queryByText('the contents'),
      'the body was only visually hidden, so it is still costing layout and work')
      .toBe(null);
    expect(body()).toBe(null);
  });

  it('REMEMBERS THE CHOICE ACROSS VISITS', async () => {
    // The whole point. A panel that reopens itself every launch means folding
    // it again every launch, which is more work than the scrolling it saves.
    const { unmount } = render(
      <Collapsible id="x" title="Panel"><p>the contents</p></Collapsible>,
    );
    await click(screen.getByRole('button', { name: /Panel/ }));
    unmount();

    render(<Collapsible id="x" title="Panel"><p>the contents</p></Collapsible>);
    expect(screen.queryByText('the contents'),
      'the panel sprang back open on the next visit').toBe(null);
  });

  it('and remembers each panel separately', async () => {
    render(<Collapsible id="a" title="Alpha"><p>a body</p></Collapsible>);
    await click(screen.getByRole('button', { name: /Alpha/ }));
    render(<Collapsible id="b" title="Beta"><p>b body</p></Collapsible>);
    expect(screen.getByText('b body'),
      'folding one panel folded an unrelated one').toBeTruthy();
  });

  it('SHOWS ITS SUMMARY ONLY WHEN FOLDED', async () => {
    // Open, the summary is noise beside the thing it summarises.
    render(
      <Collapsible id="x" title="Panel" summary="2 to claim"><p>body</p></Collapsible>,
    );
    expect(screen.queryByText('2 to claim')).toBe(null);
    await click(screen.getByRole('button', { name: /Panel/ }));
    expect(screen.getByText('2 to claim'),
      'folded, the panel says nothing about what it is hiding').toBeTruthy();
  });

  it('SURVIVES STORAGE IT CANNOT READ', () => {
    /**
     * Safari in private mode throws on localStorage rather than returning
     * null. A Games page that white-screens because it could not remember a
     * chevron would be a spectacularly bad trade — so unreadable means open,
     * the state that hides nothing.
     */
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('private mode');
    });
    expect(() => render(<Collapsible id="x" title="P"><p>shown</p></Collapsible>))
      .not.toThrow();
    expect(screen.getByText('shown')).toBeTruthy();
    spy.mockRestore();
  });

  it('and survives storage it cannot WRITE', async () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    render(<Collapsible id="x" title="P"><p>shown</p></Collapsible>);
    await act(async () => {
      expect(() => fireEvent.click(screen.getByRole('button', { name: /P/ })))
        .not.toThrow();
    });
    // It still folded for this session, it just could not write it down.
    expect(screen.queryByText('shown')).toBe(null);
    spy.mockRestore();
  });

  it('says whether it is open, for a screen reader', async () => {
    render(<Collapsible id="x" title="Panel"><p>body</p></Collapsible>);
    const head = screen.getByRole('button', { name: /Panel/ });
    expect(head.getAttribute('aria-expanded')).toBe('true');
    await click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');
  });
});
