// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · step 5: agents kitbash one mass out of fragments of the site cloud.
// There is no catalogue yet. Each move an agent cuts a fragment out of the cloud's volume (the ground
// under the height field, on the 0.75 m linework grid), may turn it, mirror it or lay it on its side,
// and fuses it into the mass where it best fills the floor plans. The plans are a target, not a mould:
// fragments may spill past them or overhang, as far as the intent allows. One carver agent can cut
// fragment-shaped voids back out of the mass. The intent (the weights below) is set by hand or read
// from a brief by the local LLM; after that the rules run on their own and every move is recorded.
import {LEVEL, rng, Mesh, voxels} from './morph.js';

// All weights 0..1 unless noted.
export const INTENT_DEFAULTS = {
  fill: .75,       // stop once this share of the plan volume is covered
  gravity: .6,     // fill the lowest open storey first; big fragments go low
  height: .5,      // cut fragments from the tallest regions rather than anywhere
  cohesion: .6,    // reward fragments that touch the mass
  spill: .25,      // tolerance for fragments past the plans
  overhang: .3,    // tolerance for fragments with nothing under them
  voids: .2,       // how much the carver cuts back out
  lay: .15,        // share of fragments laid on their side (a tall streak becomes a bar)
  turn: .5,        // share of fragments turned a quarter or more
  travel: .5,      // 0 cut next to where it lands, 1 cut from anywhere on the site
  regionCut: .7,   // share of fragments cut along one painted region rather than straight through
  minSize: 4,      // fragment plan size range, m
  maxSize: 14,
  agents: 4,       // agents in all, the last one carves when voids > 0
};
const K = 10;      // candidate fragments an agent weighs per move

export class Kitbash {
  constructor(s, lw, P = {}, seed = 1) {
    this.P = {...INTENT_DEFAULTS, ...P}; this.s = s; this.lw = lw; this.r = rng(seed * 7919 + 17);
    const X = this.X = lw.fc, Y = this.Y = lw.fr, f = this.f = lw.f, XY = this.XY = X * Y;
    this.per = Math.round(LEVEL / f);
    this.levels = lw.levels.length;
    const NZ = this.NZ = (this.levels + 2) * this.per, N = XY * NZ;
    this.M = new Uint16Array(N);   // fragment id + 1 per voxel
    this.T = new Uint8Array(N);    // target: the linework floor of each storey
    this.targets = [];
    lw.levels.forEach(({F}, L) => {
      for (let z = L * this.per; z < (L + 1) * this.per; z++) for (let k = 0; k < XY; k++) if (F[k]) { this.T[z * XY + k] = 1; this.targets.push(z * XY + k); }
    });
    this.tCount = this.targets.length;
    this.src = [];
    for (let k = 0; k < XY; k++) if (lw.hf[k] >= f) this.src.push(k);
    this.covered = 0; this.spilled = 0; this.carved = 0; this.fails = 0; this.steps = 0;
    this.frags = []; this.moves = [];
    this.done = !this.tCount || !this.src.length;
    const n = Math.max(1, Math.round(this.P.agents));
    this.agents = Array.from({length: n}, (_, a) => ({id: a, role: a === n - 1 && n > 1 && this.P.voids > .05 ? 'carve' : 'build', at: this.randomTarget(), placed: 0}));
  }
  get coverage() { return this.tCount ? this.covered / this.tCount : 0; }
  randomTarget() {
    for (let t = 0; t < 40; t++) { const v = this.targets[Math.floor(this.r() * this.targets.length)]; if (v !== undefined && !this.M[v]) return v % this.XY; }
    return this.targets.length ? this.targets[0] % this.XY : 0;
  }

  // A fragment: the cloud volume inside a box around a source column, one region only or straight through.
  cut(near) {
    const {r, P, lw, f, X, Y} = this;
    let k = -1, best = -1;
    for (let t = 0; t < 6; t++) {
      let c;
      if (near !== undefined && r() > P.travel) {   // a column close to where the fragment will land
        const ni = near % X, nj = (near - ni) / X, R = 6 + 30 * P.travel;
        const i = Math.round(ni + (r() * 2 - 1) * R), j = Math.round(nj + (r() * 2 - 1) * R);
        if (i < 0 || j < 0 || i >= X || j >= Y || lw.hf[j * X + i] < f) continue;
        c = j * X + i;
      } else c = this.src[Math.floor(r() * this.src.length)];
      const sc = P.height * lw.hf[c] / (this.s.top || 1) + (1 - P.height) * r();
      if (sc > best) { best = sc; k = c; }
    }
    if (k < 0) return null;
    const ci = k % X, cj = (k - ci) / X, lab = lw.lab[k], oneRegion = r() < P.regionCut;
    const size = () => Math.max(2, Math.round((P.minSize + (P.maxSize - P.minSize) * r()) / f));
    const w = size(), d = size(), top = Math.floor(lw.hf[k] / f);
    const h = Math.max(this.per, Math.min(top, Math.round(this.per * (1 + 3 * r()))));
    const z0 = Math.floor(r() * Math.max(1, top - h + 1));
    const vox = [];
    for (let dy = 0; dy < d; dy++) for (let dx = 0; dx < w; dx++) {
      const i = ci - (w >> 1) + dx, j = cj - (d >> 1) + dy;
      if (i < 0 || j < 0 || i >= X || j >= Y) continue;
      const kk = j * X + i; if (oneRegion && lw.lab[kk] !== lab) continue;
      const t = Math.min(z0 + h, Math.floor(lw.hf[kk] / f));
      for (let z = z0; z < t; z++) vox.push([dx, dy, z - z0]);
    }
    if (vox.length < 6) return null;
    return {vox, w, d, h, src: [ci, cj, z0], lab, oneRegion};
  }
  // Lay on the side, turn, mirror; then flag the voxels with nothing of the fragment under them.
  transform(fr) {
    const {r, P} = this;
    let v = fr.vox, w = fr.w, d = fr.d, h = fr.h;
    const laid = r() < P.lay;
    if (laid) { v = v.map(([x, y, z]) => [z, y, x]); [w, h] = [h, w]; }
    const turns = r() < P.turn ? 1 + Math.floor(r() * 3) : 0;
    for (let t = 0; t < turns; t++) { v = v.map(([x, y, z]) => [d - 1 - y, x, z]); [w, d] = [d, w]; }
    const mirror = r() < .5;
    if (mirror) v = v.map(([x, y, z]) => [w - 1 - x, y, z]);
    const key = (x, y, z) => (z * d + y) * w + x, has = new Set(v.map(p => key(...p)));
    return {vox: v.map(p => [...p, !p[2] || !has.has(key(p[0], p[1], p[2] - 1))]), w, d, h, laid, turns, mirror};
  }
  // The open target layer an agent fills next in a column: the lowest with gravity, else any.
  anchor(agent) {
    const {r, X, Y, XY, NZ, P} = this;
    for (let t = 0; t < 24; t++) {
      if (t === 12) agent.at = this.randomTarget();
      const ai = agent.at % X, aj = (agent.at - ai) / X, R = t < 12 ? 10 : 3;
      const i = Math.round(ai + (r() * 2 - 1) * R), j = Math.round(aj + (r() * 2 - 1) * R);
      if (i < 0 || j < 0 || i >= X || j >= Y) continue;
      const k = j * X + i, open = [];
      for (let z = 0; z < NZ; z++) if (this.T[z * XY + k] && !this.M[z * XY + k]) open.push(z);
      if (!open.length) continue;
      return [i, j, r() < P.gravity ? open[0] : open[Math.floor(r() * open.length)]];
    }
    return null;
  }
  score(t, ox, oy, oz) {
    const {X, Y, XY, NZ, M, T, P} = this;
    let gain = 0, spill = 0, over = 0, touch = 0, float = 0;
    for (const [x, y, z, bottom] of t.vox) {
      const i = ox + x, j = oy + y, zz = oz + z;
      if (i < 0 || j < 0 || i >= X || j >= Y || zz >= NZ) { spill++; continue; }
      const idx = zz * XY + j * X + i;
      if (M[idx]) { over++; continue; }
      if (T[idx]) gain++; else spill++;
      if (bottom) { if (zz === 0 || M[idx - XY]) touch++; else float++; }
      if ((i > 0 && M[idx - 1]) || (i < X - 1 && M[idx + 1]) || (j > 0 && M[idx - X]) || (j < Y - 1 && M[idx + X])) touch += .25;
    }
    if (!gain) return {s: -1};
    const n = t.vox.length;
    const s = gain - 1.5 * (1 - P.spill) * spill - .5 * over + .6 * P.cohesion * touch - 2 * (1 - P.overhang) * float
      + .15 * P.gravity * n * (1 - oz / NZ);
    return {s, gain, spill, float};
  }
  build(agent) {
    let best = null;
    for (let c = 0; c < K; c++) {
      const a = this.anchor(agent); if (!a) break;
      const fr = this.cut(a[1] * this.X + a[0]); if (!fr) continue;
      const t = this.transform(fr);
      const ox = a[0] - (t.w >> 1), oy = a[1] - (t.d >> 1), oz = a[2];
      const sc = this.score(t, ox, oy, oz);
      if (sc.s > 0 && (!best || sc.s > best.sc.s)) best = {fr, t, ox, oy, oz, sc, a};
    }
    if (!best) { this.fails++; agent.at = this.randomTarget(); return; }
    this.fails = 0;
    const {fr, t, ox, oy, oz, a} = best, {X, Y, XY, NZ, M, T, f} = this, id = this.frags.length + 1;
    let n = 0;
    for (const [x, y, z] of t.vox) {
      const i = ox + x, j = oy + y, zz = oz + z;
      if (i < 0 || j < 0 || i >= X || j >= Y || zz >= NZ) continue;
      const idx = zz * XY + j * X + i; if (M[idx]) continue;
      M[idx] = id; n++;
      if (T[idx]) this.covered++; else this.spilled++;
    }
    const q = fr.lab >= 0 ? this.s.regions[fr.lab] : null, shade = .82 + .3 * this.r();
    const color = (q ? q.rgb : [150, 150, 150]).map(c => Math.min(255, Math.round(c * shade)));
    const from = [(fr.src[0] + .5) * f, (fr.src[1] + .5) * f, (fr.src[2] + fr.h / 2) * f];
    const to = [(ox + t.w / 2) * f, (oy + t.d / 2) * f, (oz + t.h / 2) * f];
    this.frags.push({id, agent: agent.id, region: fr.lab, oneRegion: fr.oneRegion, laid: t.laid, turns: t.turns, mirror: t.mirror,
      voxels: n, size: [t.w * f, t.d * f, t.h * f], from, to, color, travel: Math.hypot(to[0] - from[0], to[1] - from[1])});
    this.moves.push([...from, ...to]);
    agent.at = a[1] * X + a[0]; agent.placed++;
  }
  // The carver lays a fragment over the mass and takes out what it covers, above the ground storey,
  // while the carved share stays under the voids weight.
  carve(agent) {
    const {r, P, X, Y, XY, NZ, M, T} = this;
    if (!this.frags.length || this.carved > P.voids * .35 * (this.covered + this.carved)) return;
    const fr = this.cut(); if (!fr) return;
    const t = this.transform(fr), host = this.frags[Math.floor(r() * this.frags.length)];
    const ox = Math.round(host.to[0] / this.f - t.w / 2 + (r() * 2 - 1) * 3), oy = Math.round(host.to[1] / this.f - t.d / 2 + (r() * 2 - 1) * 3);
    const oz = Math.max(this.per, Math.round(host.to[2] / this.f - t.h / 2));
    let hit = 0;
    for (const [x, y, z] of t.vox) {
      const i = ox + x, j = oy + y, zz = oz + z;
      if (i >= 0 && j >= 0 && i < X && j < Y && zz < NZ && M[zz * XY + j * X + i]) hit++;
    }
    if (hit < .5 * t.vox.length) return;
    for (const [x, y, z] of t.vox) {
      const i = ox + x, j = oy + y, zz = oz + z;
      if (i < 0 || j < 0 || i >= X || j >= Y || zz >= NZ) continue;
      const idx = zz * XY + j * X + i; if (!M[idx]) continue;
      M[idx] = 0; this.carved++;
      if (T[idx]) { T[idx] = 0; this.covered--; this.tCount--; } else this.spilled--;   // a carved void stays void
    }
    agent.placed++;
    agent.at = Math.max(0, Math.min(X - 1, ox)) + Math.max(0, Math.min(Y - 1, oy)) * X;
  }
  step(n = 1) {
    for (let s = 0; s < n && !this.done; s++) {
      this.steps++;
      for (const a of this.agents) a.role === 'carve' ? (this.steps % 3 === 0 && this.carve(a)) : this.build(a);
      if (this.coverage >= this.P.fill || this.fails > 80 || this.frags.length >= 3000) this.done = true;
    }
  }
  finish() { while (!this.done) this.step(50); }

  colorOf(by) {
    const fr = this.frags;
    if (by === 'fragment') return key => { const g = 70 + (key * 97 % 160); return [g, g, g]; };
    if (by === 'white') return () => [228, 228, 224];
    if (by === 'agent') return key => { const g = 90 + 150 * (fr[key - 1].agent / Math.max(1, this.agents.length - 1)); return [g, g, g]; };
    return key => fr[key - 1].color;
  }
  mesh(by = 'paint') {
    const M = new Mesh(), f = this.f;
    voxels(M, this.X, this.Y, this.NZ, this.M, this.colorOf(by), i => i * f, j => j * f, z => [z * f, (z + 1) * f]);
    return M.done();
  }
  // Each recent move as a dotted line from where the fragment was cut to where it landed.
  moveLines(last = 60) {
    const pos = [], col = [];
    for (const m of this.moves.slice(-last)) {
      const L = Math.hypot(m[3] - m[0], m[4] - m[1], m[5] - m[2]), n = Math.max(2, Math.round(L / .6));
      for (let t = 0; t <= n; t++) { const u = t / n; pos.push(m[0] + (m[3] - m[0]) * u, m[1] + (m[4] - m[1]) * u, m[2] + (m[5] - m[2]) * u + 4 * Math.sin(Math.PI * u)); col.push(255, 255, 255); }
    }
    return {pos: new Float32Array(pos), col: new Uint8Array(col)};
  }
  // Horizontal section through storey L at mid-height: fragment id per subcell.
  section(L) {
    const z = L * this.per + (this.per >> 1);
    return this.M.subarray(z * this.XY, (z + 1) * this.XY);
  }
  stats() {
    const fr = this.frags, f3 = this.f ** 3;
    return {fragments: fr.length, coverage: this.coverage, volume: (this.covered + this.spilled) * f3, spill: this.spilled * f3, carved: this.carved * f3,
      laid: fr.filter(x => x.laid).length, turned: fr.filter(x => x.turns).length, oneRegion: fr.filter(x => x.oneRegion).length,
      travel: fr.length ? fr.reduce((a, x) => a + x.travel, 0) / fr.length : 0, steps: this.steps};
  }
  lineage() {
    return JSON.stringify({grid: this.f, storey: LEVEL, intent: this.P, fragments: this.frags.map(({color, ...x}) => ({...x,
      from: x.from.map(v => +v.toFixed(2)), to: x.to.map(v => +v.toFixed(2)), travel: +x.travel.toFixed(2), size: x.size.map(v => +v.toFixed(2))}))}, null, 1);
  }
}

// The mass as an indexed OBJ (shared vertices), one group per fragment.
export function massOBJ(kb) {
  const out = ['# MORPH studio · kitbashed mass, metres, Z up', '# ' + kb.frags.length + ' fragments cut from the site cloud'], vid = new Map();
  const faces = new Map(), f = kb.f;
  const M = {quad(a, b, c, d, n, col) { const key = col.join(','); (faces.get(key) || faces.set(key, []).get(key)).push([a, b, c, d]); }};
  voxels(M, kb.X, kb.Y, kb.NZ, kb.M, k => [k], i => i * f, j => j * f, z => [z * f, (z + 1) * f]);
  const v = p => { const k = p.map(x => x.toFixed(3)).join(' '); if (!vid.has(k)) { vid.set(k, vid.size + 1); out.push('v ' + k); } return vid.get(k); };
  for (const [id, quads] of faces) {
    out.push('g fragment_' + id);
    for (const q of quads) out.push('f ' + q.map(v).join(' '));
  }
  return out.join('\n') + '\n';
}
