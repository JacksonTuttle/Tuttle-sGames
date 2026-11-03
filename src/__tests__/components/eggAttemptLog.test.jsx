/**
 * eggAttemptLog.test.jsx — the admin panel that answers "has anybody been
 * trying?"
 *
 * The panel's job is to be READ CORRECTLY, which for an admin tool is a
 * different thing from being correct. Two near misses and a win must not look
 * alike, a number the browser chose must not be presented as a measurement,
 * and a row for a deleted account must still say somebody tried.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import fs from 'node:fs';

const h = vi.hoisted(() => ({ result: null, throws: false, calls: 0, crown: null, crownThrows: false }));

vi.mock('../../utils/eggAttemptAudit', () => ({
  EGG_ATTEMPT_CAP: 60,
  EGG_STEP_LABEL: { 1: 'Step 1 — Roulette', 2: 'Step 2 — Friends', 3: 'Found it' },
  listEggAttempts: async () => {
    h.calls += 1;
    if (h.throws) throw new Error('permission-denied');
    return h.result;
  },
  readEggCrown: async () => {
    if (h.crownThrows) throw new Error('permission-denied');
    return h.crown;
  },
}));

const { default: EggAttemptLog } = await import('../../components/EggAttemptLog');

const rows = (...r) => ({ rows: r, total: r.length, capped: false });

beforeEach(() => {
  h.calls = 0; h.throws = false; h.crown = null; h.crownThrows = false;
  h.result = rows(
    { uid: 'aaaaaaaa1', name: 'Dad', best: 3, tries: 2, at: Date.parse('2026-10-20T18:00:00Z') },
    { uid: 'bbbbbbbb2', name: 'Casey', best: 2, tries: 1, at: Date.parse('2026-10-19T18:00:00Z') },
  );
});

const press = (name) => act(() => {
  fireEvent.click(screen.getByRole('button', { name }));
});

const load = async () => {
  await press(/load hunters/i);
  await waitFor(() => expect(screen.getByText('Dad')).toBeTruthy());
};

describe('before it is asked', () => {
  it('READS NOTHING ON MOUNT', async () => {
    /**
     * Settings is the screen an admin opens for every other reason in the app
     * — the error log, the coin tracker, the per-player buttons — and this is
     * a whole-collection read plus a profile read per row. Mounting it eagerly
     * would bill every one of those visits for a panel nobody opened.
     *
     * Sabotage: load it from a useEffect instead of the button and this fails.
     */
    render(<EggAttemptLog />);
    // Flush anything an effect might have started.
    await act(async () => {});
    expect(h.calls, 'the panel read the collection without being asked').toBe(0);
    expect(screen.getByRole('button', { name: /load hunters/i })).toBeTruthy();
  });
});

describe('what it shows', () => {
  it('names each hunter and HOW FAR THEY ACTUALLY GOT', async () => {
    render(<EggAttemptLog />);
    await load();
    expect(screen.getByText(/Found it/)).toBeTruthy();
    expect(screen.getByText(/Step 2/)).toBeTruthy();
    expect(screen.getByText('Casey')).toBeTruthy();
  });

  it('DOES NOT PAINT A NEAR MISS THE SAME AS A WIN', async () => {
    /**
     * The one way this panel could mislead at a glance. Step 2 is somebody who
     * did not find it; the finish is somebody who was paid ten billion coins.
     * Green is reserved for the second.
     *
     * Measured off the colour because that is the whole claim — the labels
     * already differ, so a test on the text would pass with the colours
     * identical.
     */
    render(<EggAttemptLog />);
    await load();
    const colourOf = (text) => {
      const el = [...document.querySelectorAll('span')].find((s) => s.textContent === text);
      return el.style.color;
    };
    const won = colourOf('Found it');
    const nearly = colourOf('Step 2 — Friends');
    expect(won, 'the finish is not coloured at all').toBeTruthy();
    expect(nearly, 'a near miss is painted the same as a win').not.toBe(won);
  });

  it('shows a deleted account by its uid rather than dropping the row', async () => {
    // The row is still a true statement about somebody who tried. It is also
    // what a name that failed to load looks like, and losing those silently
    // would make the panel quietly incomplete.
    h.result = rows({ uid: 'deadbeef99', name: '', best: 1, tries: 7, at: 0 });
    render(<EggAttemptLog />);
    await press(/load hunters/i);
    await waitFor(() => expect(screen.getByText('deadbeef')).toBeTruthy());
    expect(screen.getByText(/7 runs/)).toBeTruthy();
  });

  it('says plainly that nothing here was refereed', async () => {
    /**
     * CoinTracker's rule, applied here: "an admin tool that looks more certain
     * than it is, is worse than no tool." `best` is a number a phone chose,
     * and the panel has to say so or it reads as a measurement.
     */
    render(<EggAttemptLog />);
    await load();
    expect(document.body.textContent).toMatch(/phone|refereed/i);
  });

  it('and says so when there is nobody to show', async () => {
    h.result = rows();
    render(<EggAttemptLog />);
    await press(/load hunters/i);
    await waitFor(() => expect(document.body.textContent).toMatch(/nobody has got a step in/i));
  });
});

describe('who holds the crown', () => {
  it('NAMES THE FIRST FINDER, which is the thing the owner will look for', async () => {
    h.crown = { uid: 'aaaa1', name: 'Charlotte', at: Date.parse('2026-11-03T18:00:00Z') };
    render(<EggAttemptLog />);
    await load();
    expect(document.body.textContent).toMatch(/Charlotte found it first/i);
  });

  it('says nothing at all while the prize is still on the table', async () => {
    // A line reading "nobody has found it first" on a panel about people who
    // have not found it is noise. Absent is the right empty state.
    h.crown = null;
    render(<EggAttemptLog />);
    await load();
    expect(document.body.textContent).not.toMatch(/found it first/i);
  });

  it('AND A CROWN THAT CANNOT BE READ DOES NOT COST THE LIST', async () => {
    /**
     * The crown is garnish; the list is the panel. They are separate awaits
     * for exactly this reason — the first version called readEggCrown()
     * inside the same try as the list, and an undefined export took the whole
     * panel down to a spinner that never resolved. Which is how this case
     * came to exist.
     */
    h.crownThrows = true;
    render(<EggAttemptLog />);
    await load();
    expect(screen.getByText('Dad')).toBeTruthy();
  });
});

describe('when the read is refused', () => {
  it('SAYS SO, and says it might be the rules', async () => {
    // The read rule is isAdminEmail(). A non-admin who somehow reached this
    // panel gets a permission error, and so does a phone on a plane — the
    // message has to cover both rather than guess.
    h.throws = true;
    render(<EggAttemptLog />);
    await press(/load hunters/i);
    await waitFor(() => expect(document.body.textContent).toMatch(/could not read it/i));
    expect(document.body.textContent).toMatch(/rules/i);
  });
});

describe('where it is rendered', () => {
  it('IS BEHIND THE ADMIN CHECK IN SETTINGS, like the panels either side', () => {
    // "Only for admin to see." The rule is the control; this is the half that
    // stops it being on a player's screen at all.
    const page = fs.readFileSync('src/pages/SettingsPage.jsx', 'utf8');
    expect(page, 'the panel is rendered to everybody').toContain('{admin && <EggAttemptLog />}');
  });
});
