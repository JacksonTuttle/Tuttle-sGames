/**
 * useVersusWinReport.test.jsx — one report per round, and only for a win.
 *
 * A reveal re-renders on every snapshot for as long as people sit reading it,
 * so the dangerous failure here is not a missed report but a repeated one: a
 * bump per render would finish "Beat a real person 5 times" on a single
 * round. Cases: it fires once on a win however many renders follow; it fires
 * again for the NEXT round; it never fires on a loss; and it waits for the
 * standings to be final rather than reporting whoever is ahead mid-tally.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { useVersusWinReport } from '../../hooks/useVersusWinReport';

function Room(props) { useVersusWinReport(props); return null; }

describe('useVersusWinReport', () => {
  it('REPORTS A WIN ONCE, however many times the reveal re-renders', () => {
    // A FRESH `report` EACH RENDER, which is what a live reveal does: the
    // screen rebuilds the standings from every snapshot, so the callback and
    // the `won` it was computed from are new objects each time. Passing the
    // SAME props would not re-run the effect at all, and this case would pass
    // with the guard deleted - which is what the first version of it did.
    const report = vi.fn();
    const draw = (n) => <Room ready roundKey={100} won report={() => report(n)} />;
    const { rerender } = render(draw(1));
    rerender(draw(2));
    rerender(draw(3));
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('REPORTS AGAIN FOR THE NEXT ROUND', () => {
    const report = vi.fn();
    const { rerender } = render(<Room ready roundKey={100} won report={report} />);
    rerender(<Room ready roundKey={200} won report={report} />);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('NEVER REPORTS A ROUND I DID NOT WIN, and that round stays answered', () => {
    const report = vi.fn();
    const { rerender } = render(<Room ready roundKey={100} won={false} report={report} />);
    rerender(<Room ready roundKey={100} won={false} report={report} />);
    // Even if the standings wobble to "won" on a later render of the SAME
    // round, it has already been decided - no second bite.
    rerender(<Room ready roundKey={100} won report={report} />);
    expect(report).not.toHaveBeenCalled();
  });

  it('WAITS FOR THE STANDINGS TO BE FINAL - a mid-tally leader is not a winner', () => {
    const report = vi.fn();
    const { rerender } = render(<Room ready={false} roundKey={100} won report={report} />);
    expect(report).not.toHaveBeenCalled();
    rerender(<Room ready roundKey={100} won report={report} />);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a round', () => {
    const report = vi.fn();
    render(<Room ready roundKey={null} won report={report} />);
    expect(report).not.toHaveBeenCalled();
  });
});
