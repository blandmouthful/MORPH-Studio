// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · syntax: discrete parts assembled onto a continuous backbone.
// The melted field (field.js) is the backbone: a fluid, continuous body where the mass was. Onto it:
//   ports        every catalogue piece is read for where it can connect: the centre of its outermost layer on each
//                of its six sides, weighted by how much of the piece reaches that side
//   rules        which families join which (similar or contradictory, by the catalogue's own numbers) and on
//                which sides (a family that stretches joins end to end, one that rises stacks, one that hangs hangs)
//   fixtures     pieces joined port to port into assemblies of a few parts, at one scale each
//   swarm        agents walk the backbone surface: they gather (swarm), keep apart (disperse) and follow the
//                body's long axis laying the same fixture again at a rhythm (sequence); each deposit stands on a
//                top, cantilevers off a side or hangs from an underside, by the surface where it lands
//   layers       what was built is grouped by how it was placed and how it attaches, and named from that, so each
//                design has its own layers
import {rng, Mesh} from './morph.js';
import {fieldSkin, plateField} from './derive.js';

export const SYNTAX_DEFAULTS = {agents: 40, steps: 160, swarm: .5, disperse: .4, sequence: .5, parts: 3, scale: .5, connect: .5, max: 140};
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const sig = x => 1 / (1 + Math.exp(-1.6 * x));

// Ports of a voxel piece, in unit coordinates of its inner box: [dirIndex, u, v, w, weight].
function ports(v) {
  const {g, X, Y, Z} = v, nx = X - 2, ny = Y - 2, nz = Z - 2, out = [];
  const has = (i, j, k) => g[((k + 1) * Y + j + 1) * X + i + 1];
  const N = [nx, ny, nz];
  for (let di = 0; di < 6; di++) {
    const ax = di >> 1, sgn = di & 1 ? -1 : 1, t1 = ax === 0 ? 1 : 0, t2 = ax === 2 ? 1 : 2;
    let found = -1, cells = [];
    for (let s = 0; s < N[ax] && found < 0; s++) {
      const layer = sgn > 0 ? N[ax] - 1 - s : s;
      for (let a = 0; a < N[t1]; a++) for (let b = 0; b < N[t2]; b++) {
        const c = [0, 0, 0]; c[ax] = layer; c[t1] = a; c[t2] = b;
        if (has(...c)) cells.push(c);
      }
      if (cells.length) found = layer;
    }
    if (!cells.length) continue;
    const m = [0, 0, 0];
    for (const c of cells) for (let a = 0; a < 3; a++) m[a] += (c[a] + .5) / N[a];
    for (let a = 0; a < 3; a++) m[a] /= cells.length;
    m[ax] = sgn > 0 ? 1 : 0;   // on the box face
    out.push([di, m[0], m[1], m[2], cells.length / (N[t1] * N[t2])]);
  }
  return out;
}

export function assemble(F, dv, lib, cat, P = {}, seed = 1) {
  P = {...SYNTAX_DEFAULTS, ...P};
  const r = rng(seed * 6007 + 31), {d, X: FX, Y: FY, Z: FZ, ox: fox, oy: foy, oz: foz, fr} = F, FXY = FX * FY;
  const field = (x, y, z) => {
    const i = Math.round((x - fox) / fr), j = Math.round((y - foy) / fr), k = Math.round((z - foz) / fr);
    return i < 0 || j < 0 || k < 0 || i >= FX || j >= FY || k >= FZ ? 0 : d[k * FXY + j * FX + i];
  };
  // ---- the backbone's surface: sites with normals, hashed on a 2 m grid
  const sites = [], H2 = 2, hash = new Map(), key = (x, y, z) => Math.floor(x / H2) + ',' + Math.floor(y / H2) + ',' + Math.floor(z / H2);
  const st = Math.max(1, Math.round(.7 / fr));
  for (let k = 1; k < FZ - 1; k += st) for (let j = 1; j < FY - 1; j += st) for (let i = 1; i < FX - 1; i += st) {
    const q = k * FXY + j * FX + i; if (d[q] <= .42) continue;
    let edge = false; for (const [a, b, c] of DIRS) if (d[q + c * FXY + b * FX + a] <= .42) { edge = true; break; }
    if (!edge) continue;
    let gx = d[q + 1] - d[q - 1], gy = d[q + FX] - d[q - FX], gz = d[q + FXY] - d[q - FXY]; const l = Math.hypot(gx, gy, gz) || 1;
    const s = {x: fox + i * fr, y: foy + j * fr, z: foz + k * fr, n: [-gx / l, -gy / l, -gz / l]};
    if (s.z < .5) continue;   // not the ground
    const kk = key(s.x, s.y, s.z); if (!hash.has(kk)) hash.set(kk, []); hash.get(kk).push(sites.length); sites.push(s);
  }
  if (!sites.length) return null;
  const nearest = (x, y, z) => {
    let best = -1, bd = 9;
    const a0 = Math.floor(x / H2), b0 = Math.floor(y / H2), c0 = Math.floor(z / H2);
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const L = hash.get((a0 + a) + ',' + (b0 + b) + ',' + (c0 + c)); if (!L) continue;
      for (const s of L) { const S = sites[s], dd = (S.x - x) ** 2 + (S.y - y) ** 2 + (S.z - z) ** 2; if (dd < bd) { bd = dd; best = s; } }
    }
    return best;
  };
  // The body's long axis, for sequencing.
  let mx = 0, my = 0, cxx = 0, cyy = 0, cxy = 0;
  for (const s of sites) { mx += s.x; my += s.y; } mx /= sites.length; my /= sites.length;
  for (const s of sites) { cxx += (s.x - mx) ** 2; cyy += (s.y - my) ** 2; cxy += (s.x - mx) * (s.y - my); }
  const lang = .5 * Math.atan2(2 * cxy, cxx - cyy), axis = [Math.cos(lang), Math.sin(lang), 0];

  // ---- parts, ports and rules
  const parts = lib.map(l => ({...l, ports: ports(l.vox), ext: [(l.vox.X - 2) * l.vox.res, (l.vox.Y - 2) * l.vox.res, (l.vox.Z - 2) * l.vox.res]}));
  const prof = parts.map(p => p.fam.profile), M = cat.measures;
  const dist = (a, b) => Math.hypot(...M.map(m => a[m] - b[m]));
  // Rules: family a joins b by similarity, or by contrast when connect is high.
  const rule = parts.map((_, a) => parts.map((_, b) => { const dd = dist(prof[a], prof[b]); return (1 - P.connect) / (1 + dd) + P.connect * dd / 4 + .05; }));
  // Sides: ends by stretch, top by rise, bottom by hang.
  const sidePref = prof.map(z => { const e = sig(z.stretch), t = sig(z.rise), h = sig(z.hang - .5 * z.lift); return [e, e, e * .8, e * .8, t, h]; });
  const pick = w => { let t = w.reduce((s, x) => s + x, 0) * r(); for (let i = 0; i < w.length; i++) { t -= w[i]; if (t <= 0) return i; } return w.length - 1; };
  const famW = parts.map(p => p.weight);

  // A fixture: parts joined port to port. Components: {p, dims, o} with o the min corner, in local metres.
  const portAt = (c, di) => {   // world point of a component's port on side di
    const pr = parts[c.p].ports.find(q => q[0] === di) || [di, .5, .5, .5, .1];
    const [u, v, w] = [pr[1], pr[2], pr[3]];
    return [c.o[0] + u * c.dims[0], c.o[1] + v * c.dims[1], c.o[2] + w * c.dims[2]];
  };
  const fixture = (startP, size) => {
    const n = Math.max(1, Math.round(P.parts * (.5 + r())));
    const mk = (p, s) => { const e = parts[p].ext, k = s / Math.max(...e); return {p, dims: e.map(x => Math.max(.5, x * k)), o: [0, 0, 0]}; };
    const comps = [mk(startP, size)];
    for (let t = 0, tries = 0; comps.length < n && tries < 12; tries++) {
      const cur = comps[r() < P.sequence ? comps.length - 1 : Math.floor(r() * comps.length)];
      const di = pick(sidePref[cur.p]), opp = di ^ 1;
      const nb = pick(rule[cur.p]), c = mk(nb, size * (.45 + .6 * r()));
      const a = portAt(cur, di), b = portAt(c, opp);
      c.o = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      // reject a part that buries itself in the others
      let over = 0; const vol = c.dims[0] * c.dims[1] * c.dims[2];
      for (const q of comps) { const ov = [0, 1, 2].map(x => Math.max(0, Math.min(q.o[x] + q.dims[x], c.o[x] + c.dims[x]) - Math.max(q.o[x], c.o[x]))); over += ov[0] * ov[1] * ov[2]; }
      if (over > .3 * vol) continue;
      comps.push(c); t++;
    }
    const lo = [0, 1, 2].map(a => Math.min(...comps.map(c => c.o[a]))), hi = [0, 1, 2].map(a => Math.max(...comps.map(c => c.o[a] + c.dims[a])));
    return {comps, lo, hi};
  };

  // ---- stamping into the derivative's grid
  const {X, Y, Z, res, ox, oy} = dv, XY = X * Y, G = new Uint8Array(XY * Z), D = new Uint16Array(XY * Z), Hb = dv.H;
  const placed = [];
  const stamp = (fx, at, nrm) => {
    // Attach by the surface: the side of the fixture facing into the backbone meets the site, embedded a little.
    const ax = Math.abs(nrm[2]) > .55 ? 2 : Math.abs(nrm[0]) > Math.abs(nrm[1]) ? 0 : 1, sg = Math.sign(nrm[ax]) || 1;
    const sz = [0, 1, 2].map(a => fx.hi[a] - fx.lo[a]), base = [0, 0, 0], embed = .4;
    for (let a = 0; a < 3; a++) base[a] = a === ax ? (sg > 0 ? at[a] - embed : at[a] + embed - sz[a]) : at[a] - sz[a] / 2;
    const cells = []; let clash = 0, inside = 0;
    fx.comps.forEach(c => {
      const v = parts[c.p].vox, n = c.dims.map(x => Math.max(1, Math.round(x / res)));
      const o = [0, 1, 2].map(a => base[a] + c.o[a] - fx.lo[a]);
      for (let w = 0; w < n[2]; w++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
        const pi = 1 + Math.min(v.X - 3, Math.floor((x + .5) / n[0] * (v.X - 2))), pj = 1 + Math.min(v.Y - 3, Math.floor((y + .5) / n[1] * (v.Y - 2))), pk = 1 + Math.min(v.Z - 3, Math.floor((w + .5) / n[2] * (v.Z - 2)));
        if (!v.g[(pk * v.Y + pj) * v.X + pi]) continue;
        const wx = o[0] + (x + .5) * res, wy = o[1] + (y + .5) * res, wz = o[2] + (w + .5) * res;
        const A = Math.floor((wx - ox) / res), B = Math.floor((wy - oy) / res), C = Math.floor(wz / res);
        if (A < 0 || B < 0 || C < 0 || A >= X || B >= Y || C >= Z) continue;
        const idx = C * XY + B * X + A;
        if (Hb && Hb[idx]) continue;
        if (G[idx]) clash++;
        if (field(wx, wy, wz) > .42) inside++;
        cells.push(idx);
      }
    });
    if (cells.length < 4 || clash > .12 * cells.length || inside > .55 * cells.length) return null;
    const id = placed.length + 1;
    for (const idx of cells) if (!G[idx]) { G[idx] = 1; D[idx] = id; }
    return {id, cells: cells.length, attach: ax === 2 ? (sg > 0 ? 'stands' : 'hangs') : 'cantilevers', at: [...at], lo: base, hi: base.map((b, a) => b + sz[a])};
  };

  // ---- the swarm
  const A = Array.from({length: P.agents}, () => {
    const s = sites[Math.floor(r() * sites.length)], p = pick(famW);
    const dir = r() < .5 ? 1 : -1;
    return {x: s.x, y: s.y, z: s.z, s: sites.indexOf(s), v: [axis[0] * dir, axis[1] * dir, 0], p, timer: Math.floor(r() * 8), template: null, row: 0};
  });
  const deposits = [];
  const rN = 7, gapS = Math.round(20 - 10 * P.sequence);
  for (let step = 0; step < P.steps && placed.length < P.max; step++) {
    for (const a of A) {
      const S = sites[a.s], nrm = S.n;
      let coh = [0, 0, 0], ali = [0, 0, 0], sep = [0, 0, 0], nn = 0;
      for (const b of A) {
        if (b === a) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, dd = Math.hypot(dx, dy, dz);
        if (dd > rN || dd < 1e-3) continue;
        nn++; coh[0] += dx; coh[1] += dy; coh[2] += dz; ali[0] += b.v[0]; ali[1] += b.v[1]; ali[2] += b.v[2];
        sep[0] -= dx / (dd * dd); sep[1] -= dy / (dd * dd); sep[2] -= dz / (dd * dd);
      }
      for (const q of deposits.slice(-60)) {
        const dx = q[0] - a.x, dy = q[1] - a.y, dz = q[2] - a.z, dd = Math.hypot(dx, dy, dz);
        if (dd < 5 && dd > 1e-3) { sep[0] -= dx / (dd * dd) * .5; sep[1] -= dy / (dd * dd) * .5; sep[2] -= dz / (dd * dd) * .5; }
      }
      const seqDir = Math.sign(a.v[0] * axis[0] + a.v[1] * axis[1]) || 1;
      const v = [0, 1, 2].map(i => a.v[i] * .6
        + P.swarm * (nn ? coh[i] / nn * .08 + ali[i] / nn * .3 : 0)
        + P.disperse * sep[i] * 3
        + P.sequence * axis[i] * seqDir * .6
        + (r() - .5) * .5);
      // keep on the surface: drop the part along the normal
      const dn = v[0] * nrm[0] + v[1] * nrm[1] + v[2] * nrm[2];
      for (let i = 0; i < 3; i++) v[i] -= dn * nrm[i];
      const l = Math.hypot(...v) || 1; a.v = v.map(x => x / l);
      const ns = nearest(a.x + a.v[0] * 1.2, a.y + a.v[1] * 1.2, a.z + a.v[2] * 1.2);
      if (ns < 0) { a.v = a.v.map(x => -x); continue; }
      a.s = ns; a.x = sites[ns].x; a.y = sites[ns].y; a.z = sites[ns].z;
      // Deposit: on the rhythm; swarming deposits where others gather, dispersing where none are.
      if (++a.timer < gapS) continue;
      const chance = .55 + P.swarm * (nn >= 2 ? .4 : -.25) + P.disperse * (nn === 0 ? .4 : -.35);
      if (r() > chance) continue;
      a.timer = 0;
      const how = a.template && r() < P.sequence ? 'sequence' : nn >= 2 ? 'swarm' : nn === 0 ? 'disperse' : 'sequence';
      if (!a.template || how !== 'sequence') {
        const size = 1.5 + 7 * P.scale * (.4 + .8 * r()) ** 1.5;
        a.template = fixture(a.p, size); a.row++;
        if (r() < .3) a.p = pick(rule[a.p]);
      }
      const f = stamp(a.template, [a.x, a.y, a.z], sites[a.s].n);
      if (!f) continue;
      const fams = [...new Set(a.template.comps.map(c => parts[c.p].fam.code))];
      placed.push({...f, family: parts[a.template.comps[0].p].fam.code, color: parts[a.template.comps[0].p].fam.color, fams, parts: a.template.comps.length, how, agent: A.indexOf(a), row: a.row});
      deposits.push([a.x, a.y, a.z]);
    }
  }
  return {G, D, H: Hb, X, Y, Z, res, ox, oy, placed, lib: dv.lib, sites: sites.length, axis: lang, rules: rule, sidePref,
    parts: parts.map(p => ({code: p.fam.code, ports: p.ports.length}))};
}

// Layers read from what was built: each fixture by how it was placed and how it attaches; small groups fold into
// the nearest of the same attachment; names come from those readings.
const HOW = {sequence: 'Sequenced', swarm: 'Swarmed', disperse: 'Dispersed'};
const ATT = {stands: 'standing', cantilevers: 'cantilevered', hangs: 'hanging'};
export function fixtureLayers(sx) {
  if (!sx || !sx.placed.length) return [];
  const groups = new Map();
  for (const f of sx.placed) { const k = f.how + '|' + f.attach; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
  let list = [...groups.entries()].map(([k, fs]) => ({key: k, how: k.split('|')[0], attach: k.split('|')[1], fs}));
  list.sort((a, b) => b.fs.length - a.fs.length);
  const total = sx.placed.length, keep = list.filter((g, i) => i < 4 && g.fs.length >= Math.max(3, .08 * total));
  for (const g of list) if (!keep.includes(g)) {
    const into = keep.find(k => k.attach === g.attach) || keep[0];
    if (into) into.fs.push(...g.fs); else keep.push(g);
  }
  return keep.map(g => {
    const cells = g.fs.reduce((s, f) => s + f.cells, 0) / g.fs.length, big = cells * sx.res ** 3 > 30;
    const fams = [...new Set(g.fs.flatMap(f => f.fams))].sort();
    const rows = new Set(g.fs.map(f => f.agent + ':' + f.row)).size;
    return {name: HOW[g.how] + ' ' + ATT[g.attach] + (big ? ' assemblies' : ' fixtures'), ids: new Set(g.fs.map(f => f.id)), count: g.fs.length, fams, rows,
      parts: +(g.fs.reduce((s, f) => s + f.parts, 0) / g.fs.length).toFixed(1)};
  });
}

// Meshes for one layer: its fixtures' voxels, skinned and plated by family.
export function layerMesh(sx, layer, P, seed, colorBy) {
  const G = new Uint8Array(sx.G.length), D = new Uint16Array(sx.D.length);
  for (let i = 0; i < G.length; i++) if (sx.G[i] && layer.ids.has(sx.D[i])) { G[i] = 1; D[i] = sx.D[i]; }
  const dvL = {...sx, G, D};
  const skin = fieldSkin(dvL, colorBy), M = new Mesh(); plateField(M, dvL, P, seed, colorBy);
  return [skin, M.done()];
}
