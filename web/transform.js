// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · step 6: transformation. The kitbashed mass stays whole and in place, so the catalogue
// can read it next; it is only cracked:
//   shatter  each fragment cracks into shards (every voxel joins the nearest of a few seed voxels);
//            each shard shrinks a little about its centre (crack), so a fine crack shows between shards,
//            and may turn a few degrees about its own vertical axis (spin).
//   datum    optional faint point lines on each storey's linework.
// Colour is a chroma scan: by height, shard or fragment on a false-colour ramp, or the painting's own.
// Everything is seeded; one output per seed.
import {LEVEL, rng, Mesh} from './morph.js';

export const TF_DEFAULTS = {shards: .5, crack: .15, spin: .1, datum: false, color: 'height'};

// Magenta through blue and cyan to green.
export function chroma(t, v = 1) {
  const h = (300 - 210 * Math.max(0, Math.min(1, t))) / 60, s = .62, c = v * s, x = c * (1 - Math.abs(h % 2 - 1)), m = v - c;
  const [r, g, b] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m].map(u => Math.round(u * 255));
}
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export function transform(kb, lw, P = {}, seed = 1) {
  P = {...TF_DEFAULTS, ...P};
  const r = rng(seed * 6151 + 5), {X, XY, f, NZ, M} = kb;
  const vox = Array.from({length: kb.frags.length + 1}, () => []);
  for (let idx = 0; idx < M.length; idx++) if (M[idx]) vox[M[idx]].push(idx);
  const mesh = new Mesh(), pts = [], col = [], shardOf = new Uint16Array(M.length);   // shard id + 1 per voxel, for the catalogue
  let shards = 0, n = 0;
  for (let id = 1; id < vox.length; id++) {
    const list = vox[id]; if (!list.length) continue;
    n += list.length;
    // Shard seeds: a few voxels of the fragment; every voxel joins the nearest.
    const ns = Math.max(1, Math.min(list.length >> 3, 1 + Math.round(P.shards * 5 * r())));
    const seeds = Array.from({length: ns}, () => { const idx = list[Math.floor(r() * list.length)], k = idx % XY; return [k % X, (k - k % X) / X, Math.floor(idx / XY)]; });
    const parts = seeds.map(() => new Map());
    for (const idx of list) {
      const k = idx % XY, i = k % X, j = (k - i) / X, z = Math.floor(idx / XY);
      let b = 0, bd = Infinity;
      seeds.forEach(([a, c, e], s) => { const d = (a - i) ** 2 + (c - j) ** 2 + 2 * (e - z) ** 2; if (d < bd) { bd = d; b = s; } });
      parts[b].set(idx, [i, j, z]);
    }
    for (const part of parts) {
      if (!part.size) continue;
      shards++;
      for (const idx of part.keys()) shardOf[idx] = shards;
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const [i, j, z] of part.values()) { x0 = Math.min(x0, i); x1 = Math.max(x1, i + 1); y0 = Math.min(y0, j); y1 = Math.max(y1, j + 1); z0 = Math.min(z0, z); z1 = Math.max(z1, z + 1); }
      const ox = (x0 + x1) / 2 * f, oy = (y0 + y1) / 2 * f, oz = (z0 + z1) / 2 * f;
      const ext = Math.max(x1 - x0, y1 - y0, z1 - z0) * f, k = Math.max(.6, 1 - P.crack / ext);   // shrink so a crack of about P.crack m opens
      const ang = (r() * 2 - 1) * P.spin * .3, ca = Math.cos(ang), sa = Math.sin(ang);
      const T = (x, y, z) => { const ax = (x - ox) * k, ay = (y - oy) * k; return [ox + ax * ca - ay * sa, oy + ax * sa + ay * ca, oz + (z - oz) * k]; };
      const base = P.color === 'shard' ? chroma(r()) : P.color === 'fragment' ? chroma((id * .618) % 1)
        : P.color === 'painting' ? kb.frags[id - 1].color : P.color === 'white' ? [232, 232, 228] : null;
      for (const [idx, [i, j, z]] of part) {
        const c = base || chroma(z / NZ);
        for (const [dx, dy, dz] of DIRS) {
          const ni = i + dx, nj = j + dy, nz = z + dz;
          if (ni >= 0 && ni < X && nj >= 0 && nj * X < XY && nz >= 0 && part.has(nz * XY + nj * X + ni)) continue;
          const xa = i * f, xb = xa + f, ya = j * f, yb = ya + f, za = z * f, zb = za + f;
          let q;
          if (dx) { const x = dx > 0 ? xb : xa; q = [[x, ya, za], [x, yb, za], [x, yb, zb], [x, ya, zb]]; }
          else if (dy) { const y = dy > 0 ? yb : ya; q = [[xa, y, za], [xb, y, za], [xb, y, zb], [xa, y, zb]]; }
          else { const zz = dz > 0 ? zb : za; q = [[xa, ya, zz], [xb, ya, zz], [xb, yb, zz], [xa, yb, zz]]; }
          mesh.quad(...q.map(p => T(...p)), [dx * ca - dy * sa, dx * sa + dy * ca, dz], c);
        }
      }
    }
  }
  if (!n) return null;
  if (P.datum) lw.levels.forEach((l, L) => {
    for (const q of l.segs) if (q[4] < 3) {
      const len = Math.hypot(q[2] - q[0], q[3] - q[1]), m = Math.max(1, Math.round(len / .45));
      for (let t = 0; t <= m; t++) { pts.push(q[0] + (q[2] - q[0]) * t / m, q[1] + (q[3] - q[1]) * t / m, L * LEVEL); col.push(120, 120, 120); }
    }
  });
  return {mesh: mesh.done(), shardOf, points: {pos: new Float32Array(pts), col: new Uint8Array(col)}, stats: {shards, fragments: kb.frags.length, voxels: n}};
}

export function transformOBJ(t) {
  const out = ['# MORPH studio · transformed mass (cracked shards), metres, Z up', 'g transformed'], vid = new Map(), p = t.mesh.pos;
  const v = i => { const k = p[i].toFixed(3) + ' ' + p[i + 1].toFixed(3) + ' ' + p[i + 2].toFixed(3); if (!vid.has(k)) { vid.set(k, vid.size + 1); out.push('v ' + k); } return vid.get(k); };
  for (let i = 0; i < p.length; i += 9) out.push('f ' + v(i) + ' ' + v(i + 3) + ' ' + v(i + 6));
  return out.join('\n') + '\n';
}
