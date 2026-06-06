/**
 * format.js — Shared string formatting helpers.
 */

/**
 * Shortens a full name to "First L." format for compact UI display.
 * Single-word names are returned as-is.
 *
 * @example shortName("Jackson Tuttle") // "Jackson T."
 * @example shortName("Alice")          // "Alice"
 *
 * @param {string} fullName
 * @returns {string}
 */
export function shortName(fullName) {
  const parts = (fullName || '').trim().split(/\s+/);
  if (parts.length <= 1) return parts[0] || '?';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}
