import { collection, doc, setDoc, getDoc, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { calcHandScore, isHandComplete } from './deck';

// ── SEEDED RNG ────────────────────────────────────────────────────────────────

function seedFromStr(str) {
  let h = 0xdeadbeef;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 2654435761);
  }
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SUITS = ['♠', '♥', '♦', '♣'];
const VALUES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function seededShuffledDeck(numDecks, rng) {
  const deck = [];
  for (let d = 0; d < numDecks; d++) {
    for (const suit of SUITS) {
      for (const value of VALUES) {
        deck.push({ suit, value });
      }
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// ── DATE HELPERS ──────────────────────────────────────────────────────────────

export function todayDateStr() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD UTC
}

// ── SEEDED ROUND INIT ─────────────────────────────────────────────────────────

export function initSeededRound(dateStr, holeNumber) {
  const rng = mulberry32(seedFromStr(`${dateStr}-hole-${holeNumber}`));
  const deck = seededShuffledDeck(3, rng);
  const humanCards = [];
  for (let i = 0; i < 6; i++) humanCards.push({ ...deck.shift(), faceUp: false });
  const firstDiscard = deck.shift();
  return { deck, discard: [firstDiscard], humanCards };
}

export function buildCoffeeGolfState(dateStr) {
  const round = initSeededRound(dateStr, 1);
  return {
    ...round,
    aiHands: [],
    phase: 'setup',
    turnStep: 'draw',
    drawnCard: null,
    drawnFrom: null,
    currentPlayer: 0,
    setupFlipsLeft: 2,
    lastRound: false,
    lastRoundInitiator: -1,
    finalTurnsLeft: 0,
    humanScores: [],
    roundScoreHuman: 0,
    round: 1,
    totalRounds: 6,
    numAI: 0,
    dateStr,
    message: 'Tap 2 of your cards to peek at them',
  };
}

// ── SOLO TURN LOGIC ───────────────────────────────────────────────────────────

function endRoundSolo(gs) {
  const humanCards = gs.humanCards.map(c => ({ ...c, faceUp: true }));
  const roundScoreHuman = calcHandScore(humanCards);
  return {
    ...gs,
    humanCards,
    aiHands: [],
    drawnCard: null,
    drawnFrom: null,
    turnStep: 'draw',
    phase: 'roundReveal',
    roundScoreHuman,
    roundScoreAIs: [],
    curtRule: null,
    message: 'Hole complete!',
  };
}

export function concludeTurnSolo(gs) {
  const base = { ...gs, drawnCard: null, drawnFrom: null };
  if (isHandComplete(base.humanCards)) {
    return endRoundSolo({ ...base, lastRound: true, lastRoundInitiator: 0, finalTurnsLeft: 0 });
  }
  return { ...base, currentPlayer: 0, turnStep: 'draw' };
}

// ── FIRESTORE HELPERS ─────────────────────────────────────────────────────────

export async function fetchTodayScore(uid) {
  const dateStr = todayDateStr();
  try {
    const snap = await getDoc(doc(db, 'coffeeGolfScores', `${dateStr}_${uid}`));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

export async function submitDailyCoffeeGolfScore({ uid, name, photoURL, totalScore, holeScores }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'coffeeGolfScores', `${dateStr}_${uid}`), {
    date: dateStr,
    uid,
    name,
    photoURL: photoURL || null,
    totalScore,
    holeScores,
    completedAt: Date.now(),
  });
}

export function listenDailyCoffeeGolfLeaderboard(dateStr, callback) {
  const q = query(
    collection(db, 'coffeeGolfScores'),
    where('date', '==', dateStr),
    orderBy('totalScore', 'asc'),
    limit(20)
  );
  return onSnapshot(q, snap => {
    callback(snap.docs.map(d => d.data()));
  }, () => callback([]));
}
