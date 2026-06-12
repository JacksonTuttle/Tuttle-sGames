// A small set of distinct emoji "faces" for AI players, so different AI
// seats are visually distinguishable instead of all showing a plain "A".
const AI_AVATARS = ['🤖', '🦾', '👾', '🛰️', '🎯', '🧠', '🦊', '🐙'];

// AI uids are assigned as `ai_0`, `ai_1`, ... — use that index to pick a
// stable emoji per seat so the same AI keeps the same face all game.
export function aiAvatarEmoji(uid) {
  const match = /ai_(\d+)/.exec(uid || '');
  const idx = match ? parseInt(match[1], 10) : 0;
  return AI_AVATARS[idx % AI_AVATARS.length];
}

// For seats with no uid (e.g. Blackjack AI seats), pick by raw index instead.
export function aiAvatarEmojiByIndex(index) {
  return AI_AVATARS[(index || 0) % AI_AVATARS.length];
}
