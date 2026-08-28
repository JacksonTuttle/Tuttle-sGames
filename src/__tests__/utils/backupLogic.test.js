/**
 * backupLogic.test.js — the decisions a nightly Firestore backup makes.
 *
 * Tested here rather than against a real bucket for two reasons. One of these
 * functions DELETES THINGS, and "run it and see what survives" is not a way to
 * develop a pruner. And the failure this whole system exists to prevent is
 * silent — a backup that reports success and contains nothing is discovered on
 * the one day it is needed, which is the worst possible day to discover it.
 */
import { describe, it, expect } from 'vitest';
import {
  backupPrefix, defaultBucket, operationState, prunable, prefixTime,
  exportIsReal, human, bucketLocationFor,
} from '../../../scripts/lib/backupLogic.mjs';

const DAY = 86_400_000;
const NOW = Date.parse('2026-08-28T05:00:00Z');
/** A prefix as the exporter would have written it `d` days ago. */
const old = (d) => backupPrefix(NOW - d * DAY);

describe('where a backup goes', () => {
  it('gives every run its own prefix, so none overwrites another', () => {
    expect(backupPrefix(NOW)).not.toBe(backupPrefix(NOW + 1000));
  });

  it('sorts chronologically as plain text, which is how anybody reads a bucket', () => {
    const list = [old(0), old(9), old(30), old(2)];
    expect([...list].sort()).toEqual([old(30), old(9), old(2), old(0)]);
  });

  it('has no colons in it — a path somebody has to type at 5am', () => {
    expect(backupPrefix(NOW)).not.toContain(':');
  });

  it('names a bucket per project', () => {
    expect(defaultBucket('tuttlesgames-3233e')).toBe('tuttlesgames-3233e-backups');
  });

  it('TRANSLATES FIRESTORE LOCATIONS INTO STORAGE ONES', () => {
    /**
     * ── A CONFIDENTLY WRONG INSTRUCTION ─────────────────────────────────────
     *
     * Firestore calls its US multi-region `nam5`. Cloud Storage has never heard
     * of it and answers "The specified location constraint is not valid". The
     * script reads the database's location to tell somebody which bucket to
     * create, and the first version handed the Firestore name straight to
     * `gcloud storage buckets create` — so it printed a command that could not
     * work, and somebody ran it.
     *
     * Worse than a vague instruction, because it looked researched.
     */
    expect(bucketLocationFor('nam5'), 'a Firestore name reached a bucket create').toBe('US');
    expect(bucketLocationFor('eur3')).toBe('EU');
    expect(bucketLocationFor('NAM5'), 'the case of the API response mattered').toBe('US');
  });

  it('and leaves a REGIONAL location alone — both services use the same name', () => {
    // The reason this is a table of exceptions rather than a translation layer.
    // Mangling a name that was already right would be a new bug of the same
    // shape pointing the other way.
    expect(bucketLocationFor('us-central1')).toBe('us-central1');
    expect(bucketLocationFor('europe-west1')).toBe('europe-west1');
    expect(bucketLocationFor(''), 'an empty location invented one').toBe('');
    expect(bucketLocationFor(undefined)).toBe('');
  });

  it('can be read back into the time it was written', () => {
    expect(prefixTime(backupPrefix(NOW))).toBe(NOW);
    expect(prefixTime('firestore/nonsense')).toBeNaN();
  });
});

describe('is the export finished', () => {
  it('IS NOT DONE WHILE IT IS STILL RUNNING', () => {
    // The bug this prevents: firing the export and exiting. The operation comes
    // back done:false and stays that way for minutes, so a job that did not
    // poll would go green over a half-written export every single night.
    expect(operationState({ done: false }).done).toBe(false);
    expect(operationState({}).done).toBe(false);
  });

  it('TREATS A DONE-WITH-ERROR AS A FAILURE, not a completion', () => {
    // The shape most likely to be misread: `done: true` is right there, and a
    // check for it alone calls a failed export a success.
    const s = operationState({ done: true, error: { message: 'permission denied' } });
    expect(s.done).toBe(true);
    expect(s.ok, 'a failed export was read as a finished one').toBe(false);
    expect(s.error).toMatch(/permission denied/);
  });

  it('is ok only when it is done and carries no error', () => {
    expect(operationState({ done: true }).ok).toBe(true);
    expect(operationState(null).ok).toBe(false);
    expect(operationState('nonsense').ok).toBe(false);
  });
});

describe('did anything actually land', () => {
  it('REFUSES AN EXPORT THAT IS ONLY ITS OWN METADATA', () => {
    /**
     * A Firestore export ALWAYS writes `.overall_export_metadata`, so "are
     * there objects in the bucket" is satisfied by an export of nothing at all.
     * That is the empty-backup green tick in its purest form: a file exists, a
     * checkmark appears, and the bucket holds no data.
     */
    const r = exportIsReal([
      { name: 'firestore/x/x.overall_export_metadata', size: '120' },
    ]);
    expect(r.ok, 'an export containing no data was accepted').toBe(false);
  });

  it('refuses files that exist but are empty', () => {
    const r = exportIsReal([
      { name: 'firestore/x/x.overall_export_metadata', size: '0' },
      { name: 'firestore/x/all_namespaces/output-0', size: '0' },
    ]);
    expect(r.ok, 'zero bytes was accepted as a backup').toBe(false);
  });

  it('accepts a real one, and says how big it is', () => {
    const r = exportIsReal([
      { name: 'firestore/x/x.overall_export_metadata', size: '120' },
      { name: 'firestore/x/all_namespaces/kind_users/output-0', size: '48000' },
    ]);
    expect(r.ok).toBe(true);
    expect(r.dataFiles).toBe(1);
    expect(r.bytes).toBe(48120);
  });

  it('handles an empty listing without throwing', () => {
    expect(exportIsReal([]).ok).toBe(false);
    expect(exportIsReal(null).ok).toBe(false);
  });
});

describe('pruning old backups', () => {
  it('deletes what is past retention', () => {
    const list = [old(1), old(2), old(3), old(4), old(5), old(6), old(7), old(40), old(50)];
    const doomed = prunable(list, { now: NOW, keepDays: 30, keepAtLeast: 7 });
    expect(doomed.sort()).toEqual([old(40), old(50)].sort());
  });

  it('NEVER DELETES THE NEWEST, whatever the dates say', () => {
    /**
     * ── THE GUARD THAT MATTERS MOST ───────────────────────────────────────
     *
     * An export that has been failing silently for two months leaves EVERY
     * remaining backup older than the retention window. An age-only pruner
     * would then delete all of them — on a schedule, unattended — turning a
     * broken backup job into no backups at all, which is strictly worse than
     * never having built this.
     *
     * So the newest `keepAtLeast` are never candidates, however ancient.
     */
    const ancient = [old(200), old(201), old(202), old(203), old(204), old(205),
      old(206), old(207), old(208)];
    const doomed = prunable(ancient, { now: NOW, keepDays: 30, keepAtLeast: 7 });
    expect(doomed, 'the pruner emptied the bucket').not.toHaveLength(ancient.length);
    expect(doomed).toHaveLength(2);
    // And the two it took are the two OLDEST, not any other two.
    expect(doomed.sort()).toEqual([old(207), old(208)].sort());
    expect(doomed, 'it deleted the most recent backup').not.toContain(old(200));
  });

  it('deletes nothing at all when there are only a few', () => {
    const few = [old(100), old(200)];
    expect(prunable(few, { now: NOW }), 'it pruned a nearly empty bucket').toEqual([]);
  });

  it('keeps everything inside the window even past the floor', () => {
    const many = Array.from({ length: 20 }, (_, i) => old(i));
    expect(prunable(many, { now: NOW, keepDays: 30, keepAtLeast: 7 })).toEqual([]);
  });

  it('ignores anything it cannot read a date out of', () => {
    // A stray object in the bucket must not be deleted, and must not throw.
    const list = [old(40), old(50), 'firestore/manual-copy', ''];
    const doomed = prunable(list, { now: NOW, keepDays: 30, keepAtLeast: 0 });
    expect(doomed).not.toContain('firestore/manual-copy');
    expect(doomed.sort()).toEqual([old(40), old(50)].sort());
  });

  it('survives an empty or missing listing', () => {
    expect(prunable([], { now: NOW })).toEqual([]);
    expect(prunable(null, { now: NOW })).toEqual([]);
  });
});

describe('the size in the log', () => {
  it('reads as a size a person recognises', () => {
    expect(human(512)).toBe('512 B');
    expect(human(48120)).toBe('47.0 KB');
    expect(human(5 * 1024 ** 2)).toBe('5.0 MB');
    expect(human(2.5 * 1024 ** 3)).toBe('2.50 GB');
    expect(human(null)).toBe('0 B');
  });
});
