// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// Site sensing pipeline: painted site + depth -> point cloud -> voxels -> agents -> discrete assembly.
// All lengths in metres, Z up. Grid cell (i,j): i grows east, j grows north.
export const LEVEL = 3;          // storey height, m
const SLAB = .3, WALL = .25, GAP = .06;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// paint/depth: ImageData. depth packs 16 bits as R (high) and G (low). mask: Uint8Array, 1 = site.
// Least-squares plane d = a*x + b*y + c over the site pixels (removes camera tilt from relative depth).
function plane(raw, mask, w, h) {
  const S = new Float64Array(9), B = new Float64Array(3);
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = y * w + x; if (!mask[i]) continue;
    const v = [x, y, 1];
    for (let r = 0; r < 3; r++) { B[r] += v[r] * raw[i]; for (let c = 0; c < 3; c++) S[3 * r + c] += v[r] * v[c]; }
  }
  // Solve the 3x3 normal equations by Cramer's rule.
  const det = m => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const D = det(S);
  if (Math.abs(D) < 1e-9) return [0, 0, 0];
  return [0, 1, 2].map(k => { const m = S.slice(); for (let r = 0; r < 3; r++) m[3 * r + k] = B[r]; return det(m) / D; });
}

export function sense(paint, depth, mask, {mpp, maxHeight, flatten = true}) {
  const {width: w, height: h} = paint, n = w * h;
  if (depth.width !== w || depth.height !== h || mask.length !== n) throw Error('Paint, depth and mask sizes differ.');
  const raw = new Float32Array(n), inside = [];
  for (let i = 0; i < n; i++) raw[i] = (depth.data[4 * i] * 256 + depth.data[4 * i + 1]) / 65535;
  if (flatten) {
    const [a, b, c] = plane(raw, mask, w, h);
    for (let i = 0; i < n; i++) raw[i] -= a * (i % w) + b * Math.floor(i / w) + c;
  }
  for (let i = 0; i < n; i++) if (mask[i]) inside.push(raw[i]);
  if (!inside.length) throw Error('The site boundary contains no pixels.');
  inside.sort((a, b) => a - b);
  const lo = inside[Math.floor(.02 * (inside.length - 1))], hi = inside[Math.floor(.98 * (inside.length - 1))];
  const span = hi - lo || 1, height = new Float32Array(n);
  for (let i = 0; i < n; i++) if (mask[i]) height[i] = Math.min(1, Math.max(0, (raw[i] - lo) / span)) * maxHeight;
  return {w, h, mpp, maxHeight, height, mask, rgb: paint.data, sitePixels: inside.length};
}

// Layered intents: one SD painting per storey. Colourful pixels and dark linework read as built;
// grey and white pixels read as open. openShare (0..1) leaves that share of each storey's site open,
// choosing its least colourful pixels.
export function inkScore(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max < 60 ? 1 : (max - min) / 255;
}
export function senseStack(paints, mask, {mpp, openShare = .35, softness = .6}) {
  const {width: w, height: h} = paints[0], n = w * h;
  if (!paints.every(p => p.width === w && p.height === h) || mask.length !== n) throw Error('Layer and mask sizes differ.');
  let sitePixels = 0;
  for (let i = 0; i < n; i++) sitePixels += mask[i];
  if (!sitePixels) throw Error('The site boundary contains no pixels.');
  const layers = paints.map(p => {
    const score = new Float32Array(n), inside = [];
    for (let i = 0; i < n; i++) if (mask[i]) { score[i] = inkScore(p.data[4 * i], p.data[4 * i + 1], p.data[4 * i + 2]); inside.push(score[i]); }
    inside.sort((a, b) => a - b);
    const q = f => inside[Math.max(0, Math.min(inside.length - 1, Math.floor(f * inside.length)))];
    const cut = openShare <= 0 ? -1 : q(openShare);
    // Soft membership: 0 below the open share, 1 well above it, ramping over a band of the score ranking.
    const lo = openShare <= 0 ? -1 : q(Math.max(0, openShare - softness * .25)), hi = q(Math.min(1, openShare + softness * .25));
    const solid = new Uint8Array(n), prob = new Float32Array(n);
    for (let i = 0; i < n; i++) if (mask[i]) {
      solid[i] = score[i] > cut ? 1 : 0;
      prob[i] = hi > lo ? Math.min(1, Math.max(0, (score[i] - lo) / (hi - lo))) : solid[i];
    }
    return {rgb: p.data, solid, prob};
  });
  return {w, h, mpp, mask, layers, sitePixels, softness, maxHeight: layers.length * LEVEL, rgb: paints[0].data};
}

// Soft, streaky cloud for layered sites. softness 0 = crisp storey slabs, 1 = loose and dusty.
function stackCloud(s, pos, col, seed) {
  const r = rng(seed), soft = s.softness, gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r());
  const spread = soft * .45, spill = soft * 1.4, relief = soft * 1.6, keep = .55 * (1 - soft * .5);
  for (let py = 0; py < s.h; py++) for (let px = 0; px < s.w; px++) {
    const i = py * s.w + px;
    if (!s.mask[i]) continue;
    const [x, y] = xy(s, px, py);
    s.layers.forEach((l, k) => {
      const p = soft ? l.prob[i] : l.solid[i];
      if (!p || r() > p * keep) return;
      const R = l.rgb[4 * i], G = l.rgb[4 * i + 1], B = l.rgb[4 * i + 2], luma = (R + G + B) / 765;
      const above = s.layers[k + 1], streak = above && (soft ? above.prob[i] : above.solid[i]) > .5;
      const count = 1 + (r() < .5 ? 1 : 0) + (streak ? 1 : 0);
      for (let c = 0; c < count; c++) {
        const z = (k + r()) * LEVEL + (r() - .5) * 2 * spill * (streak ? 1.6 : 1) + (luma - .5) * relief;
        const tint = 1 + (r() - .5) * soft * .25;
        pos.push(x + gauss() * spread, y + gauss() * spread, Math.max(0, z));
        col.push(Math.min(255, R * tint), Math.min(255, G * tint), Math.min(255, B * tint));
      }
    });
    // Dust: faint stray points anywhere in the column.
    if (soft && r() < soft * .012) {
      const l = s.layers[Math.floor(r() * s.layers.length)];
      pos.push(x + gauss() * spread * 3, y + gauss() * spread * 3, r() * s.maxHeight);
      col.push(l.rgb[4 * i] * .45, l.rgb[4 * i + 1] * .45, l.rgb[4 * i + 2] * .45);
    }
  }
}

const xy = (s, px, py) => [(px + .5) * s.mpp, (s.h - py - .5) * s.mpp];

// Site points at every pixel; context (outside the boundary) every 4th pixel, dimmed, at ground level.
// Layered sites: every 2nd solid pixel becomes a short vertical column of points within its storey.
export function cloud(s, context = true, seed = 1) {
  const pos = [], col = [];
  for (let py = 0; py < s.h; py++) for (let px = 0; px < s.w; px++) {
    const i = py * s.w + px, site = s.mask[i], [x, y] = xy(s, px, py);
    if (!site) {
      if (!(context && px % 4 === 0 && py % 4 === 0)) continue;
      pos.push(x, y, 0); col.push(s.rgb[4 * i] * .35, s.rgb[4 * i + 1] * .35, s.rgb[4 * i + 2] * .35);
    } else if (!s.layers) {
      pos.push(x, y, s.height[i]); col.push(s.rgb[4 * i], s.rgb[4 * i + 1], s.rgb[4 * i + 2]);
    }
  }
  if (s.layers) stackCloud(s, pos, col, seed);
  return {pos: new Float32Array(pos), col: new Uint8Array(col)};
}

export function ply(s, seed = 1) {
  const {pos, col} = cloud(s, false, seed), rows = [];
  for (let i = 0; i < pos.length / 3; i++)
    rows.push(`${pos[3 * i].toFixed(4)} ${pos[3 * i + 1].toFixed(4)} ${pos[3 * i + 2].toFixed(4)} ${col[3 * i]} ${col[3 * i + 1]} ${col[3 * i + 2]}`);
  return ['ply', 'format ascii 1.0', 'comment MORPH site cloud metres Z up', 'element vertex ' + rows.length,
    'property double x', 'property double y', 'property double z', 'property uchar red',
    'property uchar green', 'property uchar blue', 'end_header', ...rows].join('\n') + '\n';
}

// Voxels: per storey L, occ[L][cell] = 1 if built, color[L] = mean painted colour of the cell.
export function voxelize(s, cell) {
  return s.layers ? voxelizeStack(s, cell) : voxelizeHeight(s, cell);
}

function cellIndex(s, cell, cols, rows, px, py) {
  const [x, y] = xy(s, px, py);
  return Math.min(rows - 1, Math.floor(y / cell)) * cols + Math.min(cols - 1, Math.floor(x / cell));
}

// A cell is built on storey L when at least half of the cell is solid in that storey's painting.
function voxelizeStack(s, cell) {
  const cols = Math.ceil(s.w * s.mpp / cell), rows = Math.ceil(s.h * s.mpp / cell), n = cols * rows;
  const count = new Uint32Array(n), idx = new Int32Array(s.w * s.h);
  for (let py = 0; py < s.h; py++) for (let px = 0; px < s.w; px++) {
    const k = cellIndex(s, cell, cols, rows, px, py); idx[py * s.w + px] = k; count[k]++;
  }
  const occ = [], color = [];
  let cells = 0;
  for (const l of s.layers) {
    // Soft occupancy: a cell is built when the summed build probability covers at least half the cell.
    const solid = new Float64Array(n), inside = new Uint32Array(n), sum = new Float64Array(3 * n), ssum = new Float64Array(3 * n);
    for (let p = 0; p < s.w * s.h; p++) {
      if (!s.mask[p]) continue;
      const k = idx[p], w = s.softness ? l.prob[p] : l.solid[p]; inside[k]++;
      for (let c = 0; c < 3; c++) sum[3 * k + c] += l.rgb[4 * p + c];
      if (w) { solid[k] += w; for (let c = 0; c < 3; c++) ssum[3 * k + c] += l.rgb[4 * p + c] * w; }
    }
    const o = new Uint8Array(n), col = new Uint8Array(3 * n);
    for (let k = 0; k < n; k++) {
      if (!inside[k]) continue;
      const src = solid[k] ? ssum : sum, d = solid[k] || inside[k];
      for (let c = 0; c < 3; c++) col[3 * k + c] = src[3 * k + c] / d;
      if (solid[k] * 2 >= count[k]) { o[k] = 1; cells++; }
    }
    occ.push(o); color.push(col);
  }
  return {cols, rows, cell, occ, color, levels: s.layers.length, cells};
}

// Depth mode: cells at least half inside the site take the mean sensed height, rounded to whole storeys.
function voxelizeHeight(s, cell) {
  const cols = Math.ceil(s.w * s.mpp / cell), rows = Math.ceil(s.h * s.mpp / cell), n = cols * rows;
  const count = new Uint32Array(n), inside = new Uint32Array(n), hsum = new Float64Array(n), csum = new Float64Array(3 * n);
  for (let py = 0; py < s.h; py++) for (let px = 0; px < s.w; px++) {
    const [x, y] = xy(s, px, py), k = Math.min(rows - 1, Math.floor(y / cell)) * cols + Math.min(cols - 1, Math.floor(x / cell));
    const p = py * s.w + px;
    count[k]++;
    if (!s.mask[p]) continue;
    inside[k]++; hsum[k] += s.height[p];
    for (let c = 0; c < 3; c++) csum[3 * k + c] += s.rgb[4 * p + c];
  }
  const floors = new Uint8Array(n), color = new Uint8Array(3 * n);
  let levels = 0, cells = 0;
  for (let k = 0; k < n; k++) {
    if (!inside[k]) continue;
    for (let c = 0; c < 3; c++) color[3 * k + c] = csum[3 * k + c] / inside[k];
    if (inside[k] * 2 < count[k]) continue;
    floors[k] = Math.round(hsum[k] / inside[k] / LEVEL);
    levels = Math.max(levels, floors[k]);
    cells += floors[k];
  }
  const occ = [];
  for (let L = 0; L < levels; L++) occ.push(floors.map(f => f > L ? 1 : 0));
  return {cols, rows, cell, occ, color: occ.map(() => color), levels, cells};
}

// Edge storage: east edge of (i,j) is wallV[j*(cols+1)+i+1]; north edge is wallH[(j+1)*cols+i].
const DI = [1, 0, -1, 0], DJ = [0, 1, 0, -1];
function edge(v, i, j, d) {
  return d === 0 ? ['V', j * (v.cols + 1) + i + 1] : d === 2 ? ['V', j * (v.cols + 1) + i]
    : d === 1 ? ['H', (j + 1) * v.cols + i] : ['H', j * v.cols + i];
}
const colorGap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Agents claim floor cells (slabs) on each storey. They deposit walls at the footprint edge,
// at strong colour boundaries in the painted site, and where they meet another agent's territory.
export class Growth {
  constructor(v, {density = 1.2, steps = 400, sensitivity = .55, seed = 7}) {
    Object.assign(this, {v, steps, t: 0, rand: rng(seed), threshold: 15 + 200 * (1 - sensitivity)});
    this.levels = [];
    let id = 0;
    for (let L = 0; L < v.levels; L++) {
      const foot = [], n = v.cols * v.rows;
      for (let k = 0; k < n; k++) if (v.occ[L][k]) foot.push(k);
      const count = foot.length ? Math.max(1, Math.round(density / 100 * foot.length)) : 0, agents = [];
      for (let a = 0; a < count; a++) {
        const k = foot[Math.floor(this.rand() * foot.length)];
        agents.push({id: id++, i: k % v.cols, j: Math.floor(k / v.cols), dir: Math.floor(this.rand() * 4),
          col: [...v.color[L].subarray(3 * k, 3 * k + 3)]});
      }
      this.levels.push({L, foot: foot.length, agents, slab: new Uint8Array(n),
        owner: new Int32Array(n).fill(-1),
        V: new Uint8Array((v.cols + 1) * v.rows), H: new Uint8Array(v.cols * (v.rows + 1))});
    }
  }

  inside(L, i, j) {
    const v = this.v;
    return i >= 0 && j >= 0 && i < v.cols && j < v.rows && v.occ[L][j * v.cols + i] === 1;
  }

  get done() { return this.t >= this.steps; }

  step(count = 1) {
    const v = this.v, r = this.rand;
    for (let s = 0; s < count && !this.done; s++, this.t++) for (const lev of this.levels) for (const a of lev.agents) {
      const k = a.j * v.cols + a.i;
      lev.slab[k] = 1;
      if (lev.owner[k] < 0) lev.owner[k] = a.id;
      const ni = a.i + DI[a.dir], nj = a.j + DJ[a.dir], nk = nj * v.cols + ni;
      const [t, e] = edge(v, a.i, a.j, a.dir), turn = () => { a.dir = (a.dir + (r() < .5 ? 1 : 3)) % 4; };
      const wall = () => { lev[t][e] = 1; turn(); };
      const owner = this.inside(lev.L, ni, nj) ? lev.owner[nk] : -2;
      if (owner === -2) wall();                       // footprint edge
      else if (lev[t][e]) turn();                     // respect walls already built
      else if (owner === a.id) { a.i = ni; a.j = nj; if (r() < .12) turn(); } // own room stays open
      else if (owner < 0 && colorGap(a.col, v.color[lev.L].subarray(3 * nk, 3 * nk + 3)) > this.threshold && r() < .6) wall(); // painted boundary
      else if (owner >= 0 && r() < .5) wall();         // another agent's territory
      else {
        a.i = ni; a.j = nj;
        if (r() < .12) a.dir = (a.dir + (r() < .5 ? 1 : 3)) % 4;
      }
    }
    return this;
  }

  // Close the slab outline, drop walls that bound no slab and open one door between neighbouring territories.
  finish() {
    const v = this.v;
    this.t = this.steps;
    for (const lev of this.levels) {
      const slab = (i, j) => i >= 0 && j >= 0 && i < v.cols && j < v.rows && lev.slab[j * v.cols + i] === 1;
      const doors = new Set();
      for (let j = 0; j < v.rows; j++) for (let i = 0; i < v.cols; i++) for (const d of [0, 1]) {
        const ni = i + DI[d], nj = j + DJ[d], [t, e] = edge(v, i, j, d), a = slab(i, j), b = slab(ni, nj);
        if (a !== b) { lev[t][e] = 1; continue; }
        if (!a) { lev[t][e] = 0; continue; }
        if (!lev[t][e]) continue;
        const o1 = lev.owner[j * v.cols + i], o2 = lev.owner[nj * v.cols + ni], pair = Math.min(o1, o2) + ':' + Math.max(o1, o2);
        if (o1 !== o2 && !doors.has(pair)) { doors.add(pair); lev[t][e] = 0; }
      }
      // Edges on the grid border (west and south).
      for (let j = 0; j < v.rows; j++) if (slab(0, j)) lev.V[j * (v.cols + 1)] = 1;
      for (let i = 0; i < v.cols; i++) if (slab(i, 0)) lev.H[i] = 1;
    }
    return this;
  }

  walls(lev, i, j) { return [0, 1, 2, 3].map(d => { const [t, e] = edge(this.v, i, j, d); return lev[t][e]; }); }
}

// ---- Geometry helpers -----------------------------------------------------------
// A solid is {p: [[x,y,z]...], f: [[i,j,k,...]...]} with faces wound outward.
function boxSolid(x0, y0, z0, x1, y1, z1) {
  const p = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  return {p, f: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]};
}
// Convex polygon (counter-clockwise in plan) extruded from z0 to z1.
function prismSolid(poly, z0, z1) {
  const n = poly.length, p = [...poly.map(([x, y]) => [x, y, z0]), ...poly.map(([x, y]) => [x, y, z1])], f = [];
  f.push([...Array(n).keys()].reverse(), [...Array(n).keys()].map(i => i + n));
  for (let i = 0; i < n; i++) { const k = (i + 1) % n; f.push([i, k, k + n, i + n]); }
  return {p, f};
}
const moveSolid = (s, dx, dy, dz) => ({p: s.p.map(([x, y, z]) => [x + dx, y + dy, z + dz]), f: s.f});

function newell(pts) {
  const n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(...n) || 1;
  return n.map(x => x / l);
}

class MeshBuilder {
  constructor() { this.pos = []; this.nrm = []; this.col = []; }
  solid(s, rgb) {
    for (const face of s.f) {
      const pts = face.map(i => s.p[i]), n = newell(pts);
      for (let k = 1; k < pts.length - 1; k++) for (const q of [pts[0], pts[k], pts[k + 1]]) {
        this.pos.push(...q); this.nrm.push(...n); this.col.push(...rgb);
      }
    }
  }
  box(b, rgb) { this.solid(boxSolid(...b), rgb); }
  done() { return {pos: new Float32Array(this.pos), nrm: new Float32Array(this.nrm), col: new Uint8Array(this.col)}; }
}

// Storey-high voxels coloured by the painted site.
export function massMesh(v) {
  const m = new MeshBuilder(), c = v.cell;
  v.occ.forEach((occ, f) => occ.forEach((on, k) => {
    if (!on) return;
    const i = k % v.cols, j = Math.floor(k / v.cols);
    m.box([i * c + GAP, j * c + GAP, f * LEVEL + GAP, (i + 1) * c - GAP, (j + 1) * c - GAP, (f + 1) * LEVEL - GAP], v.color[f].subarray(3 * k, 3 * k + 3));
  }));
  return m.done();
}

// ---- Discrete modules -----------------------------------------------------------
// Each storey's agent plan is read per module (size × size cells): walled sides, sides facing open air,
// interior partitions, and whether the module above is built. A rule table maps that plan signature
// to one of ten typologies, each with its own geometry.
export const MODULES = {
  room: {label: 'enclosed room', color: [238, 88, 88]},
  stepped: {label: 'stepped room', color: [242, 158, 205]},
  pod: {label: 'rounded pod', color: [176, 154, 222]},
  tube: {label: 'tube', color: [150, 210, 240]},
  balcony: {label: 'tube + balcony', color: [74, 128, 196]},
  twall: {label: 'corner walls', color: [160, 226, 172]},
  shelf: {label: 'cantilever shelf', color: [245, 228, 96]},
  table: {label: 'wall table', color: [214, 170, 120]},
  column: {label: 'column table', color: [205, 205, 205]},
  terrace: {label: 'open terrace', color: [120, 200, 160]},
};
const T = .25, WT = .2, INSET = .08;   // slab, wall thickness and gap between modules (m)
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // E, N, W, S

export function modules(g, {size = 2, seed = 11} = {}) {
  const v = g.v, M = size, mc = Math.ceil(v.cols / M), mr = Math.ceil(v.rows / M), r = rng(seed);
  const cover = g.levels.map(lev => {
    const c = new Float32Array(mc * mr);
    for (let j = 0; j < v.rows; j++) for (let i = 0; i < v.cols; i++)
      if (lev.slab[j * v.cols + i]) c[Math.floor(j / M) * mc + Math.floor(i / M)] += 1 / (M * M);
    return c;
  });
  const built = (L, a, b) => L >= 0 && L < g.levels.length && a >= 0 && b >= 0 && a < mc && b < mr && cover[L][b * mc + a] >= .5;
  const mods = [], counts = {};
  for (const lev of g.levels) for (let b = 0; b < mr; b++) for (let a = 0; a < mc; a++) {
    if (!built(lev.L, a, b)) continue;
    const side = [0, 0, 0, 0];
    let inner = 0;
    for (let jj = 0; jj < M; jj++) for (let ii = 0; ii < M; ii++) {
      const i = a * M + ii, j = b * M + jj;
      if (i >= v.cols || j >= v.rows || !lev.slab[j * v.cols + i]) continue;
      const w = g.walls(lev, i, j);
      [ii === M - 1, jj === M - 1, ii === 0, jj === 0].forEach((rim, d) => { if (w[d]) rim ? side[d]++ : inner++; });
    }
    const closed = side.map(n => n / M >= .5), n = closed.filter(Boolean).length;
    const exposed = SIDES.map(([da, db]) => !built(lev.L, a + da, b + db));
    const above = built(lev.L + 1, a, b);
    // Which agent's territory the module belongs to, and the painting's colour under it.
    const own = new Map(), paint = [0, 0, 0];
    let cells = 0;
    for (let jj = 0; jj < M; jj++) for (let ii = 0; ii < M; ii++) {
      const i = a * M + ii, j = b * M + jj, k = j * v.cols + i;
      if (i >= v.cols || j >= v.rows || !lev.slab[k]) continue;
      own.set(lev.owner[k], (own.get(lev.owner[k]) || 0) + 1);
      for (let c = 0; c < 3; c++) paint[c] += v.color[lev.L][3 * k + c];
      cells++;
    }
    const zone = [...own].sort((p, q) => q[1] - p[1])[0][0];
    let type;
    if (!above && n <= 1 && lev.L > 0) type = 'terrace';
    else if (n >= 3) {
      const outerCorner = [0, 1, 2, 3].some(d => exposed[d] && exposed[(d + 1) % 4]);
      type = outerCorner && r() < .7 ? 'pod' : !above ? 'stepped' : 'room';
    }
    else if (n === 2 && closed[0] === closed[2]) {
      const ends = closed[0] ? [1, 3] : [0, 2];
      type = ends.some(d => exposed[d]) ? 'balcony' : 'tube';
    } else if (n === 2) type = 'twall';
    else if (n === 1) type = exposed[(closed.indexOf(true) + 2) % 4] ? 'shelf' : 'table';
    else type = inner > 0 ? 'table' : 'column';
    mods.push({L: lev.L, a, b, type, closed, exposed, above, inner, zone, paint: paint.map(c => Math.round(c / cells)),
      S: M * v.cell, x0: a * M * v.cell, y0: b * M * v.cell, rand: r()});
    counts[type] = (counts[type] || 0) + 1;
  }
  const links = connect(mods);
  return {kind: 'modules', mods, counts, links, size: M, cell: v.cell, levels: g.levels.length, width: v.cols * v.cell, depth: v.rows * v.cell};
}

// How modules connect, read from the same agent plan:
//  link[d] = 2  merge: no wall between two modules of one agent's territory, so they read as one room or hall;
//  link[d] = 1  door:  an open side between two territories gets a wall with a door;
//  link[d] = 0  none:  walled in the plan, or nothing built next door.
// Merged modules form halls; merged runs of tubes form corridors; each hall with built
// space above and at least three modules gets one stair, and the module above it gets a stair opening.
function connect(mods) {
  const key = (L, a, b) => L + ',' + a + ',' + b, at = new Map(mods.map(m => [key(m.L, m.a, m.b), m]));
  const parent = mods.map((_, k) => k), index = new Map(mods.map((m, k) => [m, k]));
  const find = k => parent[k] === k ? k : (parent[k] = find(parent[k]));
  let doors = 0;
  for (const m of mods) {
    m.link = SIDES.map(([da, db], d) => {
      const n = at.get(key(m.L, m.a + da, m.b + db));
      if (!n || m.closed[d] || n.closed[(d + 2) % 4]) return 0;
      if (n.zone !== m.zone) { if (d < 2) doors++; return 1; }
      parent[find(index.get(m))] = find(index.get(n));
      return 2;
    });
  }
  const groups = new Map();
  mods.forEach((m, k) => { const g = find(k); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(m); });
  let id = 0, halls = 0, largest = 0, corridors = 0, stairs = 0;
  for (const list of groups.values()) {
    const g = id++;
    for (const m of list) m.group = g;
    if (list.length > 1) halls++;
    largest = Math.max(largest, list.length);
    if (list.filter(m => m.type === 'tube' || m.type === 'balcony').length >= 2) corridors++;
    if (list.length < 3) continue;   // stairs only in halls of three or more modules
    const up = list.filter(m => m.type !== 'pod' && m.type !== 'terrace' && (at.get(key(m.L + 1, m.a, m.b)) || {type: 'pod'}).type !== 'pod');
    if (!up.length) continue;
    const s = up.reduce((p, q) => q.rand < p.rand ? q : p);
    s.stair = true; at.get(key(s.L + 1, s.a, s.b)).hatch = true; stairs++;
  }
  return {groups: groups.size, halls, largest, corridors, doors, stairs};
}

// Wall along side d of an s × s module, from z0 to z1, with rectangular openings {u0,u1,v0,v1}
// (u along the side, v above z0). Openings must not overlap along u.
function wall(d, s, z0, z1, openings = [], from = 0, to = s) {
  const cuts = [...new Set([from, to, ...openings.flatMap(o => [o.u0, o.u1])])].filter(u => u >= from && u <= to).sort((a, b) => a - b);
  const out = [], put = (u0, u1, a, b) => {
    if (u1 - u0 < .01 || b - a < .01) return;
    const [x0, x1, y0, y1] = d === 0 ? [s - WT, s, u0, u1] : d === 2 ? [0, WT, u0, u1] : d === 1 ? [u0, u1, s - WT, s] : [u0, u1, 0, WT];
    out.push(boxSolid(x0, y0, a, x1, y1, b));
  };
  for (let k = 0; k < cuts.length - 1; k++) {
    const u0 = cuts[k], u1 = cuts[k + 1], o = openings.find(q => q.u0 <= u0 + 1e-6 && q.u1 >= u1 - 1e-6);
    if (!o) put(u0, u1, z0, z1);
    else { put(u0, u1, z0, z0 + o.v0); put(u0, u1, z0 + o.v1, z1); }
  }
  return out;
}
function railing(d, s, z) {
  const out = [], n = Math.max(2, Math.round(s / .45));
  for (let k = 0; k <= n; k++) {
    const u = .1 + (s - .2) * k / n, [x, y] = d === 0 ? [s - .1, u] : d === 2 ? [.1, u] : d === 1 ? [u, s - .1] : [u, .1];
    out.push(boxSolid(x - .025, y - .025, z, x + .025, y + .025, z + 1));
  }
  const [x0, x1, y0, y1] = d === 0 ? [s - .14, s - .06, .1, s - .1] : d === 2 ? [.06, .14, .1, s - .1] : d === 1 ? [.1, s - .1, s - .14, s - .06] : [.1, s - .1, .06, .14];
  out.push(boxSolid(x0, y0, z + .95, x1, y1, z + 1.03));
  return out;
}
// Corner c lies between side c and side c+1 (sides: 0 E, 1 N, 2 W, 3 S).
const cornerPoint = (s, c) => [[s, s], [0, s], [0, 0], [s, 0]][c];
// Square plan, counter-clockwise, with corner c replaced by a quarter arc of radius R (9 points).
function roundedPoly(s, c, R) {
  const P = [[s, 0], [s, s], [0, s], [0, 0]], at = (c + 1) % 4, poly = [];
  P.forEach((q, k) => {
    if (k !== at) { poly.push(q); return; }
    const prev = P[(k + 3) % 4], next = P[(k + 1) % 4];
    const dIn = [Math.sign(q[0] - prev[0]), Math.sign(q[1] - prev[1])], dOut = [Math.sign(next[0] - q[0]), Math.sign(next[1] - q[1])];
    const tin = [q[0] - R * dIn[0], q[1] - R * dIn[1]], cx = tin[0] + R * dOut[0], cy = tin[1] + R * dOut[1];
    const start = Math.atan2(tin[1] - cy, tin[0] - cx);
    for (let t = 0; t <= 8; t++) { const a = start + Math.PI / 2 * t / 8; poly.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]); }
  });
  return {poly, arcStart: at};
}

function moduleSolids(m) {
  const s = m.S - 2 * INSET, H = LEVEL - 2 * INSET, out = [], wz0 = T, wz1 = H - T;
  const door = (u = s / 2) => ({u0: Math.max(.15, u - .45), u1: Math.min(s - .15, u + .45), v0: 0, v1: 2.0});
  const win = (u = s / 2, w = 1.1) => ({u0: Math.max(.2, u - w / 2), u1: Math.min(s - .2, u + w / 2), v0: .85, v1: 1.75});
  // Merged sides reach across the gap to the neighbouring module. Stair strip runs along x.
  const link = m.link || [0, 0, 0, 0], join = link.map(l => l === 2 ? INSET : 0);
  const sy0 = WT + .05, sy1 = sy0 + Math.min(1.1, s * .4), hx = s * .35;
  const slab = (z0, z1, ext, hole) => {
    const [x0, y0, x1, y1] = [-ext[2], -ext[3], s + ext[0], s + ext[1]];
    if (!hole) { out.push(boxSolid(x0, y0, z0, x1, y1, z1)); return; }
    out.push(boxSolid(x0, y0, z0, x1, sy0, z1), boxSolid(x0, sy1, z0, x1, y1, z1), boxSolid(x0, sy0, z0, hx, sy1, z1));
  };
  const floor = () => slab(0, T, join, m.hatch);
  const roof = (ext = [0, 0, 0, 0]) => slab(H - T, H, ext.map((e, d) => e + join[d]), m.stair);
  const facing = m.exposed.map((e, d) => e ? d : -1).filter(d => d >= 0);
  const pick = list => list[Math.floor(m.rand * list.length) % list.length];
  if (m.stair) {
    const n = 12, x0 = .15, run = (s - .3) / n;
    for (let k = 0; k < n; k++) out.push(boxSolid(x0 + k * run, sy0, T, x0 + (k + 1) * run, sy1, T + (k + 1) * LEVEL / n));
  }
  switch (m.type) {
    case 'room':
    case 'stepped': {
      floor(); roof();
      const doorSide = facing.length ? pick(facing) : 3, winSide = facing.find(d => d !== doorSide);
      for (let d = 0; d < 4; d++) if (link[d] !== 2) out.push(...wall(d, s, wz0, wz1,
        d === doorSide || link[d] === 1 ? [door(s * (.3 + .4 * m.rand))] : d === winSide ? [win(s * .5, s * .45)] : []));
      if (m.type === 'stepped') {
        out.push(boxSolid(s * .08, s * .3, H, s * .72, s * .95, H + 1.05), boxSolid(s * .02, s * .22, H + 1.05, s * .8, s * 1.0, H + 1.25));
      }
      break;
    }
    case 'pod': {
      const c = [0, 1, 2, 3].find(d => m.exposed[d] && m.exposed[(d + 1) % 4]) ?? 0, R = s * .38;
      const {poly, arcStart} = roundedPoly(s, c, R), [px, py] = cornerPoint(s, c);
      out.push(prismSolid(poly, 0, T), prismSolid(poly, H - T, H));
      for (let d = 0; d < 4; d++) {
        if (d !== c && d !== (c + 1) % 4) {
          if (link[d] !== 2) out.push(...wall(d, s, wz0, wz1, d === (c + 2) % 4 || link[d] === 1 ? [door(s * .5)] : []));
          continue;
        }
        // This side meets the rounded corner: trim R from the end that touches it.
        const uCorner = d === 0 || d === 2 ? py : px;
        out.push(...wall(d, s, wz0, wz1, [], uCorner === s ? 0 : R, uCorner === s ? s - R : s));
      }
      // Curved wall: thin convex segments along the arc, thickened toward the inside (left of travel).
      for (let k = arcStart; k < arcStart + 8; k++) {
        const a = poly[k], b = poly[k + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = -(b[1] - a[1]) / len * WT, ny = (b[0] - a[0]) / len * WT;
        out.push(prismSolid([a, b, [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]], wz0, wz1));
      }
      break;
    }
    case 'tube':
    case 'balcony': {
      floor(); roof();
      const walls = m.closed[0] ? [0, 2] : [1, 3], ends = m.closed[0] ? [1, 3] : [0, 2];
      for (const d of walls) out.push(...wall(d, s, wz0, wz1, m.rand > .5 ? [win(s * .5, s * .5)] : []));
      if (m.type === 'balcony') for (const d of ends) if (m.exposed[d]) out.push(...railing(d, s, T));
      break;
    }
    case 'twall': {
      floor(); roof();
      for (let d = 0; d < 4; d++) if (m.closed[d]) out.push(...wall(d, s, wz0, wz1, m.rand > .5 ? [win(s * .55, .7)] : []));
      break;
    }
    case 'shelf': {
      const back = m.closed.indexOf(true), front = (back + 2) % 4, ext = [0, 0, 0, 0];
      ext[front] = 1.1;
      floor(); roof(ext);
      out.push(...wall(back, s, wz0, wz1, [win(s * .5, .6)]));
      // A shelf slab at mid-height along the back half.
      const half = [[s / 2, 0, s, s], [0, s / 2, s, s], [0, 0, s / 2, s], [0, 0, s, s / 2]][back];
      out.push(boxSolid(half[0], half[1], H * .5 - T / 2, half[2], half[3], H * .5 + T / 2));
      break;
    }
    case 'table': {
      floor(); roof();
      const along = m.rand > .5, l0 = s * .2, l1 = s * .8;
      out.push(along ? boxSolid(s / 2 - WT / 2, l0, wz0, s / 2 + WT / 2, l1, wz1) : boxSolid(l0, s / 2 - WT / 2, wz0, l1, s / 2 + WT / 2, wz1));
      break;
    }
    case 'column': {
      floor(); roof();
      const oct = [...Array(8).keys()].map(k => [s / 2 + .14 * Math.cos(k * Math.PI / 4), s / 2 + .14 * Math.sin(k * Math.PI / 4)]);
      out.push(prismSolid(oct, wz0, wz1));
      break;
    }
    case 'terrace': {
      floor();
      for (let d = 0; d < 4; d++) if (m.exposed[d]) out.push(...railing(d, s, T));
      break;
    }
  }
  return out;
}

const WHITE = [232, 232, 226];
function placed(m, dx = m.x0, dy = m.y0, dz = m.L * LEVEL) {
  return moduleSolids(m).map(s => moveSolid(s, dx + INSET, dy + INSET, dz + INSET));
}

// colorBy: 'white', 'type' (typology colours) or 'paint' (the painted site under each module).
// true/false are accepted for 'type'/'white'.
function tint(m, colorBy) {
  const c = colorBy === true ? 'type' : colorBy;
  return c === 'type' ? MODULES[m.type].color : c === 'paint' ? m.paint : WHITE;
}
export function moduleMesh(res, colorBy = 'white', dx = 0, dy = 0) {
  const mb = new MeshBuilder();
  for (const m of res.mods) for (const s of placed(m, m.x0 + dx, m.y0 + dy)) mb.solid(s, tint(m, colorBy));
  return mb.done();
}

// One of each typology in use, laid out in a grid (like a parts catalogue). With a row index,
// all ten slots are kept in a fixed order so catalogues of different variants line up in columns.
export function catalogue(res, colorBy = 'white', row = -1) {
  const mb = new MeshBuilder(), S = res.size * res.cell, keys = Object.keys(MODULES);
  const used = keys.filter(t => res.counts[t]), cols = row < 0 ? 4 : keys.length;
  used.forEach((t, k) => {
    const m = res.mods.find(q => q.type === t), slot = row < 0 ? k : keys.indexOf(t), r = row < 0 ? Math.floor(k / cols) : row;
    const solo = {...m, link: [0, 0, 0, 0], stair: false, hatch: false};
    for (const s of placed(solo, (slot % cols) * S * 2.2, -r * S * 2.2, 0)) mb.solid(s, tint(m, colorBy));
  });
  return {mesh: mb.done(), order: used};
}

export function moduleOBJ(res) {
  const lines = ['# MORPH site modules, metres, Z up'];
  let base = 1;
  for (const type of Object.keys(MODULES)) {
    const mine = res.mods.filter(m => m.type === type);
    if (!mine.length) continue;
    lines.push('o ' + type);
    for (const m of mine) for (const s of placed(m)) {
      lines.push(...s.p.map(q => 'v ' + q.map(n => +n.toFixed(4)).join(' ')));
      lines.push(...s.f.map(f => 'f ' + f.map(i => i + base).join(' ')));
      base += s.p.length;
    }
  }
  return lines.join('\n') + '\n';
}

// ---- Organic form -----------------------------------------------------------------------
// The module reading above snaps everything to squares. The organic reading keeps each agent's
// territory whole as one piece: its cells are blurred into a soft field and traced with marching
// squares, so rooms get rounded, irregular outlines. Three form values shape it:
//   curve 0..1  blur before tracing (0 = the agents' square cells, 1 = soft blobs)
//   frag  0..1  walls broken into fins along a stripe pattern (0 = solid walls)
//   vert  0..1  share of top pieces that rise as towers of fins, and how high
// formFrom() reads these from the painting, so the prompt changes the shapes, not only the mix.
export const PIECES = {
  cell: {label: 'cell', color: [242, 158, 205]},
  room: {label: 'room', color: [238, 88, 88]},
  gallery: {label: 'gallery', color: [150, 210, 240]},
  hall: {label: 'hall', color: [245, 228, 96]},
  tower: {label: 'tower of fins', color: [176, 154, 222]},
  court: {label: 'open court', color: [120, 200, 160]},
};

// Painting character, from the voxel colours: how different neighbouring cells are (edge),
// how much of that difference is sharp rather than gradual (hardness) and mean saturation (sat).
export function character(v) {
  let gap = 0, pairs = 0, hard = 0, soft = 0, sat = 0, cells = 0;
  for (let L = 0; L < v.levels; L++) {
    const occ = v.occ[L], col = v.color[L];
    for (let j = 0; j < v.rows; j++) for (let i = 0; i < v.cols; i++) {
      const k = j * v.cols + i;
      if (!occ[k]) continue;
      const c = col.subarray(3 * k, 3 * k + 3);
      sat += (Math.max(...c) - Math.min(...c)) / 255; cells++;
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        const ni = i + di, nj = j + dj, n = nj * v.cols + ni;
        if (ni >= v.cols || nj >= v.rows || !occ[n]) continue;
        const d = colorGap(c, col.subarray(3 * n, 3 * n + 3));
        gap += d; pairs++;
        if (d > 90) hard++; else if (d > 12) soft++;
      }
    }
  }
  return {edge: pairs ? gap / pairs / 441 : 0, hardness: hard / (hard + soft + 1), sat: cells ? sat / cells : 0};
}
// Rule: gradual paintings curve, hard-edged ones stay rectilinear; busy paintings fragment into fins;
// saturated paintings rise into towers. The ranges were set from four test paintings on 2026-12-08
// (hardness .06–.16, edge .057–.076, saturation .16–.39) so that each spans most of 0..1.
export function formFrom(ch) {
  const cl = x => Math.round(Math.max(0, Math.min(1, x)) * 20) / 20;
  return {curve: cl((.18 - ch.hardness) / .12), frag: cl((ch.edge - .05) / .03), vert: cl((ch.sat - .12) / .3)};
}

function blur(f, w, h, kern, rad) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let d = -rad; d <= rad; d++) { const xx = x + d; if (xx >= 0 && xx < w) s += f[y * w + xx] * kern[d + rad]; }
    t[y * w + x] = s;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let d = -rad; d <= rad; d++) { const yy = y + d; if (yy >= 0 && yy < h) s += t[yy * w + x] * kern[d + rad]; }
    o[y * w + x] = s;
  }
  return o;
}
function prismInto(S, poly, za, zb) {
  const base = S.p.length, n = poly.length;
  poly.forEach(([x, y]) => S.p.push([x, y, za])); poly.forEach(([x, y]) => S.p.push([x, y, zb]));
  S.f.push([...Array(n).keys()].reverse().map(i => i + base), [...Array(n).keys()].map(i => i + base + n));
  for (let i = 0; i < n; i++) { const k = (i + 1) % n; S.f.push([i + base, k + base, k + n + base, i + n + base]); }
}

export function organic(g, {curve = .6, frag = .3, vert = .4, seed = 3} = {}) {
  const v = g.v, U = 2, c = v.cell / U, r = rng(seed);
  const sigma = curve * 2.4, iso = .5 - .12 * curve, rad = Math.ceil(2.5 * sigma);
  const kern = [];
  for (let d = -rad; d <= rad; d++) kern.push(Math.exp(-d * d / (2 * sigma * sigma + 1e-9)));
  const ksum = kern.reduce((a, b) => a + b, 0); kern.forEach((x, i) => { kern[i] = x / ksum; });
  const pieces = [], counts = {};
  let wallLength = 0;
  for (const lev of g.levels) {
    // Rooms: cells of one agent's territory reachable from each other without crossing a wall the agents built.
    const L = lev.L, next = g.levels[L + 1], seen = new Uint8Array(lev.slab.length), rooms = [];
    lev.slab.forEach((s, k0) => {
      if (!s || seen[k0]) return;
      const owner = lev.owner[k0], cells = [k0];
      seen[k0] = 1;
      for (let n = 0; n < cells.length; n++) {
        const k = cells[n], i = k % v.cols, j = (k - i) / v.cols, w = g.walls(lev, i, j);
        for (let d = 0; d < 4; d++) {
          const ni = i + DI[d], nj = j + DJ[d], nk = nj * v.cols + ni;
          if (w[d] || ni < 0 || nj < 0 || ni >= v.cols || nj >= v.rows || seen[nk] || !lev.slab[nk] || lev.owner[nk] !== owner) continue;
          seen[nk] = 1; cells.push(nk);
        }
      }
      rooms.push([owner, cells]);
    });
    for (const [owner, cells] of rooms) {
      let i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1, up = 0;
      const paint = [0, 0, 0];
      for (const k of cells) {
        const i = k % v.cols, j = (k - i) / v.cols;
        i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
        for (let q = 0; q < 3; q++) paint[q] += v.color[L][3 * k + q];
        if (next && next.slab[k]) up++;
      }
      // Soft field on a grid twice as fine as the cells, padded so the blur has room.
      const pad = rad + 2, p0 = i0 * U - pad, q0 = j0 * U - pad, w = (i1 + 1) * U + pad - p0, h = (j1 + 1) * U + pad - q0;
      let f = new Float32Array(w * h);
      for (const k of cells) {
        const i = k % v.cols, j = (k - i) / v.cols;
        for (let b = 0; b < U; b++) for (let a = 0; a < U; a++) f[(j * U + b - q0) * w + i * U + a - p0] = 1;
      }
      if (rad > 0) {
        f = blur(f, w, h, kern, rad);
        // Small rooms would blur away below the threshold: rescale so each keeps a (rounded) floor.
        let mx = 0; for (const x of f) mx = Math.max(mx, x);
        if (mx > 0 && mx < 1) for (let k = 0; k < f.length; k++) f[k] /= mx;
      }
      const X = p => (p0 + p + .5) * c, Y = q => (q0 + q + .5) * c;
      // Marching squares: inside polygons (counter-clockwise) and contour segments with the inside on their left.
      const polys = [], segs = [];
      for (let q = 0; q < h - 1; q++) for (let p = 0; p < w - 1; p++) {
        const P = [[p, q], [p + 1, q], [p + 1, q + 1], [p, q + 1]], val = P.map(([a, b]) => f[b * w + a]), ins = val.map(x => x >= iso);
        if (!ins.some(Boolean)) continue;
        const poly = [], cross = [];
        for (let k = 0; k < 4; k++) {
          const n = (k + 1) % 4;
          if (ins[k]) poly.push([X(P[k][0]), Y(P[k][1])]);
          if (ins[k] !== ins[n]) {
            const t = (iso - val[k]) / (val[n] - val[k]);
            const pt = [X(P[k][0] + t * (P[n][0] - P[k][0])), Y(P[k][1] + t * (P[n][1] - P[k][1]))];
            poly.push(pt); cross.push([pt, ins[k]]);
          }
        }
        polys.push(poly);
        cross.forEach(([pt, exit], k) => { if (exit) segs.push([pt, cross[(k + 1) % cross.length][0]]); });
      }
      if (!polys.length) continue;
      const perim = segs.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
      const area = polys.reduce((s, poly) => s + poly.reduce((t, [x, y], k) => { const [u, w2] = poly[(k + 1) % poly.length]; return t + (x * w2 - u * y) / 2; }, 0), 0);
      const compact = perim ? 4 * Math.PI * area / perim ** 2 : 1, top = up / cells.length < .3, rr = r();
      const bw = (i1 - i0 + 1), bh = (j1 - j0 + 1), aspect = Math.max(bw, bh) / Math.min(bw, bh);
      const type = top && rr < vert * .6 ? 'tower' : top && L > 0 && rr < vert * .6 + .3 ? 'court'
        : cells.length <= 3 ? 'cell' : aspect >= 2.5 ? 'gallery' : cells.length >= 24 ? 'hall' : 'room';
      // Geometry: floor plate following the outline, walls along it.
      const z0 = L * LEVEL, floor = {p: [], f: []}, walls = {p: [], f: []}, wsegs = [];
      for (const poly of polys) {
        const base = floor.p.length, n = poly.length;
        poly.forEach(([x, y]) => floor.p.push([x, y, z0])); poly.forEach(([x, y]) => floor.p.push([x, y, z0 + T]));
        floor.f.push([...Array(n).keys()].reverse().map(i => i + base), [...Array(n).keys()].map(i => i + base + n));
      }
      for (const [a, b] of segs) {
        const base = floor.p.length;
        floor.p.push([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z0 + T], [a[0], a[1], z0 + T]);
        floor.f.push([base, base + 1, base + 2, base + 3]);
      }
      const th = r() * Math.PI, dir = [Math.cos(th), Math.sin(th)], period = 1.2 + 1.6 * r(), duty = 1 - .55 * frag, ph = r() * 10;
      const ds = segs[Math.floor(r() * segs.length)], door = ds && [(ds[0][0] + ds[1][0]) / 2, (ds[0][1] + ds[1][1]) / 2];
      // Towers rise one to six storeys of fins; other open-topped pieces get parapets of varying height.
      const extra = type === 'tower' ? LEVEL * (1 + 5 * vert * (.4 + .6 * r())) : top ? LEVEL * 1.5 * vert * r() : 0;
      const wallTop = type === 'court' ? z0 + T + 1.1 : z0 + LEVEL;
      for (const [a, b] of segs) {
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s = (m[0] * dir[0] + m[1] * dir[1]) / period + ph;
        if (frag > 0 && s - Math.floor(s) > duty) continue;
        if (type !== 'court' && type !== 'tower' && Math.hypot(m[0] - door[0], m[1] - door[1]) < .6) continue;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len * WT, ny = (b[0] - a[0]) / len * WT;
        const zt = wallTop + extra * Math.round((.25 + .75 * (.5 + .5 * Math.sin(s * 2.3 + m[1] * .4))) * 8) / 8;
        prismInto(walls, [a, b, [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]], z0 + T, zt);
        wsegs.push([a, b]); wallLength += len;
      }
      const xs = polys.flat().map(q => q[0]), ys = polys.flat().map(q => q[1]);
      pieces.push({L, owner, type, cells: cells.length, area, compact, paint: paint.map(x => Math.round(x / cells.length)), polys, wsegs, floor, walls,
        bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]});
      counts[type] = (counts[type] || 0) + 1;
    }
  }
  const meanCompact = pieces.reduce((s, p) => s + p.compact, 0) / (pieces.length || 1);
  return {kind: 'organic', pieces, counts, form: {curve, frag, vert}, stats: {wallLength, meanCompact},
    cell: v.cell, levels: g.levels.length, width: v.cols * v.cell, depth: v.rows * v.cell};
}

function pieceColors(pc, colorBy) {
  const cb = colorBy === true ? 'type' : colorBy, mix = (a, k) => a.map(x => Math.round(x * k + WHITE[0] * (1 - k)));
  if (cb === 'paint') return [pc.paint, mix(pc.paint, .45)];
  if (cb === 'type') return [PIECES[pc.type].color, mix(PIECES[pc.type].color, .6)];
  return [WHITE, WHITE];
}
function organicMesh(res, colorBy = 'white', dx = 0, dy = 0, pick = res.pieces, place = () => [dx, dy, 0]) {
  const mb = new MeshBuilder();
  pick.forEach((pc, k) => {
    const [fc, wc] = pieceColors(pc, colorBy), [ox, oy, oz] = place(pc, k);
    mb.solid(moveSolid(pc.floor, ox, oy, oz), fc); mb.solid(moveSolid(pc.walls, ox, oy, oz), wc);
  });
  return mb.done();
}
// Catalogue of actual pieces: per type, the largest and a spread of smaller ones, each set on the ground.
function organicCatalogue(res, colorBy, row) {
  const keys = Object.keys(PIECES), per = row < 0 ? 4 : 2, slot = 30, picks = [];
  keys.forEach((t, ti) => {
    const list = res.pieces.filter(p => p.type === t && Math.max(p.bbox[2] - p.bbox[0], p.bbox[3] - p.bbox[1]) <= slot - 4).sort((a, b) => b.cells - a.cells);
    const chosen = list.length <= per ? list : [...Array(per).keys()].map(k => list[Math.round(k * (list.length - 1) / (per - 1) * .6)]);
    chosen.forEach((p, k) => picks.push({p, col: row < 0 ? k : ti * per + k, row: row < 0 ? ti : row}));
  });
  const mesh = organicMesh(res, colorBy, 0, 0, picks.map(q => q.p), (pc, k) => {
    const {col, row: rw} = picks[k];
    return [col * slot - (pc.bbox[0] + pc.bbox[2]) / 2, -rw * slot - (pc.bbox[1] + pc.bbox[3]) / 2, -pc.L * LEVEL];
  });
  return {mesh, order: keys.filter(t => res.counts[t])};
}

// One interface for both readings.
export function assemble(g, opt) { return opt.form === 'modules' ? modules(g, opt) : organic(g, opt); }
export const kinds = res => res.kind === 'organic' ? PIECES : MODULES;
export const unitCount = res => res.kind === 'organic' ? res.pieces.length : res.mods.length;
export function assemblyMesh(res, colorBy, dx = 0, dy = 0) { return res.kind === 'organic' ? organicMesh(res, colorBy, dx, dy) : moduleMesh(res, colorBy, dx, dy); }
export function assemblyCatalogue(res, colorBy, row = -1) { return res.kind === 'organic' ? organicCatalogue(res, colorBy, row) : catalogue(res, colorBy, row); }
export function assemblyOBJ(res) {
  if (res.kind !== 'organic') return moduleOBJ(res);
  const lines = ['# MORPH organic pieces, metres, Z up'];
  let base = 1;
  for (const type of Object.keys(PIECES)) {
    const mine = res.pieces.filter(p => p.type === type);
    if (!mine.length) continue;
    lines.push('o ' + type);
    for (const p of mine) for (const s of [p.floor, p.walls]) {
      lines.push(...s.p.map(q => 'v ' + q.map(n => +n.toFixed(4)).join(' ')));
      lines.push(...s.f.map(f => 'f ' + f.map(i => i + base).join(' ')));
      base += s.p.length;
    }
  }
  return lines.join('\n') + '\n';
}
