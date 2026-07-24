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
