/**
 * appUpdate.test.jsx — the stale-build detector, and the traps in it.
 *
 * This exists because of a real incident rather than a hypothetical: two bugs
 * were fixed, deployed, and verified byte-for-byte in the CSS the server was
 * serving — and then reported again from a phone that had never re-fetched
 * index.html, and so was still loading the previous build's content-hashed
 * assets. Nothing was broken and nothing looked broken. The app had simply
 * stopped receiving updates.
 *
 * The two ways this feature could itself be worse than the disease:
 *
 *   1. NAGGING. A rollback, a lagging edge server, a garbled response or a
 *      dead network must never prompt a reload. Every one of those is checked
 *      here, because a banner that appears on a current build teaches people
 *      to ignore the banner.
 *   2. NOT RELOADING. `location.reload()` is permitted to serve the same
 *      cached document that caused the problem, so the update has to change
 *      the URL. That is pinned too — it is the entire point of the button.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const {
  compareVersions, updateAvailable, fetchDeployedVersion, applyUpdate, CURRENT_VERSION,
} = await import('../../utils/appVersion');
const { default: UpdateBanner } = await import('../../components/UpdateBanner');
const { MemoryRouter } = await import('react-router-dom');

/**
 * The banner reads the route now — a screen change is one of the four things
 * that make it ask whether the app is out of date, and the most useful of them
 * during a long sitting where the app is never backgrounded. useLocation needs
 * router context, so these mount it the way App.jsx does: inside a Router.
 */
const mount = () => render(<MemoryRouter><UpdateBanner /></MemoryRouter>);

/** A server that answers with whatever version it is told to. */
const serving = (version, { ok = true } = {}) =>
  vi.fn(async () => ({ ok, json: async () => ({ version }) }));

const bump = (v, by = 1) => {
  const p = v.split('.').map(Number);
  p[p.length - 1] += by;
  return p.join('.');
};

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('comparing builds', () => {
  it('orders a four-part version the way the project numbers them', () => {
    expect(compareVersions('2.14.1.0', '2.14.1.1')).toBe(-1);
    expect(compareVersions('2.14.2.0', '2.14.1.9')).toBe(1);
    expect(compareVersions('3.0.0.0', '2.99.99.99')).toBe(1);
    expect(compareVersions('2.14.1.0', '2.14.1.0')).toBe(0);
  });

  it('compares numerically, not as text', () => {
    // The failure that would surface only after the tenth build of a patch.
    expect(compareVersions('2.14.1.10', '2.14.1.9')).toBe(1);
    expect(compareVersions('2.9.0.0', '2.10.0.0')).toBe(-1);
  });

  it('treats a missing tail as zero', () => {
    expect(compareVersions('2.14', '2.14.0.0')).toBe(0);
    expect(compareVersions('2.14', '2.14.0.1')).toBe(-1);
  });

  it('CALLS ANYTHING UNPARSEABLE EQUAL rather than guessing', () => {
    // A garbled answer must not be read as "newer" — that is a reload loop.
    for (const junk of ['', 'nightly', '2.x.1.0', null, undefined, {}]) {
      expect(compareVersions(junk, '2.14.1.0'), String(junk)).toBe(0);
      expect(updateAvailable(junk, '2.14.1.0'), String(junk)).toBe(false);
    }
  });
});

describe('deciding whether to prompt', () => {
  it('prompts only for a NEWER build', () => {
    expect(updateAvailable('2.14.1.1', '2.14.1.0')).toBe(true);
    expect(updateAvailable('2.14.1.0', '2.14.1.0')).toBe(false);
  });

  it('NEVER PROMPTS ON A ROLLBACK, or a lagging server', () => {
    // Two edge servers disagreeing would otherwise ping-pong the app between
    // builds, reloading forever.
    expect(updateAvailable('2.14.0.9', '2.14.1.0')).toBe(false);
    expect(updateAvailable(null, '2.14.1.0')).toBe(false);
  });
});

describe('asking the server', () => {
  it('busts the cache, or it would ask the phone instead of the server', () => {
    // The whole bug is a cached document. A cached answer about caching would
    // be the same bug wearing a hat.
    const fetcher = serving('2.14.1.1');
    return fetchDeployedVersion(fetcher).then(() => {
      const [url, opts] = fetcher.mock.calls[0];
      expect(url).toMatch(/version\.json\?t=\d+/);
      expect(opts).toMatchObject({ cache: 'no-store' });
    });
  });

  it('says nothing when the network is down, the file is missing, or the body is junk', async () => {
    expect(await fetchDeployedVersion(vi.fn(async () => { throw new Error('offline'); }))).toBeNull();
    expect(await fetchDeployedVersion(vi.fn(async () => ({ ok: false })))).toBeNull();
    expect(await fetchDeployedVersion(vi.fn(async () => ({ ok: true, json: async () => ({}) })))).toBeNull();
    expect(await fetchDeployedVersion(vi.fn(async () => ({
      ok: true, json: async () => { throw new Error('not json'); },
    })))).toBeNull();
    // The dev server has no version.json at all, and that is not news.
    expect(await fetchDeployedVersion(undefined)).toBeNull();
  });
});

describe('taking the update', () => {
  it('CHANGES THE URL, because a plain reload may serve the cached page', () => {
    const loc = { href: 'https://tuttlesgames.com/#/turtle', replace: vi.fn() };
    applyUpdate('2.14.2.0', loc);
    const to = loc.replace.mock.calls[0][0];
    expect(to).not.toBe(loc.href);
    expect(to).toContain('v=2.14.2.0');
  });

  it('keeps the player on the screen they were on', () => {
    // The route lives in the hash, so it has to survive the query-string
    // change or every update would dump people back at the home page.
    const loc = { href: 'https://tuttlesgames.com/#/turtle', replace: vi.fn() };
    applyUpdate('2.14.2.0', loc);
    expect(loc.replace.mock.calls[0][0]).toContain('#/turtle');
  });

  it('replaces history rather than pushing, so Back is not a time machine', () => {
    const loc = { href: 'https://tuttlesgames.com/#/home', replace: vi.fn(), assign: vi.fn() };
    applyUpdate('2.14.2.0', loc);
    expect(loc.replace).toHaveBeenCalled();
    expect(loc.assign).not.toHaveBeenCalled();
  });
});

describe('the banner', () => {
  beforeEach(() => { vi.stubGlobal('fetch', serving(CURRENT_VERSION)); });

  it('STAYS AWAY when the running build is the current one', async () => {
    mount();
    await act(async () => {});
    expect(document.querySelector('.upd-banner')).toBeNull();
  });

  it('appears, and names the build, when the server is ahead', async () => {
    const next = bump(CURRENT_VERSION);
    vi.stubGlobal('fetch', serving(next));
    mount();
    await waitFor(() => expect(document.querySelector('.upd-banner')).toBeTruthy());
    expect(document.body.textContent).toContain(next);
  });

  it('reloads onto the new build when tapped', async () => {
    const next = bump(CURRENT_VERSION);
    vi.stubGlobal('fetch', serving(next));
    const replace = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      href: 'https://tuttlesgames.com/#/turtle', replace,
    });

    mount();
    await waitFor(() => expect(document.querySelector('.upd-banner')).toBeTruthy());
    fireEvent.click(screen.getByText('Update'));
    expect(replace).toHaveBeenCalled();
    expect(replace.mock.calls[0][0]).toContain(`v=${next}`);
  });

  it('goes away on Later — for this session, and no longer', async () => {
    // A remembered dismissal would recreate the exact bug this feature is for:
    // a phone sitting quietly on an old build.
    const next = bump(CURRENT_VERSION);
    vi.stubGlobal('fetch', serving(next));
    const { unmount } = mount();
    await waitFor(() => expect(document.querySelector('.upd-banner')).toBeTruthy());
    fireEvent.click(screen.getByText('Later'));
    expect(document.querySelector('.upd-banner')).toBeNull();

    unmount();
    mount();
    await waitFor(() => expect(document.querySelector('.upd-banner')).toBeTruthy());
  });

  it('ASKS AGAIN WHEN THE APP COMES BACK TO THE FOREGROUND', async () => {
    // On a phone this is very nearly the only moment worth asking: the app is
    // almost never open, so a 15-minute timer on its own would rarely fire.
    const next = bump(CURRENT_VERSION);
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ version: next }) }));
    vi.stubGlobal('fetch', fetcher);

    mount();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('stops asking once it is off the screen', async () => {
    const fetcher = serving(CURRENT_VERSION);
    vi.stubGlobal('fetch', fetcher);
    const { unmount } = mount();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    unmount();
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
