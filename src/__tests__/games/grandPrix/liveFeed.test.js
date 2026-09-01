/**
 * liveFeed.test.js — a ghost's lap number must never go backwards.
 *
 * The report was "at random times, during hosting a grand prix, the ai will
 * randomly be behind a lap?? Like out of no where." Everything here is written
 * against the newest sample in the buffer, because that is what the ghost's
 * lap, place and phase are all read from in GrandPrixRace.
 */
import { describe, it, expect } from 'vitest';
import { acceptLiveSample, LIVE_BUFFER_MAX } from
  '../../../pages/games/grandPrix/utils/liveFeed';

const S = (seq, extra = {}) => ({ seq, startAt: 1000, lap: 0, x: 0, z: 0, ...extra });
const newest = (buf) => buf[buf.length - 1];

describe('accepting a remote racer\'s samples', () => {
  it('takes the first one whatever it says', () => {
    const buf = [];
    expect(acceptLiveSample(buf, S(7), 1)).toBe('accepted');
    expect(newest(buf).seq).toBe(7);
  });

  it('takes samples that arrive in order', () => {
    const buf = [];
    for (let i = 1; i <= 5; i++) acceptLiveSample(buf, S(i), i);
    expect(buf.map(s => s.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it('rejects a repeat', () => {
    const buf = [];
    acceptLiveSample(buf, S(4), 1);
    expect(acceptLiveSample(buf, S(4), 2)).toBe('duplicate');
    expect(buf).toHaveLength(1);
  });

  it('rejects one that arrives late, rather than putting it last', () => {
    // This is the whole bug. The old guard was `seq !== last.seq`, which is
    // true for an older seq, so a sample from 400ms ago became the newest
    // thing the ghost was drawn from.
    const buf = [];
    acceptLiveSample(buf, S(9), 1);
    expect(acceptLiveSample(buf, S(6), 2)).toBe('stale');
    expect(buf).toHaveLength(1);
    expect(newest(buf).seq).toBe(9);
  });

  it('never lets the lap number fall, however the samples are shuffled', () => {
    // The player-visible symptom, stated directly: the AI drops from L3 to L2
    // and back. Feed a plausible burst — Firestore delivering a cache echo
    // between two server updates, right as the car crosses the line.
    const buf = [];
    const arrivals = [
      S(30, { lap: 2 }), S(31, { lap: 2 }), S(32, { lap: 3 }),
      S(31, { lap: 2 }),                    // the cache echo
      S(33, { lap: 3 }),
      S(29, { lap: 2 }),                    // a straggler from before the line
      S(34, { lap: 3 }),
    ];
    const lapsSeen = [];
    arrivals.forEach((s, i) => { acceptLiveSample(buf, s, i); lapsSeen.push(newest(buf).lap); });

    expect(lapsSeen).toEqual([2, 2, 3, 3, 3, 3, 3]);
    for (let i = 1; i < lapsSeen.length; i++) {
      expect(lapsSeen[i], `lap went ${lapsSeen[i - 1]} → ${lapsSeen[i]}`)
        .toBeGreaterThanOrEqual(lapsSeen[i - 1]);
    }
  });

  it('does not let a stale sample un-finish a car either', () => {
    // phase comes off the same sample, so the ordering bug could also take a
    // chequered flag back off a ghost and re-rank it among the cars still out.
    const buf = [];
    acceptLiveSample(buf, S(50, { phase: 'racing' }), 1);
    acceptLiveSample(buf, S(51, { phase: 'finished', timeMs: 91234 }), 2);
    acceptLiveSample(buf, S(50, { phase: 'racing' }), 3);
    expect(newest(buf).phase).toBe('finished');
  });

  it('empties the buffer when the room starts a different race', () => {
    /**
     * seq restarts with the race, so without this the second race's samples
     * would all read as stale against the first race's and every ghost on the
     * grid would freeze on the starting line — worse than the bug being fixed,
     * and completely silent.
     */
    const buf = [];
    for (let i = 1; i <= 10; i++) acceptLiveSample(buf, S(i, { lap: 2 }), i);
    expect(acceptLiveSample(buf, { seq: 1, startAt: 2000, lap: 0 }, 11)).toBe('restarted');
    expect(buf).toHaveLength(1);
    expect(newest(buf).startAt).toBe(2000);

    // …and the new race then runs normally rather than being rejected.
    expect(acceptLiveSample(buf, { seq: 2, startAt: 2000, lap: 0 }, 12)).toBe('accepted');
    expect(buf).toHaveLength(2);
  });

  it('keeps a bounded window, dropping the oldest', () => {
    const buf = [];
    for (let i = 1; i <= LIVE_BUFFER_MAX + 6; i++) acceptLiveSample(buf, S(i), i);
    expect(buf).toHaveLength(LIVE_BUFFER_MAX);
    expect(buf[0].seq).toBe(7);
    expect(newest(buf).seq).toBe(LIVE_BUFFER_MAX + 6);
  });

  it('takes a sample with no seq at all rather than freezing the ghost', () => {
    // Mid-deploy, a phone on the old build publishes without the field. There
    // is nothing to order by; a stopped car is worse than an out-of-order one.
    const buf = [];
    acceptLiveSample(buf, S(5), 1);
    expect(acceptLiveSample(buf, { startAt: 1000, lap: 1 }, 2)).toBe('accepted');
    expect(newest(buf).lap).toBe(1);
  });

  it('stamps arrival time, which is what the dead-reckoner calibrates on', () => {
    const buf = [];
    acceptLiveSample(buf, S(1), 12345);
    expect(newest(buf).tArrive).toBe(12345);
  });

  it('copies the sample instead of holding the caller\'s object', () => {
    // The listener hands over ch.doc.data(); keeping a reference to something
    // Firestore may reuse is how a buffer quietly rewrites its own history.
    const buf = [];
    const incoming = S(1, { lap: 1 });
    acceptLiveSample(buf, incoming, 1);
    incoming.lap = 99;
    expect(newest(buf).lap).toBe(1);
  });
});
