/**
 * copy.mjs — every word the Google Ads campaign runs, as data.
 *
 * The brief (campaign.md) and the owner's page are both generated from this
 * file by brief.mjs, and adCopy.test.js checks it against Google's limits:
 * a search headline is 30 characters, a description 90, a Responsive
 * Display Ad's long headline 90 and its business name 25. Copy that fails a
 * limit is refused by the Ads editor at paste time, on a phone, which is the
 * worst place to find out.
 *
 * ── WHAT IS DELIBERATELY NOT HERE ───────────────────────────────────────────
 *
 * No casino word. The site has play-money blackjack, craps, roulette and
 * slots, and Google's "Gambling and games" policy treats simulated gambling
 * ("social casino games") as restricted content that needs a certification
 * this account does not hold. An ad that names them is disapproved; an ad
 * that does not name them advertises the eleven other games, which is the
 * pitch anyway. The test refuses the words outright.
 */

export const FINAL_URL = 'https://tuttlesgames.com/?utm_source=google&utm_medium=cpc&utm_campaign=launch';
export const BUSINESS_NAME = "Tuttle's Games";

/** Search: one campaign, three ad groups. Each is a Responsive Search Ad:
 *  up to 15 headlines (Google shows 3 at a time) and 4 descriptions (2 at a
 *  time). `pin` fixes a headline to position 1 so the brand always shows. */
export const SEARCH_AD_GROUPS = [
  {
    name: 'Play with friends',
    keywords: [
      'free online games to play with friends',
      'games to play with friends online',
      'multiplayer browser games free',
      'free games to play with family online',
      'online games with friends no download',
      'browser games with leaderboards',
    ],
    headlines: [
      { text: "Tuttle's Games", pin: 1 },
      { text: 'A Dozen Free Games' },
      { text: 'Play Against Your Friends' },
      { text: 'No Download, Free Forever' },
      { text: 'Mini Golf, Word Hunt & More' },
      { text: 'One Coin Balance, Every Game' },
      { text: 'Daily Leaderboards' },
      { text: 'Invite Friends, Race Them Live' },
      { text: 'Plays On Any Phone' },
      { text: 'Try It As A Guest' },
      { text: 'Made By A Family, For Yours' },
      { text: '3D Mini Golf In Your Browser' },
    ],
    descriptions: [
      { text: 'Mini golf, Word Hunt, racing, Turtle Warfare and cards. Free, no download, any phone.' },
      { text: 'Invite friends to a room and play head-to-head. One coin balance across every game.' },
      { text: 'Play as a guest in seconds. A free account keeps your coins, friends, streaks and dailies.' },
      { text: 'A dozen games built by one family for evenings, road trips and beating your cousins.' },
    ],
  },
  {
    name: 'Mini golf',
    keywords: [
      'online mini golf game',
      '3d mini golf online free',
      'mini golf game browser',
      'play mini golf online with friends',
      'daily golf game online',
    ],
    headlines: [
      { text: "Tuttle's Games", pin: 1 },
      { text: '3D Mini Golf, Free Online' },
      { text: 'A New Course Every Day' },
      { text: 'Play Mini Golf With Friends' },
      { text: 'No Download, Any Phone' },
      { text: 'Daily Golf Leaderboard' },
      { text: 'Aim, Putt, Beat Your Friends' },
      { text: 'Plus A Dozen Other Games' },
      { text: 'Try It As A Guest' },
      { text: 'Free Forever' },
    ],
    descriptions: [
      { text: '3D mini golf in your browser: a fresh course every day, plus rooms to play your friends.' },
      { text: 'Putt against your friends or the daily leaderboard. Free, no download, any phone.' },
      { text: 'One of a dozen free games with one shared coin balance: Word Hunt, racing, cards and more.' },
      { text: 'Play as a guest right now. A free account keeps your scores, streaks and coins.' },
    ],
  },
  {
    name: 'Word games',
    keywords: [
      'word hunt game online',
      'word hunt online free',
      'boggle online free',
      'word search game free online',
      'daily word game',
      'word game to play with friends',
    ],
    headlines: [
      { text: "Tuttle's Games", pin: 1 },
      { text: 'Word Hunt, Free Online' },
      { text: 'Same Board, 90 Seconds' },
      { text: 'A New Word Hunt Every Day' },
      { text: 'Play Word Hunt With Friends' },
      { text: 'See Who Found The Long Word' },
      { text: 'No Download, Any Phone' },
      { text: 'Daily Leaderboard' },
      { text: 'Plus A Dozen Other Games' },
      { text: 'Free Forever' },
    ],
    descriptions: [
      { text: 'Trace words on a 4x4 board in 90 seconds. Same board for everyone, so the board is fair.' },
      { text: 'Host a room and play Word Hunt live against friends, then watch every word revealed.' },
      { text: 'Free, no download, any phone. One of a dozen games sharing one coin balance.' },
      { text: 'Play for fun as a guest right now. A free account keeps your daily scores and streaks.' },
    ],
  },
];

/** Negative keywords, campaign-wide. Casino terms because of the policy
 *  above; the rest are searches this site cannot satisfy. */
export const NEGATIVE_KEYWORDS = [
  'casino', 'slots', 'slot machine', 'blackjack', 'poker', 'roulette', 'craps',
  'gambling', 'real money', 'bet', 'betting', 'sweepstakes',
  'download', 'apk', 'app store', 'play store', 'steam', 'xbox', 'playstation', 'switch',
  'unblocked', 'hack', 'hacks', 'cheat', 'cheats', 'mod', 'free coins',
  'wordle', 'scrabble', 'topgolf', 'putt putt near me', 'mini golf near me',
];

/** Responsive Display Ad text assets. Images are in banners/. */
export const DISPLAY = {
  businessName: BUSINESS_NAME,
  headlines: [
    'A Dozen Free Games',
    'Play Against Your Friends',
    "Tuttle's Games",
    'Mini Golf, Word Hunt & More',
    'Free, No Download',
  ],
  longHeadline: 'A dozen free games to play against your friends. One coin balance, daily leaderboards.',
  descriptions: [
    'Mini golf, Word Hunt, racing, Turtle Warfare and cards. Free, plays on any phone.',
    'Invite friends to a room and play head-to-head. Try it as a guest in seconds.',
    'Made by one family for evenings, road trips and beating your cousins.',
  ],
  callToAction: 'Play now',
};

/** Words the test refuses anywhere in the copy, see the header. */
export const FORBIDDEN = ['casino', 'slots', 'slot', 'blackjack', 'craps', 'roulette', 'jackpot', 'bet', 'gambl', 'poker'];

export const LIMITS = { headline: 30, description: 90, longHeadline: 90, businessName: 25 };
