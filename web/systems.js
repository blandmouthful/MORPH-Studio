// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · systems: several multiples that work together into one mutation.
// Besides the packed pieces and the units, the derivative grows five systems over the same site, each shaped by
// the catalogue family whose numbers suit it best (no building vocabulary is chosen by name):
//   cores      from the family that rises most: shafts where units stack and plan events gather, extruded from
//              the family piece's plan silhouette and stepped by its height profile, rising past the mass
//   plates     from the family that stretches most: one floor plate per storey from the plan floor, with decks
//              reaching past it where there is no mass, their outline cut by the family silhouette tiled
//   columns    from the densest family: a structural grid wherever something stands over an open gap, and a
//              podium opened at the ground
//   facade     from the family with most skin and seams: vertical ribs on the outer faces, deepened where the
//              family silhouette falls
//   organic    from the family that hangs and cracks most: tendrils growing down from undersides, branching
// Cores and the podium reserve volume, so the pieces pack only around them; columns land under whatever overhangs.
import {LEVEL, rng, Mesh} from './morph.js';

export const SYS_DEFAULTS = {cores: .5, decks: .5, columns: .6, podium: .4, facade: .4, organic: .35};
export const SYSTEMS = ['cores', 'plates', 'columns', 'facade', 'organic'];
const cl = (v, a, b) => Math.max(a, Math.min(b, v));

// A library solid's plan silhouette and its height profile (share of each layer, 0..1).
function shapeOf(vox) {
  const {g, X, Y, Z} = vox, nx = X - 2, ny = Y - 2, nz = Z - 2, sil = new Uint8Array(nx * ny), prof = new Float32Array(nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
    if (g[((k + 1) * Y + j + 1) * X + i + 1]) { sil[j * nx + i] = 1; prof[k]++; }
  const pm = Math.max(...prof) || 1;
  for (let k = 0; k < nz; k++) prof[k] /= pm;
  const cover = sil.reduce((s, v) => s + v, 0) / sil.length;
  return {sil, nx, ny, nz, prof, cover};
}
const at2 = (sh, u, v) => u < 0 || v < 0 || u >= 1 || v >= 1 ? 0 : sh.sil[Math.min(sh.ny - 1, Math.floor(v * sh.ny)) * sh.nx + Math.min(sh.nx - 1, Math.floor(u * sh.nx))];
const fract = x => x - Math.floor(x);

export function planSystems(kb, lw, cat, un, lib, P = {}, seed = 1) {
  P = {...SYS_DEFAULTS, ...P};
  const r = rng(seed * 4241 + 5), f = kb.f, X = kb.X, Y = kb.Y, XY = kb.XY;
  // Roles: each system takes the family that suits it best, preferring one not yet used.
  const used = new Set(), roles = {};
  const pick = score => {
    let best = lib[0], bs = -Infinity;
    for (const l of lib) { const s = score(l.fam.profile) - (used.has(l.fam.code) ? .5 : 0); if (s > bs) { bs = s; best = l; } }
    used.add(best.fam.code); return best;
  };
  roles.cores = pick(p => p.rise); roles.plates = pick(p => p.stretch); roles.columns = pick(p => p.density);
  roles.facade = pick(p => p.skin + .6 * p.seams); roles.organic = pick(p => p.hang + .6 * p.cracks);
  const shapes = {};
  for (const l of lib) shapes[l.fam.code] = shapeOf(l.vox);
  // Mass height per plan column, footprint.
  const top = new Uint16Array(XY);
  let foot = 0;
  for (let idx = 0; idx < kb.M.length; idx++) if (kb.M[idx]) { const k = idx % XY, z = Math.floor(idx / XY) + 1; if (!top[k]) foot++; top[k] = Math.max(top[k], z); }
  // Cores: where units stack and plan events gather.
  const cores = [];
  if (P.cores > 0) {
    const stack = new Float32Array(XY);
    if (un) for (const u of un.list) for (let j = u.b0; j < u.b1; j++) for (let i = u.a0; i < u.a1; i++) stack[j * X + i] += 1;
    const ev = cat.chunks.filter(c => c.fam.works);
    const cand = [];
    for (let k = 0; k < XY; k++) if (top[k]) {
      const i = k % X, j = (k - i) / X, x = (i + .5) * f, y = (j + .5) * f;
      let s = stack[k] + top[k] / kb.NZ * 2 + r() * .8;
      for (const c of ev) if (Math.hypot(c.x - x, c.y - y) < 5) s += 1.2;
      cand.push([s, x, y, k]);
    }
    cand.sort((a, b) => b[0] - a[0]);
    const n = Math.round(cl(P.cores * (1 + foot * f * f / 300), P.cores > 0 ? 1 : 0, 12)), rise = roles.cores.fam.profile.rise, sh = shapes[roles.cores.fam.code];
    for (const [, x, y, k] of cand) {
      if (cores.length >= n) break;
      if (cores.some(c => Math.hypot(c.x - x, c.y - y) < 14)) continue;
      const s = (3 + 3 * r()) * (1 + .15 * cl(rise, -1, 2)), asp = cl(sh.nx / sh.ny, .5, 2);
      const storeys = Math.ceil(top[k] * f / LEVEL), extra = 1 + Math.floor(r() * (1.5 + cl(rise, 0, 2)));
      cores.push({x, y, w: s * Math.sqrt(asp), d: s / Math.sqrt(asp), top: (storeys + extra) * LEVEL, fam: roles.cores.fam.code});
    }
  }
  // Podium: ground storey opened in 6 m blocks, where the mass reaches the ground.
  const blk = 6, h = (bx, by) => fract(Math.sin(bx * 127.1 + by * 311.7 + seed * 74.7) * 43758.5453);
  const podiumOpen = (x, y) => P.podium > 0 && h(Math.floor(x / blk), Math.floor(y / blk)) < P.podium;
  return {P, seed, roles, shapes, cores, podiumOpen, levels: lw.levels.length, lw, kb};
}

// Volume the systems hold, on the derivative's grid: core shafts and the open podium.
export function systemsReserve(sys) {
  return (X, Y, Z, res, ox, oy) => {
    const R = new Uint8Array(X * Y * Z), XY = X * Y;
    for (const c of sys.cores) {
      const a0 = Math.floor((c.x - c.w / 2 - ox) / res), a1 = Math.ceil((c.x + c.w / 2 - ox) / res), b0 = Math.floor((c.y - c.d / 2 - oy) / res), b1 = Math.ceil((c.y + c.d / 2 - oy) / res);
      for (let k = 0; k < Math.min(Z, Math.ceil(c.top / res)); k++) for (let b = Math.max(0, b0); b < Math.min(Y, b1); b++) for (let a = Math.max(0, a0); a < Math.min(X, a1); a++) R[k * XY + b * X + a] = 1;
    }
    const kz = Math.floor(LEVEL / res);
    for (let b = 0; b < Y; b++) for (let a = 0; a < X; a++) if (sys.podiumOpen(ox + (a + .5) * res, oy + (b + .5) * res)) for (let k = 0; k < Math.min(Z, kz); k++) R[k * XY + b * X + a] = 1;
    return R;
  };
}

// Build every system's geometry against the packed field (dv) and the units.
export function buildSystems(sys, dv, un) {
  const {P, roles, shapes, lw} = sys, r = rng(sys.seed * 9173 + 29), f = lw.f;
  const {G, X, Y, Z, res, ox, oy} = dv, XY = X * Y, Hb = dv.H;
  const solid = (a, b, c) => a >= 0 && b >= 0 && c >= 0 && a < X && b < Y && c < Z && G[c * XY + b * X + a];
  const inH = (a, b, c) => Hb && a >= 0 && b >= 0 && c >= 0 && a < X && b < Y && c < Z && Hb[c * XY + b * X + a];
  const ga = x => Math.floor((x - ox) / res), gb = y => Math.floor((y - oy) / res);
  const out = {}, stats = {};
  const clay = v => [Math.round(238 * v), Math.round(238 * v), Math.round(234 * v)];

  // Cores: the family silhouette extruded, one band per storey, scaled by the height profile, with a reveal between bands.
  {
    const M = new Mesh(), sh = shapes[roles.cores.fam.code], full = sh.cover < .3;
    for (const c of sys.cores) {
      const nu = Math.max(3, Math.round(c.w / .5)), nv = Math.max(3, Math.round(c.d / .5)), bands = Math.round(c.top / LEVEL);
      for (let s = 0; s < bands; s++) {
        const q = .55 + .45 * sh.prof[Math.min(sh.nz - 1, Math.floor((1 - s / bands) * sh.nz))];
        const z0 = s * LEVEL, z1 = z0 + LEVEL - .12;
        for (let v = 0; v < nv; v++) {
          let a = -1;
          for (let u = 0; u <= nu; u++) {
            const uu = .5 + ((u + .5) / nu - .5) / q, vv = .5 + ((v + .5) / nv - .5) / q;
            const on = u < nu && (full ? uu >= 0 && uu < 1 && vv >= 0 && vv < 1 : at2(sh, uu, vv));
            if (on && a < 0) a = u;
            if (!on && a >= 0) {
              M.box(c.x - c.w / 2 + a * c.w / nu, c.y - c.d / 2 + v * c.d / nv, z0, c.x - c.w / 2 + u * c.w / nu, c.y - c.d / 2 + (v + 1) * c.d / nv, z1, clay(.96));
              a = -1;
            }
          }
        }
      }
    }
    out.cores = M.done(); stats.cores = sys.cores.length;
  }

  // Floor plates and decks, per storey; decks only where there is no mass, outlined by the family silhouette tiled.
  const slab = [];   // per storey: Uint8Array over the plan grid, 1 plate, 2 deck
  {
    const M = new Mesh(), fam = roles.plates.fam, sh = shapes[fam.code], kX = sys.kb.X, kY = sys.kb.Y;
    const dd = Math.max(1, Math.round((1 + 4 * P.decks * (1 + .3 * cl(fam.profile.stretch, -1, 2))) / f)), T = 5 + 5 * r();
    let decks = 0;
    for (let L = 0; L < sys.levels; L++) {
      const F = lw.levels[L].F, S = new Uint8Array(kX * kY);
      if (L > 0) {
        const dist = new Int16Array(kX * kY).fill(-1), q = [];
        for (let k = 0; k < F.length; k++) if (F[k]) { dist[k] = 0; q.push(k); S[k] = 1; }
        for (let h = 0; h < q.length; h++) {
          const k = q[h], i = k % kX, j = (k - i) / kX;
          if (dist[k] >= dd) continue;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= kX || b >= kY) continue;
            const n = b * kX + a; if (dist[n] >= 0) continue;
            dist[n] = dist[k] + 1; q.push(n);
          }
        }
        const cz = Math.floor(L * LEVEL / res) + 1;
        for (let k = 0; k < S.length; k++) if (dist[k] > 0 && P.decks > 0) {
          const i = k % kX, j = (k - i) / kX, x = (i + .5) * f, y = (j + .5) * f;
          if (solid(ga(x), gb(y), cz) || inH(ga(x), gb(y), cz)) continue;
          if (sh.cover > .2 && !at2(sh, fract(x / T), fract(y / T)) && dist[k] > 1) continue;
          S[k] = 2; decks++;
        }
        for (let j = 0; j < kY; j++) {
          let a = -1;
          for (let i = 0; i <= kX; i++) {
            const on = i < kX && S[j * kX + i];
            if (on && a < 0) a = i;
            if (!on && a >= 0) { M.box(a * f, j * f, L * LEVEL - .35, i * f, (j + 1) * f, L * LEVEL, clay(1)); a = -1; }
          }
        }
      }
      slab.push(S);
    }
    out.plates = M.done(); stats.plates = sys.levels - 1; stats.decks = Math.round(decks * f * f);
  }

  // Columns: on a grid, wherever something (mass or slab) stands over an open gap of at least 2.4 m.
  {
    const M = new Mesh(), fam = roles.columns.fam, dens = cl(fam.profile.density, -1, 1.5), skin = fam.profile.skin;
    const span = 6 + 1.5 * dens, sec = .35 + .15 * (dens + 1), kX = sys.kb.X;
    let n = 0;
    if (P.columns > 0) for (let y = oy + span / 2; y < oy + Y * res; y += span) for (let x = ox + span / 2; x < ox + X * res; x += span) {
      if (r() > P.columns + .2) continue;
      const a = ga(x), b = gb(y), i = Math.floor(x / f), j = Math.floor(y / f);
      const occ = c => {
        if (solid(a, b, c)) return true;
        const z = (c + .5) * res, L = Math.round(z / LEVEL);
        return L > 0 && L < slab.length && Math.abs(z - (L * LEVEL - .17)) < res / 2 && i >= 0 && j >= 0 && i < kX && slab[L][j * kX + i];
      };
      let below = 0;   // top of what is below (ground = 0)
      for (let c = 0; c < Z; c++) {
        if (!occ(c)) continue;
        const gap = c * res - below;
        if (gap >= 2.4 && gap <= 4 * LEVEL && !inH(a, b, c - 1)) {
          M.box(x - sec / 2, y - sec / 2, below, x + sec / 2, y + sec / 2, c * res, clay(.97));
          if (skin > 0) M.box(x - sec, y - sec, c * res - .35, x + sec, y + sec, c * res, clay(.99));   // a capital
          n++;
        }
        while (c < Z && occ(c)) c++;
        below = c * res;
      }
    }
    out.columns = M.done(); stats.columns = n;
  }

  // Facade: vertical ribs on the outer side faces, every few cells, deepened where the family silhouette falls.
  {
    const M = new Mesh(), fam = roles.facade.fam, sh = shapes[fam.code];
    const sp = Math.max(2, Math.round(3 - cl(fam.profile.seams, -1, 1))), share = P.facade * (.6 + .3 * cl(fam.profile.skin, -1, 1.5));
    let n = 0;
    if (P.facade > 0) for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let b = 0; b < Y; b++) for (let a = 0; a < X; a++) {
      const along = di ? b : a;
      if (along % sp) continue;
      let c0 = -1;
      for (let c = 0; c <= Z; c++) {
        const open = c < Z && solid(a, b, c) && !solid(a + di, b + dj, c) && !inH(a + di, b + dj, c);
        if (open && c0 < 0) c0 = c;
        if (!open && c0 >= 0) {
          if (c - c0 >= 3 && r() < share) {
            const deep = at2(sh, fract(along * res / 7), fract(c0 * res / 9)) ? .5 + .7 * r() : .2 + .2 * r(), t = .06;
            const fx = ox + (a + (di > 0 ? 1 : 0)) * res, fy = oy + (b + (dj > 0 ? 1 : 0)) * res;
            if (di) M.box(Math.min(fx, fx + di * deep), oy + (b + .5) * res - t, c0 * res, Math.max(fx, fx + di * deep), oy + (b + .5) * res + t, c * res, clay(.99));
            else M.box(ox + (a + .5) * res - t, Math.min(fy, fy + dj * deep), c0 * res, ox + (a + .5) * res + t, Math.max(fy, fy + dj * deep), c * res, clay(.99));
            n++;
          }
          c0 = -1;
        }
      }
    }
    out.facade = M.done(); stats.facade = n;
  }

  // Organic: tendrils growing down from undersides, drifting, tapering and branching, stopping at what they meet.
  {
    const M = new Mesh(), fam = roles.organic.fam, hang = cl(fam.profile.hang, -1, 2), branch = .03 + .05 * cl(fam.profile.cracks + 1, 0, 3);
    const seeds = [];
    for (let k = 0; k < G.length; k++) if (G[k]) {
      const c = Math.floor(k / XY); if (c < 4) continue;
      const b = Math.floor(k / X) % Y, a = k % X;
      if (!solid(a, b, c - 1) && !inH(a, b, c - 1)) seeds.push([ox + (a + .5) * res, oy + (b + .5) * res, c * res]);
    }
    let n = 0, boxes = 0;
    const want = Math.round(P.organic * 180);
    const grow = (x, y, z, rad, len, dx, dy, depth) => {
      for (let s = 0; s < len && z > 0 && boxes < 20000; s++) {
        M.box(x - rad, y - rad, z - .5, x + rad, y + rad, z, clay(.94)); boxes++;
        dx = dx * .8 + (r() - .5) * .5; dy = dy * .8 + (r() - .5) * .5;
        x += dx * .4; y += dy * .4; z -= .45; rad = Math.max(.06, rad * .965);
        if (solid(ga(x), gb(y), Math.floor((z - .5) / res))) break;
        if (depth < 3 && r() < branch) grow(x, y, z, rad * .8, Math.floor(len * .6), -dy, dx, depth + 1);
      }
    };
    for (let t = 0; t < want && seeds.length; t++) {
      const [x, y, z] = seeds[Math.floor(r() * seeds.length)];
      grow(x, y, z, .18 + .26 * r(), Math.round((5 + 18 * r()) * (1 + .4 * hang)), 0, 0, 0); n++;
    }
    out.organic = M.done(); stats.organic = n;
  }
  return {out, stats, slab, roles: Object.fromEntries(SYSTEMS.map(k => [k, roles[k].fam.code]))};
}
