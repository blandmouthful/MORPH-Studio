// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH studio · genome: the derivative's definition read from this design, not set by hand.
// Every parameter of the derivative is derived from the catalogue (its kept families' numbers), the units and the structure, so
// another design gives another derivative, and the seed mutates it a little further.
import {rng} from './morph.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const sig = x => 1 / (1 + Math.exp(-1.6 * x));
// Spread a 0..1 value away from the middle, so designs do not all land on the same numbers.
const spread = (v, g = 3) => 1 / (1 + Math.exp(-g * (v - .5) * 2));
// Typical ranges of the raw catalogue measures, to read one design's numbers on a common scale.
const RANGE = {density: [.15, .85], skin: [.06, .2], stretch: [1, 4], rise: [.05, .6], hang: [0, .03], seams: [1, 8], cracks: [0, 14], lift: [0, .9], events: [1, 6]};

export function genome(cat, un, seed = 1, mutate = .1) {
  if (!cat) return null;
  const kept = cat.families.filter(f => f.works);
  if (!kept.length) return null;
  const r = rng(seed * 977 + 13), jit = a => (r() - .5) * 2 * a;
  const tot = kept.reduce((s, f) => s + f.recur, 0) || 1;
  const avg = key => kept.reduce((s, f) => s + f.raw[key] * f.recur, 0) / tot;
  const n = Object.fromEntries(Object.entries(RANGE).map(([k, [a, b]]) => [k, clamp((avg(k) - a) / (b - a))]));
  // How far apart the kept families are: the design's contradiction.
  let far = 0;
  for (const a of kept) for (const b of kept) if (a !== b) far = Math.max(far, Math.hypot(...cat.measures.map(m => a.profile[m] - b.profile[m])));
  const contra = kept.length < 2 ? 0 : clamp((far - 2.5) / 5);
  // Units: the share that is open (later families are the more open ones).
  let openShare = .5;
  if (un && un.list.length) { const h = un.families.length / 2; openShare = un.families.reduce((s, fm, i) => s + (i >= h ? fm.members.length : 0), 0) / un.list.length; }
  const top = kept[0];
  const why = {};
  const v = (key, x, from) => { why[key] = from; return +clamp(spread(clamp(x)) + jit(mutate)).toFixed(2); };
  // values: derive.js parameters; systems: systems.js parameters.
  const minScale = +clamp(1 + 3 * (1 - n.density) + jit(mutate * 4), .75, 6).toFixed(2);
  const values = {
    fill: +clamp(.45 + .5 * n.density + jit(mutate * .5), .3, 1).toFixed(2),
    stretch: v('stretch', n.stretch, 'stretch'),
    hang: v('hang', n.hang, 'hang'),
    minScale,
    maxScale: Math.max(minScale + 1, Math.round(clamp(6 + 16 * (.6 * n.rise + .4 * n.stretch) + jit(mutate * 16), 4, 24))),
    lead: +clamp(sig(top.distinct - 1.5) + jit(mutate)).toFixed(2),
    joint: +clamp(contra + jit(mutate)).toFixed(2),
    plate: v('plate', n.skin, 'skin'),
    depth: v('depth', n.density, 'density'),
    fin: +(v('fin', n.seams, 'seams') * .6).toFixed(2),
    bar: +(v('bar', n.stretch, 'stretch') * .5).toFixed(2),
    bevel: +clamp(.03 + .12 * (1 - n.cracks) + jit(mutate * .05), 0, .2).toFixed(2),
    greeble: v('greeble', .5 * n.seams + .5 * n.skin, 'seams, skin'),
  };
  const systems = {
    cores: v('cores', n.rise, 'rise'),
    decks: v('decks', .6 * n.stretch + .4 * (1 - n.lift), 'stretch, low lift'),
    columns: v('columns', .4 * n.density + .6 * n.hang, 'density, hang'),
    podium: v('podium', 1 - n.lift, 'low lift'),
    facade: v('facade', .5 * n.skin + .5 * n.seams, 'skin, seams'),
    organic: v('organic', .5 * n.hang + .5 * n.cracks, 'hang, cracks'),
  };
  return {values, systems, contra, openShare, n, why, seed};
}

