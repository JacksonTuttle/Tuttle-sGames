/**
 * workflowBudget.test.js — how many runners the schedules ask for, and a
 * ceiling on it.
 *
 * ── THE DAY EVERY WORKFLOW WENT RED ─────────────────────────────────────────
 *
 * On 2026-09-25 every workflow in this repository began failing in under five
 * seconds, with no logs and no step ever starting: error triage, the uptime
 * check, the nightly Firestore backup, CI. Nothing was wrong with any of them.
 * The Actions allowance for the month had been spent, and a job that is never
 * started has nothing to write in a log, which is why the failure said nothing
 * at all about its cause.
 *
 * What spent it was one schedule. error-autofix.yml swept every three hours
 * with a 45-minute ceiling, and three of its last four runs ran to that
 * ceiling and were CANCELLED — so eight sweeps a day could bill 360 minutes a
 * day against a private repository's 2,000 a month, and did it while fixing
 * nothing. The uptime check next door reasons carefully in its own comments
 * about costing 360 a MONTH. Both numbers were written down; nothing added
 * them up.
 *
 * ── WHY RUNS AND NOT MINUTES ────────────────────────────────────────────────
 *
 * Minutes are what GitHub bills, and this cannot know them: a job's real
 * duration is not in the repository, and its `timeout-minutes` is a safety
 * ceiling rather than a cost — bounding by timeouts would punish a fast job
 * for having a generous one.
 *
 * What the repository DOES know is how often it asks for a runner, and GitHub
 * bills every job by the minute ROUNDED UP, so one scheduled run is at least
 * one minute whatever it does. That makes the run count a real floor on the
 * bill and the thing that actually went wrong. The second rule covers the
 * other half — a job allowed to run long must not also run often, which is
 * exactly the shape that emptied the account.
 *
 * Both are one-directional ratchets, like the lint gate and the perf budget:
 * LOWER the budget when a cadence is cut, or the room just cleared silently
 * re-opens.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const DIR = '.github/workflows';

/**
 * Scheduled runs a month, at the 30-day figure GitHub's allowance is set in.
 *
 * 630 -> 570. The 30-day record prune added a daily schedule and the gate
 * above refused the total at 660, which is what it is for. The cadence that
 * was cut is error-triage's: its own note already said the queue only has to
 * be fresh by the time the fixer looks and that the fixer's sweep is daily,
 * so six refreshes a day was more than it had an argument for. Every four
 * hours became every eight, which is ~90 runs a month back, and the ratchet
 * comes down with it rather than leaving the room silently re-opened.
 */
const RUNS_BUDGET = 570;

/**
 * A job allowed to run longer than this may be scheduled AT MOST ONCE A DAY.
 * 20 minutes is above every ordinary job here (the longest honest one is the
 * rules deploy at ~11) and below the two that exist to bound an unattended
 * session, which are the ones worth pinning to a daily cadence.
 */
const LONG_MINUTES = 20;

const DAYS = 30;

const files = fs.readdirSync(DIR).filter(f => f.endsWith('.yml'));

/** Every `cron:` in a workflow, in order. */
const cronsIn = (src) => [...src.matchAll(/cron:\s*'([^']+)'/g)].map(m => m[1].trim());

/** The job's `timeout-minutes`, which is the first one in the file. */
const timeoutIn = (src) => Number((src.match(/^\s+timeout-minutes:\s*(\d+)/m) || [])[1]) || 0;

/**
 * Runs a day for one cron expression.
 *
 * It understands the shapes this repository uses and REFUSES anything else
 * rather than guessing — a gate that silently reads an expression it does not
 * understand as "nought a day" is worse than no gate, because it would pass
 * exactly the schedule that breaks the bill.
 */
function runsPerDay(cron) {
  const [minute, hour, dom, month, dow] = cron.split(/\s+/);
  if (cron.split(/\s+/).length !== 5) throw new Error(`not a 5-field cron: ${cron}`);
  if (dom !== '*' || month !== '*' || dow !== '*') {
    throw new Error(`this gate only understands daily schedules, not: ${cron}`);
  }
  if (!/^\d+$/.test(minute)) throw new Error(`a schedule finer than hourly: ${cron}`);
  if (hour === '*') return 24;
  const every = hour.match(/^\*\/(\d+)$/);
  if (every) return Math.ceil(24 / Number(every[1]));
  if (/^\d+$/.test(hour)) return 1;
  if (/^[\d,]+$/.test(hour)) return hour.split(',').length;
  throw new Error(`this gate does not understand the hour field: ${cron}`);
}

const scheduled = files.map(f => {
  const src = fs.readFileSync(path.join(DIR, f), 'utf8');
  const crons = cronsIn(src);
  return {
    file: f,
    perDay: crons.reduce((n, c) => n + runsPerDay(c), 0),
    timeout: timeoutIn(src),
    crons,
  };
}).filter(w => w.crons.length);

describe('the scheduled workflows fit inside the Actions allowance', () => {
  it('ASKS FOR NO MORE RUNNERS THAN THE BUDGET', () => {
    const total = scheduled.reduce((n, w) => n + w.perDay, 0) * DAYS;
    const breakdown = scheduled
      .map(w => `${w.file} ${w.perDay}/day`).join(', ');
    expect(total,
      `the schedules ask for ${total} runs a month (${breakdown}). Every one is `
      + 'a billed minute at least, and when this ran out every workflow in the '
      + 'repository failed in five seconds with no logs — including the nightly '
      + 'backup. Cut a cadence rather than raising this.')
      .toBeLessThanOrEqual(RUNS_BUDGET);
  });

  it('DOES NOT SCHEDULE A LONG JOB OFTEN, which is what actually spent it', () => {
    // Eight 45-minute sweeps a day. Either half is affordable; together they
    // are the whole allowance, and the run count alone would not have caught
    // it — eight a day is only 240 runs a month.
    for (const w of scheduled) {
      if (w.timeout <= LONG_MINUTES) continue;
      expect(w.perDay,
        `${w.file} may run for ${w.timeout} minutes and is scheduled ${w.perDay} `
        + 'times a day. A job with a long ceiling gets one run a day: the ceiling '
        + 'is what it costs when it goes wrong, and it went wrong three times in '
        + 'four. Lower the ceiling or the cadence.')
        .toBeLessThanOrEqual(1);
    }
  });

  it('AND THE BUDGET ITSELF IS NOT STALE', () => {
    // The ratchet. Left above what the schedules actually ask for, the room a
    // cut cleared is quietly available to the next thing that wants it.
    const total = scheduled.reduce((n, w) => n + w.perDay, 0) * DAYS;
    expect(RUNS_BUDGET - total,
      `the schedules now ask for ${total} a month and the budget says `
      + `${RUNS_BUDGET}. Lower it to ${total}.`)
      .toBeLessThanOrEqual(30);
  });
});
