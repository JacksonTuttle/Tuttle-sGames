import { describe, it, expect } from 'vitest';
import { shortName } from '../../utils/format';

describe('shortName', () => {
  it('shortens a two-word name to "First L."', () => {
    expect(shortName('Jackson Tuttle')).toBe('Jackson T.');
  });

  it('returns a single-word name unchanged', () => {
    expect(shortName('Alice')).toBe('Alice');
  });

  it('uses only the last word for the initial with three-word names', () => {
    expect(shortName('Mary Jane Watson')).toBe('Mary W.');
  });

  it('returns "?" for empty string', () => {
    expect(shortName('')).toBe('?');
  });

  it('handles extra whitespace', () => {
    expect(shortName('  Bob  Smith  ')).toBe('Bob S.');
  });
});
