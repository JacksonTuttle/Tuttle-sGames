import { Outlet } from 'react-router-dom';
import { can } from '../../utils/social/guest';
import GuestUpsell from '../../components/GuestUpsell';

/**
 * GuestGate — layout route that closes a set of routes to guests.
 *
 * Sits inside ProtectedRoute (so a session already exists) and beside
 * GameGate (which handles admin/beta rollout). Kept as a separate guard
 * rather than folded into GameGate because the two ask different questions
 * — "is this game switched on?" versus "does this need an account?" — and a
 * guest hitting a rollout-hidden game should still be told the rollout
 * answer, not the signup one.
 *
 * Renders the upsell in place instead of redirecting: a guest who deep-links
 * to /blackjack/table should be told what they'd get by signing up, not
 * silently bounced to the home page wondering what happened.
 */
export default function GuestGate({ need }) {
  if (can(need)) return <Outlet />;
  return <GuestUpsell capability={need} page />;
}
