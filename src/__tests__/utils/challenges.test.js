/**
 * challenges.test.js — the three-a-day rotation, and the wiring that makes a
 * challenge completable at all.
 *
 * The failure this exists for is quiet: a challenge whose metric no game
 * reports is a challenge nobody can ever finish. Nothing throws, the row
 * renders, the bar just never moves — and it would sit in the rotation for
 * ever, turning up once a fortnight to waste somebody's day. So every metric
 * in the catalogue is checked against the hooks that actually report it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : (/\.jsx?$/.test(e.name) ? [full] : []);
  });
}
import {
  BASE_CHALLENGES, CHALLENGE_TIERS, CHALLENGE_TIER_IDS, METRICS, METRIC_IDS,
  NO_REPEAT_DAYS, CHALLENGES_PER_TIER, challengePool, dailyChallenges, challengeDayIndex,
  challengeProgress, isChallengeComplete, progressLabel, isMetric, gameOf,
} from '../../utils/daily/challenges';
import { LOOT_TIERS } from '../../utils/economy/lootBox';

const hooks = fs.readFileSync('src/utils/daily/challengeHooks.js', 'utf8');

/** `days` consecutive dates from a fixed start. */
function dates(n, from = '2026-08-11') {
  const out = [];
  const d = new Date(`${from}T12:00:00Z`);
  for (let i = 0; i < n; i++) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

describe('the catalogue', () => {
  it('holds a hundred of each difficulty', () => {
    for (const tier of CHALLENGE_TIER_IDS) {
      expect(challengePool(tier).length, tier).toBe(CHALLENGES_PER_TIER);
    }
    expect(BASE_CHALLENGES).toHaveLength(3 * CHALLENGES_PER_TIER);
  });

  it('has enough of each difficulty for the gap to be possible', () => {
    // A pool of seven or fewer cannot keep a seven-day gap, whatever the
    // rotation does — it would have to repeat.
    for (const tier of CHALLENGE_TIER_IDS) {
      expect(challengePool(tier).length, `${tier}`).toBeGreaterThan(NO_REPEAT_DAYS);
    }
  });

  it('gets harder as the prize gets bigger, on every metric', () => {
    // The one property that makes the three tiers mean anything: for a given
    // metric, no Easy may ask for as much as a Medium, and no Medium as much
    // as a Hard. Written as ladders precisely so this is checkable rather
    // than something a person has to eyeball across three hundred rows.
    const byTier = (tier) => {
      const out = {};
      for (const c of BASE_CHALLENGES.filter(x => x.tier === tier)) {
        out[c.metric] = out[c.metric] || [];
        out[c.metric].push(c.target);
      }
      return out;
    };
    const [easy, medium, hard] = ['uncommon', 'rare', 'legendary'].map(byTier);
    for (const metric of Object.keys(hard)) {
      if (easy[metric] && medium[metric]) {
        expect(Math.max(...easy[metric]), `${metric}: an Easy asks as much as a Medium`)
          .toBeLessThan(Math.min(...medium[metric]));
      }
      if (medium[metric]) {
        expect(Math.max(...medium[metric]), `${metric}: a Medium asks as much as a Hard`)
          .toBeLessThan(Math.min(...hard[metric]));
      }
    }
  });

  it('asks for nothing that cannot be done between two midnights', () => {
    // The reward resets at midnight, so a challenge needing more than a day
    // is a dead row that pays nobody. These ceilings are what a long but
    // real session produces — a Word Hunt round is 90 seconds, a golf round
    // is six holes, a casino spin is a couple of seconds.
    const CEILING = {
      whRounds: 40, whWords: 440, whPoints: 22000, whLongWords: 52, whBestWord: 3200,
      golfHoles: 84, golfPars: 42, golfBirdies: 20, golfEagles: 5, golfAlbatross: 2,
      golfRounds: 14, cardGames: 32, cardWins: 18, humanWins: 8,
      casinoPlays: 300, slotsSpins: 260, crapsRolls: 220, rouletteSpins: 220,
      // Daily Racer allows ONE official run and THREE practice attempts, so
      // four finished runs is the whole day. A lap has three sectors, hence
      // twelve. These are hard limits the game enforces, not estimates of how
      // much someone might feel like playing — which is exactly why the racer
      // ladders have to be checked against them.
      racerRuns: 4, racerPurples: 12, racerPurpleRun: 3, racerGreens: 12,
    };
    for (const c of BASE_CHALLENGES) {
      expect(CEILING[c.metric], `${c.metric} has no day-ceiling on record`).toBeGreaterThan(0);
      expect(c.target, `${c.id} cannot be finished in a day`)
        .toBeLessThanOrEqual(CEILING[c.metric]);
    }
  });

  it('is called Tuttle\'s Challenges where a player can see it', () => {
    const card = fs.readFileSync('src/components/DailyChallenges.jsx', 'utf8');
    expect(card).toContain("Tuttle's Challenges");
  });

  it('gives every challenge a unique id', () => {
    const ids = BASE_CHALLENGES.map(c => c.id);
    expect(new Set(ids).size, 'duplicate challenge id').toBe(ids.length);
  });

  it('only asks for things the games actually count', () => {
    for (const c of BASE_CHALLENGES) {
      expect(isMetric(c.metric), `${c.id} wants an unknown metric ${c.metric}`).toBe(true);
      expect(c.target, `${c.id} has no target`).toBeGreaterThan(0);
      expect(c.text, `${c.id} has no text`).toBeTruthy();
      expect(CHALLENGE_TIER_IDS, `${c.id} tier`).toContain(c.tier);
    }
  });

  it('has a hook naming every metric it uses', () => {
    // THE quiet failure: an unreported metric is a challenge whose bar never
    // moves. Checked against the hooks file, which is the only thing allowed
    // to call bumpChallenge.
    const used = new Set(BASE_CHALLENGES.map(c => c.metric));
    for (const metric of used) {
      expect(hooks, `nothing reports ${metric} — challenges using it can never finish`)
        .toContain(`'${metric}'`);
    }
  });

  it('has a GAME calling every hook, not just a hook that exists', () => {
    // The half this test was missing, and it cost fifteen challenges: every
    // metric was named in the hooks file and `reportRace` was exported there
    // — but nothing in Daily Racer ever called it, so all fifteen racer
    // challenges were unfinishable and the earlier version of this test said
    // they were fine. Naming a metric is not reporting it; being CALLED is.
    const callers = walk('src/pages').concat(walk('src/utils'))
      .filter(f => !f.endsWith('challengeHooks.js'))
      .map(f => fs.readFileSync(f, 'utf8'))
      .join('\n');
    const exported = [...hooks.matchAll(/export (?:function|const) (report\w+)/g)].map(m => m[1]);
    expect(exported.length, 'no hooks found to check').toBeGreaterThan(5);
    for (const fn of exported) {
      expect(callers, `${fn} is exported but no game ever calls it`).toContain(`${fn}(`);
    }
    // AN EXPLICIT TIMEOUT, because this reads every file under src/pages and
    // src/utils. It takes about six seconds against vitest's five-second
    // default, so it passes when run alone and fails when the whole suite is
    // competing for the disk — which is a flake that says nothing about
    // challenges and wastes a run to rediscover.
  }, 60000);

  it('leaves no metric defined but unreachable', () => {
    // The other direction: a metric nobody can report is a trap for whoever
    // writes the next challenge, and the admin form offers every one of them.
    for (const metric of METRIC_IDS) {
      expect(hooks, `${metric} is offered but never reported`).toContain(`'${metric}'`);
    }
  });

  it('asks nothing about loot boxes, and never the old racer shape again', () => {
    // Loot boxes were removed by request and stay removed. Daily Racer came
    // BACK by request, but not as it was: `racerRaces`/`reportRace` was
    // exported and called from nowhere, which left fifteen challenges quietly
    // unfinishable. Those names are barred so the broken shape can't return
    // under its old identity while looking like it works.
    const gone = ['racerRaces', 'lootOpens', 'lootItems'];
    for (const metric of gone) {
      expect(METRIC_IDS, `${metric} is still on offer`).not.toContain(metric);
      expect(BASE_CHALLENGES.some(c => c.metric === metric), `${metric} still has challenges`)
        .toBe(false);
    }
    for (const fn of ['reportRace(', 'reportLootOpen']) {
      expect(hooks, `${fn} still exists with nothing to feed`).not.toContain(fn);
    }
  });

  it('asks about Daily Racer sectors, and lets practice runs count', () => {
    // The request was specifically for purple-sector challenges, and
    // specifically that practice should count — the official run is once a
    // day, so a challenge keyed to it alone is unattemptable the moment it's
    // used.
    for (const metric of ['racerRuns', 'racerPurples', 'racerPurpleRun', 'racerGreens']) {
      expect(METRIC_IDS, `${metric} is missing`).toContain(metric);
      expect(BASE_CHALLENGES.some(c => c.metric === metric), `${metric} has no challenges`).toBe(true);
    }
    // "Three purples in one run" must be a high-water mark, not a running
    // total, or three separate purples would read as a perfect lap.
    expect(METRICS.racerPurpleRun.mode).toBe('best');
    expect(METRICS.racerPurples.mode).toBe('sum');
    // A lap has three sectors, so nothing may ask for a fourth.
    const topPurpleRun = Math.max(...BASE_CHALLENGES.filter(c => c.metric === 'racerPurpleRun').map(c => c.target));
    expect(topPurpleRun).toBe(3);

    // The call site must sit OUTSIDE the official-run branch. If it moved
    // inside, every one of these would be attemptable once a day.
    const game = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerGame.jsx', 'utf8');
    const call = game.indexOf('reportRacerRun(');
    const officialOnly = game.indexOf('if (!isPracticeRef.current && user) {');
    expect(call, 'no game calls reportRacerRun').toBeGreaterThan(-1);
    expect(call, 'the racer hook only fires on official runs').toBeLessThan(officialOnly);
  });

  it('pays a real loot box for each difficulty', () => {
    const boxIds = LOOT_TIERS.map(t => t.id);
    for (const tier of CHALLENGE_TIERS) {
      expect(boxIds, `${tier.id} pays a box that doesn't exist`).toContain(tier.box);
    }
  });

  it('pays a harder box for a harder challenge', () => {
    const price = Object.fromEntries(LOOT_TIERS.map(t => [t.id, t.price]));
    const paid = CHALLENGE_TIERS.map(t => price[t.box]);
    for (let i = 1; i < paid.length; i++) {
      expect(paid[i], `${CHALLENGE_TIERS[i].label} pays no more than ${CHALLENGE_TIERS[i - 1].label}`)
        .toBeGreaterThan(paid[i - 1]);
    }
  });
});

describe('the daily three', () => {
  it('shows one of each difficulty', () => {
    const today = dailyChallenges('2026-08-11');
    for (const tier of CHALLENGE_TIER_IDS) {
      expect(today[tier], `no ${tier} challenge`).toBeTruthy();
      expect(today[tier].tier).toBe(tier);
    }
  });

  it('shows everyone the same three, derived from the date alone', () => {
    expect(dailyChallenges('2026-09-04')).toEqual(dailyChallenges('2026-09-04'));
  });

  it('changes every day', () => {
    const a = dailyChallenges('2026-08-11');
    const b = dailyChallenges('2026-08-12');
    for (const tier of CHALLENGE_TIER_IDS) {
      expect(b[tier].id, `${tier} did not change overnight`).not.toBe(a[tier].id);
    }
  });

  it('never repeats one inside seven days, across three years', () => {
    // The rule asked for. 1,100 days crosses the pool many times over.
    const days = dates(1100, '2025-01-01');
    for (const tier of CHALLENGE_TIER_IDS) {
      const lastSeen = new Map();
      days.forEach((day, i) => {
        const c = dailyChallenges(day)[tier];
        if (lastSeen.has(c.id)) {
          expect(i - lastSeen.get(c.id), `${tier}: ${c.id} came back after ${i - lastSeen.get(c.id)} days on ${day}`)
            .toBeGreaterThan(NO_REPEAT_DAYS);
        }
        lastSeen.set(c.id, i);
      });
    }
  });

  it('works every challenge into the rotation rather than stranding some', () => {
    const days = dates(400, '2025-01-01');
    for (const tier of CHALLENGE_TIER_IDS) {
      const seen = new Set(days.map(d => dailyChallenges(d)[tier].id));
      const missed = challengePool(tier).filter(c => !seen.has(c.id)).map(c => c.id);
      expect(missed, `${tier} never shows: ${missed.join(', ')}`).toEqual([]);
    }
  });

  it('still gives a full set on a device whose clock predates the epoch', () => {
    for (const day of ['1999-04-01', '2024-12-31']) {
      const set = dailyChallenges(day);
      for (const tier of CHALLENGE_TIER_IDS) expect(set[tier], `${tier} on ${day}`).toBeTruthy();
    }
  });

  it('advances one day at a time, DST included', () => {
    expect(challengeDayIndex('2026-03-09') - challengeDayIndex('2026-03-08')).toBe(1);
    expect(challengeDayIndex('2026-11-02') - challengeDayIndex('2026-11-01')).toBe(1);
  });
});

describe('admin edits', () => {
  it('moves a challenge to the difficulty an admin puts it on', () => {
    const moved = challengePool('uncommon', { retier: { legendary_golfAlbatross_1: 'uncommon' } });
    expect(moved.some(c => c.id === 'legendary_golfAlbatross_1')).toBe(true);
    const gone = challengePool('legendary', { retier: { legendary_golfAlbatross_1: 'uncommon' } });
    expect(gone.some(c => c.id === 'legendary_golfAlbatross_1')).toBe(false);
  });

  it('folds an added challenge into the rotation it was filed under', () => {
    const extra = [{ id: 'x_test', tier: 'rare', metric: 'whRounds', target: 4, text: 'Test' }];
    expect(challengePool('rare', { extra }).some(c => c.id === 'x_test')).toBe(true);
    expect(challengePool('uncommon', { extra }).some(c => c.id === 'x_test')).toBe(false);
  });

  it('drops an added challenge the games could never report', () => {
    // The admin form only offers real metrics, but the backlog is a Firestore
    // collection and could hold anything. A challenge nobody can finish must
    // not reach the rotation.
    const extra = [{ id: 'x_bad', tier: 'rare', metric: 'notAThing', target: 4, text: 'Nope' }];
    expect(challengePool('rare', { extra }).some(c => c.id === 'x_bad')).toBe(false);
  });

  it('keeps the day derivable after an edit, and different from before it', () => {
    const edits = { retier: { legendary_golfAlbatross_1: 'uncommon' } };
    const a = dailyChallenges('2026-08-11', edits);
    for (const tier of CHALLENGE_TIER_IDS) expect(a[tier]).toBeTruthy();
    expect(dailyChallenges('2026-08-11', edits)).toEqual(a);
  });

  it('survives an admin emptying a difficulty entirely', () => {
    // Retier every Hard challenge away and the Hard slot has nothing to show.
    // A missing row beats a page that throws.
    const retier = Object.fromEntries(
      challengePool('legendary').map(c => [c.id, 'uncommon']));
    const set = dailyChallenges('2026-08-11', { retier });
    expect(set.legendary).toBe(null);
    expect(set.uncommon).toBeTruthy();
  });
});

describe('claiming opens the box where you won it', () => {
  const card = fs.readFileSync('src/components/DailyChallenges.jsx', 'utf8');

  it('opens the box on the spot rather than sending you somewhere', () => {
    expect(card).toContain('<LootBoxOpener');
    expect(card).toContain("openLootBox(uid, box, { free: true })");
  });

  it('never navigates to the shop, which is a tab and not a route', () => {
    // This was a blank page. /shop has no <Route> — the shop is a tab inside
    // HomePage — so navigate('/shop') matched nothing and rendered nothing.
    const app = fs.readFileSync('src/App.jsx', 'utf8');
    expect(app, 'if /shop became a real route this test can be dropped')
      .not.toContain('path="/shop"');
    expect(card, 'DailyChallenges is navigating to a route that does not exist')
      .not.toContain("navigate('/shop')");
  });

  it('shows the real item in the reveal, not an emoji stand-in', () => {
    expect(card).toContain('<ItemPreview item={opening.result.item} priority />');
  });

  it('still offers a banked box if the open half did not land', () => {
    // Claim and open are two writes. If the second fails the box is banked,
    // and the row has to say so — otherwise a won box is invisible.
    expect(card).toContain('banked > 0');
    expect(card).toContain('openBanked');
  });
});

describe("resetting today's challenges", () => {
  const day = '2026-08-11';
  const reset = (nonce) => ({ reroll: nonce, rerollDate: day });

  it('gives a different three than the schedule would have', () => {
    // Measured across many nonces rather than asserted on one. A reroll draws
    // from the pool at large, so it lands back on the same challenge about
    // once in every pool-size draws — with one nonce this test was a coin
    // flip that happened to be passing, and it started failing the moment the
    // pool grew. A broken reroll scores zero here; a working one scores ~99%,
    // so the floor separates them with room to spare.
    const before = dailyChallenges(day);
    const N = 300;
    const changed = Object.fromEntries(CHALLENGE_TIER_IDS.map(t => [t, 0]));
    for (let i = 0; i < N; i++) {
      const after = dailyChallenges(day, reset(`nonce-${i}`));
      for (const t of CHALLENGE_TIER_IDS) if (after[t].id !== before[t].id) changed[t]++;
    }
    for (const t of CHALLENGE_TIER_IDS) {
      expect(changed[t] / N, `${t} barely moves on a reset`).toBeGreaterThan(0.9);
    }
  });

  it('is the same three for everyone, so nobody gets a private set', () => {
    expect(dailyChallenges(day, reset('abc123'))).toEqual(dailyChallenges(day, reset('abc123')));
  });

  it('gives a different three each time it is pressed', () => {
    const a = dailyChallenges(day, reset('one'));
    const b = dailyChallenges(day, reset('two'));
    expect(CHALLENGE_TIER_IDS.some(t => a[t].id !== b[t].id)).toBe(true);
  });

  it('still honours the seven-day gap it is drawing into', () => {
    // A reset that handed back Tuesday's challenge would be worse than no
    // reset. The candidate set is the same one the scheduled pick draws from.
    //
    // Squeezed to a pool of eight on purpose. Against the full hundred a
    // reroll that ignored the filter entirely would collide with the last
    // seven days only rarely, and this test passed while the filter was
    // deleted — proving nothing. With eight in the pool and seven of them
    // spoken for, exactly one candidate is legal, so an unfiltered draw is
    // wrong seven times in eight.
    const keep = challengePool('legendary').slice(0, NO_REPEAT_DAYS + 1).map(c => c.id);
    const retier = Object.fromEntries(challengePool('legendary')
      .filter(c => !keep.includes(c.id)).map(c => [c.id, 'uncommon']));
    expect(challengePool('legendary', { retier })).toHaveLength(NO_REPEAT_DAYS + 1);

    const days = dates(NO_REPEAT_DAYS + 1, '2026-08-01');
    const recent = new Set(days.slice(0, -1).map(d => dailyChallenges(d, { retier }).legendary.id));
    const last = days[days.length - 1];
    for (const nonce of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const picked = dailyChallenges(last, { retier, reroll: nonce, rerollDate: last }).legendary;
      expect(recent.has(picked.id),
        `reset handed back ${picked.id}, seen in the last week`).toBe(false);
    }
  });

  it('wears off on its own at midnight rather than needing clearing', () => {
    // The nonce carries the date it was issued for. A forgotten reset must
    // not quietly override the schedule for ever.
    const tomorrow = '2026-08-12';
    expect(dailyChallenges(tomorrow, reset('abc123'))).toEqual(dailyChallenges(tomorrow));
  });

  it('leaves the schedule itself alone — a reset moves one day', () => {
    const after = dailyChallenges('2026-08-20');
    dailyChallenges(day, reset('zzz'));
    expect(dailyChallenges('2026-08-20')).toEqual(after);
  });

  it('cannot be used to hand out extra boxes', () => {
    // The rules refuse a difficulty already claimed for that date, and a
    // reset does not change the date. Pressing it repeatedly gives new
    // challenges, not new claims.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const fn = rules.slice(rules.indexOf('function isValidChallengeClaim'));
    expect(fn.slice(0, 1800)).toContain('newIds.hasAll(oldIds)');
    const admin = fs.readFileSync('src/utils/daily/challengeAdmin.js', 'utf8');
    const reseter = admin.slice(admin.indexOf('export async function resetTodaysChallenges'));
    expect(reseter, 'the reset is touching player documents').not.toContain("'users'");
  });
});

describe('progress', () => {
  const c = { id: 't', tier: 'rare', metric: 'whRounds', target: 10, text: 'x' };

  it('counts toward the target and stops there', () => {
    expect(challengeProgress(c, { whRounds: 4 })).toBe(4);
    expect(challengeProgress(c, { whRounds: 40 })).toBe(10);
    expect(challengeProgress(c, {})).toBe(0);
  });

  it('treats junk as no progress rather than as completion', () => {
    for (const bad of [{}, { whRounds: null }, { whRounds: 'lots' }, { whRounds: -5 }]) {
      expect(challengeProgress(c, bad)).toBe(0);
      expect(isChallengeComplete(c, bad)).toBe(false);
    }
    expect(challengeProgress(null, { whRounds: 5 })).toBe(0);
    expect(isChallengeComplete(null, { whRounds: 5 })).toBe(false);
  });

  it('completes at the target, not one past it', () => {
    expect(isChallengeComplete(c, { whRounds: 9 })).toBe(false);
    expect(isChallengeComplete(c, { whRounds: 10 })).toBe(true);
    expect(isChallengeComplete(c, { whRounds: 11 })).toBe(true);
  });

  it('reads as a fraction of the target', () => {
    expect(progressLabel(c, { whRounds: 3 })).toBe('3 / 10');
    expect(progressLabel({ ...c, target: 15000, metric: 'whPoints' }, { whPoints: 2500 }))
      .toBe('2,500 / 15,000');
  });

  it('keeps the high-water mark for a best-of metric, not a running total', () => {
    // Three 2,000-point rounds are not a 6,000-point round, and a challenge
    // that paid out as though they were would be wrong in the player's favour
    // in a way they'd notice immediately.
    expect(METRICS.whPoints.mode).toBe('best');
    const prog = fs.readFileSync('src/utils/daily/challengeProgress.js', 'utf8');
    expect(prog).toContain("mode === 'best' ? Math.max(old, amount) : old + amount");
  });
});

describe('firestore.rules', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  it('bounds a claim to one box of one difficulty', () => {
    const fn = rules.slice(rules.indexOf('function isValidChallengeClaim'));
    // Bounded on the box and on the claimed-challenge ids, not on the
    // difficulty list — see the note in the rule for why that changed.
    expect(fn.slice(0, 1800)).toContain('dU + dR + dL == 1');
    expect(fn.slice(0, 1800)).toContain('newIds.size() == oldIds.size() + 1');
    expect(fn.slice(0, 1800)).toContain('newIds.size() <= 3');
  });

  it('caps the stockpile, which is what makes a forged day not worth it', () => {
    // chDate is client-chosen, so the per-day limit alone is not a bound. The
    // cap is: whatever the date says, nobody holds more than a handful.
    const fn = rules.slice(rules.indexOf('function isValidChallengeClaim'));
    expect(fn.slice(0, 2400)).toMatch(/newBoxes\.get\('loot_legendary', 0\) <= \d+/);
  });

  it('rate-limits claims off server time, not a client clock', () => {
    // Scoped to the function's own body rather than its first 2,400
    // characters. The window version broke the moment the rule gained a
    // comment explaining why its cooldown had changed — it pushed the two
    // lines being checked past the cut-off, and the test failed for a reason
    // that had nothing to do with what it is guarding.
    const fn = /function isValidChallengeClaim\([\s\S]*?\n {4}\}/.exec(rules);
    expect(fn, 'isValidChallengeClaim is gone from the rules').toBeTruthy();
    expect(fn[0]).toContain('request.time ==');
    expect(fn[0]).toMatch(/duration\.value\(\d+, 's'\)/);
  });

  it('protects every challenge field from a free-form self-write', () => {
    const block = rules.match(/function protectedUserFields\(\)\s*\{(.*?)\n {4}\}/s)[1];
    for (const f of ['chDate', 'chProg', 'chClaimed', 'chLastClaimAt', 'freeBoxes']) {
      expect(block, `${f} is writable at will`).toContain(`'${f}'`);
    }
  });

  it('lets a free box be opened without letting coins go down', () => {
    // It used to layer `coins >= before` on top of isValidLootBoxOpen, which
    // meant it inherited that clause's ceiling as well as its floor — and
    // that ceiling was the dearest REWARD any box can pay (3,000,000) rather
    // than anything to do with a free box. The two now carry their own coin
    // bounds and share only the SHAPE: one box, one open, one new item.
    const fn = rules.slice(rules.indexOf('function isValidFreeBoxOpen'));
    expect(fn.slice(0, 900)).toContain('isValidLootBoxShape(before, after)');
    expect(fn.slice(0, 900)).toContain('dCoins >= 0');
    expect(fn.slice(0, 900)).toContain('spent == 1');
    expect(fn.slice(0, 900), 'a free box may not inherit the paid clause')
      .not.toContain('isValidLootBoxOpen(before, after)');
  });

  it('keeps the challenge collections readable by all and writable by admins', () => {
    // Every client needs them to work out the day; only an admin changes them.
    for (const coll of ['challengeConfig', 'challengeBacklog']) {
      const block = rules.slice(rules.indexOf(`match /${coll}/`));
      expect(block.slice(0, 200)).toContain('allow read: if request.auth != null;');
      expect(block.slice(0, 200)).toContain('allow write: if isAdminEmail();');
    }
  });
});


/**
 * ONE GAME EACH, EVERY DAY.
 *
 * Three challenges that all say "play Word Hunt" are not three challenges,
 * they are one with a bigger number on it — the day stops being a tour of the
 * app and becomes a single grind with three rewards hanging off it.
 *
 * The reason this could not be fixed inside a difficulty is that no single
 * difficulty is doing anything wrong. Each queue picks its own longest-unseen
 * challenge perfectly correctly, and the DAY still lands on Word Hunt three
 * times, because nothing was looking at the day. So the three are drawn
 * together now, each one seeing what the earlier ones took.
 */
describe('a day is three different games', () => {
  const day = (d) => CHALLENGE_TIER_IDS.map(t => dailyChallenges(d)[t]);

  it('NEVER REPEATS A GAME WITHIN A DAY, over a long stretch', () => {
    // A year. The failure was always rare-ish rather than constant, so a
    // handful of days would not have caught it.
    const clashes = dates(365)
      .map(d => ({ d, games: day(d).map(gameOf) }))
      .filter(x => new Set(x.games).size !== x.games.length);
    expect(clashes.map(x => `${x.d}: ${x.games.join(', ')}`)).toEqual([]);
  });

  it('gives every challenge a game to belong to', () => {
    // A challenge with no game is invisible to the rule — it would pair with
    // anything, including itself.
    const orphans = BASE_CHALLENGES.filter(c => !gameOf(c));
    expect(orphans.map(c => c.id)).toEqual([]);
  });

  it('groups the casino as ONE game, because its metrics overlap', () => {
    // Slots and Roulette are different games, but `casinoPlays` is satisfied
    // by either — so counting them separately would let a day pair "spin the
    // slots" with "play twenty casino rounds" and call that variety.
    for (const m of ['casinoPlays', 'slotsSpins', 'crapsRolls', 'rouletteSpins']) {
      expect(METRICS[m].game, m).toBe('casino');
    }
  });

  it('keeps enough games in every difficulty for the rule to be satisfiable', () => {
    // If a difficulty ever held only two games, some day would have to repeat
    // one. Checked against the pools rather than assumed from the catalogue.
    for (const tier of CHALLENGE_TIER_IDS) {
      const games = new Set(challengePool(tier).map(gameOf));
      expect(games.size, `${tier} has too few games`).toBeGreaterThanOrEqual(3);
    }
  });

  it('STILL HONOURS THE SEVEN-DAY GAP it always promised', () => {
    // The constraint is additive. Buying variety across the day by repeating
    // challenges within the week would be a straight trade, not a fix.
    const seen = Object.fromEntries(CHALLENGE_TIER_IDS.map(t => [t, new Map()]));
    const fails = [];
    dates(200).forEach((d, i) => {
      const picks = dailyChallenges(d);
      for (const tier of CHALLENGE_TIER_IDS) {
        const id = picks[tier].id;
        const prev = seen[tier].get(id);
        if (prev !== undefined && i - prev <= NO_REPEAT_DAYS) fails.push(`${tier} ${id} after ${i - prev}d`);
        seen[tier].set(id, i);
      }
    });
    expect(fails).toEqual([]);
  });

  it('still gives the same day to everybody, however often it is asked', () => {
    // Every player derives the day from the date with no server involved, so
    // a rotation that depended on call order would hand two people different
    // challenges.
    const first = dailyChallenges('2026-12-25');
    const again = dailyChallenges('2026-12-25');
    for (const tier of CHALLENGE_TIER_IDS) expect(again[tier].id).toBe(first[tier].id);
  });

  it('still uses the whole catalogue rather than one game per difficulty', () => {
    // The lazy way to satisfy "three different games" is to pin a game to a
    // difficulty for ever — Easy is always Word Hunt, Hard is always golf.
    // That trades one kind of monotony for a worse one.
    const perTier = Object.fromEntries(CHALLENGE_TIER_IDS.map(t => [t, new Set()]));
    for (const d of dates(120)) {
      const picks = dailyChallenges(d);
      for (const tier of CHALLENGE_TIER_IDS) perTier[tier].add(gameOf(picks[tier]));
    }
    for (const tier of CHALLENGE_TIER_IDS) {
      expect(perTier[tier].size, `${tier} is stuck on one game`).toBeGreaterThanOrEqual(3);
    }
  });

  it('AN ADMIN RESET STILL LANDS ON THREE DIFFERENT GAMES', () => {
    // A reroll draws outside the schedule, so it needs the rule applied
    // separately — otherwise resetting a day is a way to recreate the pile-up.
    for (const nonce of ['a', 'b', 'c', 'd', 'e']) {
      const picks = dailyChallenges('2026-10-05', { reroll: nonce, rerollDate: '2026-10-05' });
      const games = CHALLENGE_TIER_IDS.map(t => gameOf(picks[t]));
      expect(new Set(games).size, `reroll ${nonce}: ${games.join(', ')}`).toBe(3);
    }
  });

  it('DEGRADES RATHER THAN BREAKING when an admin guts the catalogue', () => {
    // Sweep every non-Word-Hunt challenge into Easy — an ordinary retier, the
    // admin panel's own operation — and Medium and Hard are left holding
    // nothing but Word Hunt. The rule is then arithmetically impossible, and a
    // day with one challenge and two gaps reads as the app being broken, while
    // a repeated game reads as a quiet day.
    const intoEasy = Object.fromEntries(BASE_CHALLENGES
      .filter(c => gameOf(c) !== 'wordHunt')
      .map(c => [c.id, 'uncommon']));
    const picks = dailyChallenges('2026-11-11', { retier: intoEasy });

    for (const tier of CHALLENGE_TIER_IDS) {
      expect(picks[tier], `${tier} vanished`).toBeTruthy();
    }
    // And prove the fallback is what carried it: with only Word Hunt left in
    // two difficulties, the day MUST repeat a game. If this ever stops being
    // true the setup has drifted and the case above is checking nothing.
    expect(gameOf(picks.rare)).toBe('wordHunt');
    expect(gameOf(picks.legendary)).toBe('wordHunt');
  });
});
