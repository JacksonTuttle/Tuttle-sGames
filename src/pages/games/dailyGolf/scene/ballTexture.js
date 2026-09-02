import * as THREE from 'three';

// USA ball: banded red/white/blue canvas texture, drawn once and cached —
// shared by the in-game Ball mesh and the shop's spinning preview.
let usaBallTex = null;
export function getUsaBallTex() {
  if (usaBallTex) return usaBallTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#dc2626'; ctx.fillRect(0, 0, 64, 22);
  ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 22, 64, 20);
  ctx.fillStyle = '#1e3a8a'; ctx.fillRect(0, 42, 64, 22);
  ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif';
  for (let i = 0; i < 4; i++) ctx.fillText('★', 6 + i * 16, 56);
  usaBallTex = new THREE.CanvasTexture(c);
  return usaBallTex;
}

// Turtle ball: green shell with darker scute spots, drawn once and cached.
let turtleBallTex = null;
export function getTurtleBallTex() {
  if (turtleBallTex) return turtleBallTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3f9d63'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#2a7047';
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const x = col * 16 + (row % 2 ? 8 : 0);
      ctx.beginPath();
      ctx.arc(x + 8, row * 16 + 8, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  turtleBallTex = new THREE.CanvasTexture(c);
  return turtleBallTex;
}

// 8-ball: glossy black with the classic white "8" roundel.
let eightBallTex = null;
export function getEightBallTex() {
  if (eightBallTex) return eightBallTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0b0b0b'; ctx.fillRect(0, 0, 64, 64);
  // Two roundels (front/back of the sphere) so one always faces the camera.
  for (const cx of [16, 48]) {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.arc(cx, 32, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b0b0b';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('8', cx, 33);
  }
  eightBallTex = new THREE.CanvasTexture(c);
  return eightBallTex;
}

// Beach ball: bright vertical wedges, like the classic inflatable.
let beachBallTex = null;
export function getBeachBallTex() {
  if (beachBallTex) return beachBallTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const wedges = ['#ef4444', '#f8fafc', '#facc15', '#f8fafc', '#3b82f6', '#f8fafc', '#4ade80', '#f8fafc'];
  wedges.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(i * 8, 0, 8, 64);
  });
  beachBallTex = new THREE.CanvasTexture(c);
  return beachBallTex;
}

// Inferno: dark base with licking orange/yellow flame tongues.
let infernoBallTex = null;
export function getInfernoBallTex() {
  if (infernoBallTex) return infernoBallTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#7c2d12'; ctx.fillRect(0, 0, 64, 64);
  for (const [col, h] of [['#ea580c', 26], ['#f97316', 18], ['#facc15', 10]]) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, 64);
    for (let x = 0; x <= 64; x += 8) {
      ctx.lineTo(x, 64 - h - Math.sin(x / 5) * 6);
    }
    ctx.lineTo(64, 64);
    ctx.closePath();
    ctx.fill();
  }
  infernoBallTex = new THREE.CanvasTexture(c);
  return infernoBallTex;
}

// Camo: overlapping olive/tan blotches.
let camoBallTex = null;
export function getCamoBallTex() {
  if (camoBallTex) return camoBallTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#4d5d3a'; ctx.fillRect(0, 0, 64, 64);
  // Fixed blotch layout (not random) so the texture is identical every run.
  const blobs = [
    ['#2f3a24', 10, 12, 11], ['#2f3a24', 44, 40, 13], ['#2f3a24', 26, 54, 9],
    ['#6b7d52', 34, 14, 10], ['#6b7d52', 8, 44, 12], ['#6b7d52', 56, 20, 9],
    ['#8a7f5c', 20, 32, 7], ['#8a7f5c', 50, 58, 8],
  ];
  for (const [col, x, y, r] of blobs) {
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  camoBallTex = new THREE.CanvasTexture(c);
  return camoBallTex;
}

// Textured ball skins — id → cached-texture factory.
// Supernova (loot-box legendary): a white-hot core bleeding out through
// gold into deep violet, with flare spokes. Drawn once and cached like the
// rest — the only legendary ball, and it should not look like a flat colour.
let supernovaBallTex = null;
export function getSupernovaBallTex() {
  if (supernovaBallTex) return supernovaBallTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1e1b4b'; ctx.fillRect(0, 0, 128, 128);
  // Two cores, so one always faces the camera as the ball tumbles.
  for (const cx of [32, 96]) {
    const g = ctx.createRadialGradient(cx, 64, 2, cx, 64, 40);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.22, '#fef08a');
    g.addColorStop(0.5, '#f97316');
    g.addColorStop(0.78, '#7c3aed');
    g.addColorStop(1, 'rgba(30,27,75,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, 64, 40, 0, Math.PI * 2); ctx.fill();
    // Flare spokes
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 8, 64 + Math.sin(a) * 8);
      ctx.lineTo(cx + Math.cos(a) * 34, 64 + Math.sin(a) * 34);
      ctx.stroke();
    }
  }
  supernovaBallTex = new THREE.CanvasTexture(c);
  return supernovaBallTex;
}

const BALL_SKIN_TEXTURES = {
  ball_usa: getUsaBallTex,
  ball_turtle: getTurtleBallTex,
  ball_eight: getEightBallTex,
  ball_beach: getBeachBallTex,
  ball_inferno: getInfernoBallTex,
  ball_camo: getCamoBallTex,
  ball_supernova: getSupernovaBallTex,
};

// Solid-color ball skins (no texture needed) — key is the shop item id.
export const BALL_SKIN_COLORS = {
  ball_gold: '#eab308',
  ball_neon: '#39ff14',
  ball_glacier: '#7dd3fc',
  ball_bubblegum: '#f9a8d4',
  ball_royal: '#7c3aed',
  ball_toxic: '#a3e635',
  ball_midnight: '#1f2937',
  // ── Loot-box only (see utils/lootItems.js) ──
  ball_moon: '#d6d3d1',
  ball_slate: '#475569',
  ball_coral: '#fb7185',
  ball_jade: '#10b981',
  ball_plum: '#7e22ce',
  ball_lava: '#ea580c',
  ball_honey: '#f59e0b',
  ball_abyss: '#0f172a',
  ball_aurora: '#4ade80',
  ball_obsidian: '#18181b',
  ball_prism: '#e9d5ff',
  // ── Mythic box ──
  ball_quasar: '#f5d0fe',
  ball_meteor: '#b45309',
  ball_helios: '#fde047',
  ball_titan: '#e08e45',
  ball_pulsar: '#dbeafe',
  ball_oblivion: '#0a0a0a',
  // ── Eternal box ──
  ball_aeon: '#d4af37',
  ball_ambrosia: '#fcd34d',
  ball_seraph: '#fffbeb',
  ball_olympus: '#f1f5f9',
  ball_ascension: '#e0f2fe',
  ball_eternity: '#c7d2fe',
  // ── The floor of each tier (see the notes in lootItems.js) ──
  ball_pebble: '#a8a29e',
  ball_clay: '#b45309',
  ball_moss: '#5f7a4a',
  ball_thunderhead: '#4b5563',
  ball_emberglass: '#c2410c',
  ball_moonstone: '#a5c8e8',
  ball_nova: '#fff3c4',
  ball_perihelion: '#ffb26b',
  ball_ionstorm: '#9fe8ff',
};

// Resolves a shop skin id to the <meshLambertMaterial> props for a ball
// mesh — shared by the in-game Ball and the shop's spinning preview so they
// can never drift out of sync on what a skin actually looks like.
export function ballMaterialProps(skin) {
  const tex = BALL_SKIN_TEXTURES[skin];
  if (tex) return { map: tex() };
  if (BALL_SKIN_COLORS[skin]) return { color: BALL_SKIN_COLORS[skin] };
  return { color: '#f8fafc' };
}
