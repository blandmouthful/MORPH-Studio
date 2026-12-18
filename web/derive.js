// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · step 8 (test): from a catalogue piece toward the derivative's language.
//   voxelizePiece  a Hunyuan3D piece (unit box mesh) scaled to its true proportions and voxelized on an
//                  orthogonal grid: surface by sampling every triangle, inside by flood-filling the outside.
//   platePiece     a plating recipe on a voxel solid: exposed faces merged into strips and pushed out as
//                  plates of random depth at a few widths, thin fins standing off the surface, bars running
//                  along it, and bars hanging from the undersides. Shaded as white clay with voxel ambient
//                  occlusion, so crevices darken the way a clay render does.
import {LEVEL, rng, Mesh} from './morph.js';
import {habitable} from './units.js';

export const PLATE_DEFAULTS = {plate: .7, depth: .35, wide: .3, fin: .12, bar: .1, hang: .25};

export function voxelizePiece(mesh, size = 8, res = .25) {
  const a = mesh.aspect || [1, 1, 1], m = Math.max(...a), S = a.map(v => v / m * size);
  const nx = Math.max(2, Math.ceil(S[0] / res)), ny = Math.max(2, Math.ceil(S[1] / res)), nz = Math.max(2, Math.ceil(S[2] / res));
  const X = nx + 2, Y = ny + 2, Z = nz + 2, g = new Uint8Array(X * Y * Z), p = mesh.pos;
  const put = (x, y, z) => {   // unit-box coordinates -> padded grid
    const i = 1 + Math.min(nx - 1, Math.max(0, Math.floor((x + .5) * nx))), j = 1 + Math.min(ny - 1, Math.max(0, Math.floor((y + .5) * ny))), k = 1 + Math.min(nz - 1, Math.max(0, Math.floor(z * nz)));
    g[(k * Y + j) * X + i] = 1;
  };
  for (let t = 0; t < p.length; t += 9) {
    const A = [p[t], p[t + 1], p[t + 2]], B = [p[t + 3], p[t + 4], p[t + 5]], C = [p[t + 6], p[t + 7], p[t + 8]];
    const L = Math.max(...[[A, B], [B, C], [C, A]].map(([u, v]) => Math.hypot((u[0] - v[0]) * nx, (u[1] - v[1]) * ny, (u[2] - v[2]) * nz)));
    const n = Math.max(1, Math.ceil(L * 2));
    for (let s = 0; s <= n; s++) for (let q = 0; q <= n - s; q++) {
      const u = s / n, v = q / n, w = 1 - u - v;
      put(A[0] * w + B[0] * u + C[0] * v, A[1] * w + B[1] * u + C[1] * v, A[2] * w + B[2] * u + C[2] * v);
    }
  }
  // Flood the outside from the padded border; everything not reached is solid.
  const out = new Uint8Array(g.length), stack = [0]; out[0] = 1;
  while (stack.length) {
    const c = stack.pop(), i = c % X, j = Math.floor(c / X) % Y, k = Math.floor(c / (X * Y));
    for (const [di, dj, dk] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const a2 = i + di, b2 = j + dj, c2 = k + dk; if (a2 < 0 || b2 < 0 || c2 < 0 || a2 >= X || b2 >= Y || c2 >= Z) continue;
      const d = (c2 * Y + b2) * X + a2; if (!out[d] && !g[d]) { out[d] = 1; stack.push(d); }
    }
  }
  let n = 0; for (let c = 0; c < g.length; c++) { g[c] = out[c] ? 0 : 1; n += g[c]; }
  return {g, X, Y, Z, res, count: n, size: S};
}

const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// Clay shading: white with a little variation, darkened by solid cells around the face's front.
function clay(v, occ) { const c = Math.round(Math.max(90, (238 - 15 * occ) * v)); return [c, c, Math.max(0, c - 3)]; }

// vox: from voxelizePiece; ox, oy: where its centre goes; plain: voxels only, no plating.
export function platePiece(M, vox, ox = 0, oy = 0, P = {}, seed = 1, plain = false) {
  P = {...PLATE_DEFAULTS, ...P};
  const r = rng(seed * 2741 + 3), {g, X, Y, Z, res} = vox;
  const at = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < X && j < Y && k < Z && g[(k * Y + j) * X + i];
  const W = (i, a) => [ox + (i - X / 2) * res, oy + (a - Y / 2) * res];
  const box = (x0, y0, z0, x1, y1, z1, col) => M.box(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), col);
  const occ = (i, j, k, d) => {   // solid cells in the 3 x 3 slab in front of a face
    let o = 0; const [a, b, c] = d;
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
      const q = a ? [i + a, j + u, k + v] : b ? [i + u, j + b, k + v] : [i + u, j + v, k + c];
      if (at(...q)) o++;
    }
    return o;
  };
  let plates = 0, fins = 0, bars = 0;
  // The voxel skin.
  for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) {
    if (!at(i, j, k)) continue;
    tint(k * XY + j * X + i);
    for (const d of DIRS) {
      if (at(i + d[0], j + d[1], k + d[2])) continue;
      const [x0, y0] = W(i, j), [x1, y1] = W(i + 1, j + 1), z0 = k * res, z1 = z0 + res, col = clay(.97 + .03 * (d[2] > 0) - .05 * (d[2] < 0), occ(i, j, k, d));
      let q;
      if (d[0]) { const x = d[0] > 0 ? x1 : x0; q = [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]]; }
      else if (d[1]) { const y = d[1] > 0 ? y1 : y0; q = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]; }
      else { const z = d[2] > 0 ? z1 : z0; q = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]; }
      M.quad(...q, d, col);
    }
  }
  if (plain) return {plates, fins, bars};
  // Plates: for each face direction, exposed faces merged into runs along one tangent axis; each run
  // (or a band of 2-3 rows when wide) becomes a plate pushed out by a random depth.
  for (const d of DIRS) {
    const ax = d[0] ? 0 : d[1] ? 1 : 2, t1 = ax === 0 ? 1 : 0, t2 = ax === 2 ? 1 : 2;   // run along t1, rows along t2
    const n = [X, Y, Z], used = new Set();
    for (let a = 0; a < n[ax]; a++) for (let b = 0; b < n[t2]; b++) {
      let run = -1;
      for (let c = 0; c <= n[t1]; c++) {
        const ijk = [0, 0, 0]; ijk[ax] = a; ijk[t1] = c; ijk[t2] = b;
        const nb = [...ijk]; nb[ax] += d[ax === 0 ? 0 : ax === 1 ? 1 : 2];
        const open = c < n[t1] && at(...ijk) && !at(nb[0], nb[1], nb[2]);
        if (open && run < 0) run = c;
        if ((!open || c === n[t1]) && run >= 0) {
          const len = c - run;
          if (len >= 2 && r() < P.plate && !used.has(a + ',' + b + ',' + run)) {
            const rows = r() < P.wide ? 2 + Math.floor(r() * 2) : 1, depth = res * (.15 + P.depth * 2.2 * r() ** 2), inset = res * .08;
            for (let w = 1; w < rows; w++) used.add(a + ',' + (b + w) + ',' + run);
            const lo = [0, 0, 0], hi = [0, 0, 0];
            const sgn = d[0] + d[1] + d[2], face = (a + (sgn > 0 ? 1 : 0)) * res;
            lo[t1] = run * res + inset; hi[t1] = c * res - inset; lo[t2] = b * res + inset; hi[t2] = (b + rows) * res - inset;
            lo[ax] = face; hi[ax] = face + sgn * depth;
            const [xa, ya] = W(lo[0] / res, lo[1] / res), [xb, yb] = W(hi[0] / res, hi[1] / res);
            box(xa, ya, lo[2], xb, yb, hi[2], clay(.96 + .04 * r(), 0));
            plates++;
            // A fin standing off the plate, perpendicular to the surface.
            if (r() < P.fin) {
              const fl = [...lo], fh = [...hi], mid = (lo[t2] + hi[t2]) / 2, th = res * .12;
              fl[t2] = mid - th; fh[t2] = mid + th; fh[ax] = face + sgn * (depth + res * (1.5 + 4 * r()));
              const [xc, yc] = W(fl[0] / res, fl[1] / res), [xd, yd] = W(fh[0] / res, fh[1] / res);
              box(xc, yc, fl[2], xd, yd, fh[2], clay(.98, 0)); fins++;
            }
          }
          run = -1;
        }
      }
    }
  }
  // Bars along the surface and bars hanging from the undersides.
  for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) {
    if (!at(i, j, k)) continue;
    tint(k * XY + j * X + i);
    if (!at(i, j, k - 1) && r() < P.hang * .06) {
      const len = res * (3 + 22 * r() ** 2), th = res * (.12 + .18 * r()), [x, y] = W(i + .5, j + .5);
      box(x - th, y - th, k * res - len, x + th, y + th, k * res, clay(.93, 0)); bars++;
    }
    if (!at(i, j, k + 1) && r() < P.bar * .05) {
      const along = r() < .5, len = res * (4 + 16 * r()), th = res * (.1 + .15 * r()), [x, y] = W(i + .5, j + .5), z = (k + 1) * res + th * (1 + 3 * r());
      if (along) box(x - len / 2, y - th, z - th, x + len / 2, y + th, z + th, clay(.95, 0)); else box(x - th, y - len / 2, z - th, x + th, y + len / 2, z + th, clay(.95, 0));
      bars++;
    }
  }
  return {plates, fins, bars};
}

// ---- The derivative ----------------------------------------------------------------------
// Rebuilt from the catalogue only. Library: every kept family's piece, voxelized (or, without a piece,
// its most typical chunk of mass). Agents pack library pieces into the mass, big first and smaller as
// the mass fills, near their family's catalogue locations. A family's own measures decide how its pieces
// are stretched into arms (stretch) or hung below what is there (hang). The fused field is then plated
// at two scales, given fins, bars running across pieces and bars hanging from undersides, and shaded as
// white clay with voxel ambient occlusion.
export const DERIVE_DEFAULTS = {fill: .7, grain: .5, minScale: 1.5, maxScale: 12, stretch: .5, hang: .5, plate: .7, depth: .35, fin: .15, bar: .15, chunks: true, max: 1500, lead: .4, joint: .5, famPlate: true, bevel: .06, greeble: .4};

function chunkVox(kb, chunk) {
  let i0 = Infinity, j0 = Infinity, z0 = Infinity, i1 = -1, j1 = -1, z1 = -1;
  for (const [i, j, z] of chunk.vox) { i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const X = i1 - i0 + 3, Y = j1 - j0 + 3, Z = z1 - z0 + 3, g = new Uint8Array(X * Y * Z);
  for (const [i, j, z] of chunk.vox) g[((z - z0 + 1) * Y + j - j0 + 1) * X + i - i0 + 1] = 1;
  return {g, X, Y, Z, res: kb.f, count: chunk.vox.length};
}

// The library: every kept family's piece as voxels (or its chunk of mass, if chunks are allowed). Voxelized pieces are cached on the piece.
export function library(kb, cat, pieces, chunks = true) {
  return cat.families.filter(fm => fm.works).map(fm => {
    const p = pieces[fm.code];
    const vox = p ? (p.vox || (p.vox = voxelizePiece(p.mesh, 8, .25))) : chunks ? chunkVox(kb, fm.medoid) : null;
    return vox && {fam: fm, vox, weight: fm.members.length, fromPiece: !!p};
  }).filter(Boolean);
}

// reserve(X, Y, Z, res, ox, oy) -> Uint8Array: volume other systems hold (cores, the podium), kept clear like the units.
export function derive(kb, cat, pieces, P = {}, seed = 1, un = null, reserve = null) {
  P = {...DERIVE_DEFAULTS, ...P};
  const r = rng(seed * 7547 + 13), f = kb.f, res = P.grain;
  const lib = library(kb, cat, pieces, P.chunks);
  if (!lib.length) return null;
  // Target: the mass resampled to the grain, inside its bounding box plus a margin.
  let i0 = Infinity, j0 = Infinity, i1 = -1, j1 = -1, zt = 0;
  for (let idx = 0; idx < kb.M.length; idx++) if (kb.M[idx]) {
    const k = idx % kb.XY, i = k % kb.X, j = (k - i) / kb.X, z = Math.floor(idx / kb.XY);
    i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); zt = Math.max(zt, z + 1);
  }
  const m = 8, ox = i0 * f - m, oy = j0 * f - m;
  const X = Math.ceil(((i1 - i0 + 1) * f + 2 * m) / res), Y = Math.ceil(((j1 - j0 + 1) * f + 2 * m) / res), Z = Math.ceil((zt * f + 6) / res), XY = X * Y;
  const T = new Uint8Array(XY * Z), G = new Uint8Array(XY * Z), D = new Uint16Array(XY * Z);
  // The units' habitable volume stays clear: pieces fill only the poché around it.
  let H = un ? habitable(un, X, Y, Z, res, ox, oy) : null;
  if (reserve) { const R = reserve(X, Y, Z, res, ox, oy); if (H) for (let k = 0; k < R.length; k++) H[k] |= R[k]; else H = R; }
  const targets = [];
  for (let c = 0; c < Z; c++) for (let b = 0; b < Y; b++) for (let a = 0; a < X; a++) {
    const i = Math.floor((ox + (a + .5) * res) / f), j = Math.floor((oy + (b + .5) * res) / f), z = Math.floor((c + .5) * res / f);
    if (i < 0 || j < 0 || i >= kb.X || j >= kb.Y || z >= kb.NZ || !kb.M[z * kb.XY + j * kb.X + i]) continue;
    const idx = c * XY + b * X + a; if (H && H[idx]) continue; T[idx] = 1; targets.push(idx);
  }
  const tCount = targets.length; let covered = 0, spill = 0, fails = 0;
  const placed = [], totalW = lib.reduce((s, l) => s + l.weight, 0);
  const locs = cat.chunks.filter(c => c.fam.works);
  const lead = lib[0];   // the strongest kept family leads: picked most while the mass is empty, at the largest scale
  const pickLib = progress => { if (r() < P.lead * (1 - progress)) return lead; let u = r() * totalW; for (const l of lib) { u -= l.weight; if (u <= 0) return l; } return lib[lib.length - 1]; };
  const aim = Math.min(1, P.fill * (1 + .3 * P.joint));   // packs a little past the fill, since the joints take some back
  while (placed.length < P.max && covered < aim * tCount && fails < 500) {
    const progress = covered / (aim * tCount);
    // Anchor: a catalogue location (its own family) or any unfilled target cell.
    let a, b, c, item;
    if (locs.length && r() < .45) {
      const L = locs[Math.floor(r() * locs.length)];
      a = Math.round((L.x - ox) / res + (r() * 2 - 1) * 8); b = Math.round((L.y - oy) / res + (r() * 2 - 1) * 8); c = Math.round((L.L * LEVEL + r() * LEVEL) / res);
      item = lib.find(l => l.fam === L.fam) || pickLib(progress);
    } else {
      let idx = -1;
      for (let t = 0; t < 30; t++) { const q = targets[Math.floor(r() * targets.length)]; if (!G[q]) { idx = q; break; } }
      if (idx < 0) { fails++; continue; }
      c = Math.floor(idx / XY); b = Math.floor((idx % XY) / X); a = idx % X; item = pickLib(progress);
    }
    const pr = item.fam.profile, v = item.vox;
    // Size: big early, smaller as the mass fills; stretched by the family's own stretch.
    const top = item === lead ? P.maxScale : Math.max(P.minScale * 1.5, P.maxScale * (1 - .6 * P.lead));
    const u = r() ** (.6 + 2.4 * progress), s = Math.exp(Math.log(P.minScale) + (Math.log(top) - Math.log(P.minScale)) * (1 - u));
    const ext = [(v.X - 2) * v.res, (v.Y - 2) * v.res, (v.Z - 2) * v.res], k = s / Math.max(...ext);
    const dims = ext.map(e => Math.max(res, e * k));
    const sAx = r() < .5 ? 0 : 1, sF = 1 + P.stretch * Math.max(0, pr.stretch + .6) * 2.2 * r();
    dims[sAx] *= sF;
    const turn = Math.floor(r() * 4), mirror = r() < .5;
    if (turn % 2) [dims[0], dims[1]] = [dims[1], dims[0]];
    const n = dims.map(d => Math.max(1, Math.round(d / res)));
    let ax0 = a - (n[0] >> 1), bx0 = b - (n[1] >> 1), cz0 = c - Math.round(n[2] * .3);
    const hangs = r() < P.hang * Math.max(0, pr.hang + .6) * .6;
    if (hangs) cz0 = c - n[2];   // hung below the anchor
    cz0 = Math.max(0, cz0);
    // Score, then stamp.
    const cells = [];
    let gain = 0, out = 0;
    for (let w = 0; w < n[2]; w++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
      let uu = (x + .5) / n[0], vv = (y + .5) / n[1];
      for (let q = 0; q < turn; q++) [uu, vv] = [vv, 1 - uu];
      if (mirror) uu = 1 - uu;
      const pi = 1 + Math.min(v.X - 3, Math.floor(uu * (v.X - 2))), pj = 1 + Math.min(v.Y - 3, Math.floor(vv * (v.Y - 2))), pk = 1 + Math.min(v.Z - 3, Math.floor((w + .5) / n[2] * (v.Z - 2)));
      if (!v.g[(pk * v.Y + pj) * v.X + pi]) continue;
      const A = ax0 + x, B = bx0 + y, C = cz0 + w;
      if (A < 0 || B < 0 || C < 0 || A >= X || B >= Y || C >= Z) { out++; continue; }
      const idx = C * XY + B * X + A;
      if (H && H[idx]) continue;
      cells.push(idx);
      if (!G[idx]) { if (T[idx]) gain++; else out++; }
    }
    const tot = cells.length + 1, spillOK = hangs || sF > 1.6;
    if (gain < .22 * tot && !(spillOK && gain > .06 * tot)) { fails++; continue; }
    fails = 0;
    const id = placed.length + 1;
    for (const idx of cells) if (!G[idx]) { G[idx] = 1; D[idx] = id; if (T[idx]) covered++; else spill++; }
    placed.push({id, family: item.fam.code, fromPiece: item.fromPiece, size: +s.toFixed(2), stretch: +sF.toFixed(2), hangs, turn, mirror,
      at: [+(ox + a * res).toFixed(2), +(oy + b * res).toFixed(2), +(c * res).toFixed(2)], color: item.fam.color});
  }
  // Joints: a share of pieces pull back one cell wherever they meet an older piece, so each silhouette stays legible.
  const cut = [];
  for (const p of placed) p.apart = r() < P.joint;
  for (let idx = 0; idx < G.length; idx++) {
    const id = D[idx]; if (!id || !placed[id - 1].apart) continue;
    const i = idx % X, j = Math.floor(idx / X) % Y, k = Math.floor(idx / XY);
    for (const [di, dj, dk] of DIRS) {
      const a2 = i + di, b2 = j + dj, c2 = k + dk;
      if (a2 < 0 || b2 < 0 || c2 < 0 || a2 >= X || b2 >= Y || c2 >= Z) continue;
      const o = D[c2 * XY + b2 * X + a2];
      if (o && o < id) { cut.push(idx); break; }
    }
  }
  for (const idx of cut) { G[idx] = 0; D[idx] = 0; if (T[idx]) covered--; else spill--; }
  return {G, D, H, X, Y, Z, res, ox, oy, placed, lib, lead: lead.fam.code, covered, tCount, spill, joints: cut.length, P};
}

// Fast skin: every exposed face of the field, with voxel ambient occlusion, straight into typed arrays.
export function fieldSkin(dv, colorBy = 'clay') {
  const {G, D, X, Y, Z, res, ox, oy, placed} = dv, XY = X * Y;
  const at = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < X && j < Y && k < Z && G[k * XY + j * X + i];
  let n = 0;
  for (let idx = 0; idx < G.length; idx++) if (G[idx]) {
    const i = idx % X, j = Math.floor(idx / X) % Y, k = Math.floor(idx / XY);
    for (const d of DIRS) if (!at(i + d[0], j + d[1], k + d[2])) n++;
  }
  const pos = new Float32Array(n * 18), nrm = new Float32Array(n * 18), col = new Uint8Array(n * 18);
  let o = 0;
  for (let idx = 0; idx < G.length; idx++) if (G[idx]) {
    const i = idx % X, j = Math.floor(idx / X) % Y, k = Math.floor(idx / XY);
    const x0 = ox + i * res, x1 = x0 + res, y0 = oy + j * res, y1 = y0 + res, z0 = k * res, z1 = z0 + res;
    for (const d of DIRS) {
      if (at(i + d[0], j + d[1], k + d[2])) continue;
      let occ = 0;
      for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
        const q = d[0] ? [i + d[0], j + u, k + v] : d[1] ? [i + u, j + d[1], k + v] : [i + u, j + v, k + d[2]];
        if (at(...q)) occ++;
      }
      const shade = .97 + .03 * (d[2] > 0) - .06 * (d[2] < 0);
      const base = colorBy === 'family' ? placed[D[idx] - 1].color.map(c => c * .55 + 100) : [238, 238, 235];
      const c = base.map(v => Math.max(50, Math.round(v * shade - 21 * occ)));
      let q;
      if (d[0]) { const x = d[0] > 0 ? x1 : x0; q = [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]]; }
      else if (d[1]) { const y = d[1] > 0 ? y1 : y0; q = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]; }
      else { const z = d[2] > 0 ? z1 : z0; q = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]; }
      for (const t of [0, 1, 2, 0, 2, 3]) { pos.set(q[t], o); nrm.set(d, o); col.set(c, o); o += 3; }
    }
  }
  return {pos, nrm, col};
}

// Plating over the whole field at two scales, fins, bars across pieces, bars hanging from undersides.
// Each family plates its own surface, read from its own measures (z-scores across the catalogue):
// skin → how much is plated, seams → fine strips or broad bands, lift → plate depth, rise → vertical strips,
// cracks → gaps between plates, stretch → fins, low density → open bar lattice instead of plates, hang → hanging bars.
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
export function familySkin(p) {
  return {plate: cl(.6 + .35 * p.skin, .15, 1.4), rows: p.seams > .3 ? [1, 2] : p.seams < -.3 ? [3, 6] : [2, 4], depth: cl(1 + .45 * p.lift, .35, 2),
    vertical: p.rise > .25, gap: cl(.05 + .1 * p.cracks, .02, .3), fin: cl(1 + .9 * p.stretch, .2, 3), lattice: cl(-.6 * p.density, 0, .8), hang: cl(1 + .8 * p.hang, .2, 3)};
}
const NEUTRAL_SKIN = {plate: 1, rows: [2, 5], depth: 1, vertical: false, gap: .06, fin: 1, lattice: 0, hang: 1};

// Plating at two scales, run piece by piece so plates stop at the joints, then fins, bars across pieces and hanging bars.
export function plateField(M, dv, P = {}, seed = 1, colorBy = 'clay') {
  P = {...DERIVE_DEFAULTS, ...P};
  const r = rng(seed * 104729 + 7), {G, D, X, Y, Z, res, ox, oy, placed} = dv, XY = X * Y, Hb = dv.H;
  const inH = (i, j, k) => Hb && i >= 0 && j >= 0 && k >= 0 && i < X && j < Y && k < Z && Hb[k * XY + j * X + i];
  const at = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < X && j < Y && k < Z && G[k * XY + j * X + i];
  const skins = Object.fromEntries(dv.lib.map(l => [l.fam.code, P.famPlate ? familySkin(l.fam.profile) : NEUTRAL_SKIN]));
  const skinOf = id => skins[placed[id - 1].family];
  let base = [238, 238, 235];
  const tint = id => { base = colorBy === 'family' && id ? placed[id - 1].color.map(c => c * .55 + 100) : [238, 238, 235]; };
  const clayC = v => base.map(c => Math.round(c * v));
  // Every plate, fin and bar is a chamfered box, so its edges catch the light.
  const boxW = (lo, hi, v, bev = P.bevel) => M.bbox(ox + Math.min(lo[0], hi[0]), oy + Math.min(lo[1], hi[1]), Math.min(lo[2], hi[2]), ox + Math.max(lo[0], hi[0]), oy + Math.max(lo[1], hi[1]), Math.max(lo[2], hi[2]), clayC(v), bev);
  let greebles = 0, panels = 0;
  const N = [X, Y, Z];
  let plates = 0, fins = 0, bars = 0, lattices = 0;
  const byFam = {};
  for (const pass of [{minRun: 4, broad: true, depth: [.25, 1.2], p: .35}, {minRun: 2, broad: false, depth: [.04, .4], p: 1}]) for (const d of DIRS) {
    const ax = d[0] ? 0 : d[1] ? 1 : 2, sgn = d[0] + d[1] + d[2];
    const A1 = ax === 2 ? 0 : ax === 0 ? 1 : 0, A2 = ax === 2 ? 1 : 2;   // o = 0: runs along A1, bands across A2
    for (const o of [0, 1]) {
      const t1 = o ? A2 : A1, t2 = o ? A1 : A2;
      const emit = (a, b, run, c, id) => {
        const sk = skinOf(id);
        if (c - run < pass.minRun || r() >= P.plate * pass.p * sk.plate) return;
        tint(id);
        const rr = pass.broad ? sk.rows : [1, 1], rows = rr[0] + Math.floor(r() * (rr[1] - rr[0] + 1));
        const depth = (pass.depth[0] + (pass.depth[1] - pass.depth[0]) * P.depth * 2 * r() ** 2) * sk.depth, inset = res * sk.gap;
        const lo = [0, 0, 0], hi = [0, 0, 0], face = (a + (sgn > 0 ? 1 : 0)) * res;
        lo[t1] = run * res + inset; hi[t1] = c * res - inset; lo[t2] = b * res + inset; hi[t2] = Math.min(N[t2], b + rows) * res - inset;
        lo[ax] = face; hi[ax] = face + sgn * depth;
        const fam = placed[id - 1].family; byFam[fam] = (byFam[fam] || 0) + 1;
        if (r() < sk.lattice) {   // open lattice: thin bars standing off the face instead of a plate
          const th = Math.min(.07, res * .12), off = Math.max(depth, .3);
          for (let s = lo[t2]; s < hi[t2]; s += Math.max(res * .5, .25)) {
            const bl = [...lo], bh = [...hi]; bl[t2] = s; bh[t2] = s + 2 * th; bl[ax] = face + sgn * (off - th); bh[ax] = face + sgn * (off + th);
            boxW(bl, bh, .97);
          }
          lattices++; return;
        }
        // Panel seams: a long plate is split into panels with thin gaps, each pushed out a little more or less.
        const len = hi[t1] - lo[t1], seam = .05 + .04 * r(), panel = (1.2 + 2.2 * r()) * (pass.broad ? 1.4 : 1);
        const cuts = len > panel * 1.6 ? Math.round(len / panel) : 1;
        for (let s = 0; s < cuts; s++) {
          const pl = [...lo], ph = [...hi];
          pl[t1] = lo[t1] + len * s / cuts + (s ? seam / 2 : 0); ph[t1] = lo[t1] + len * (s + 1) / cuts - (s < cuts - 1 ? seam / 2 : 0);
          const dd = depth * (cuts > 1 ? .8 + .4 * r() : 1); ph[ax] = face + sgn * dd;
          boxW(pl, ph, .95 + .05 * r()); panels++;
          // Greebles: small blocks, vents and a pipe run standing on the panel's face.
          if (r() < P.greeble * .45) {
            const n = 1 + Math.floor(r() * 3), top = face + sgn * dd;
            for (let g = 0; g < n; g++) {
              const w1 = .12 + .45 * r(), w2 = .12 + .3 * r(), hgt = .05 + .25 * r() ** 2;
              const c1 = pl[t1] + w1 / 2 + (ph[t1] - pl[t1] - w1) * r(), c2 = (pl[t2] + ph[t2]) / 2 + (ph[t2] - pl[t2] - w2) * (r() - .5);
              if (ph[t1] - pl[t1] < w1 + .05 || Math.abs(ph[t2] - pl[t2]) < w2 + .05) continue;
              const gl = [0, 0, 0], gh = [0, 0, 0]; gl[t1] = c1 - w1 / 2; gh[t1] = c1 + w1 / 2; gl[t2] = c2 - w2 / 2; gh[t2] = c2 + w2 / 2; gl[ax] = top; gh[ax] = top + sgn * hgt;
              boxW(gl, gh, .9 + .08 * r(), P.bevel * .4); greebles++;
            }
            if (r() < .35 && ph[t1] - pl[t1] > 1) {   // a pipe along the panel
              const th = .035 + .04 * r(), c2 = pl[t2] + (ph[t2] - pl[t2]) * (.15 + .7 * r()), gl = [0, 0, 0], gh = [0, 0, 0];
              gl[t1] = pl[t1] + .05; gh[t1] = ph[t1] - .05; gl[t2] = c2 - th; gh[t2] = c2 + th; gl[ax] = top + sgn * th * .5; gh[ax] = top + sgn * th * 2.5;
              boxW(gl, gh, .93, th * .6); greebles++;
            }
          }
        }
        plates++;
        if (r() < P.fin * pass.p * sk.fin) {
          const fl = [...lo], fh = [...hi], mid = (lo[t2] + hi[t2]) / 2, th = Math.min(.08, res * .15);
          fl[t2] = mid - th; fh[t2] = mid + th; fh[ax] = face + sgn * (depth + .6 + 2.5 * r());
          boxW(fl, fh, .99); fins++;
        }
      };
      for (let a = 0; a < N[ax]; a++) for (let b = 0; b < N[t2]; b++) {
        let run = -1, rid = 0;
        for (let c = 0; c <= N[t1]; c++) {
          let id = 0;
          if (c < N[t1]) {
            const p = [0, 0, 0]; p[ax] = a; p[t1] = c; p[t2] = b;
            const idx = p[2] * XY + p[1] * X + p[0];
            if (G[idx]) { const q = [...p]; q[ax] += sgn; if (!at(...q) && !inH(...q) && (skinOf(D[idx]).vertical ? 1 : 0) === o) id = D[idx]; }   // o = 1: vertical strips on sides, strips along y on tops
          }
          if (run >= 0 && id !== rid) { emit(a, b, run, c, rid); run = -1; }
          if (id && run < 0) { run = c; rid = id; }
        }
      }
    }
  }
  // Bars along top edges, running across neighbouring pieces; and bars hanging from undersides.
  for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) {
    if (!at(i, j, k)) continue;
    const id = D[k * XY + j * X + i], sk = skinOf(id);
    tint(id);
    if (!at(i, j, k + 1) && !inH(i, j, k + 1) && r() < P.bar * .02 * sk.fin) {
      const len = 2 + 14 * r() ** 1.5, th = .05 + .1 * r(), cx = (i + .5) * res, cy = (j + .5) * res, z = (k + 1) * res + th * (1 + 4 * r());
      if (r() < .5) boxW([cx - len / 2, cy - th, z - th], [cx + len / 2, cy + th, z + th], .97); else boxW([cx - th, cy - len / 2, z - th], [cx + th, cy + len / 2, z + th], .97);
      bars++;
    }
    if (!at(i, j, k - 1) && !inH(i, j, k - 1) && k > 0 && r() < P.hang * .025 * sk.hang) {
      const len = 1 + 9 * r() ** 2, th = .04 + .08 * r(), cx = (i + .5) * res, cy = (j + .5) * res;
      boxW([cx - th, cy - th, Math.max(0, k * res - len)], [cx + th, cy + th, k * res], .93); bars++;
    }
  }
  return {plates, fins, bars, lattices, byFam, skins, panels, greebles};
}

export function derivativeOBJ(skin, plating, unitsM, extra = {}) {
  const out = ['# MORPH studio · derivative, rebuilt from the catalogue, metres, Z up'], vid = new Map();
  const add = (name, p) => {
    out.push('g ' + name);
    const v = i => { const k = p[i].toFixed(3) + ' ' + p[i + 1].toFixed(3) + ' ' + p[i + 2].toFixed(3); if (!vid.has(k)) { vid.set(k, vid.size + 1); out.push('v ' + k); } return vid.get(k); };
    for (let i = 0; i < p.length; i += 9) out.push('f ' + v(i) + ' ' + v(i + 3) + ' ' + v(i + 6));
  };
  add('body', skin.pos); add('plating', plating.pos); if (unitsM) add('units', unitsM.pos);
  for (const [k, m] of Object.entries(extra)) if (m && m.pos.length) add(k, m.pos);
  return out.join('\n') + '\n';
}