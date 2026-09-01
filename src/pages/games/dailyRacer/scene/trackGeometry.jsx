/**
 * trackGeometry.jsx — the track itself: road, walls, edge lines, distance
 * markers and the sign that says the finish is coming.
 *
 * Everything here is derived from the track's own points and nothing else,
 * which is the seam: it changes when the ROAD changes, and the scenery around
 * it changes for entirely different reasons.
 */
import * as THREE from 'three';
import { ROAD_Y } from './constants';
import { TRACK_WIDTH, WALL_GAP } from '../utils/tracks';
import { dashSpans, spanCorners } from '../utils/roadMarkings';
import { useMemo } from 'react';

// ── ROAD RIBBON ───────────────────────────────────────────────────────────────
// A handful of these building-block components (marked `export`) are reused
// as-is by GrandPrixScene.jsx for multiplayer racing on the same tracks —
// track/scenery rendering doesn't need to change for that, only the car(s)
// and camera rig do. Left otherwise untouched so Daily Racer itself can't
// regress from that reuse.
export function RoadMesh({ track }) {
  const geom = useMemo(() => {
    const pts = track.points;
    const verts = [];
    const uvs = [];
    for (let i = 0; i < pts.length; i++) {
      const h = track.headings[i];
      const half = (track.widths?.[i] ?? TRACK_WIDTH) / 2;
      const px = Math.cos(h), pz = Math.sin(h);   // perpendicular (right side)
      verts.push(pts[i].x - px * half, ROAD_Y, pts[i].z - pz * half);
      verts.push(pts[i].x + px * half, ROAD_Y, pts[i].z + pz * half);
      uvs.push(0, i * 0.25, 1, i * 0.25);
    }
    const idx = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }, [track]);

  return (
    <mesh geometry={geom} receiveShadow>
      <meshLambertMaterial color="#3d4149" side={THREE.DoubleSide} />
    </mesh>
  );
}

// Barrier walls lining both edges — Trackmania-style light rails
export function WallMeshes({ track }) {
  const geoms = useMemo(() => {
    const pts = track.points;
    const H = 1.5;
    const makeSide = (sign) => {
      const verts = [];
      for (let i = 0; i < pts.length; i++) {
        const h = track.headings[i];
        const off = (track.widths?.[i] ?? TRACK_WIDTH) / 2 + (track.wallGaps?.[i] ?? WALL_GAP);
        const px = Math.cos(h), pz = Math.sin(h);
        const x = pts[i].x + sign * px * off;
        const z = pts[i].z + sign * pz * off;
        verts.push(x, 0, z, x, H, z);
      }
      const idx = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
        idx.push(a, b, c, b, d, c);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    return [makeSide(-1), makeSide(1)];
  }, [track]);

  return (
    <>
      <mesh geometry={geoms[0]} castShadow><meshLambertMaterial color="#dde1e8" side={THREE.DoubleSide} /></mesh>
      <mesh geometry={geoms[1]} castShadow><meshLambertMaterial color="#dde1e8" side={THREE.DoubleSide} /></mesh>
    </>
  );
}

// White edge lines along both sides of the road
export function EdgeLines({ track }) {
  const geom = useMemo(() => {
    const pts = track.points;
    const makeSide = (sign) => {
      const v = [];
      for (let i = 0; i < pts.length; i++) {
        const h = track.headings[i];
        const half = (track.widths?.[i] ?? TRACK_WIDTH) / 2;
        const px = Math.cos(h), pz = Math.sin(h);
        v.push(new THREE.Vector3(pts[i].x + sign * px * (half - 0.5), ROAD_Y + 0.02, pts[i].z + sign * pz * (half - 0.5)));
      }
      return new THREE.BufferGeometry().setFromPoints(v);
    };
    return [makeSide(-1), makeSide(1)];
  }, [track]);

  return (
    <>
      <line geometry={geom[0]}><lineBasicMaterial color="#e8e8ee" /></line>
      <line geometry={geom[1]}><lineBasicMaterial color="#e8e8ee" /></line>
    </>
  );
}

// Checkpoint arches + checkered finish strip
export function TrackMarkers({ track }) {
  const markers = useMemo(() => {
    const make = (idx) => {
      const p = track.points[idx];
      const h = track.headings[idx];
      return { x: p.x, z: p.z, rotY: -h, width: track.widths?.[idx] ?? TRACK_WIDTH };
    };
    return {
      cps: track.checkpoints.map(make),
      finish: make(track.finishIdx),
      start: make(0),
    };
  }, [track]);

  const arch = (m, color, key) => (
    <group key={key} position={[m.x, 0, m.z]} rotation={[0, m.rotY, 0]}>
      {[-1, 1].map(s => (
        <mesh key={s} position={[s * (m.width / 2 + 1), 3, 0]} castShadow>
          <boxGeometry args={[0.7, 6, 0.7]} />
          <meshLambertMaterial color="#d8dce4" />
        </mesh>
      ))}
      <mesh position={[0, 6.2, 0]}>
        <boxGeometry args={[m.width + 3.4, 0.9, 0.9]} />
        <meshLambertMaterial color={color} />
      </mesh>
    </group>
  );

  return (
    <>
      {markers.cps.map((m, i) => arch(m, '#3b82f6', `cp${i}`))}
      {arch(markers.finish, '#d4af6a', 'fin')}
      {/* Checkered strip on the road at the finish */}
      <group position={[markers.finish.x, ROAD_Y + 0.03, markers.finish.z]} rotation={[0, markers.finish.rotY, 0]}>
        {Array.from({ length: 8 }, (_, i) => (
          <mesh key={i} position={[-markers.finish.width / 2 + (i + 0.5) * (markers.finish.width / 8), 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[markers.finish.width / 8, 3]} />
            <meshBasicMaterial color={i % 2 ? '#111' : '#f4f4f4'} />
          </mesh>
        ))}
      </group>
    </>
  );
}

// A roadside "FINISH" warning board (yellow/black caution stripes, like a
// real corner-warning board) planted a bit before the finish line, so
// there's a visible heads-up before you're actually on top of it.
function useFinishSignTexture() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#15181e';
    const stripeBand = (top) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, 256, 26);
      ctx.clip();
      for (let sx = -40; sx < 296; sx += 26) {
        ctx.save();
        ctx.translate(sx, top + 13);
        ctx.rotate(Math.PI / 5);
        ctx.fillRect(-7, -40, 14, 80);
        ctx.restore();
      }
      ctx.restore();
    };
    stripeBand(0);
    stripeBand(102);
    ctx.fillStyle = '#15181e';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FINISH', 128, 65);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);
}

export function FinishAheadSign({ track }) {
  const tex = useFinishSignTexture();
  const m = useMemo(() => {
    const idx = Math.max(0, track.finishIdx - 15);
    const p = track.points[idx];
    const h = track.headings[idx];
    return { x: p.x, z: p.z, rotY: -h, width: track.widths?.[idx] ?? TRACK_WIDTH };
  }, [track]);

  return (
    <group position={[m.x, 0, m.z]} rotation={[0, m.rotY, 0]}>
      <mesh position={[m.width / 2 + 2.4, 2, 0]} castShadow>
        <cylinderGeometry args={[0.14, 0.14, 4, 8]} />
        <meshLambertMaterial color="#2c2f36" />
      </mesh>
      <mesh position={[m.width / 2 + 2.4, 3.6, 0]} rotation={[0, -0.55, 0]} castShadow>
        <planeGeometry args={[2.6, 1.3]} />
        <meshBasicMaterial map={tex} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/**
 * ── ROAD MARKINGS ───────────────────────────────────────────────────────────
 *
 * Reported as "the background at times is boring… the attention span is hard
 * to keep going". A road that is one flat grey ribbon gives the eye nothing to
 * measure speed against: at 90 units a second the scenery on the horizon barely
 * moves, so the car reads as hovering. Dashes streaming under the nose are the
 * single strongest speed cue a driving game has, and this track had none — only
 * two hairline edge lines drawn as `line` primitives, which are one pixel wide
 * and effectively invisible at speed.
 *
 * WHERE the dashes go is in `utils/roadMarkings.js`, deliberately: it is plain
 * arithmetic, so it can be measured by the unit suite, and a marking painted on
 * the grass or fused into one unbroken stripe is invisible to everything else
 * we run.
 *
 * ── WHY ONE MERGED GEOMETRY AND NOT ONE MESH PER DASH ───────────────────────
 *
 * A lap is a few hundred centreline points, so a mesh per dash is a few hundred
 * draw calls added to a scene that already has to hold 60fps on a phone while
 * simulating four cars. Every dash goes into a single BufferGeometry instead —
 * two triangles each, ONE draw call for the whole road, so a hundred dashes
 * cost what one costs.
 */

/**
 * Build one flat quad strip from a list of spans, at height `y`.
 *
 * The corner arithmetic lives in roadMarkings.js rather than here, so that the
 * test which checks the paint lands on the road measures THIS code and not a
 * second copy of it written in the test file — a copy agrees with the original
 * by construction, whichever of the two is wrong.
 */
function stripGeometry(spans, y) {
  const verts = [];
  const idx = [];
  spans.forEach((s, n) => {
    for (const c of spanCorners(s)) verts.push(c.x, y, c.z);
    const b = n * 4;
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function CentreDashes({ track }) {
  const geom = useMemo(() => stripGeometry(dashSpans(track), ROAD_Y + 0.03), [track]);

  // Sits just above the road and below the cars. 0.03 is clear of z-fighting
  // at the distances this camera works over, and meshBasicMaterial means the
  // paint does not dim under the scene lighting the way the road does — a
  // marking that fades in shadow is a marking that stops cueing speed.
  return (
    <mesh geometry={geom}>
      <meshBasicMaterial color="#f2f2f5" />
    </mesh>
  );
}
