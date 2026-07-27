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

// Solid-color ball skins (no texture needed) — key is the shop item id.
export const BALL_SKIN_COLORS = {
  ball_gold: '#eab308',
};

// Resolves a shop skin id to the <meshLambertMaterial> props for a ball
// mesh — shared by the in-game Ball and the shop's spinning preview so they
// can never drift out of sync on what a skin actually looks like.
export function ballMaterialProps(skin) {
  if (skin === 'ball_usa') return { map: getUsaBallTex() };
  if (skin === 'ball_turtle') return { map: getTurtleBallTex() };
  if (BALL_SKIN_COLORS[skin]) return { color: BALL_SKIN_COLORS[skin] };
  return { color: '#f8fafc' };
}
