// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · field: the mutation as one melted body instead of boxes.
// The packed field of catalogue pieces (derive.js) becomes a scalar field and is worked the way a VDB would be:
//   melt     the occupancy blurred, so pieces fuse by smooth union
//   drips    under every overhang the field is carried down and fades, column by column, so lips sag and hang
//   warp     noise stretched vertically pushes the surface in and out in long streaks
//   strata   thin grooves at a fine height interval, warped, like the bands of a carved or printed mass
//   erode    pockets where a second noise is high are eaten away into holes
//   wrap     around the cores a skin grows in patches, so the mass engulfs the infrastructure
//   reveal   the units, the cores and the podium are carved back out with a soft edge, so they show through
//   slice    the body is cut by planes and each fragment slides on its own, with open gaps along the cuts
//   cells    the skin opened into a cellular (Voronoi) relief, its walls left standing
//   terrace  the section held for a step, so the body comes down in stepped contours
// Each kept family speaks its own blend of these (genome.js), where its pieces were packed; their meeting is the contradiction.
// The surface is extracted with surface nets (smooth vertices, quads) and shaded as clay with cavity darkening.
import {rng} from './morph.js';

export const FIELD_DEFAULTS = {detail: .35, melt: .5, warp: .5, drip: .5, strata: .5, erode: .3, wrap: .5, reveal: .7, slice: 0, cells: 0, terrace: 0, contra: .5};

function noise3(seed) {
  const r = rng(seed * 31 + 7), p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  const P = new Uint8Array(512); for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  const h = (x, y, z) => P[P[P[x & 255] + (y & 255)] + (z & 255)] / 255;
  const s = t => t * t * (3 - 2 * t);
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = s(x - xi), v = s(y - yi), w = s(z - zi);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
      l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
  };
}
const fbm = (n, x, y, z) => .55 * n(x, y, z) + .3 * n(2.03 * x, 2.03 * y, 2.03 * z) + .15 * n(4.1 * x, 4.1 * y, 4.1 * z);

// Separable box blur, radius r cells, in place (uses tmp).
function blur(d, tmp, X, Y, Z, r, rz = r) {
  if (r < 1) return;
  const XY = X * Y;
  const pass = (len, stride, count, base, r = rz) => {
    const w = 1 / (2 * r + 1);
    for (let c = 0; c < count; c++) {
      const o = base(c); let s = 0;
      for (let t = -r; t <= r; t++) s += d[o + Math.min(len - 1, Math.max(0, t)) * stride];
      for (let t = 0; t < len; t++) {
        tmp[o + t * stride] = s * w;
        s += d[o + Math.min(len - 1, t + r + 1) * stride] - d[o + Math.max(0, t - r) * stride];
      }
      for (let t = 0; t < len; t++) d[o + t * stride] = tmp[o + t * stride];
    }
  };
  pass(X, 1, Y * Z, c => c * X, r);
  pass(Y, X, X * Z, c => (c % X) + Math.floor(c / X) * XY, r);
  pass(Z, XY, XY, c => c, rz);
}

// Languages (genome.js): each kept family's own operator weights, direction and scale. They are mapped over the field
// by where that family's pieces were packed (a 2 m grid, softened), and each cell speaks the blend of the families
// around it. Contradiction scales how far a family's language pulls away from the design-wide values on the sliders.
const KEYS = ['melt', 'drip', 'warp', 'strata', 'erode', 'slice', 'cells', 'terrace'];
const NP = 14;   // per coarse cell: 8 operator values, direction (3), scale, streak, dominant family
function hash3(i, j, k, s) {
  let h = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791) ^ Math.imul(s, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
  return h >>> 0;
}
const u01 = (h, n) => (hash3(h, n, 7, 1) & 0xffffff) / 0x1000000;
// Cellular (Voronoi) gap: distance to the second nearest site minus the nearest, at cell size s.
function voro(x, y, z, s, seed) {
  const fx = x / s, fy = y / s, fz = z / s, i0 = Math.floor(fx), j0 = Math.floor(fy), k0 = Math.floor(fz);
  let d1 = 9, d2 = 9;
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const h = hash3(i0 + a, j0 + b, k0 + c, seed);
    const px = i0 + a + (h & 1023) / 1023, py = j0 + b + ((h >>> 10) & 1023) / 1023, pz = k0 + c + ((h >>> 20) & 1023) / 1023;
    const d = (px - fx) ** 2 + (py - fy) ** 2 + (pz - fz) ** 2;
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return (Math.sqrt(d2) - Math.sqrt(d1)) * s;
}

export function meltField(dv, sys, P = {}, seed = 1, langs = null) {
  P = {...FIELD_DEFAULTS, ...P};
  const n = noise3(seed), n2 = noise3(seed + 101), fr = P.detail;
  // Tight bounds of the packed field, padded.
  let a0 = dv.X, a1 = 0, b0 = dv.Y, b1 = 0, c1 = 0;
  for (let k = 0; k < dv.G.length; k++) if (dv.G[k]) {
    const a = k % dv.X, b = Math.floor(k / dv.X) % dv.Y, c = Math.floor(k / (dv.X * dv.Y));
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); c1 = Math.max(c1, c);
  }
  const pad = 2 + Math.ceil(1.5 / fr);
  const ox = dv.ox + a0 * dv.res - pad * fr, oy = dv.oy + b0 * dv.res - pad * fr, oz = -fr;
  const X = Math.ceil(((a1 - a0 + 1) * dv.res) / fr) + 2 * pad, Y = Math.ceil(((b1 - b0 + 1) * dv.res) / fr) + 2 * pad;
  const Z = Math.ceil(((c1 + 1) * dv.res) / fr) + pad + 1, XY = X * Y, N = XY * Z;
  const G = (x, y, z, A = dv.G) => {
    const a = Math.floor((x - dv.ox) / dv.res), b = Math.floor((y - dv.oy) / dv.res), c = Math.floor(z / dv.res);
    return a >= 0 && b >= 0 && c >= 0 && a < dv.X && b < dv.Y && c < dv.Z && A[c * dv.X * dv.Y + b * dv.X + a] ? 1 : 0;
  };

  // ---- the language map, on a 2 m grid
  const cs = 2, CX = Math.ceil(X * fr / cs) + 1, CY = Math.ceil(Y * fr / cs) + 1, CZ = Math.ceil(Z * fr / cs) + 1, CXY = CX * CY, NC = CXY * CZ;
  const K = langs ? langs.length : 0, C = K > 1 ? P.contra : 0;
  const mean = KEYS.map(k => K ? langs.reduce((s, l) => s + l.L[k], 0) / K : 0);
  const PV = new Float32Array(NC * NP), owned = new Float32Array(Math.max(1, K));
  {
    const W = new Float32Array(Math.max(1, K) * NC), tmpC = new Float32Array(NC);
    if (K) {
      const fi = new Map(langs.map((l, i) => [l.code, i]));
      for (let c = 0; c < dv.Z; c++) for (let b = 0; b < dv.Y; b++) for (let a = 0; a < dv.X; a++) {
        const idx = (c * dv.Y + b) * dv.X + a, id = dv.D[idx];
        if (!id) continue;
        const f = fi.get(dv.placed[id - 1].family); if (f === undefined) continue;
        const ci = Math.floor((dv.ox + (a + .5) * dv.res - ox) / cs), cj = Math.floor((dv.oy + (b + .5) * dv.res - oy) / cs), ck = Math.floor(((c + .5) * dv.res - oz) / cs);
        if (ci < 0 || cj < 0 || ck < 0 || ci >= CX || cj >= CY || ck >= CZ) continue;
        W[f * NC + ck * CXY + cj * CX + ci]++; owned[f]++;
      }
      for (let f = 0; f < K; f++) blur(W.subarray(f * NC, (f + 1) * NC), tmpC, CX, CY, CZ, 1);
    }
    for (let c = 0; c < NC; c++) {
      let s = 0, dom = -1, best = 0;
      for (let f = 0; f < K; f++) { const w = W[f * NC + c]; s += w; if (w > best) { best = w; dom = f; } }
      const o = c * NP;
      let dx = 0, dy = 0, dz = 0, sc = 0, an = 0;
      for (let p = 0; p < KEYS.length; p++) {
        let L = mean[p];
        if (s > 1e-6) { L = 0; for (let f = 0; f < K; f++) L += W[f * NC + c] / s * langs[f].L[KEYS[p]]; }
        PV[o + p] = Math.min(1, Math.max(0, P[KEYS[p]] + 2 * C * (L - mean[p])));
      }
      if (K) for (let f = 0; f < K; f++) {
        const w = s > 1e-6 ? W[f * NC + c] / s : 1 / K, l = langs[f];
        dx += w * l.dir[0]; dy += w * l.dir[1]; dz += w * l.dir[2]; sc += w * l.scale; an += w * l.aniso;
      } else { dz = 1; sc = 4; an = 2.75; }
      // With no contradiction every cell takes the design-wide direction and scale too.
      if (!C && K) { dx = 0; dy = 0; dz = 1; }
      const dl = Math.hypot(dx, dy, dz) || 1;
      PV[o + 8] = dx / dl; PV[o + 9] = dy / dl; PV[o + 10] = dz / dl; PV[o + 11] = sc; PV[o + 12] = an; PV[o + 13] = dom;
    }
  }
  const S = new Float32Array(NP);   // the sampled language of one cell
  const sample = (x, y, z) => {     // trilinear over the 2 m grid
    const gx = Math.min(CX - 1.001, Math.max(0, (x - ox) / cs - .5)), gy = Math.min(CY - 1.001, Math.max(0, (y - oy) / cs - .5)), gz = Math.min(CZ - 1.001, Math.max(0, (z - oz) / cs - .5));
    const i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz), u = gx - i, v = gy - j, w = gz - k;
    S.fill(0);
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, e = c >> 2, wt = (a ? u : 1 - u) * (b ? v : 1 - v) * (e ? w : 1 - w);
      const o = ((k + e) * CXY + (j + b) * CX + i + a) * NP;
      for (let p = 0; p < 13; p++) S[p] += wt * PV[o + p];
    }
    S[13] = PV[(Math.round(gz) * CXY + Math.round(gy) * CX + Math.round(gx)) * NP + 13];
    return S;
  };
  const s1 = (x, y, z, p) => {   // one value, trilinear
    const gx = Math.min(CX - 1.001, Math.max(0, (x - ox) / cs - .5)), gy = Math.min(CY - 1.001, Math.max(0, (y - oy) / cs - .5)), gz = Math.min(CZ - 1.001, Math.max(0, (z - oz) / cs - .5));
    const i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz), u = gx - i, v = gy - j, w = gz - k, A = (a, b, e) => PV[((k + e) * CXY + (j + b) * CX + i + a) * NP + p];
    return (1 - w) * ((1 - v) * ((1 - u) * A(0, 0, 0) + u * A(1, 0, 0)) + v * ((1 - u) * A(0, 1, 0) + u * A(1, 1, 0))) + w * ((1 - v) * ((1 - u) * A(0, 0, 1) + u * A(1, 0, 1)) + v * ((1 - u) * A(0, 1, 1) + u * A(1, 1, 1)));
  };
  const nearC = (i, j, k) => (Math.min(CZ - 1, Math.floor((k + .5) * fr / cs)) * CXY + Math.min(CY - 1, Math.floor((j + .5) * fr / cs)) * CX + Math.min(CX - 1, Math.floor((i + .5) * fr / cs))) * NP;

  const d = new Float32Array(N), tmp = new Float32Array(N), hv = new Float32Array(N);
  for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
    const x = ox + (i + .5) * fr, y = oy + (j + .5) * fr, z = oz + (k + .5) * fr, q = k * XY + j * X + i;
    d[q] = G(x, y, z);
    if (dv.H) hv[q] = G(x, y, z, dv.H);
  }
  // Drips: carried down under overhangs, fading over a length set per column by noise and the column's drip; frayed by a finer noise.
  const zMid = oz + Z * fr / 2;
  for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
    const x = ox + i * fr, y = oy + j * fr, drip = s1(x, y, zMid, 1), len = drip * 16 * Math.pow(n2(x / 3, y / 3, 0), 2.5) / fr;
    if (len < 1.5) continue;
    const decay = Math.exp(Math.log(.5) / len), fray = n2(x * .9, y * .9, 7) > .5 ? 1 : 0;
    if (!fray) continue;
    let carry = 0;
    for (let k = Z - 2; k >= 1; k--) {
      const q = k * XY + j * X + i;
      if (d[q] > .5) carry = 1; else { carry *= decay; if (carry > d[q]) d[q] = carry; }
    }
  }
  // Wrap: patches of skin around the cores, so the mass grows over the infrastructure.
  if (P.wrap > 0 && sys) for (const c of sys.cores) {
    const th = .4 + 1.2 * P.wrap;
    const i0 = Math.max(1, Math.floor((c.x - c.w / 2 - th - ox) / fr)), i1 = Math.min(X - 1, Math.ceil((c.x + c.w / 2 + th - ox) / fr));
    const j0 = Math.max(1, Math.floor((c.y - c.d / 2 - th - oy) / fr)), j1 = Math.min(Y - 1, Math.ceil((c.y + c.d / 2 + th - oy) / fr));
    for (let k = 1; k < Math.min(Z - 1, Math.ceil(c.top / fr)); k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const x = ox + (i + .5) * fr, y = oy + (j + .5) * fr, z = oz + (k + .5) * fr;
      const dx = Math.abs(x - c.x) - c.w / 2, dy = Math.abs(y - c.y) - c.d / 2, dist = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
      if (dist <= 0 || dist > th) continue;
      if (fbm(n, x / 5, y / 5, z / 8) < .52 - .1 * P.wrap) continue;
      d[k * XY + j * X + i] = Math.max(d[k * XY + j * X + i], 1);
    }
  }
  // Melt: smooth union by blurring, harder vertically than across, so the surface draws into vertical sheets and streaks.
  // Where the languages melt differently, the field is blurred at the least and the most melt and mixed cell by cell.
  const rad = m => [Math.max(1, Math.round((.2 + .6 * m) / fr)), Math.max(1, Math.round((.3 + 1.6 * m) / fr))];
  let mLo = 1, mHi = 0;
  for (let c = 0; c < NC; c++) { mLo = Math.min(mLo, PV[c * NP]); mHi = Math.max(mHi, PV[c * NP]); }
  const [rLo, zLo] = rad(mLo), [rHi, zHi] = rad(mHi);
  let d2 = null;
  if (rLo !== rHi || zLo !== zHi) { d2 = Float32Array.from(d); blur(d2, tmp, X, Y, Z, rHi, zHi); }
  blur(d, tmp, X, Y, Z, rLo, zLo);
  if (d2) for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
    const q = k * XY + j * X + i; if (d[q] === d2[q]) continue;
    const m = s1(ox + i * fr, oy + j * fr, oz + k * fr, 0), t = (m - mLo) / (mHi - mLo || 1);
    d[q] += (d2[q] - d[q]) * t;
  }
  d2 = null;
  blur(hv, tmp, X, Y, Z, Math.max(1, Math.round(.4 / fr)));
  // Cavity: a wide blur of the melted field, for shading.
  const cav = Float32Array.from(d); blur(cav, tmp, X, Y, Z, Math.max(2, Math.round(2 / fr)));
  // Fragmentation planes: four per family, turned around its direction, through points spread over the body.
  const planes = (langs || [{dir: [0, 0, 1], az: 0, tilt: 0}]).map((l, f) => Array.from({length: 4}, (_, p) => {
    const a = (l.az || 0) + p * 1.37 + u01(seed + f, p) * .6, el = (p % 2 ? 1 : -1) * (.15 + Math.abs(l.tilt || 0)) + (u01(seed + f, p + 9) - .5) * .5;
    const nx = Math.cos(a) * Math.cos(el), ny = Math.sin(a) * Math.cos(el), nz = Math.sin(el);
    const px = ox + X * fr * (.2 + .6 * u01(seed + f, p + 20)), py = oy + Y * fr * (.2 + .6 * u01(seed + f, p + 30)), pz = oz + Z * fr * (.15 + .7 * u01(seed + f, p + 40));
    return [nx, ny, nz, -(nx * px + ny * py + nz * pz)];
  }));
  const shift = new Float32Array(3);
  const at0 = (x, y, z) => {   // the melted field before warp, at a point (nearest cell)
    const i = Math.round((x - ox) / fr), j = Math.round((y - oy) / fr), k = Math.round((z - oz) / fr);
    return i < 0 || j < 0 || k < 0 || i >= X || j >= Y || k >= Z ? 0 : tmp[k * XY + j * X + i];
  };
  tmp.set(d);   // tmp now holds the melted field, read by fragments and terraces
  let sliced = 0, terraced = 0, celled = 0;
  // Warp, strata, erosion, fragments, cells, terraces and reveal.
  for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
    const q = k * XY + j * X + i, c0 = nearC(i, j, k);
    let v = d[q];
    const moves = PV[c0 + 5] > .05 || PV[c0 + 7] > .05;
    if (!moves && (v < .04 || v > .97)) { if (hv[q] > .02) d[q] = v - P.reveal * 1.2 * hv[q]; continue; }
    const x = ox + i * fr, y = oy + j * fr, z = oz + k * fr, L = sample(x, y, z);
    const [pm, pd, pw, ps, pe, pf, pc, pt] = L, nx = L[8], ny = L[9], nz = L[10], sc = L[11], an = L[12], dom = L[13] < 0 ? 0 : L[13];
    let gap = 9;
    // Fragments: the body is cut by the family's planes and each fragment slides on its own.
    if (pf > .05) {
      const pl = planes[Math.min(planes.length - 1, dom)];
      let bits = 0;
      for (let p = 0; p < pl.length; p++) { const s = pl[p][0] * x + pl[p][1] * y + pl[p][2] * z + pl[p][3]; if (s > 0) bits |= 1 << p; gap = Math.min(gap, Math.abs(s)); }
      const h = hash3(bits, dom, 3, seed), m = (.3 + 1.6 * pf);
      shift[0] = (((h & 255) / 255) - .5) * m; shift[1] = ((((h >>> 8) & 255) / 255) - .5) * m; shift[2] = ((((h >>> 16) & 255) / 255) - .5) * m * .6;
      v = at0(x - shift[0], y - shift[1], z - shift[2]);
      if (gap < .12 + .3 * pf) { v -= pf * 1.4; sliced++; }
    }
    // Terraces: the section held for a step, so the body comes down in stepped contours.
    if (pt > .05) {
      const step = Math.max(2 * fr, 2.2 - 1.2 * pt), zs = Math.floor(z / step) * step + step * .5;
      const vt = pf > .05 ? at0(x - shift[0], y - shift[1], zs - shift[2]) : at0(x, y, zs);
      const dv0 = (vt - v) * Math.min(1, pt * 1.4); v += dv0; if (Math.abs(dv0) > .3) terraced++;
    }
    if (v < .04 || v > .97) { d[q] = v - P.reveal * 1.2 * hv[q]; continue; }
    let e = v + pw * .7 * (fbm(n, x / sc, y / sc, z / (sc * an)) - .5) + pw * .2 * (n(x / (3 * fr), y / (3 * fr), z / (12 * fr * an / 2.75)) - .5);
    if (ps > 0) { const band = Math.max(.45, 2.4 * fr), t = (x * nx + y * ny + z * nz) / band + 1.4 * fbm(n2, x / 7, y / 7, z / 7), g = t - Math.floor(t); e -= ps * .3 * Math.exp(-((g - .5) ** 2) / .008); }
    if (pe > 0) { const s = sc * .6, h = fbm(n2, x / s, y / s, z / s); e -= pe * 1.1 * Math.min(1, Math.max(0, (h - .58) / .08)); }
    // Cells: the skin opened into a cellular relief, its walls left standing.
    if (pc > .05) { const g = voro(x, y, z, .9 + .35 * sc, seed), wall = .1 + .1 * (1 - pc); if (g > wall) { e -= pc * 1.2 * Math.min(1, (g - wall) / .2); celled++; } }
    d[q] = e - P.reveal * 1.2 * hv[q];
  }
  // How much of the field each family's language holds.
  const tot = owned.reduce((s, x) => s + x, 0) || 1;
  return {d, cav, X, Y, Z, ox, oy, oz, fr, share: K ? langs.map((l, f) => [l.code, owned[f] / tot]) : [], sliced, terraced, celled, contra: C};
}

// Sections: the melted body cut into thin parallel sheets across its long axis, a building skeleton of contour ribs.
// The long axis is read from the body itself (principal axis of its plan); spacing and thickness follow the field's detail.
export function sections(F, P = {}) {
  const {d, X, Y, Z, ox, oy, fr} = F, XY = X * Y;
  let n = 0, mx = 0, my = 0, cxx = 0, cyy = 0, cxy = 0;
  for (let j = 0; j < Y; j += 2) for (let i = 0; i < X; i += 2) {
    let on = 0; for (let k = 0; k < Z; k += 2) if (d[k * XY + j * X + i] > .42) { on = 1; break; }
    if (!on) continue; const x = ox + i * fr, y = oy + j * fr; n++; mx += x; my += y; cxx += x * x; cyy += y * y; cxy += x * y;
  }
  mx /= n || 1; my /= n || 1; cxx = cxx / (n || 1) - mx * mx; cyy = cyy / (n || 1) - my * my; cxy = cxy / (n || 1) - mx * my;
  const long = .5 * Math.atan2(2 * cxy, cxx - cyy) + (P.turn || 0), ca = Math.cos(long), sa = Math.sin(long);
  const s = P.spacing || Math.max(4 * fr, 1.4), half = (P.thick || 1.1 * fr) / 2;
  const out = new Float32Array(d.length);
  for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) {
    const q = k * XY + j * X + i, v = d[q];
    if (v <= .2) continue;
    const u = (ox + i * fr) * ca + (oy + j * fr) * sa, g = Math.abs(u - Math.round(u / s) * s);
    out[q] = Math.min(v, .42 + (half - g) / fr * .5);
  }
  return {...F, d: out, axis: long, spacing: s};
}

// Surface nets: one vertex per cell the surface crosses (the mean of its edge crossings), a quad per crossed edge.
export function surfaceNets(F, iso = .42) {
  const {d, cav, X, Y, Z, ox, oy, oz, fr} = F, XY = X * Y;
  const vid = new Int32Array(XY * Z).fill(-1), vp = [], vn = [], vc = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const val = new Float32Array(8);
  const at = (i, j, k) => d[Math.min(Z - 1, Math.max(0, k)) * XY + Math.min(Y - 1, Math.max(0, j)) * X + Math.min(X - 1, Math.max(0, i))];
  for (let k = 0; k < Z - 1; k++) for (let j = 0; j < Y - 1; j++) for (let i = 0; i < X - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { val[c] = d[(k + C[c][2]) * XY + (j + C[c][1]) * X + i + C[c][0]]; if (val[c] > iso) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [a, b] of E) {
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const t = (iso - val[a]) / (val[b] - val[a]);
      sx += C[a][0] + t * (C[b][0] - C[a][0]); sy += C[a][1] + t * (C[b][1] - C[a][1]); sz += C[a][2] + t * (C[b][2] - C[a][2]); cnt++;
    }
    const fx = i + sx / cnt, fy = j + sy / cnt, fz = k + sz / cnt;
    vid[k * XY + j * X + i] = vp.length / 3;
    vp.push(ox + (fx + .5) * fr, oy + (fy + .5) * fr, oz + (fz + .5) * fr);
    const ri = Math.round(fx), rj = Math.round(fy), rk = Math.round(fz);
    let gx = at(ri + 1, rj, rk) - at(ri - 1, rj, rk), gy = at(ri, rj + 1, rk) - at(ri, rj - 1, rk), gz = at(ri, rj, rk + 1) - at(ri, rj, rk - 1);
    const l = Math.hypot(gx, gy, gz) || 1; vn.push(-gx / l, -gy / l, -gz / l);
    const ao = Math.min(1, Math.max(0, (cav[rk * XY + rj * X + ri] - .3) / .5)), c = Math.round(246 - 95 * ao);
    vc.push(c, c, c - 3);
  }
  // Quads across every crossed grid edge, wound by the sign of the crossing.
  const tri = [];
  const quad = (a, b, c, e, flip) => { if (a < 0 || b < 0 || c < 0 || e < 0) return; if (flip) tri.push(a, c, b, a, e, c); else tri.push(a, b, c, a, c, e); };
  const V = (i, j, k) => vid[k * XY + j * X + i];
  for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
    const s0 = d[k * XY + j * X + i] > iso;
    if (s0 !== (d[k * XY + j * X + i + 1] > iso)) quad(V(i, j - 1, k - 1), V(i, j, k - 1), V(i, j, k), V(i, j - 1, k), s0);
    if (s0 !== (d[k * XY + (j + 1) * X + i] > iso)) quad(V(i - 1, j, k - 1), V(i - 1, j, k), V(i, j, k), V(i, j, k - 1), s0);
    if (s0 !== (d[(k + 1) * XY + j * X + i] > iso)) quad(V(i - 1, j - 1, k), V(i, j - 1, k), V(i, j, k), V(i - 1, j, k), s0);
  }
  const pos = new Float32Array(tri.length * 3), nrm = new Float32Array(tri.length * 3), col = new Uint8Array(tri.length * 3);
  tri.forEach((v, t) => { for (let a = 0; a < 3; a++) { pos[3 * t + a] = vp[3 * v + a]; nrm[3 * t + a] = vn[3 * v + a]; col[3 * t + a] = vc[3 * v + a]; } });
  return {pos, nrm, col, faces: tri.length / 3};
}
