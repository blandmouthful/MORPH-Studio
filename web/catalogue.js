// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · step 7: the catalogue, read from the cracked mass with no preset vocabulary.
//   1 locations  the floor plans are reread: every end and junction of the linework is an event; events
//                close together merge, and the strongest, spread-out events where there is mass become locations.
//   2 chunks     each location takes the mass in a box around it, over its storey and the one above.
//   3 measures   each chunk is described only by abstract numbers (density, skin, stretch, rise, hang,
//                seams, cracks, lift, events), never by what it might be.
//   4 families   k-means on the standardised measures; families are unnamed codes.
//   5 what works the system scores each family by its own criterion: it recurs (members), holds together
//                (coherence) and stands apart (distinctness). The top share is kept. The LLM can then read
//                the same numbers and formulate its own criterion, names and piece prompts (models.py).
//   6 scans      each kept family's most typical chunk is drawn as a LiDAR-like point scan, which SD and
//                Hunyuan3D read loosely into one piece (studio.js).
import {LEVEL, rng, Mesh} from './morph.js';
import {chroma} from './transform.js';

export const CAT_DEFAULTS = {locations: 24, reach: 6, families: 6, keep: .6};
export const MEASURES = ['density', 'skin', 'stretch', 'rise', 'hang', 'seams', 'cracks', 'lift', 'events'];

// Linework events per storey, merged on a 1.5 m hash: [x, y, L, weight].
function planEvents(lw) {
  const ev = [];
  lw.levels.forEach((l, L) => {
    const cells = new Map();
    for (const q of l.segs) if (q[4] < 3) for (const [x, y] of [[q[0], q[1]], [q[2], q[3]]]) {
      const key = Math.round(x / 1.5) + ',' + Math.round(y / 1.5), c = cells.get(key);
      if (c) { c[0] += x; c[1] += y; c[2]++; } else cells.set(key, [x, y, 1]);
    }
    for (const [x, y, n] of cells.values()) ev.push([x / n, y / n, L, n]);
  });
  return ev;
}

export function catalogue(kb, lw, tf, P = {}, seed = 1) {
  P = {...CAT_DEFAULTS, ...P};
  const r = rng(seed * 3571 + 9), {X, Y, XY, f, per, NZ, M} = kb, shardOf = tf ? tf.shardOf : null;
  // 1 · locations: events standing on mass, picked strongest first, then spread by farthest point.
  const events = planEvents(lw).filter(([x, y, L]) => {
    const i = Math.floor(x / f), j = Math.floor(y / f), z = L * per + (per >> 1);
    return i >= 0 && j >= 0 && i < X && j < Y && z < NZ && M[z * XY + j * X + i];
  });
  if (!events.length) return null;
  const locs = [];
  const pool = events.map(e => [...e, e[3] + r() * .5]);
  pool.sort((a, b) => b[4] - a[4]);
  locs.push(pool[0]);
  while (locs.length < Math.min(P.locations, pool.length)) {
    let best = null, bd = -1;
    for (const e of pool) {
      let d = Infinity;
      for (const l of locs) d = Math.min(d, Math.hypot(e[0] - l[0], e[1] - l[1]) + 4 * Math.abs(e[2] - l[2]));
      const s = d * (1 + .15 * e[3]);
      if (s > bd) { bd = s; best = e; }
    }
    if (bd < .5) break;
    locs.push(best);
  }
  // 2 · chunks and 3 · measures.
  const R = Math.max(2, Math.round(P.reach / 2 / f)), top = kb.levels * per;
  const chunks = locs.map(([x, y, L, w], n) => {
    const ci = Math.floor(x / f), cj = Math.floor(y / f), z0 = L * per, z1 = Math.min(NZ, z0 + 2 * per);
    const vox = [], frags = new Set(), shards = new Set();
    for (let z = z0; z < z1; z++) for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      if (i < 0 || j < 0 || i >= X || j >= Y) continue;
      const idx = z * XY + j * X + i; if (!M[idx]) continue;
      vox.push([i, j, z]); frags.add(M[idx]); if (shardOf && shardOf[idx]) shards.add(shardOf[idx]);
    }
    if (vox.length < 8) return null;
    const has = (i, j, z) => i >= 0 && j >= 0 && i < X && j < Y && z >= 0 && z < NZ && M[z * XY + j * X + i];
    let skin = 0, hang = 0, mx = 0, my = 0, mz = 0;
    for (const [i, j, z] of vox) {
      for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) if (!has(i + a, j + b, z + c)) skin++;
      if (z > 0 && !has(i, j, z - 1)) hang++;
      mx += i; my += j; mz += z;
    }
    const nv = vox.length; mx /= nv; my /= nv; mz /= nv;
    let cxx = 0, cyy = 0, czz = 0, cxy = 0;
    for (const [i, j, z] of vox) { cxx += (i - mx) ** 2; cyy += (j - my) ** 2; czz += (z - mz) ** 2; cxy += (i - mx) * (j - my); }
    cxx /= nv; cyy /= nv; czz /= nv; cxy /= nv;
    const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, d = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const l1 = tr / 2 + d, l2 = Math.max(1e-3, tr / 2 - d), box = (2 * R + 1) ** 2 * (z1 - z0);
    const m = {density: nv / box, skin: skin / (6 * nv), stretch: Math.sqrt(Math.max(l1, czz) / Math.max(1e-3, Math.min(l2, czz || l2))),
      rise: czz / (tr + czz + 1e-6), hang: hang / nv, seams: frags.size, cracks: shards.size, lift: mz / Math.max(1, top), events: w};
    return {n, x, y, L, vox, m, frags: [...frags]};
  }).filter(Boolean);
  if (chunks.length < 2) return null;
  // 4 · families: k-means++ on z-scored measures.
  const D = MEASURES.length, mean = Array(D).fill(0), sd = Array(D).fill(0);
  for (const c of chunks) MEASURES.forEach((k, a) => mean[a] += c.m[k] / chunks.length);
  for (const c of chunks) MEASURES.forEach((k, a) => sd[a] += (c.m[k] - mean[a]) ** 2 / chunks.length);
  for (const c of chunks) c.z = MEASURES.map((k, a) => (c.m[k] - mean[a]) / (Math.sqrt(sd[a]) || 1));
  const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const k = Math.max(2, Math.min(P.families, chunks.length));
  const cent = [chunks[Math.floor(r() * chunks.length)].z.slice()];
  while (cent.length < k) {
    const w = chunks.map(c => Math.min(...cent.map(q => dist(c.z, q))) ** 2), tot = w.reduce((a, b) => a + b, 0);
    let u = r() * tot, pick = 0; while (u > w[pick] && pick < w.length - 1) u -= w[pick++];
    cent.push(chunks[pick].z.slice());
  }
  for (let it = 0; it < 40; it++) {
    for (const c of chunks) { let b = 0, bd = Infinity; cent.forEach((q, i) => { const d = dist(c.z, q); if (d < bd) { bd = d; b = i; } }); c.family = b; }
    cent.forEach((q, i) => { const mem = chunks.filter(c => c.family === i); if (mem.length) for (let a = 0; a < D; a++) q[a] = mem.reduce((s, c) => s + c.z[a], 0) / mem.length; });
  }
  // 5 · what works, by the system's own criterion.
  let families = cent.map((q, i) => {
    const mem = chunks.filter(c => c.family === i);
    if (!mem.length) return null;
    const spread = mem.reduce((s, c) => s + dist(c.z, q), 0) / mem.length, medoid = mem.reduce((b, c) => dist(c.z, q) < dist(b.z, q) ? c : b);
    const recur = mem.length / chunks.length, cohere = 1 / (1 + spread), distinct = Math.hypot(...q);
    const raw = Object.fromEntries(MEASURES.map(key => [key, +(mem.reduce((s, c) => s + c.m[key], 0) / mem.length).toFixed(3)]));
    return {i, code: 'F' + (i + 1), members: mem.map(c => c.n), medoid, profile: Object.fromEntries(MEASURES.map((key, a) => [key, +q[a].toFixed(2)])),
      raw, recur, cohere, distinct, score: Math.sqrt(recur) * cohere * (.5 + distinct)};
  }).filter(Boolean);
  families.sort((a, b) => b.score - a.score);
  const keepN = Math.max(1, Math.round(families.length * P.keep));
  families.forEach((fam, rank) => { fam.code = 'F' + (rank + 1); fam.works = rank < keepN; fam.color = chroma(rank / Math.max(1, families.length - 1)); fam.name = fam.code; });
  for (const fam of families) for (const n of fam.members) chunks.find(c => c.n === n).fam = fam;
  return {chunks, families, measures: MEASURES, P, criterion: 'Kept where a condition recurs, holds together and stands apart from the rest (√share × coherence × distinctness); the top ' + keepN + ' of ' + families.length + ' families.'};
}

// Words for the scan prompt when the LLM has not read the families, from the profile alone.
export function profileWords(fam) {
  const p = fam.profile, w = [];
  w.push(p.density > .5 ? 'dense packed' : p.density < -.5 ? 'sparse porous' : 'half-filled');
  if (p.stretch > .5) w.push('stretched elongated'); if (p.rise > .5) w.push('towering vertical'); if (p.rise < -.5) w.push('low spreading');
  if (p.hang > .5) w.push('suspended overhanging'); if (p.cracks > .5) w.push('fractured faceted'); if (p.seams > .5) w.push('fused from many pieces');
  if (p.skin > .5) w.push('thin perforated');
  return w.join(', ') + ' speculative sculptural object, abstract form, physical model, single object centred on white background';
}

// A LiDAR-like scan of a chunk: jittered points, oblique view, coloured by depth, on white. Returns a data URL.
export function scanImage(kb, chunk, seed = 1, size = 512) {
  const r = rng(seed), f = kb.f, pts = [];
  let cx = 0, cy = 0, cz = 0;
  for (const [i, j, z] of chunk.vox) { cx += i; cy += j; cz += z; }
  cx /= chunk.vox.length; cy /= chunk.vox.length; cz /= chunk.vox.length;
  const yaw = .8, pitch = .55, cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // Like a scanner, only surfaces return points: a few jittered samples on every exposed face of the chunk.
  const key = (i, j, z) => (z * 4096 + j) * 4096 + i, has = new Set(chunk.vox.map(v => key(...v)));
  for (const [i, j, z] of chunk.vox) for (const [a, b, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    if (has.has(key(i + a, j + b, z + e))) continue;
    for (let s = 0; s < 5; s++) {
      const p = [r(), r(), r()];
      if (a) p[0] = a > 0 ? 1 : 0; else if (b) p[1] = b > 0 ? 1 : 0; else p[2] = e > 0 ? 1 : 0;
      const x = (i - cx + p[0]) * f, y = (j - cy + p[1]) * f, h = (z - cz + p[2]) * f;
      const u = x * cyw - y * syw, w = x * syw + y * cyw, v = -h * cp + w * sp, depth = w * cp + h * sp;
      pts.push([u, v, depth]);
    }
  }
  let ext = 1e-3, d0 = Infinity, d1 = -Infinity;
  for (const [u, v, d] of pts) { ext = Math.max(ext, Math.abs(u), Math.abs(v)); d0 = Math.min(d0, d); d1 = Math.max(d1, d); }
  pts.sort((a, b) => b[2] - a[2]);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  const k = size * .4 / ext, dot = Math.max(1.6, size / 220);
  for (const [u, v, d] of pts) {
    const t = (d - d0) / (d1 - d0 || 1);
    g.fillStyle = 'rgb(' + chroma(1 - t, .75 - .35 * t).join(',') + ')';
    g.fillRect(size / 2 + u * k, size / 2 + v * k, dot, dot);
  }
  return c.toDataURL('image/png');
}

// One chunk as voxels, recentred at (ox, oy, 0) in metres.
export function chunkMesh(M, kb, chunk, ox, oy, col) {
  const f = kb.f, set = new Set(chunk.vox.map(([i, j, z]) => (z * kb.Y + j) * kb.X + i));
  let i0 = Infinity, j0 = Infinity, z0 = Infinity, i1 = -Infinity, j1 = -Infinity;
  for (const [i, j, z] of chunk.vox) { i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); z0 = Math.min(z0, z); }
  const dx = ox - (i0 + i1 + 1) / 2 * f, dy = oy - (j0 + j1 + 1) / 2 * f, dz = -z0 * f;
  for (const [i, j, z] of chunk.vox) for (const [a, b, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    if (set.has(((z + e) * kb.Y + j + b) * kb.X + i + a)) continue;
    const xa = i * f + dx, xb = xa + f, ya = j * f + dy, yb = ya + f, za = z * f + dz, zb = za + f;
    let q;
    if (a) { const x = a > 0 ? xb : xa; q = [[x, ya, za], [x, yb, za], [x, yb, zb], [x, ya, zb]]; }
    else if (b) { const y = b > 0 ? yb : ya; q = [[xa, y, za], [xb, y, za], [xb, y, zb], [xa, y, zb]]; }
    else { const zz = e > 0 ? zb : za; q = [[xa, ya, zz], [xb, ya, zz], [xb, yb, zz], [xa, yb, zz]]; }
    M.quad(...q, [a, b, e], col);
  }
  return [(i1 - i0 + 1) * f, (j1 - j0 + 1) * f];
}

export function catalogueJSON(cat, pieces) {
  return JSON.stringify({criterion: cat.criterion, llm: cat.llm || null, measures: cat.measures, settings: cat.P,
    families: cat.families.map(fm => ({code: fm.code, name: fm.name, works: fm.works, reading: fm.reading || null, prompt: fm.prompt || null,
      score: +fm.score.toFixed(3), recur: +fm.recur.toFixed(3), cohere: +fm.cohere.toFixed(3), distinct: +fm.distinct.toFixed(3),
      profile: fm.profile, raw: fm.raw, members: fm.members, medoid: fm.medoid.n, piece: pieces[fm.code] ? {faces: pieces[fm.code].mesh.faces, seconds: pieces[fm.code].seconds} : null})),
    locations: cat.chunks.map(c => ({n: c.n, x: +c.x.toFixed(2), y: +c.y.toFixed(2), storey: c.L + 1, family: c.fam.code, voxels: c.vox.length, measures: Object.fromEntries(Object.entries(c.m).map(([k, v]) => [k, +(+v).toFixed(3)]))}))}, null, 1);
}

export function piecesOBJ(cat, pieces) {
  const out = ['# MORPH studio · catalogue pieces (Hunyuan3D), each in a 1 m box, x, y centred, z from 0'];
  let base = 1;
  for (const fm of cat.families) {
    const p = pieces[fm.code]; if (!p) continue;
    out.push('g ' + fm.code + '_' + String(fm.name).replace(/[^\w-]+/g, '_'));
    for (let i = 0; i < p.mesh.pos.length; i += 3) out.push(`v ${p.mesh.pos[i].toFixed(4)} ${p.mesh.pos[i + 1].toFixed(4)} ${p.mesh.pos[i + 2].toFixed(4)}`);
    for (let t = 0; t < p.mesh.pos.length / 3; t += 3) out.push(`f ${base + t} ${base + t + 1} ${base + t + 2}`);
    base += p.mesh.pos.length / 3;
  }
  return out.join('\n') + '\n';
}
