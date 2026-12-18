// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · units: where the building can be inhabited.
// The plan's rooms (the linework's split boxes, every storey) are read against the kitbashed mass. A share of
// them become units: room-scale spaces with a floor and headroom that the derivative keeps clear. How complete
// each one feels is read from the mass, not chosen from a list: a side gets a wall where the mass beyond it
// is solid or the plan draws a wall there, an opening where the plan leaves a gap, nothing where both are
// open. A roof where mass covers it, posts where an open corner holds a roof, a stair where a unit stands
// over another. So some units come out complete, some open and some in between. Units are then clustered
// into families by those operable numbers (enclosure, cover, support, walls, openness, size), with codes
// only, and drawn as an isometric sheet.
import {LEVEL, rng, Mesh} from './morph.js';
import {chroma} from './transform.js';

export const UNIT_DEFAULTS = {inhabit: .6, minArea: 6, families: 4, open: .5, wallT: .2, slabT: .3, front: 2};
export const UNIT_MEASURES = ['enclosure', 'cover', 'support', 'walls', 'openness', 'area'];

export function units(kb, lw, P = {}, seed = 1) {
  P = {...UNIT_DEFAULTS, ...P};
  const r = rng(seed * 6151 + 11), f = lw.f, per = kb.per, X = kb.X, Y = kb.Y, XY = kb.XY;
  const mass = (i, j, z) => i >= 0 && j >= 0 && i < X && j < Y && z >= 0 && z < kb.NZ && kb.M[z * XY + j * X + i] ? 1 : 0;
  const list = [];
  lw.levels.forEach((lv, L) => {
    if (!lv.rooms) return;
    // Plan walls rasterised onto cell edges: hW[j * X + i] is the edge below cell (i, j), vW[j * (X + 1) + i] the edge left of it.
    const hW = new Uint8Array(X * (Y + 1)), vW = new Uint8Array((X + 1) * Y);
    for (const s of lv.segs) if (s[4] < 3) {
      if (Math.abs(s[1] - s[3]) < 1e-6) {
        const j = Math.round(s[1] / f);
        for (let i = Math.round(Math.min(s[0], s[2]) / f); i < Math.round(Math.max(s[0], s[2]) / f); i++) if (i >= 0 && i < X && j >= 0 && j <= Y) hW[j * X + i] = 1;
      } else {
        const i = Math.round(s[0] / f);
        for (let j = Math.round(Math.min(s[1], s[3]) / f); j < Math.round(Math.max(s[1], s[3]) / f); j++) if (i >= 0 && i <= X && j >= 0 && j < Y) vW[j * (X + 1) + i] = 1;
      }
    }
    const z0 = L * per, z1 = z0 + per;
    for (const [rx0, ry0, rx1, ry1] of lv.rooms) {
      // The room is its box cut to the floor; tighten the box to the floor it holds.
      let a0 = rx1, a1 = rx0 - 1, b0 = ry1, b1 = ry0 - 1, cells = 0;
      for (let j = ry0; j < ry1; j++) for (let i = rx0; i < rx1; i++) if (lv.F[j * X + i]) { cells++; a0 = Math.min(a0, i); a1 = Math.max(a1, i); b0 = Math.min(b0, j); b1 = Math.max(b1, j); }
      a1++; b1++;
      const w = a1 - a0, d = b1 - b0;
      if (cells * f * f < P.minArea || cells < .6 * w * d || w < 3 || d < 3) continue;
      if (r() > P.inhabit) continue;   // loose: only a share of rooms are inhabited; the rest stay mass
      // Read the mass around it.
      let fill = 0, cover = 0, support = 0;
      for (let j = b0; j < b1; j++) for (let i = a0; i < a1; i++) {
        for (let z = z0; z < z1; z++) fill += mass(i, j, z);
        for (let z = z1; z < z1 + per; z++) cover += mass(i, j, z);
        if (L === 0) support += per; else for (let z = z0 - per; z < z0; z++) support += mass(i, j, z);
      }
      const vol = w * d * per; fill /= vol; cover /= vol; support /= vol;
      // Four sides: S (j = b0), N (j = b1), W (i = a0), E (i = a1). Per side, per cell along it: plan wall? mass beyond?
      const sides = ['S', 'N', 'W', 'E'].map(k => {
        const horiz = k === 'S' || k === 'N', n = horiz ? w : d, plan = [], solid = [];
        for (let t = 0; t < n; t++) {
          const i = horiz ? a0 + t : k === 'W' ? a0 : a1, j = horiz ? (k === 'S' ? b0 : b1) : b0 + t;
          plan.push(horiz ? hW[j * X + i] : vW[j * (X + 1) + i]);
          const oi = horiz ? i : k === 'W' ? a0 - 1 : a1, oj = horiz ? (k === 'S' ? b0 - 1 : b1) : j;
          let s = 0; for (let z = z0; z < z1; z++) s += mass(oi, oj, z);
          solid.push(s / per);
        }
        const pc = plan.reduce((s, v) => s + v, 0) / n, sc = solid.reduce((s, v) => s + v, 0) / n;
        // Wall, low wall or nothing: the mass and the plan vote, the open weight leans towards less.
        const vote = .55 * sc + .45 * pc + (r() - .5) * .35 - (P.open - .5) * .5;
        const kind = vote > .55 ? 'wall' : vote > .3 ? 'low' : 'none';
        return {k, n, plan, solid, kind, pc, sc};
      });
      const walls = sides.filter(s => s.kind === 'wall').length + .5 * sides.filter(s => s.kind === 'low').length;
      const openings = sides.filter(s => s.kind === 'wall').reduce((s, sd) => s + sd.plan.filter(v => !v).length, 0);
      const wallLen = sides.filter(s => s.kind === 'wall').reduce((s, sd) => s + sd.n, 0);
      const roof = cover > .35 || (walls >= 2.5 && r() < .7) || r() < .15;
      const enclosure = Math.min(1, walls / 4 * .65 + (roof ? .25 : 0) + fill * .1);
      list.push({L, a0, b0, a1, b1, x0: a0 * f, y0: b0 * f, x1: a1 * f, y1: b1 * f, z: L * LEVEL, sides, roof, stair: false, posts: [],
        m: {enclosure, cover, support, walls, openness: wallLen ? openings / wallLen : 1, area: cells * f * f, fill}});
    }
  });
  if (!list.length) return null;
  // Posts: under a roof, at every corner where both meeting sides are open.
  for (const u of list) if (u.roof) {
    const s = Object.fromEntries(u.sides.map(x => [x.k, x.kind]));
    for (const [a, b, cx, cy] of [['S', 'W', u.x0, u.y0], ['S', 'E', u.x1, u.y0], ['N', 'W', u.x0, u.y1], ['N', 'E', u.x1, u.y1]])
      if (s[a] !== 'wall' && s[b] !== 'wall') u.posts.push([cx, cy]);
  }
  // Stairs: a unit standing over another (overlap of at least 3 × 3 cells) is reached by a stair from it.
  for (const u of list) {
    const below = list.find(v => v.L === u.L - 1 && Math.min(u.a1, v.a1) - Math.max(u.a0, v.a0) >= 3 && Math.min(u.b1, v.b1) - Math.max(u.b0, v.b0) >= 3);
    if (below && r() < .75) {
      const ax0 = Math.max(u.a0, below.a0), ax1 = Math.min(u.a1, below.a1), by0 = Math.max(u.b0, below.b0), by1 = Math.min(u.b1, below.b1);
      below.stair = {x0: ax0 * f, y0: by0 * f, x1: ax1 * f, y1: by1 * f, alongX: ax1 - ax0 >= by1 - by0};
    }
  }
  // Families by k-means++ on the z-scored operable numbers; sorted from most complete to most open.
  const D = UNIT_MEASURES.length, mean = Array(D).fill(0), sd = Array(D).fill(0);
  for (const u of list) UNIT_MEASURES.forEach((k, a) => mean[a] += u.m[k] / list.length);
  for (const u of list) UNIT_MEASURES.forEach((k, a) => sd[a] += (u.m[k] - mean[a]) ** 2 / list.length);
  for (const u of list) u.zv = UNIT_MEASURES.map((k, a) => (u.m[k] - mean[a]) / (Math.sqrt(sd[a]) || 1));
  const K = Math.min(P.families, list.length), dist = (p, q) => p.reduce((s, v, a) => s + (v - q[a]) ** 2, 0);
  const cent = [list[Math.floor(r() * list.length)].zv.slice()];
  while (cent.length < K) {
    const dd = list.map(u => Math.min(...cent.map(c => dist(u.zv, c)))), tot = dd.reduce((s, v) => s + v, 0);
    let x = r() * tot, k = 0; while (k < list.length - 1 && (x -= dd[k]) > 0) k++;
    cent.push(list[k].zv.slice());
  }
  for (let it = 0; it < 25; it++) {
    for (const u of list) { let b = 0; cent.forEach((c, i) => { if (dist(u.zv, c) < dist(u.zv, cent[b])) b = i; }); u.family = b; }
    cent.forEach((c, i) => { const mem = list.filter(u => u.family === i); if (mem.length) for (let a = 0; a < D; a++) c[a] = mem.reduce((s, u) => s + u.zv[a], 0) / mem.length; });
  }
  let families = cent.map((c, i) => {
    const mem = list.filter(u => u.family === i);
    if (!mem.length) return null;
    mem.sort((p, q) => dist(p.zv, c) - dist(q.zv, c));
    const avg = k => mem.reduce((s, u) => s + u.m[k], 0) / mem.length;
    return {i, members: mem, enclosure: avg('enclosure'), profile: Object.fromEntries(UNIT_MEASURES.map(k => [k, +avg(k).toFixed(2)]))};
  }).filter(Boolean).sort((p, q) => q.enclosure - p.enclosure);
  families.forEach((fm, n) => { fm.code = 'U' + (n + 1); fm.color = chroma(n / Math.max(1, families.length - 1)); for (const u of fm.members) u.fam = fm; });
  return {list, families, P};
}

// A unit as boxes, in metres, moved by (dx, dy, dz). Floor slab, walls with openings where the plan leaves a
// gap, low walls, a roof slab, posts, a stair.
export function unitMesh(M, u, dx = 0, dy = 0, dz = 0, col = [236, 236, 232], P = UNIT_DEFAULTS) {
  const f = (u.x1 - u.x0) / (u.a1 - u.a0), t = P.wallT, sl = P.slabT, H = LEVEL;
  const B = (x0, y0, z0, x1, y1, z1, c = col) => M.box(x0 + dx, y0 + dy, z0 + dz, x1 + dx, y1 + dy, z1 + dz, c);
  const {x0, y0, x1, y1, z} = u;
  B(x0, y0, z, x1, y1, z + sl);                                           // floor
  if (u.roof) B(x0, y0, z + H - sl * .8, x1, y1, z + H);                  // roof
  for (const s of u.sides) {
    if (s.kind === 'none') continue;
    const horiz = s.k === 'S' || s.k === 'N';
    const line = s.k === 'S' ? y0 : s.k === 'N' ? y1 - t : s.k === 'W' ? x0 : x1 - t, start = horiz ? x0 : y0;
    const seg = (a, b, za, zb) => horiz ? B(start + a * f, line, z + za, start + b * f, line + t, z + zb) : B(line, start + a * f, z + za, line + t, start + b * f, z + zb);
    if (s.kind === 'low') { seg(0, s.n, sl, sl + 1.05); continue; }
    // Full wall: runs of solid, door (plan gap) and window (where the mass beyond is thin).
    const state = s.plan.map((p, i) => !p ? 'door' : s.solid[i] < .35 ? 'window' : 'solid');
    let a = 0;
    for (let i = 1; i <= s.n; i++) {
      if (i < s.n && state[i] === state[a]) continue;
      const top = u.roof ? H - sl * .8 : H - .2;
      if (state[a] === 'solid') seg(a, i, sl, top);
      else if (state[a] === 'door') seg(a, i, sl + 2.3, top);
      else { seg(a, i, sl, sl + .9); seg(a, i, sl + 2.2, top); }
      a = i;
    }
  }
  for (const [px, py] of u.posts) B(px - (px > x0 ? t * 1.2 : 0), py - (py > y0 ? t * 1.2 : 0), z + sl, px + (px > x0 ? 0 : t * 1.2), py + (py > y0 ? 0 : t * 1.2), z + H - sl * .8);
  if (u.stair) {   // a straight flight up to the storey above, along the longer side of the overlap
    const s = u.stair, n = 14, w = 1.1;
    for (let k = 0; k < n; k++) {
      const zz = z + sl + (k + 1) * (H / n);
      if (s.alongX) { const len = Math.min(5.2, s.x1 - s.x0), xa = s.x0 + .3 + k * len / n; B(xa, s.y0 + .3, zz - .18, xa + len / n + .05, s.y0 + .3 + w, zz); }
      else { const len = Math.min(5.2, s.y1 - s.y0), ya = s.y0 + .3 + k * len / n; B(s.x0 + .3, ya, zz - .18, s.x0 + .3 + w, ya + len / n + .05, zz); }
    }
  }
}

// The habitable volume of every unit on a grid (the derivative's), so packing and plating keep it clear.
export function habitable(un, X, Y, Z, res, ox, oy) {
  const H = new Uint8Array(X * Y * Z), XY = X * Y, t = un.P.wallT, sl = un.P.slabT;
  for (const u of un.list) {
    // In front of a side left open or low, a clear zone (un.P.front, m) so the unit reads from outside.
    const e = Object.fromEntries(u.sides.map(s => [s.k, s.kind === 'wall' ? -t : un.P.front]));
    const a0 = Math.ceil((u.x0 - e.W - ox) / res), a1 = Math.floor((u.x1 + e.E - ox) / res), b0 = Math.ceil((u.y0 - e.S - oy) / res), b1 = Math.floor((u.y1 + e.N - oy) / res);
    const c0 = Math.ceil((u.z + sl) / res), c1 = Math.floor((u.z + LEVEL - (u.roof ? sl : 0)) / res);
    for (let c = Math.max(0, c0); c < Math.min(Z, c1); c++) for (let b = Math.max(0, b0); b < Math.min(Y, b1); b++) for (let a = Math.max(0, a0); a < Math.min(X, a1); a++) H[c * XY + b * X + a] = 1;
  }
  return H;
}

export function unitsMesh(un, colorBy = 'clay') {
  const M = new Mesh();
  for (const u of un.list) unitMesh(M, u, 0, 0, 0, colorBy === 'family' ? u.fam.color.map(c => Math.round(c * .55 + 100)) : [240, 240, 236], un.P);
  return M.done();
}
