/**
 * playForFun.test.js — the unranked Word Hunt mode, and the name.
 *
 * Two things have to stay true for Play for Fun to be what it says:
 * a different board every round (or it's just the daily board again), and
 * nothing written anywhere (or it quietly eats your one daily attempt).
 * The second is the dangerous one — a for-fun round that submits would
 * overwrite a real score.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import {
  getDailyBoard, getRandomBoard, GRID, coinsForRound, ROUND_COIN_CAP,
  funCoinsForRound, FUN_DAILY_COIN_CAP, POINTS_PER_COIN,
} from '../../../pages/games/wordHunt/utils/gameLogic';
import { gameLabel } from '../../../utils/gameInfo';

const src = fs.readFileSync('src/pages/games/wordHunt/WordHuntGame.jsx', 'utf8');

describe('getRandomBoard', () => {
  it('returns a full board, same shape as the daily one', () => {
    const board = getRandomBoard();
    expect(board).toHaveLength(GRID * GRID);
    for (const tile of board) expect(tile).toMatch(/^[A-Z]$/);
  });

  it('deals a different board almost every time', () => {
    // The whole point of the mode. A handful of collisions across 40 deals
    // would be normal chance; all 40 identical means it isn't random at all.
    const seen = new Set(Array.from({ length: 40 }, () => getRandomBoard().join('')));
    expect(seen.size).toBeGreaterThan(30);
  });

  it('keeps the four-vowel guarantee the daily board has', () => {
    const vowels = new Set(['A', 'E', 'I', 'O', 'U']);
    for (let i = 0; i < 30; i++) {
      const count = getRandomBoard().filter(t => vowels.has(t)).length;
      expect(count).toBeGreaterThanOrEqual(4);
    }
  });

  it('is reproducible when its seed is', () => {
    expect(getRandomBoard(() => 'pinned')).toEqual(getRandomBoard(() => 'pinned'));
  });

  it('never collides with the daily board for the same day', () => {
    // A for-fun round handing out today's board would leak it to someone
    // who hasn't taken their attempt yet.
    const today = getDailyBoard('2026-08-09').join('');
    expect(getRandomBoard(() => '2026-08-09').join('')).not.toBe(today);
  });
});

describe('a for-fun round', () => {
  it('writes nothing and claims no day', () => {
    // startGame submits a 0-score record to claim the daily board; a for-fun
    // round must return before reaching it.
    expect(src).toContain("if (nextMode === 'fun') return;");
  });

  it('skips the submit at the end of the round too', () => {
    const finish = src.slice(src.indexOf('const finishGame'), src.indexOf('// The ticker polls'));
    expect(finish).toContain("modeRef.current === 'fun'");
    expect(finish.indexOf("modeRef.current === 'fun'"))
      .toBeLessThan(finish.indexOf('submitDailyWordHuntScore'));
  });

  it('reads the mode from a ref, so the running timer cannot use a stale one', () => {
    // finishGame is called from an interval — a captured `mode` would be
    // whatever it was when the interval was armed.
    expect(src).toContain('modeRef');
  });

  it('offers another board rather than the leaderboard when it ends', () => {
    expect(src).toContain('Play Again — New Board');
  });

  it('shares without quoting a leaderboard position it never had', () => {
    expect(src).toContain('const place = forFun ? null');
  });
});

describe('the name', () => {
  it('is Word Hunt, not Daily Word Hunt', () => {
    expect(gameLabel('dailyWordHunt')).toBe('Word Hunt');
    expect(gameLabel('wordHunt')).toBe('Word Hunt');
  });

  it('is gone from every user-facing string in the app', () => {
    // The daily board still exists — it's the game that isn't "daily".
    const files = [
      'src/pages/games/wordHunt/WordHuntGame.jsx',
      'src/pages/GamesPage.jsx',
      // The placement labels moved out of GamesPage into their own module, and
      // one of them is Word Hunt's. Left off this list the guard would have
      // gone on passing over a file that no longer holds the string it is
      // about — narrower, and green.
      'src/utils/placementRecap.js',
      'src/pages/SettingsPage.jsx',
      'src/utils/statsView.js',
      'src/utils/economy/statsAudit.js',
      'src/utils/social/guest.js',
    ];
    const stale = files.filter(f => fs.readFileSync(f, 'utf8').includes('Daily Word Hunt'));
    expect(stale, `still say "Daily Word Hunt": ${stale.join(', ')}`).toEqual([]);
  });
});

describe('the start countdown', () => {
  const css = fs.readFileSync('src/pages/games/wordHunt/css/WordHunt.css', 'utf8');

  it('is its own screen, rendered before the playing one', () => {
    // An overlay wouldn't do: the grid underneath would still be readable,
    // which is the exact thing the countdown exists to prevent.
    const countdownAt = src.indexOf("bootState === 'countdown'");
    const playingAt = src.indexOf("bootState === 'playing' && board");
    expect(countdownAt).toBeGreaterThan(-1);
    expect(countdownAt).toBeLessThan(playingAt);
  });

  it('starts the 90 seconds when it ends, not when it begins', () => {
    // Arming endAtRef at the tap would hand the player a 87-second round.
    const start = src.slice(src.indexOf('const startGame'), src.indexOf('// ── PATH INPUT'));
    expect(start).not.toContain('endAtRef.current =');
    const effect = src.slice(src.indexOf('// ── START COUNTDOWN'), src.indexOf('// ── ROUND TIMER'));
    expect(effect).toContain('endAtRef.current = Date.now() + WORD_HUNT_SECONDS * 1000');
    expect(effect).toContain("setBootState('playing')");
  });

  it('counts down from three off an absolute deadline', () => {
    // Chained setTimeouts drift badly in a backgrounded tab; the deadline
    // means the round still starts on time.
    expect(src).toContain('const START_COUNTDOWN_SECONDS = 3;');
    expect(src).toContain('countdownEndRef.current - Date.now()');
  });

  it('claims the daily attempt at the tap, not after the countdown', () => {
    // Otherwise quitting during the countdown would be a free look at the
    // board — which is what the anti-replay claim exists to stop.
    const start = src.slice(src.indexOf('const startGame'), src.indexOf('// ── PATH INPUT'));
    expect(start).toContain('submitDailyWordHuntScore');
  });

  it('has styles for the number and respects reduced motion', () => {
    expect(css).toContain('.wh-countdown-num');
    expect(css).toContain('prefers-reduced-motion');
  });
});

describe('quitting mid-round', () => {
  const css = fs.readFileSync('src/pages/games/wordHunt/css/WordHunt.css', 'utf8');
  // The branch itself, not the first mention of the phase: the longest-word
  // memo above the branches names 'results' too, and slicing to that gave an
  // empty screen that failed every check below with "expected ''".
  const playScreen = src.slice(src.indexOf("bootState === 'playing' && board"), src.indexOf("if (bootState === 'results')"));

  it('puts a way out on the play screen, which otherwise has none', () => {
    expect(playScreen).toContain('wh-quit-btn');
    expect(playScreen).toContain('setShowQuitConfirm(true)');
  });

  it('confirms first, so a stray tap cannot end a daily attempt', () => {
    expect(playScreen).toContain('Quit this round?');
    // Safe option first — ConfirmModal renders action[0] as the primary.
    expect(playScreen.indexOf('Keep Playing')).toBeLessThan(playScreen.indexOf('Quit Round'));
  });

  it('does not pause the clock, and says so with a live count', () => {
    // Nothing may gate the round ticker on the confirm being closed.
    const ticker = src.slice(src.indexOf('// ── ROUND TIMER'), src.indexOf('const startGame'));
    expect(ticker).not.toContain('showQuitConfirm');
    expect(playScreen).toContain('${secondsLeft}s left');
  });

  it('ends the round through finishGame, so the score is kept and submitted', () => {
    // Navigating away instead would throw away the words found and, on the
    // daily board, leave the claimed 0 as the player's score for the day.
    expect(playScreen).toContain("{ label: 'Quit Round', className: 'golf-modal-btn', onClick: finishGame }");
  });

  it('closes itself if the clock runs out while it is open', () => {
    const finish = src.slice(src.indexOf('const finishGame'), src.indexOf('// The ticker polls'));
    expect(finish).toContain('setShowQuitConfirm(false)');
  });

  it('has styles for the quit bar', () => {
    expect(css).toContain('.wh-quit-btn');
    expect(css).toContain('.wh-play-top');
  });
});

/**
 * Guests get Play for Fun, and only Play for Fun.
 *
 * Opening the route to guests moved the gate off the router and into the
 * screen, which is the risky shape: the route no longer refuses anyone, so
 * every account-only thing inside has to refuse them individually. The
 * daily board writes a score, ranks it and pays coins — all three would be
 * denied server-side, but a guest should never get far enough to find out.
 */
describe('guests in Word Hunt', () => {
  const app = fs.readFileSync('src/App.jsx', 'utf8');
  const games = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');

  it('can reach the game at all', () => {
    // The route must sit OUTSIDE the daily GuestGate, or nothing else here
    // matters — they never see the screen.
    const gate = app.indexOf('<GuestGate need="daily" />');
    const route = app.indexOf('path="/word-hunt"');
    expect(gate).toBeGreaterThan(-1);
    expect(route).toBeGreaterThan(-1);
    const gateBlockEnd = app.indexOf('Word Hunt is open to guests');
    expect(route).toBeGreaterThan(gateBlockEnd);
  });

  it('is not sent to the upsell by the Games page button', () => {
    const card = games.slice(games.indexOf('WORD HUNT CARD'), games.indexOf('RACING CARD'));
    expect(card).toContain('navigate("/word-hunt")');
    expect(card).not.toContain('btnCls("daily")');
  });

  it('cannot start the daily board', () => {
    const start = src.slice(src.indexOf('const startGame'), src.indexOf('// ── PATH INPUT'));
    expect(start).toContain("if (nextMode === 'daily' && (todayScore || !canDaily)) return;");
  });

  it('is offered the account pitch where the daily button would be', () => {
    expect(src).toContain("Members Only");
    expect(src).toContain('<GuestUpsell capability="daily"');
  });

  it('does not run the placement settle, which pays coins', () => {
    const boot = src.slice(src.indexOf('// ── BOOT'), src.indexOf('// ── START COUNTDOWN'));
    const settleAt = boot.indexOf('settleDailyWordHuntPlacements');
    expect(settleAt).toBeGreaterThan(-1);
    expect(boot.slice(0, settleAt)).toContain('if (!isGuestSession)');
  });

  it('still gets the for-fun round, which writes nothing either way', () => {
    // Nothing in startGame's fun branch may depend on being a member.
    const start = src.slice(src.indexOf('const startGame'), src.indexOf('// ── PATH INPUT'));
    expect(start).not.toMatch(/nextMode === 'fun'[^\n]*canDaily/);
  });
});

/**
 * The for-fun payout: 1 coin per 100 points.
 *
 * This is the app's only uncapped coin faucet — every other source is once a
 * day, or a wager you can lose. What the rule can enforce isn't the honesty
 * of a score (nothing here can; every score in this app is self-reported)
 * but the shape of the faucet: a bounded amount, at a bounded rate, off a
 * server timestamp a client can't forge.
 */
describe('per-round coins', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  it('pays the rate the user asked for', () => {
    expect(coinsForRound(3900)).toBe(156);
    expect(coinsForRound(1000)).toBe(40);
    expect(coinsForRound(25)).toBe(1);
  });

  it('rounds down, so the number always follows from the score on screen', () => {
    expect(coinsForRound(3999)).toBe(159);
    expect(coinsForRound(24)).toBe(0);
  });

  it('pays nothing for a scoreless round, and never a negative', () => {
    expect(coinsForRound(0)).toBe(0);
    expect(coinsForRound(-500)).toBe(0);
    expect(coinsForRound(null)).toBe(0);
    expect(coinsForRound(undefined)).toBe(0);
  });

  it('caps a single round, matching the bound the rule enforces', () => {
    // A client asking for more than the rule allows is refused outright, so
    // an uncapped client would turn a huge score into NO coins at all.
    expect(coinsForRound(10_000_000)).toBe(ROUND_COIN_CAP);
    const m = rules.match(/function isValidWordHuntRoundAward[\s\S]*?dCoins <= (\d+)/);
    expect(m, 'isValidWordHuntRoundAward missing from firestore.rules').toBeTruthy();
    expect(Number(m[1])).toBe(ROUND_COIN_CAP);
  });

  it('is rate-limited off server time, not a client clock', () => {
    // The LENGTH of the cooldown is exercised for real against the emulator
    // in src/__tests__/rules/ — including that a quick replay is paid, which
    // is what the old 30 seconds was refusing. What matters here is only that
    // the limit is measured against request.time, which no client can move.
    const fn = rules.slice(rules.indexOf('function isValidWordHuntRoundAward'),
      rules.indexOf('// Slots progressive jackpot'));
    expect(fn).toContain('request.time ==');
    expect(fn).toMatch(/duration\.value\(minSeconds, 's'\)/);
  });

  it('cannot move anything but coins and its own timestamp', () => {
    expect(rules).toContain(
      "affected.hasOnly(['coins', 'whFunLastAwardAt', 'whEarnedToday']) && isValidWordHuntDailyAward(before, after)");
    expect(rules).toContain(
      "affected.hasOnly(['coins', 'whFunLastAwardAt', 'whFunDate', 'whFunEarnedToday'])");
  });

  it('protects the rate-limit field from a free-form self-write', () => {
    // Resettable, the cooldown would be worth nothing.
    const block = rules.match(/function protectedUserFields\(\)\s*\{(.*?)\n {4}\}/s)[1];
    expect(block).toContain("'whFunLastAwardAt'");
  });

  it('pays BOTH boards, through one shared call', () => {
    // The daily board pays the same per-round coins as a for-fun round; its
    // placement coins are a separate thing that settles the next day.
    const finish = src.slice(src.indexOf('const payRound'), src.indexOf('// The ticker polls'));
    const funBranch = finish.slice(finish.indexOf("modeRef.current === 'fun'"), finish.indexOf('const u = auth.currentUser'));
    expect(funBranch, 'the for-fun round stopped paying').toContain('payFunRound(points)');
    expect(finish.slice(finish.indexOf('const u = auth.currentUser')), 'the daily board is not paying')
      .toContain('payRound(points)');
  });

  it('stops for-fun coins at the daily allowance', () => {
    // Play for Fun is the one mode with no natural limit — you can start
    // another round the second one ends. Uncapped at the new rate it pays
    // roughly 100,000 an hour, which is more than every other game in the app
    // put together and makes all of them pointless to play.
    expect(funCoinsForRound(2000, 0)).toBe(coinsForRound(2000));
    expect(funCoinsForRound(2000, FUN_DAILY_COIN_CAP)).toBe(0);
    expect(funCoinsForRound(1_000_000, FUN_DAILY_COIN_CAP - 10)).toBe(10);
    expect(funCoinsForRound(2000, FUN_DAILY_COIN_CAP + 999)).toBe(0);
  });

  it('never pays a negative, whatever the stored total says', () => {
    expect(funCoinsForRound(2000, -50_000)).toBe(coinsForRound(2000));
    expect(funCoinsForRound(-5, 0)).toBe(0);
  });

  it('caps the day at the same number the rule enforces', () => {
    // Same drift risk as the per-round cap: if the rule's number is lower,
    // the round is refused outright and the player is paid nothing at all.
    const fn = rules.slice(rules.indexOf('function isValidWordHuntFunAward'));
    const m = fn.match(/dailyTotalOk\(before, after, 'whFunLastAwardAt', 'whFunEarnedToday', (\d+)\)/);
    expect(m, 'the daily cap is missing from isValidWordHuntFunAward').toBeTruthy();
    expect(Number(m[1])).toBe(FUN_DAILY_COIN_CAP);
    // The running total has to be a SUM, not just a bound — a rule that only
    // checked the ceiling would let every round rewrite the total to the
    // round's own value and never accumulate.
    const total = rules.slice(rules.indexOf('function dailyTotalOk'));
    expect(total.slice(0, 600)).toContain('earned == prevEarned +');
  });

  it('starts the allowance over when the day of the last STAMP changes', () => {
    // Not when whFunDate changes: the string was the writer's to choose, and
    // the rule itself once admitted "someone writing to Firestore by hand can
    // reset their own allowance by changing it". Found by the security sweep.
    const total = rules.slice(rules.indexOf('function dailyTotalOk'));
    expect(total.slice(0, 600)).toContain('sameCentralDayAsLastClaim(before.get(atF');
    const fn = rules.slice(rules.indexOf('function isValidWordHuntFunAward'));
    expect(fn.slice(0, 300)).not.toContain('whFunDate');
  });

  it('protects the daily-total fields from a free-form self-write', () => {
    // Writable at will, the allowance would reset itself on demand.
    const block = rules.match(/function protectedUserFields\(\)\s*\{(.*?)\n {4}\}/s)[1];
    expect(block).toContain("'whFunDate'");
    expect(block).toContain("'whFunEarnedToday'");
  });

  it('leaves the daily board out of the allowance entirely', () => {
    // One round a day can't be farmed, and the daily board is the thing the
    // game most wants people turning up for — capping it would be backwards.
    const util = fs.readFileSync('src/utils/daily/dailyWordHunt.js', 'utf8');
    const daily = util.slice(util.indexOf('export async function awardRoundCoins'),
      util.indexOf('export async function fetchFunEarnedToday'));
    expect(daily).not.toContain('whFunEarnedToday');
    expect(daily).not.toContain('FUN_DAILY_COIN_CAP');
  });

  it('keeps the points-per-coin rate and the cap consistent', () => {
    // A round has 90 seconds; the cap should sit far past any real score so
    // it never quietly clips an honest player.
    expect(ROUND_COIN_CAP * POINTS_PER_COIN).toBeGreaterThan(30_000);
    expect(FUN_DAILY_COIN_CAP).toBeGreaterThan(ROUND_COIN_CAP);
  });

  it('does not replace the daily placement coins', () => {
    // Turning up and placing are different achievements; the settle path
    // that pays the placement coins must survive untouched.
    expect(src).toContain('settleDailyWordHuntPlacements');
  });

  it('cannot be farmed on the daily board, which is once a day', () => {
    const start = src.slice(src.indexOf('const startGame'), src.indexOf('// ── PATH INPUT'));
    expect(start).toContain("if (nextMode === 'daily' && (todayScore || !canDaily)) return;");
  });

  it('is announced on both boards, so neither looks like it pays nothing', () => {
    /**
     * ── WHY THIS NO LONGER COUNTS TWO CARDS ON ONE SCREEN ──────────────────
     *
     * It used to slice the menu and insist POINTS_PER_COIN appeared at least
     * twice — once in the daily card, once in the Play for Fun card sitting
     * under it. That card is gone: Play for Fun is launched from the games
     * menu with ?mode=fun and deals a board immediately, so a player choosing
     * it never passes this screen and a card there could not tell them
     * anything.
     *
     * The claim the test is actually making — neither mode looks like it pays
     * nothing — is unchanged, so it is now checked where each mode states it:
     * the daily card before you play, and the for-fun round on its own result
     * screen. Matching the two sentences rather than counting occurrences also
     * means the count cannot be satisfied by an unrelated third mention.
     */
    const menu = src.slice(src.indexOf('// ── MENU'));
    expect(menu, 'the daily card no longer says what it pays')
      .toContain('POINTS_PER_COIN');

    expect(src, 'a for-fun round never says what it paid')
      .toContain('points earns 1 coin, up to ${FUN_DAILY_COIN_CAP.toLocaleString()} a day');
    expect(src, 'the daily result no longer says what it pays')
      .toContain('points earns 1 coin. Top 3 today wins more tomorrow');
  });

  it('no longer offers Play for Fun from inside the daily screen', () => {
    // The removal itself. Two doors to one mode is how the daily card's copy
    // came to tell people to look "below" for something that had moved to the
    // games menu — so nothing on this screen should start a for-fun round or
    // point at one.
    const menu = src.slice(src.indexOf('// ── MENU'));
    expect(menu, 'the menu can still start a for-fun round')
      .not.toContain("startGame('fun')");
    expect(src, 'copy still sends people "below" for Play for Fun')
      .not.toContain('Play for Fun below');
  });

  it('refuses guests at the helper, not only at the call site', () => {
    const util = fs.readFileSync('src/utils/daily/dailyWordHunt.js', 'utf8');
    const fn = util.slice(util.indexOf('export async function awardRoundCoins'));
    expect(fn.slice(0, 400)).toContain('isGuest()');
  });

  it('never lets a failed payout break the round', () => {
    const util = fs.readFileSync('src/utils/daily/dailyWordHunt.js', 'utf8');
    const fn = util.slice(util.indexOf('export async function awardRoundCoins'),
      util.indexOf("/** Today's official result"));
    expect(fn).toContain('catch');
  });
});
