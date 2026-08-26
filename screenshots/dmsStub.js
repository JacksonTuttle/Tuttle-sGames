/**
 * dmsStub.js — a conversation to photograph.
 *
 * The DM view renders nothing until its listener fires, and the listener is a
 * Firestore query against a thread that does not exist in the harness. So this
 * hands it one conversation and stops.
 *
 * WHY IT IS WORTH PHOTOGRAPHING AT ALL: the chat was reported as looking wrong
 * after a change to how the message list updates, and the fault was a scroll
 * position — the sort of thing jsdom cannot see, because jsdom has no layout.
 * The bubbles, the timestamps and where the list sits relative to the input row
 * only exist in a real browser.
 *
 * Every message carries a createdAt, because a real one always does. The
 * optimistic copy that briefly does not is what the unit test covers.
 */
const at = (minsAgo) => ({ toDate: () => new Date(Date.now() - minsAgo * 60000) });

const THREAD = [
  { id: 'm1', uid: 'alice', text: 'are you playing tonight?', createdAt: at(52) },
  { id: 'm2', uid: 'shot', text: 'yeah after dinner', createdAt: at(50) },
  { id: 'm3', uid: 'alice', text: 'i just beat your golf score btw', createdAt: at(48) },
  { id: 'm4', uid: 'shot', text: 'no chance', createdAt: at(47) },
  { id: 'm5', uid: 'alice', text: 'check the leaderboard 😌', createdAt: at(46) },
  { id: 'm6', uid: 'shot', text: 'ok that was lucky. rematch after the daily', createdAt: at(44) },
  { id: 'm7', uid: 'alice', text: 'bring coins', createdAt: at(3) },
];

export const dmThreadId = (a, b) => [a, b].sort().join('_');
export const listenDMMessages = (_id, cb) => { setTimeout(() => cb(THREAD), 0); return () => {}; };
export const sendDM = () => Promise.resolve();
export const markDMRead = () => Promise.resolve();
export const listenDMThreads = (_uid, cb) => { setTimeout(() => cb([]), 0); return () => {}; };
export const dmUnreadFor = () => 0;
