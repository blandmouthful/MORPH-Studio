// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · step 6: articulate the kitbashed mass into a building-like body.
// The mass is read storey by storey on its 0.75 m grid. A cell is mass on a storey when at least half
// of the storey's layers are filled; it belongs to the fragment found there. Some fragments stay solid
// chunks; the rest are hollowed: a slab at each floor and a roof where nothing stands above, walls
// where two fragments meet (the kitbash seams) and on the storey's linework, and an envelope along the
// mass edge cut into panels that are solid, glazed (frames only) or peeled away so the inside shows.
// Inside, pods in the fragment's source colour; under overhangs, thin streaks hang toward the ground.
// Everything is boxes in metres, grouped by element, so the result exports as one tidy OBJ.
import {LEVEL, rng, Mesh} from './morph.js';

export const ART_DEFAULTS = {slab: .3, wall: .2, glass: .35, peel: .4, solid: .15, pods: .6, fins: .4, seams: .8, roofs: .5, lips: .4, partitions: true};
const WHITE = [236, 236, 232];
const shade = (c, a) => c.map(v => Math.max(0, Math.min(255, Math.round(v * a))));

export function articulate(kb, lw, P = {}, seed = 1) {
  P = {...ART_DEFAULTS, ...P};
  const r = rng(seed * 4099 + 11), {X, Y, XY, f, per, M} = kb, NS = Math.floor(kb.NZ / per);
  const G = {slabs: new Mesh(), walls: new Mesh(), envelope: new Mesh(), frames: new Mesh(), solid: new Mesh(), pods: new Mesh(), streaks: new Mesh()};
  const count = Object.fromEntries(Object.keys(G).map(k => [k, 0]));
  const box = (g, x0, y0, z0, x1, y1, z1, col) => { if (x1 - x0 > 1e-3 && y1 - y0 > 1e-3 && z1 - z0 > 1e-3) { G[g].box(x0, y0, z0, x1, y1, z1, col); count[g]++; } };
  const solidFrag = new Uint8Array(kb.frags.length + 2);
  const openTop = new Uint8Array(kb.frags.length + 2);   // fragments left open to the sky, walls and pods showing
  for (let i = 1; i <= kb.frags.length; i++) { solidFrag[i] = r() < P.solid ? 1 : 0; openTop[i] = r() < P.roofs ? 1 : 0; }
  // Storey occupancy: fragment id per cell, 0 when less than half the storey is filled.
  const occ = [];
  for (let L = 0; L < NS; L++) {
    const a = new Uint16Array(XY);
    for (let k = 0; k < XY; k++) {
      let c = 0, id = 0;
      for (let z = 0; z < per; z++) { const v = M[(L * per + z) * XY + k]; if (v) { c++; if (!id || z === per >> 1) id = v; } }
      if (2 * c >= per) a[k] = id;
    }
    occ.push(a);
  }
  while (occ.length && !occ[occ.length - 1].some(Boolean)) occ.pop();
  const at = (L, i, j) => L < 0 || L >= occ.length || i < 0 || j < 0 || i >= X || j >= Y ? 0 : occ[L][j * X + i];
  const hollow = id => id > 0 && !solidFrag[id];
  const colorOf = id => kb.frags[id - 1].color;
  // Runs of t in [0, n) where key(t) is non-zero and equal; calls fn(a, b, key).
  const runs = (n, key, fn) => { let a = -1, kk = 0; for (let t = 0; t <= n; t++) { const v = t < n ? key(t) : 0; if (v !== kk || !v) { if (kk) fn(a, t, kk); a = t; kk = v; } if (!v) kk = 0; } };
  // A wall on a grid line, from a to b in cells; horiz: along x at y = line * f.
  const wallOn = (g, horiz, line, a, b, z0, z1, col, th = P.wall) => horiz
    ? box(g, a * f, line * f - th / 2, z0, b * f, line * f + th / 2, z1, col)
    : box(g, line * f - th / 2, a * f, z0, line * f + th / 2, b * f, z1, col);
  // An envelope run split into panels: solid, glazed (frames only) or peeled away.
  // out: +1 when the void is on the + side of the line. Some panels get a slab lip or balcony outside.
  const facade = (horiz, line, a, b, z0, z1, out) => {
    for (let s = a; s < b;) {
      const e = Math.min(b, s + 1 + Math.floor(r() * 4)), u = r();
      if (r() < P.lips * .5) {
        const d = .25 + (r() < .3 ? 1.2 * r() : 0), c0 = line * f, c1 = c0 + out * d, zb = z0 - P.slab;
        if (horiz) box('slabs', s * f, Math.min(c0, c1), zb, e * f, Math.max(c0, c1), z0, WHITE);
        else box('slabs', Math.min(c0, c1), s * f, zb, Math.max(c0, c1), e * f, z0, WHITE);
      }
      if (u < P.peel) { /* peeled: nothing, the inside shows */ }
      else if (u < P.peel + (1 - P.peel) * P.glass) {
        wallOn('frames', horiz, line, s, e, z1 - .35, z1, shade(WHITE, .82));
        wallOn('frames', horiz, line, s, e, z0, z0 + .12, shade(WHITE, .82));
        for (let m = s; m <= e; m += 2) wallOn('frames', horiz, line, m, m + .12, z0, z1, shade(WHITE, .75));
      } else wallOn('envelope', horiz, line, s, e, z0, z1, shade(WHITE, .9 + .08 * r()));
      s = e;
    }
  };
  for (let L = 0; L < occ.length; L++) {
    const z0 = L * LEVEL, z1 = z0 + LEVEL, zs = z0 + P.slab, o = occ[L];
    for (let j = 0; j < Y; j++) {
      // Solid chunks (one box per run of a fragment), slabs, and roofs where nothing stands above.
      runs(X, i => solidFrag[o[j * X + i]] ? o[j * X + i] : 0, (a, b) => box('solid', a * f, j * f, z0, b * f, (j + 1) * f, z1, shade(WHITE, .93)));
      runs(X, i => hollow(o[j * X + i]) ? 1 : 0, (a, b) => box('slabs', a * f, j * f, z0, b * f, (j + 1) * f, zs, WHITE));
      runs(X, i => hollow(o[j * X + i]) && !openTop[o[j * X + i]] && !at(L + 1, i, j) ? 1 : 0, (a, b) => box('slabs', a * f, j * f, z1 - P.slab * .6, b * f, (j + 1) * f, z1, WHITE));
    }
    // Edges between cells: envelope (mass to void) and seams (one hollow fragment to another).
    for (let j = 0; j <= Y; j++) {
      runs(X, i => { const p = at(L, i, j - 1), q = at(L, i, j); return hollow(p) && !q ? 1 : hollow(q) && !p ? 2 : 0; }, (a, b, k) => facade(true, j, a, b, zs, z1, k === 1 ? 1 : -1));
      runs(X, i => { const p = at(L, i, j - 1), q = at(L, i, j); return hollow(p) && hollow(q) && p !== q ? 1 : 0; }, (a, b) => {
        if (r() > P.seams) return;
        const d = b - a > 4 ? a + 1 + Math.floor(r() * (b - a - 3)) : -1;
        if (d < 0) wallOn('walls', true, j, a, b, zs, z1, shade(WHITE, .95));
        else { wallOn('walls', true, j, a, d, zs, z1, shade(WHITE, .95)); wallOn('walls', true, j, d + 2, b, zs, z1, shade(WHITE, .95)); }
      });
    }
    for (let i = 0; i <= X; i++) {
      runs(Y, j => { const p = at(L, i - 1, j), q = at(L, i, j); return hollow(p) && !q ? 1 : hollow(q) && !p ? 2 : 0; }, (a, b, k) => facade(false, i, a, b, zs, z1, k === 1 ? 1 : -1));
      runs(Y, j => { const p = at(L, i - 1, j), q = at(L, i, j); return hollow(p) && hollow(q) && p !== q ? 1 : 0; }, (a, b) => {
        if (r() > P.seams) return;
        const d = b - a > 4 ? a + 1 + Math.floor(r() * (b - a - 3)) : -1;
        if (d < 0) wallOn('walls', false, i, a, b, zs, z1, shade(WHITE, .95));
        else { wallOn('walls', false, i, a, d, zs, z1, shade(WHITE, .95)); wallOn('walls', false, i, d + 2, b, zs, z1, shade(WHITE, .95)); }
      });
    }
    // The storey's linework, kept where there is hollow mass on both sides.
    if (P.partitions && L < lw.levels.length) for (const q of lw.levels[L].segs) {
      if (q[4] === 0 || q[4] === 3) continue;
      const horiz = q[1] === q[3], line = Math.round((horiz ? q[1] : q[0]) / f);
      const a = Math.round((horiz ? q[0] : q[1]) / f), b = Math.round((horiz ? q[2] : q[3]) / f);
      runs(b - a, t => horiz ? (hollow(at(L, a + t, line - 1)) && hollow(at(L, a + t, line)) ? 1 : 0) : (hollow(at(L, line - 1, a + t)) && hollow(at(L, line, a + t)) ? 1 : 0),
        (u, v) => wallOn('walls', horiz, line, a + u, a + v, zs, z1, shade(WHITE, .97), P.wall * .7));
    }
    // Pods in the source colour, and streaks under overhangs.
    for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) {
      const id = o[j * X + i]; if (!id) continue;
      if (hollow(id) && r() < P.pods * .08) {
        let w = 1 + Math.floor(r() * 3), d = 1 + Math.floor(r() * 3);
        while (w > 1 && at(L, i + w - 1, j) !== id) w--;
        while (d > 1 && at(L, i, j + d - 1) !== id) d--;
        const h = Math.min(LEVEL - P.slab - .3, .5 + r() * 2), c = colorOf(id), m = .12;
        const x0 = i * f + m, y0 = j * f + m, x1 = (i + w) * f - m, y1 = (j + d) * f - m, col = shade(c, .9 + .25 * r());
        if (r() < .5) box('pods', x0, y0, zs, x1, y1, zs + h, col);
        else {   // a shelf: thin boards between two side panels
          const n = 2 + Math.floor(r() * 3), alongX = x1 - x0 >= y1 - y0, t = .06;
          for (let s = 0; s <= n; s++) box('pods', x0, y0, zs + s * h / n, x1, y1, zs + s * h / n + t, col);
          if (alongX) { box('pods', x0, y0, zs, x0 + t, y1, zs + h, col); box('pods', x1 - t, y0, zs, x1, y1, zs + h, col); }
          else { box('pods', x0, y0, zs, x1, y0 + t, zs + h, col); box('pods', x0, y1 - t, zs, x1, y1, zs + h, col); }
        }
      }
      if (L > 0 && !at(L - 1, i, j) && r() < P.fins * .22) {
        let l = L - 1; while (l >= 0 && !at(l, i, j)) l--;
        const zb = (l + 1) * LEVEL, len = (z0 - zb) * (.25 + .75 * r()), along = r() < .5;
        const x0 = along ? i * f : i * f + f * .42, y0 = along ? j * f + f * .42 : j * f;
        box('streaks', x0, y0, z0 - len, x0 + (along ? f : f * .16), y0 + (along ? f * .16 : f), z0, shade(WHITE, .85 + .1 * r()));
      }
    }
  }
  const groups = Object.fromEntries(Object.entries(G).map(([k, m]) => [k, m.done()]));
  return {groups, count, storeys: occ.length, solid: [...solidFrag].filter(Boolean).length};
}

// Indexed OBJ, one group per element.
export function articulatedOBJ(art) {
  const out = ['# MORPH studio · articulated mass, metres, Z up'], vid = new Map();
  const v = (p, i) => { const k = p[i].toFixed(3) + ' ' + p[i + 1].toFixed(3) + ' ' + p[i + 2].toFixed(3); if (!vid.has(k)) { vid.set(k, vid.size + 1); out.push('v ' + k); } return vid.get(k); };
  for (const [name, g] of Object.entries(art.groups)) {
    if (!g.pos.length) continue;
    out.push('g ' + name);
    for (let t = 0; t < g.pos.length; t += 9) out.push('f ' + v(g.pos, t) + ' ' + v(g.pos, t + 3) + ' ' + v(g.pos, t + 6));
  }
  return out.join('\n') + '\n';
}
