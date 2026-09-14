/**
 * coinText — a display string with the coin mark drawn in.
 *
 * Toasts, flash banners, confirm-dialog labels and button captions are built
 * as STRINGS ("+400 🪙", "Buy for 🪙 5,000") long before anything renders
 * them, and a string cannot hold a component. Rather than rewrite forty-odd
 * producers, the handful of places that RENDER those strings pass them
 * through here, which splits on the emoji and drops the Coin SVG in each gap.
 * See Coin.jsx for why the emoji itself cannot be relied on.
 *
 * Anything that is not a string (already a node, a number) passes straight
 * through, so a sink can wrap unconditionally.
 */
import { Fragment } from 'react';
import Coin from '../components/Coin';

export const COIN_EMOJI = '🪙';

export function coinText(value) {
  if (typeof value !== 'string' || !value.includes(COIN_EMOJI)) return value;
  const parts = value.split(COIN_EMOJI);
  return parts.map((part, i) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 && <Coin />}
    </Fragment>
  ));
}
