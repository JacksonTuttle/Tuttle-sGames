/**
 * practiceRestart.test.js — what R does in the Daily Racer, branch by branch.
 *
 * "Make it like a restart. It will count as an attempt if they haven't done
 * an official run yet." An attempt is counted when a run ENDS, so a restart
 * that abandoned a run would have been a free extra warm-up without the
 * counting here. Every branch of the decision is a case, and the screen's
 * wiring is pinned to the source: the key is only useful if the racer calls
 * it, and the racer is a WebGL screen the suite cannot mount.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { practiceRestart, PRACTICE_CAP } from '../../../pages/games/dailyRacer/utils/restart';

const mid = (over = {}) => ({ isPractice: true, runPhase: 'racing', todayTime: null, practiceCount: 0, ...over });

describe('practiceRestart', () => {
  it('MID-RUN BEFORE THE OFFICIAL RUN: the abandoned run counts, and the restart is allowed', () => {
    expect(PRACTICE_CAP).toBe(3);
    expect(practiceRestart(mid({ practiceCount: 0 }))).toEqual({ ok: true, counts: true });
    expect(practiceRestart(mid({ practiceCount: 1 }))).toEqual({ ok: true, counts: true });
  });

  it('DOES NOTHING DURING THE THIRD PRACTICE RUN - a fourth attempt is not yours', () => {
    expect(practiceRestart(mid({ practiceCount: 2 }))).toEqual({ ok: false, counts: false });
    expect(practiceRestart(mid({ practiceCount: 3 }))).toEqual({ ok: false, counts: false });
  });

  it('AFTER THE OFFICIAL RUN practice is unlimited: restart freely, nothing counts', () => {
    const t = { date: '2026-09-18', timeMs: 40000 };
    expect(practiceRestart(mid({ todayTime: t, practiceCount: 0 }))).toEqual({ ok: true, counts: false });
    expect(practiceRestart(mid({ todayTime: t, practiceCount: 9 }))).toEqual({ ok: true, counts: false });
    // A DNF is still an official run done for the day.
    expect(practiceRestart(mid({ todayTime: { dnf: true }, practiceCount: 9 }))).toEqual({ ok: true, counts: false });
  });

  it('ON THE FINISH OR CRASH SCREEN the run already counted: Run Again with a key, under its rule', () => {
    for (const runPhase of ['finished', 'crashed']) {
      expect(practiceRestart(mid({ runPhase, practiceCount: 1 }))).toEqual({ ok: true, counts: false });
      expect(practiceRestart(mid({ runPhase, practiceCount: 3 })), `${runPhase}: a fourth practice`).toEqual({ ok: false, counts: false });
      expect(practiceRestart(mid({ runPhase, practiceCount: 3, todayTime: { timeMs: 1 } }))).toEqual({ ok: true, counts: false });
    }
  });

  it('NEVER RESTARTS AN OFFICIAL RUN, in any phase', () => {
    for (const runPhase of ['prestart', 'countdown', 'racing', 'finished', 'crashed']) {
      expect(practiceRestart(mid({ isPractice: false, runPhase }))).toEqual({ ok: false, counts: false });
    }
  });

  it('counts during the countdown too - the lights are part of the run', () => {
    expect(practiceRestart(mid({ runPhase: 'countdown' }))).toEqual({ ok: true, counts: true });
    expect(practiceRestart(mid({ runPhase: 'prestart' }))).toEqual({ ok: true, counts: true });
  });
});

describe('the racer wires it up', () => {
  const src = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerGame.jsx', 'utf8');

  it('LISTENS FOR R ONLY WHILE RACING, and asks the decision before every restart', () => {
    expect(src).toMatch(/useRestartKey\(restartPractice, \{ active: bootState === 'racing' \}\)/);
    const cb = src.slice(src.indexOf('const restartPractice'), src.indexOf('useRestartKey(restartPractice'));
    expect(cb).toMatch(/practiceRestart\(\{ isPractice: isPracticeRef\.current, runPhase, todayTime, practiceCount \}\)/);
    expect(cb, 'a refused restart still restarted').toMatch(/if \(!d\.ok\) return;/);
    expect(cb, 'the abandoned run was not counted').toMatch(/if \(d\.counts\) setPracticeCount\(c => c \+ 1\);/);
    expect(cb, 'it restarted as something other than practice').toMatch(/startRun\(raceTrackRef\.current, true\)/);
  });
});
