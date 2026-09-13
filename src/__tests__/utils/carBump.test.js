/**
 * carBump.test.js — a car hitting another car is counted once, and how hard.
 *
 * "Add a crash sound when you hit another car."
 *
 * The record the race loop keys the sound off. gpBump.test.js checks the real
 * resolver writes it; engineSound.test.js checks the sound plays from it.
 */
import { describe, it, expect } from 'vitest';
import {
  recordBump, noteContact, bumpStrength, BUMP_REPEAT_MS, BUMP_FLOOR,
} from '../../utils/carBump';

describe('recording a bump', () => {
  it('counts a first contact from nothing', () => {
    const rs = {};
    expect(recordBump(rs, 0.5, 1000)).toBe(true);
    expect(rs.bumps).toBe(1);
    expect(rs.lastBumpAt).toBe(1000);
    expect(rs.lastBumpSpeed).toBe(0.5);
  });

  it('COUNTS A CONTACT ONCE, NOT ONCE PER FRAME', () => {
    // Two cars stay overlapping for several frames while they are pushed
    // apart, and a side-by-side pass can rub for a second. Sixty crashes a
    // second is a machine gun, not a bump.
    const rs = {};
    recordBump(rs, 0.5, 1000);
    for (let f = 1; f <= 12; f++) expect(recordBump(rs, 0.5, 1000 + f * 16)).toBe(false);
    expect(rs.bumps).toBe(1);
  });

  it('counts the NEXT real hit', () => {
    const rs = {};
    recordBump(rs, 0.5, 1000);
    expect(recordBump(rs, 0.9, 1000 + BUMP_REPEAT_MS)).toBe(true);
    expect(rs.bumps).toBe(2);
    expect(rs.lastBumpSpeed).toBe(0.9);
  });

  it('keeps the gate between a contact and a second hit', () => {
    // Fixed bounds: longer than a contact's worth of frames, shorter than two
    // hits a person could tell apart. A gate that drifted to a second would
    // swallow the second car in a pile-up.
    expect(BUMP_REPEAT_MS).toBeGreaterThan(100);
    expect(BUMP_REPEAT_MS).toBeLessThan(600);
  });

  it('does not let a suppressed frame overwrite the impact speed', () => {
    // The sound reads lastBumpSpeed on the frame the count moves. A later,
    // gentler rubbing frame must not replace the number the hit was scored at.
    const rs = {};
    recordBump(rs, 0.9, 1000);
    recordBump(rs, 0.1, 1050);
    expect(rs.lastBumpSpeed).toBe(0.9);
  });

  it('records both cars in a contact', () => {
    const a = {}, b = {};
    noteContact(a, b, 0.7, 500);
    expect(a.bumps).toBe(1);
    expect(b.bumps).toBe(1);
    expect(b.lastBumpSpeed).toBe(0.7);
  });

  it('clamps the impact and survives a missing car', () => {
    const rs = {};
    recordBump(rs, 4, 10);
    expect(rs.lastBumpSpeed).toBe(1);
    expect(recordBump(null, 1, 10)).toBe(false);
    expect(recordBump(undefined, 1, 10)).toBe(false);
  });
});

describe('how hard it sounds', () => {
  it('IS STILL HEARD AT A CRAWL — the rub in a slow corner', () => {
    expect(bumpStrength(0)).toBeGreaterThanOrEqual(BUMP_FLOOR);
    expect(bumpStrength(0.1)).toBeGreaterThan(0.3);
  });

  it('is a proper crash flat out', () => {
    expect(bumpStrength(1)).toBeCloseTo(1, 9);
  });

  it('rises with the impact', () => {
    expect(bumpStrength(0.2)).toBeLessThan(bumpStrength(0.5));
    expect(bumpStrength(0.5)).toBeLessThan(bumpStrength(0.9));
  });

  it('keeps the floor a floor, not most of the range', () => {
    expect(BUMP_FLOOR).toBeGreaterThan(0.15);
    expect(BUMP_FLOOR).toBeLessThan(0.5);
  });

  it('never leaves 0..1', () => {
    for (const f of [-1, 0, 0.5, 1, 9, NaN, undefined]) {
      expect(bumpStrength(f)).toBeGreaterThanOrEqual(0);
      expect(bumpStrength(f)).toBeLessThanOrEqual(1);
    }
  });
});
