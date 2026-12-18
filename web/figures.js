// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH figures: one isometric line drawing per pipeline step, shown in each empty viewport.
// Each drawing has one value from 0 to 1 that the pointer sets (its position across the drawing):
//   site      the boundary being drawn around a vacant lot among city blocks
//   sensing   one painting split into colour regions, each rising to its own height
//   cloud     storeys of points, from crisp to soft (scatter, streaks, dust)
//   plans     a mass sliced every storey into plans, from stacked to spread apart
//   catalogue three cellular-automata modules, generations stacking up as layers
//   agents    a real agent walk on a plan, scrubbed through time: cells claimed, walls built
//   assembly  modules of two storeys, from assembled to exploded
//   derivative packed pieces, plates, cores and ribs, from fused to exploded with dotted drop lines
//   variants  three variants (stepped, rounded, finned); the one under the pointer lifts and lights
// The value follows the pointer on a damped spring, animates only while visible, settles back to a
// resting pose when the pointer leaves, and jumps without motion when reduced motion is requested.

const NS = 'http://www.w3.org/2000/svg';
const K = Math.cos(Math.PI / 6);
const f1 = n => Math.round(n * 10) / 10;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = r => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

// Isometric pen: world x, y on the ground, z up; the viewer sits towards +x, +y.
class Pen {
  constructor(ox, oy, u) { Object.assign(this, {ox, oy, u, s: []}); }
  at(x, y, z) { return [this.ox + (x - y) * K * this.u, this.oy + (x + y) * .5 * this.u - z * this.u]; }
  poly(w, cls, closed = true) {
    const q = w.map(p => this.at(...p)).map(([x, y]) => f1(x) + ',' + f1(y)).join(' ');
    this.s.push(`<${closed ? 'polygon' : 'polyline'} class="${cls}" points="${q}"/>`);
  }
  line(a, b, cls) {
    const [x1, y1] = this.at(...a), [x2, y2] = this.at(...b);
    this.s.push(`<line class="${cls}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`);
  }
  dot(p, r, cls, opacity = 1) {
    const [x, y] = this.at(...p);
    this.s.push(`<circle class="${cls}" cx="${f1(x)}" cy="${f1(y)}" r="${r}"${opacity < 1 ? ` opacity="${f1(opacity)}"` : ''}/>`);
  }
  // Counter-clockwise plan polygon extruded from z0 to z1: visible sides back to front, then the top.
  prism(plan, z0, z1, cls) {
    const sides = [];
    plan.forEach((a, i) => {
      const b = plan[(i + 1) % plan.length];
      if ((b[1] - a[1]) - (b[0] - a[0]) > 1e-9)
        sides.push({d: a[0] + a[1] + b[0] + b[1], q: [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]]});
    });
    sides.sort((p, q) => p.d - q.d).forEach(f => this.poly(f.q, cls));
    this.poly(plan.map(([x, y]) => [x, y, z1]), cls);
  }
  box(x, y, z, dx, dy, dz, cls) { this.prism([[x, y], [x + dx, y], [x + dx, y + dy], [x, y + dy]], z, z + dz, cls); }
  done() { return this.s.join(''); }
}

function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// ---- 01 Site: drawing the boundary -------------------------------------------------
const LOT = [[3.2, 2.6], [8.8, 2.2], [9.6, 6.6], [5.6, 8.0], [3.0, 6.2]];
const BLOCKS = (() => {
  const r = rng(4), out = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
    const x = .4 + i * 2.35, y = .4 + j * 2.4, w = 1.8, d = 1.9;
    if (!inside(LOT, x + w / 2, y + d / 2)) out.push([x, y, w, d, .3 + r() * .7]);
  }
  return out.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
})();
function site(p) {
  const g = new Pen(186, 104, 14), loop = [...LOT, LOT[0]];
  g.poly([[0, 0, 0], [12, 0, 0], [12, 10, 0], [0, 10, 0]], 'plate edge');
  for (const [x, y, w, d, h] of BLOCKS) g.box(x, y, 0, w, d, h, 'plate mid');
  // The boundary is drawn over the aerial, so it sits on top of the blocks, as on the page.
  g.poly(LOT.map(([x, y]) => [x, y, 0]), 'edge dash');
  const lens = loop.slice(1).map((b, i) => Math.hypot(b[0] - loop[i][0], b[1] - loop[i][1]));
  let left = p * lens.reduce((a, b) => a + b, 0), end = loop[0];
  const path = [loop[0]];
  for (let i = 0; i < lens.length; i++) {
    const a = loop[i], b = loop[i + 1];
    if (left >= lens[i]) { path.push(b); left -= lens[i]; end = b; continue; }
    end = [a[0] + (b[0] - a[0]) * left / lens[i], a[1] + (b[1] - a[1]) * left / lens[i]];
    path.push(end);
    break;
  }
  if (p > .995) g.poly(LOT.map(([x, y]) => [x, y, 0]), 'lot');
  else g.poly(path.map(([x, y]) => [x, y, 0]), 'hi', false);
  path.slice(0, -1).forEach(([x, y]) => g.dot([x, y, 0], 1.8, 'dothi'));
  if (p <= .995) { g.dot([end[0], end[1], 0], 4.5, 'hi'); g.dot([end[0], end[1], 0], 1.4, 'dothi'); }
  return g.done();
}
site.rest = .62;

// ---- 02 Sensing: one painting, its colour regions rising --------------------------------------
const REGIONS = (() => {
  const r = rng(12), out = [];
  const split = (x, y, w, d, depth) => {
    if (depth > 3 || (w < 2.6 && d < 2.6) || (depth > 1 && r() < .25)) { out.push({x, y, w, d, h: r() < .2 ? 0 : .6 + r() * r() * 7, hatch: r() < .4}); return; }
    if (w > d) { const c = w * (.3 + r() * .4); split(x, y, c, d, depth + 1); split(x + c, y, w - c, d, depth + 1); }
    else { const c = d * (.3 + r() * .4); split(x, y, w, c, depth + 1); split(x, y + c, w, d - c, depth + 1); }
  };
  split(0, 0, 9, 7, 0);
  const top = Math.max(...out.map(q => q.h));
  return out.map(q => ({...q, top: q.h === top})).sort((a, b) => a.x + a.y - b.x - b.y);
})();
function sensing(p) {
  const g = new Pen(196, 168, 13);
  g.poly([[0, 0, 0], [9, 0, 0], [9, 7, 0], [0, 7, 0]], 'plate edge');
  for (const q of REGIONS) {
    const h = q.h * p, x = q.x + .06, y = q.y + .06, w = q.w - .12, d = q.d - .12;
    if (h < .05) {
      g.poly([[x, y, 0], [x + w, y, 0], [x + w, y + d, 0], [x, y + d, 0]], 'mid');
      if (q.hatch) for (let s = .45; s < w; s += .5) g.line([x + s, y, 0], [x + s, y + d, 0], 'lo');
    } else g.box(x, y, 0, w, d, h, q.top ? 'plate hi' : 'plate mid');
  }
  return g.done();
}
sensing.rest = .35;

// ---- 04 Floor plans: the mass sliced every storey ---------------------------------------------
const MASS = (() => {
  const r = rng(31), W = 9, D = 7, h = [];
  const peaks = [[2, 2, 4.2], [6.5, 4.5, 3.4], [5, 1.5, 2.2]];
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++)
    h.push(Math.max(0, ...peaks.map(([x, y, t]) => t - .55 * Math.hypot(i + .5 - x, j + .5 - y))) + r() * .4);
  return {W, D, h};
})();
function plansFig(p) {
  const g = new Pen(196, 196, 13), gap = 1.2 + p * 2.6;
  for (let L = 0; L < 4; L++) {
    const z = L * gap;
    g.poly([[0, 0, z], [MASS.W, 0, z], [MASS.W, MASS.D, z], [0, MASS.D, z]], L === 0 ? 'edge dash' : 'lo dash');
    for (let j = 0; j < MASS.D; j++) for (let i = 0; i < MASS.W; i++) {
      if (MASS.h[j * MASS.W + i] <= L + .5) continue;
      g.poly([[i + .08, j + .08, z], [i + .92, j + .08, z], [i + .92, j + .92, z], [i + .08, j + .92, z]], L === 3 ? 'hi' : 'mid');
    }
  }
  return g.done();
}
plansFig.rest = .4;

// ---- 05 Catalogue: cellular-automata modules growing up, layer by layer ------------------------
const CA = [[[3], [2, 3]], [[2, 3], [1, 2, 4]], [[3, 6], [2, 3, 5]]].map(([B, S], m) => {
  const r = rng(40 + m), N = 4, layers = [];
  let a = [...Array(N * N)].map(() => r() < .5 ? 1 : 0);
  for (let z = 0; z < 6; z++) {
    layers.push(a);
    a = a.map((v, q) => {
      const x = q % N, y = (q - x) / N; let c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) c += a[((y + dy + N) % N) * N + (x + dx + N) % N];
      return v ? +S.includes(c) : +B.includes(c);
    });
  }
  return layers;
});
function catalogue(p) {
  const g = new Pen(150, 140, 19), shown = p * 6, u = .62, hz = .5;
  CA.forEach((layers, m) => {
    const ox = m * 3.6 - 1, oy = -m * .9 + 1.2;
    g.poly([[ox, oy, 0], [ox + 4 * u, oy, 0], [ox + 4 * u, oy + 4 * u, 0], [ox, oy + 4 * u, 0]], 'lo dash');
    const boxes = [];
    layers.forEach((l, z) => {
      const grow = Math.min(1, Math.max(0, shown - z));
      if (grow <= 0) return;
      l.forEach((v, q) => { if (v) boxes.push([ox + (q % 4) * u, oy + Math.floor(q / 4) * u, z * hz, grow, z === Math.ceil(shown) - 1]); });
    });
    boxes.sort((a, b) => a[0] + a[1] - b[0] - b[1] || a[2] - b[2]);
    for (const [x, y, z, grow, newest] of boxes) g.box(x, y, z, u, u, hz * grow, newest ? 'plate hi' : 'plate mid');
  });
  return g.done();
}
catalogue.rest = .7;

// ---- 03 Point cloud: crisp to soft -------------------------------------------------------
const CLOUD = (() => {
  const r = rng(21), pts = [], dust = [];
  for (let i = 0; i < 10; i++) for (let j = 0; j < 7; j++) {
    if ((i - 4.5) ** 2 / 25 + (j - 3) ** 2 / 11 > 1.05) continue;
    const levels = 1 + Math.floor(r() * 3.99);
    for (let L = 0; L < levels; L++) for (let s = 0; s < 2; s++)
      pts.push({x: i + r(), y: j + r(), z: L * 2.2, gx: gauss(r), gy: gauss(r), gz: gauss(r), streak: r() < .2, top: L === levels - 1 && L >= 2});
  }
  for (let k = 0; k < 70; k++) dust.push([-2 + r() * 14, -2 + r() * 11, r() * .8]);
  return {pts, dust};
})();
function cloud(p) {
  const g = new Pen(176, 168, 15);
  g.poly([[0, 0, 0], [10, 0, 0], [10, 7, 0], [0, 7, 0]], 'lo dash');
  if (p > .05) for (const q of CLOUD.dust) g.dot(q, .9, 'dotedge', p * .8);
  for (const t of CLOUD.pts) {
    const q = [t.x + t.gx * p * .9, t.y + t.gy * p * .9, t.z + t.gz * p * 1.1];
    if (t.streak && p > .05) g.line(q, [q[0], q[1], q[2] - p * 2.4], 'lo');
    g.dot(q, 1.15, t.top ? 'dothi' : 'dotedge');
  }
  return g.done();
}
cloud.rest = .4;

// ---- 04 Agents: a walk on the plan, scrubbed through time ----------------------------------
const WALK = (() => {
  const W = 12, H = 9, T = 70, r = rng(7);
  const foot = (i, j) => i >= 0 && j >= 0 && i < W && j < H && !(i >= 8 && j >= 6);
  const DI = [1, 0, -1, 0], DJ = [0, 1, 0, -1], owner = new Int8Array(W * H).fill(-1), walls = new Map(), claims = [], frames = [];
  const edge = (i, j, d) => d === 0 ? `v,${i + 1},${j}` : d === 2 ? `v,${i},${j}` : d === 1 ? `h,${i},${j + 1}` : `h,${i},${j}`;
  const agents = [[2, 2], [9, 2], [3, 6], [6, 4]].map(([i, j], k) => ({i, j, d: k % 4, k}));
  for (let t = 0; t < T; t++) {
    for (const a of agents) {
      const c = a.j * W + a.i;
      if (owner[c] < 0) { owner[c] = a.k; claims.push([t, a.i, a.j]); }
      const ni = a.i + DI[a.d], nj = a.j + DJ[a.d], key = edge(a.i, a.j, a.d), turn = () => { a.d = (a.d + (r() < .5 ? 1 : 3)) % 4; };
      if (!foot(ni, nj)) { if (!walls.has(key)) walls.set(key, t); turn(); }
      else if (walls.has(key)) turn();
      else {
        const o = owner[nj * W + ni];
        if (o >= 0 && o !== a.k && r() < .6) { walls.set(key, t); turn(); }
        else { a.i = ni; a.j = nj; if (r() < .15) turn(); }
      }
    }
    frames.push(agents.map(a => [a.i, a.j]));
  }
  return {T, claims, walls: [...walls].map(([k, t]) => { const [s, i, j] = k.split(','); return [s, +i, +j, t]; }), frames};
})();
function agents(p) {
  const g = new Pen(196, 100, 15), t = Math.round(p * (WALK.T - 1));
  g.poly([[0, 0, 0], [12, 0, 0], [12, 6, 0], [8, 6, 0], [8, 9, 0], [0, 9, 0]], 'plate edge');
  for (let i = 1; i < 12; i++) g.line([i, 0, 0], [i, i < 8 ? 9 : 6, 0], 'lo');
  for (let j = 1; j < 9; j++) g.line([0, j, 0], [j < 6 ? 12 : 8, j, 0], 'lo');
  for (const [tc, i, j] of WALK.claims) if (tc <= t) g.poly([[i + .14, j + .14, 0], [i + .86, j + .14, 0], [i + .86, j + .86, 0], [i + .14, j + .86, 0]], 'shade');
  for (const [s, i, j, tw] of WALK.walls) if (tw <= t) g.line([i, j, 0], s === 'v' ? [i, j + 1, 0] : [i + 1, j, 0], 'wall');
  WALK.frames[t].forEach((_, a) => {
    const trail = WALK.frames.slice(Math.max(0, t - 5), t + 1).map(f => [f[a][0] + .5, f[a][1] + .5, 0]);
    if (trail.length > 1) g.poly(trail, 'hi', false);
    g.dot(trail[trail.length - 1], 2.6, 'dothi');
  });
  return g.done();
}
agents.rest = .55;

// ---- 05 Assembly: modules from assembled to exploded ----------------------------------------
function assembly(p) {
  const g = new Pen(178, 136, 13), e = p * 1.7, S = 2.6, H = 2, mods = [];
  for (let L = 0; L < 2; L++) for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) {
    if (L === 1 && i === 0 && j === 0) continue;
    mods.push({i, j, L, x: i * S + (i - 1) * e, y: j * S + (j - .5) * e, z: L * H + L * e * 1.1, type: ['box', 'open', 'wall'][(i + j * 2 + L) % 3]});
  }
  mods.sort((a, b) => a.x + a.y - b.x - b.y || a.z - b.z);
  for (const m of mods) {
    const s = S - .3, x = m.x + .15, y = m.y + .15, z = m.z, bright = m.i === 2 && m.j === 1 && m.L === 1;
    const cls = bright ? 'plate hi' : 'plate edge';
    if (m.type === 'box') { g.box(x, y, z, s, s, H - .1, cls); continue; }
    g.box(x, y, z, s, s, .18, cls);
    if (m.type === 'open') for (const [cx, cy] of [[x + .1, y + .1], [x + s - .1, y + .1], [x + .1, y + s - .1], [x + s - .1, y + s - .1]])
      g.line([cx, cy, z + .18], [cx, cy, z + H - .28], bright ? 'hi' : 'edge');
    else g.box(x, y, z + .18, s, .18, H - .46, cls);
    g.box(x, y, z + H - .28, s, s, .18, cls);
  }
  return g.done();
}
assembly.rest = .3;

// ---- 06 Variants: stepped, rounded, finned --------------------------------------------------
const ROUND = r => [...Array(14).keys()].map(k => [7 + r * Math.cos(k * Math.PI / 7), 1.5 + r * Math.sin(k * Math.PI / 7)]);
function variants(p) {
  const g = new Pen(150, 152, 12), a = p * 2, w = [0, 1, 2].map(k => Math.max(0, 1 - Math.abs(a - k)));
  const cls = k => w[k] > .5 ? 'plate hi' : 'plate mid', lift = k => w[k] * .9;
  for (const [x0, x1] of [[0, 3.2], [5.4, 8.6], [10.3, 14]]) g.poly([[x0, 0, 0], [x1, 0, 0], [x1, 3, 0], [x0, 3, 0]], 'lo dash');
  let z = lift(0);
  g.box(0, 0, z, 3.2, 3, 2.6, cls(0)); g.box(0, 0, z + 2.6, 3.2, 1.4, 2.2, cls(0));
  z = lift(1);
  g.prism(ROUND(1.6), z, z + 3.4, cls(1)); g.prism(ROUND(1.05), z + 3.4, z + 5, cls(1));
  z = lift(2);
  for (let f = 0; f < 7; f++) g.box(10.4 + f * .55, 0, z, .22, 3, 2.4 + 3.4 * Math.abs(Math.sin(f * 1.3 + .4)), cls(2));
  return g.done();
}
variants.rest = .5;

// ---- 07 Derivative: packed pieces, plates, cores and ribs, from fused to exploded ------------------
// The layers of the derivative: pieces packed at many scales, floor plates and decks, cores and columns,
// facade ribs. Fused they are one mutation; the pointer lifts them apart, joined by dotted drop lines.
const DER = (() => {
  const pieces = [[0, 0, 0, 3, 2.4, 2.2], [3, 0, 0, 2, 2, 3.4], [5, .4, 0, 2.6, 2, 1.6], [.4, 2.4, 0, 2.2, 2.6, 3],
    [2.6, 2, 0, 2.8, 1.6, 1.2], [5.2, 2.4, 0, 2.2, 2.2, 2.6], [2.8, 3.6, 0, 1.5, 2.2, 4.2], [.9, .5, 2.2, 1.6, 1.3, 1],
    [5.4, .8, 1.6, 1.5, 1.2, .9], [4.3, 3.8, 0, 1, 1.8, 1.8], [.8, 3, 3, 1.2, 1.4, .8], [5.6, 2.8, 2.6, 1.2, 1.2, .7]];
  const plates = [[-.7, -.5, 1.5, 4.6, 3.3, .16], [3.6, 1.6, 2.9, 4.4, 3.8, .16], [-.3, 2.2, 3.1, 3, 3.6, .16]];
  const cores = [[3.1, 4, 0, .8, .8, 5.6, true], [6.2, .7, 0, .7, .7, 4.6, true]];
  for (const [x, y] of [[-.4, -.2], [3.4, -.2], [7.6, 2], [7.6, 5], [-.1, 5.4], [2.4, 5.4]]) cores.push([x, y, 0, .16, .16, 3, false]);
  const ribs = [];
  for (let i = 0; i < 11; i++) ribs.push([.3 + i * .66, 6.1, .2, .12, .34, 1.6 + 2.2 * Math.abs(Math.sin(i * 1.7 + .3))]);
  for (let j = 0; j < 7; j++) ribs.push([7.9, .3 + j * .8, .2, .34, .12, 1.2 + 1.8 * Math.abs(Math.cos(j * 1.3))]);
  const depth = b => b[0] + b[1] + b[2] * .01;
  return [pieces, plates, cores, ribs].map(l => l.sort((a, b) => depth(a) - depth(b)));
})();
function derivative(p) {
  const g = new Pen(196, 206, 11), gap = p * 3.3, lead = 1;
  DER.forEach((layer, L) => {
    const z0 = L * gap;
    for (const [x, y, z, dx, dy, dz, bright] of layer) g.box(x, y, z + z0, dx, dy, dz, L === lead || bright ? 'plate hi' : 'plate edge');
  });
  // Dotted drop lines through every layer, as in the derivative's exploded view.
  if (p > .03) {
    const top = (DER.length - 1) * gap + 1;
    for (const [x, y] of [[-.7, -.5], [8.2, -.2], [8.2, 6.4], [-.3, 6.4], [3.5, 4.4]]) g.line([x, y, 0], [x, y, top], 'mid dash');
  }
  return g.done();
}
derivative.rest = .55;

const FIGURES = {site, sensing, cloud, plans: plansFig, catalogue, agents, assembly, variants, derivative};

// Mount a figure in host; the pointer is read over area (defaults to the host).
export function figure(host, name, area = host) {
  const draw = FIGURES[name];
  if (!draw) return null;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 400 320');
  svg.setAttribute('aria-hidden', 'true');
  host.append(svg);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let v = draw.rest, vel = 0, target = draw.rest, raf = 0, visible = false;
  const render = () => { svg.innerHTML = draw(v); };
  const tick = () => {
    raf = 0;
    for (let i = 0; i < 2; i++) { const acc = -100 * (v - target) - 18 * vel; vel += acc / 120; v += vel / 120; }   // spring k 100, c 18, m 1
    if (Math.abs(v - target) < 1e-3 && Math.abs(vel) < 1e-3) { v = target; vel = 0; }
    render();
    if (v !== target && visible) raf = requestAnimationFrame(tick);
  };
  const go = () => {
    if (reduce.matches) { v = target; vel = 0; render(); return; }
    if (!raf && visible) raf = requestAnimationFrame(tick);
  };
  const move = e => { const r = area.getBoundingClientRect(); target = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); go(); };
  const leave = () => { target = draw.rest; go(); };
  area.addEventListener('pointermove', move);
  area.addEventListener('pointerleave', leave);
  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) go(); });
  io.observe(host);
  render();
  return {destroy() {
    cancelAnimationFrame(raf); io.disconnect();
    area.removeEventListener('pointermove', move); area.removeEventListener('pointerleave', leave);
    svg.remove();
  }};
}
