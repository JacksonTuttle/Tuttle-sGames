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
import { EGG_PRIZE } from '../../utils/easterEgg';

const h = vi.hoisted(() => ({
  result: null, throws: false, calls: 0, crown: null, crownThrows: false,
  cleared: 0, clearThrows: false,
}));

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
  adminClearEggCrown: async () => {
    h.cleared += 1;
    if (h.clearThrows) throw new Error('permission-denied');
  },
}));

const { default: EggAttemptLog } = await import('../../components/EggAttemptLog');

const rows = (...r) => ({ rows: r, total: r.length, capped: false });

/** What window.confirm answers. The reset is worth EGG_PRIZE. */
let confirmed = true;

beforeEach(() => {
  h.calls = 0; h.throws = false; h.crown = null; h.crownThrows = false;
  h.cleared = 0; h.clearThrows = false;
  confirmed = true;
  vi.spyOn(window, 'confirm').mockImplementation(() => confirmed);
  vi.spyOn(window, 'alert').mockImplementation(() => {});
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

  it('LABELS a nameless row rather than printing a bare uid', async () => {
    /**
     * The row is still a true statement about somebody who tried, so it is
     * shown and not dropped. But eight characters of hex on their own read as
     * a glitch rather than as a person — which is one of the things "the load
     * hunters wasn't loading my tester user" could have meant, and the panel
     * gave no way to tell.
     *
     * Sabotage: print `r.uid.slice(0, 8)` on its own again and this fails.
     */
    h.result = rows({ uid: 'deadbeef99', name: '', best: 1, tries: 7, at: 0 });
    render(<EggAttemptLog />);
    await press(/load hunters/i);
    await waitFor(() => expect(screen.getByText(/deadbeef/)).toBeTruthy());
    expect(document.body.textContent, 'a nameless row is not labelled as one')
      .toMatch(/no name/i);
    expect(screen.getByText(/7 runs/)).toBeTruthy();
  });

  it('SAYS HOW MANY CAME BACK, so "it did not load" is answerable', async () => {
    /**
     * Rows and nothing else cannot tell "the read came back empty" apart from
     * "the read came back with two and neither was who you were looking for".
     * A number can, and the bug report that prompted this could not be
     * answered without one.
     */
    render(<EggAttemptLog />);
    await load();
    expect(document.body.textContent).toMatch(/2 players have got at least one step in/i);
  });

  it('and says guests are never logged, which is the likeliest absence', async () => {
    // A tester signed in as a guest is refused by both the client and the
    // rules, by design. Without this line that is indistinguishable from a
    // broken panel.
    render(<EggAttemptLog />);
    await load();
    expect(document.body.textContent).toMatch(/guests are never logged/i);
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

describe('putting the big prize back', () => {
  const crowned = () => { h.crown = { uid: 'a1', name: 'Charlotte', at: Date.now() }; };
  const resetBtn = () => screen.queryByRole('button', { name: /put the big prize back/i });

  it('IS OFFERED ONLY WHILE SOMEBODY HOLDS THE CROWN', async () => {
    // "As an admin, I should be able to reset the main Easter egg prize to 25
    // billion whenever." Whenever there is one to reset: with the prize
    // already on the table the button would do nothing and say nothing.
    h.crown = null;
    render(<EggAttemptLog />);
    await load();
    expect(resetBtn(), 'offered a reset with nothing to reset').toBeNull();
  });

  it('CLEARS IT, and the panel stops naming a first finder', async () => {
    crowned();
    render(<EggAttemptLog />);
    await load();
    expect(screen.getByText(/Charlotte found it first/i)).toBeTruthy();
    await press(/put the big prize back/i);
    expect(h.cleared, 'the button did not clear anything').toBe(1);
    await waitFor(() => expect(document.body.textContent).not.toMatch(/found it first/i));
  });

  it('ASKS FIRST, IN FIGURES, and does nothing when the answer is no', async () => {
    /**
     * The dearest button in the app. "Are you sure" is a thing people tap
     * through, so the confirmation names the number — the same call the
     * per-player egg reset makes.
     *
     * READ OUT OF THE CONSTANT, not typed here. This had 25000000000 written
     * into it, so lowering the prize to 150,000,000 failed it with "the
     * confirmation does not say what it is worth" — which is the right
     * failure for a drift but the wrong one for a deliberate change, and it
     * says nothing about whether the BUTTON and the PRIZE agree. Now it does.
     *
     * Sabotage: drop the confirm and this fails on the count.
     */
    crowned();
    confirmed = false;
    render(<EggAttemptLog />);
    await load();
    await press(/put the big prize back/i);
    expect(h.cleared, 'it cleared the crown after being told not to').toBe(0);
    expect(window.confirm).toHaveBeenCalled();
    const asked = window.confirm.mock.calls[0][0];
    expect(asked, 'the confirmation does not say what it is worth')
      .toContain(EGG_PRIZE.toLocaleString());
    expect(asked, 'it does not say the once-per-account bound still applies')
      .toMatch(/has NOT claimed|not claimed/i);
  });

  it('SAYS SO WHEN THE RULES REFUSE IT, rather than looking like it worked', async () => {
    // The read is admin-only and so is the delete, so a non-admin who somehow
    // reached this panel gets a permission error. Clearing the name on screen
    // anyway would tell them the prize was back when it was not.
    crowned();
    h.clearThrows = true;
    render(<EggAttemptLog />);
    await load();
    await press(/put the big prize back/i);
    await waitFor(() => expect(window.alert).toHaveBeenCalled());
    expect(screen.getByText(/Charlotte found it first/i),
      'the crown was cleared on screen after the write was refused').toBeTruthy();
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
