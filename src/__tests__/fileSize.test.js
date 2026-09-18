/**
 * fileSize.test.js — the big files may shrink, and may not grow.
 *
 * ── WHY A RATCHET AND NOT A LIMIT ───────────────────────────────────────────
 *
 * Forty-one source files are over 500 lines and the largest is 1,862. Splitting
 * them is worth doing and it is not worth doing all at once: these are live
 * game screens, a refactor of one is a day's careful work, and a bad split
 * makes a file harder to follow rather than easier. A hard 500-line limit would
 * therefore have to be switched off on the day it was written, and a limit that
 * is off is worse than none because it still looks like one on the repo page.
 *
 * So this works the way the lint gate works: whatever the biggest files are
 * today is the ceiling, and they may only come down. That catches the thing
 * that actually matters — a 1,100-line component quietly becoming 1,400 —
 * while leaving the backlog to be paid off deliberately.
 *
 * LOWER THE NUMBERS WHEN A FILE IS SPLIT. The gate is one-directional, so
 * leaving a stale ceiling silently re-opens the room that was just cleared.
 *
 * Data files are held to a looser standard on purpose: a 1,300-line list of
 * race tracks is a list, and breaking it into four lists of 325 tracks makes
 * nothing clearer. What this is really aimed at is the component and logic
 * files, where length means branching.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The ceiling for each file that is currently over the line, as it stands
 * today. A file not listed here must stay under GENERAL_LIMIT.
 */
const CEILINGS = {
  // 1862 -> 1870: the seven lines explaining why the compass stamp is in the
  // quest-board seed. The compass silently did nothing from the day it shipped
  // until a player said so, and the comment is what stops the next person
  // "simplifying" the seed back to collectedAt alone. Raised deliberately
  // rather than deleting the explanation to fit.
  // Raised 1870 → 1875 for the batch that made claiming a quest atomic: a
  // player reported welcoming their turtle home and never being paid, because
  // the quest clear and the coin payment were two separate writes. The four
  // lines are the batch itself, and the alternative was cutting the comment
  // that records the bug — which is the trade this ceiling exists to prevent,
  // not to force. THIS FILE WANTS SPLITTING: at 1,874 lines it is more than
  // twice the ~800 CLAUDE.md sets as the point to call refactor-scout, and the
  // ceiling is papering over that rather than holding it.
  // 1875 -> 1235: three blocks moved out, as refactor-scout proposed. The rank
  // tables, cost curve and prestige ladder went to turtleRanks.js (a module
  // with no imports, so a cycle is not expressible); the quest catalogue and
  // board to turtleQuests.js; the escape multiples and the lockpick to
  // turtleEscape.js. Each is re-exported from here so no call site moved. The
  // file had been at twice the split threshold for months and its ceiling had
  // been raised once already to fit a payout fix. Still over the general limit
  // — what is left is the rate model, the Firestore writes and the battles —
  // but the ceiling now sits nine lines above the file rather than one.
  'src/utils/turtle/turtle.js': 1235,
  'src/pages/games/dailyGolf/utils/courses/gimmicks.js': 1451,
  'src/pages/games/dailyRacer/utils/tracks.js': 1322,
  'src/pages/games/dailyGolf/utils/courses/generated.js': 1317,
  'src/utils/warfare/raid.js': 1241,
  // Joins the list at 1131. It was 1049 — one line under the general limit,
  // which is a place a file only sits by accident — and the shelf added the
  // model behind it: storedOf, ownedCount, and the split of placeBlockedReason
  // into "may you own another" and "does it fit here". That split is the whole
  // safety argument of the feature and both halves belong beside the limits
  // they are about. Listed rather than trimmed because the alternative was
  // deleting the explanation of why putting a building back skips the cap
  // check, which is the one thing a future reader will otherwise "simplify".
  'src/utils/warfare/base.js': 1131,
  'src/pages/games/dailyGolf/utils/courses/expansionTwo.js': 1221,
  // 1171 -> 1260: the shelf. Remove sat in the same button row as Move, fired
  // on one tap, and gave nothing back by design — so a slipped thumb while
  // rearranging permanently destroyed everything sunk into an upgraded
  // building. It did, twice, to a real player, who then proposed the better
  // fix: store it instead, and place it later.
  //
  // A confirmation shipped first and cost 32 lines of this file; the shelf
  // replaced it and gave those back. What is left is the third placement mode
  // — free like a move, from nowhere on the board like a build — which needs
  // its own state, its own branch in onCell, and its own row on the action bar.
  // The tiles themselves were moved out to StoredShelf.jsx rather than raising
  // this further.
  //
  // 1260 -> 1265 -> 1225. It was raised once for a presence bug fix, and then
  // a leaked toast timer needed nine more lines on the same day — which is the
  // point at which raising it again would have been the ratchet eroding rather
  // than holding. SelectedBuilding and UpgradeAction moved out to their own
  // file instead: they are pure presentation over props, with no state and no
  // store access, and neither of the two fixes that hit this ceiling had
  // anything to do with them. They were paying rent in a file they have no
  // reason to be in.
  'src/pages/games/warfare/TurtleWarfareGame.jsx': 1225,
  // 1151 → 1091: the joystick moved out to useRacerJoystick.js so the
  // walkthrough could drive with the same control instead of a lookalike. Down
  // 60 net — the hook took ~72 lines with it and left behind a long note about
  // why its call sits above startRun rather than where the old effect did.
  // +1: the Coin import, when the coin emoji became an SVG.
  // 1092 -> 1106: the R-to-restart key for practice runs. Two imports, a
  // ten-line callback that carries the decision out of utils/restart.js (the
  // decision itself, and the key listener, live in their own files), and the
  // note on it.
  'src/pages/games/dailyRacer/DailyRacerGame.jsx': 1106,
  'src/pages/games/dailyGolf/WeeklyGolfGame.jsx': 1115,
  // Over the 1050 general limit by 12: the tutorial import, and a second
  // RulesButton on the MENU. The existing one is in the in-round header, so the
  // walkthrough was only offered to somebody already playing their one official
  // round of the day — the round it exists to stop being their first.
  // 1062 -> 1084: the for-fun round opened to guests (2.116). A guest flag,
  // five guarded writes the rules would refuse for a guest, a guest note and
  // an account button on the score screen, and the note explaining why.
  'src/pages/games/dailyGolf/DailyGolfGame.jsx': 1084,
  // 1091 -> 1092: one line, the import of BlackjackTutorial. The walkthrough
  // itself lives in its own file; this is the single import that reaches it.
  // +2: the Coin and coinText imports, when the coin emoji became an SVG.
  'src/pages/games/blackjack/BlackjackTable.jsx': 1076,   // +4: the table chat mount and its note
  'src/pages/games/dailyGolf/utils/courses/expansionPool.js': 1069,
  // Over the 1050 general limit by 5: the grass and the bump. `offRoad: 0` in
  // the state and one assignment in the step, from the lateral the step
  // already computes for the walls; then one import, one `now` parameter and
  // one call in resolveCarCollisions, which is the only place a car-to-car
  // contact is known and so the only place it can be counted for the crash
  // sound. The maths for both lives elsewhere (offRoadAt in Daily Racer's
  // physics, utils/carBump.js), so this is the smallest footprint that still
  // puts the numbers where the physics is — the audio reads them from the
  // state, and a sound driven from anywhere else could disagree with the car.
  'src/pages/games/grandPrix/utils/physics.js': 1055,
};

/**
 * What a file not already on the list is allowed to reach.
 *
 * Set above the current largest unlisted file rather than at some ideal, so it
 * is a real gate from the day it lands instead of a wall of failures. It is the
 * NEW files this is mostly protecting.
 */
const GENERAL_LIMIT = 1050;

function sourceFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__') sourceFiles(p, out); }
    else if (/\.(js|jsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

/**
 * Counted the way `wc -l` counts, i.e. newlines — not split('\n').length,
 * which is one MORE for any file ending in a newline (all of them). Every
 * ceiling below was read off `wc -l`, so the first run of this failed on all
 * eleven files by exactly one line.
 */
const lines = (f) => {
  const text = fs.readFileSync(f, 'utf8');
  let n = 0;
  for (const ch of text) if (ch === '\n') n += 1;
  return n;
};

describe('the big files are not getting bigger', () => {
  const files = sourceFiles('src');

  it('read the source at all', () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it('NOTHING HAS GROWN PAST ITS CEILING', () => {
    const grown = [];
    for (const f of files) {
      const n = lines(f);
      const cap = CEILINGS[f] ?? GENERAL_LIMIT;
      if (n > cap) {
        grown.push(`${f} is ${n} lines, over its ${cap}-line ceiling`
          + (CEILINGS[f] ? '' : ` (the general limit for a file not on the list)`));
      }
    }
    expect(grown,
      grown.join('\n  ') + '\n\nSplit something out, or — if the growth is '
      + 'genuinely warranted — raise that one ceiling deliberately and say why '
      + 'in the commit.')
      .toEqual([]);
  });

  it('AND THE CEILINGS THEMSELVES ARE NOT STALE', () => {
    // The failure mode of a ratchet is a ceiling left high after the file was
    // split, which quietly hands back all the room that was just won. If a
    // listed file is now well under its ceiling, the ceiling should come down.
    const slack = [];
    for (const [f, cap] of Object.entries(CEILINGS)) {
      if (!fs.existsSync(f)) {
        slack.push(`${f} no longer exists — remove it from CEILINGS`);
        continue;
      }
      const n = lines(f);
      if (cap - n > 60) slack.push(`${f} is ${n} lines but its ceiling is ${cap} — lower it`);
    }
    expect(slack, slack.join('\n  ')).toEqual([]);
  });
});
