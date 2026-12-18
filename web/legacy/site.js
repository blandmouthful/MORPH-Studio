// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
import {sense, senseStack, cloud, ply, voxelize, Growth, massMesh, LEVEL,
  assemble, assemblyMesh, assemblyCatalogue, assemblyOBJ, kinds, unitCount, character, formFrom} from './agents.js';
import {Viewer} from './sitegl.js';
import {figure} from './figures.js';

const el = id => document.getElementById(id);

// Empty viewports show a line drawing of their own step, which answers the pointer, until the step has content.
const figures = {};
for (const e of document.querySelectorAll('.empty')) {
  const f = figure(e.querySelector('.fig'), e.querySelector('.fig').dataset.fig, e);
  if (f) figures[e.id] = f;
}
function fill(id) {
  const e = el(id);
  if (!e || e.hidden) return;
  e.hidden = true;
  if (figures[id]) { figures[id].destroy(); delete figures[id]; }
}
// Sidebar read-out per step, and the step in view.
const step = (n, text) => { el('st' + n).textContent = text; };
const navLinks = [...document.querySelectorAll('.steps a')];
const spy = new IntersectionObserver(entries => {
  for (const en of entries) if (en.isIntersecting)
    for (const a of navLinks) { if (a.hash === '#' + en.target.id) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current'); }
}, {rootMargin: '-35% 0px -60% 0px'});
for (const s of document.querySelectorAll('main section')) spy.observe(s);
async function api(path, body) {
  const r = await fetch('/api/' + path, body === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data = await r.json();
  if (!r.ok) throw Error(data.error || r.statusText);
  return data;
}
function download(name, content, type) {
  const url = typeof content === 'string' && content.startsWith('data:') ? content : URL.createObjectURL(new Blob([content], {type}));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  if (!url.startsWith('data:')) setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fmt = n => n.toLocaleString('en-US', {maximumFractionDigits: 1});

// ---- 1 · Aerial and boundary -------------------------------------------------
const src = document.createElement('canvas');
let poly = [], closed = false, sensed = null, vox = null, growth = null, asm = null, raf = 0, showing = 'mass', busy = false;
const cloudView = new Viewer(el('cloud')), builtView = new Viewer(el('built'));
window.morphViews = {cloudView, builtView}; // for scripted screenshots

function size() { return [src.width, src.height]; }
function mpp() { return Number(el('widthM').value) / src.width; }

el('file').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const img = await createImageBitmap(file);
    const s = 640 / Math.max(img.width, img.height);
    const w = Math.max(256, Math.floor(img.width * s / 64) * 64), h = Math.max(256, Math.floor(img.height * s / 64) * 64);
    src.width = w; src.height = h;
    const k = Math.max(w / img.width, h / img.height), ctx = src.getContext('2d');
    ctx.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
    for (const id of ['aerial', 'paint', 'depth']) { el(id).width = w; el(id).height = h; }
    for (const id of ['paint', 'depth']) el(id).getContext('2d').clearRect(0, 0, w, h);
    poly = []; closed = false; sensed = null;
    el('aerialTag').textContent = file.name + ' · ' + w + ' × ' + h + ' px';
    fill('e1'); step(1, w + ' × ' + h + ' px');
    drawAerial(); updateSite();
  } catch (err) { el('siteStats').textContent = 'Could not read that image. ' + err.message; }
  finally { e.target.value = ''; }
};

function drawAerial(hover) {
  const c = el('aerial'), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  if (!src.width) return;
  ctx.drawImage(src, 0, 0);
  if (closed) { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.rect(0, 0, c.width, c.height); tracePoly(ctx); ctx.fill('evenodd'); }
  ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.beginPath(); tracePoly(ctx, !closed && hover);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  poly.forEach(([x, y], i) => { ctx.beginPath(); ctx.arc(x, y, i === 0 && !closed ? 6 : 3, 0, 7); ctx.fill(); });
}
function tracePoly(ctx, hover) {
  poly.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  if (hover) ctx.lineTo(...hover);
  if (closed) ctx.closePath();
}
function canvasPoint(e) {
  const c = el('aerial'), r = c.getBoundingClientRect();
  return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height];
}
el('aerial').onclick = e => {
  if (!src.width || closed) return;
  const p = canvasPoint(e);
  if (poly.length >= 3 && Math.hypot(p[0] - poly[0][0], p[1] - poly[0][1]) < 12) closed = true;
  else poly.push(p);
  drawAerial(); updateSite();
};
el('aerial').onmousemove = e => { if (src.width && !closed && poly.length) drawAerial(canvasPoint(e)); };
el('whole').onclick = () => {
  if (!src.width) return;
  const [w, h] = size(); poly = [[1, 1], [w - 1, 1], [w - 1, h - 1], [1, h - 1]]; closed = true; drawAerial(); updateSite();
};
el('clearPoly').onclick = () => { poly = []; closed = false; drawAerial(); updateSite(); };
el('widthM').oninput = updateSite;

function polyArea() {
  let a = 0;
  poly.forEach(([x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]; a += x * v - u * y; });
  return Math.abs(a) / 2;
}
function updateSite() {
  if (!src.width) return;
  const [w, h] = size(), m = mpp();
  el('siteStats').textContent = 'Image  ' + fmt(w * m) + ' × ' + fmt(h * m) + ' m  (' + m.toFixed(3) + ' m/px)\n' +
    (closed ? 'Site   ' + fmt(polyArea() * m * m) + ' m², ' + poly.length + ' corners' : 'Boundary: ' + (poly.length ? poly.length + ' points, not closed' : 'not drawn'));
  step(1, closed ? fmt(polyArea() * m * m) + ' m²' : 'no boundary');
  el('sense').disabled = el('runSeries').disabled = !(closed && el('checkpoint').value) || busy;
}

// ---- 2 · Stable Diffusion sensing ---------------------------------------------
el('connect').onclick = async () => {
  try {
    const m = await api('models');
    el('checkpoint').replaceChildren(...m.checkpoints.map(n => new Option(n, n)));
    const sd15 = m.checkpoints.find(n => /v1-5|sd15|1\.5/i.test(n));
    if (sd15) el('checkpoint').value = sd15;
    el('job').textContent = m.checkpoints.length ? 'Models loaded.' : 'No checkpoints found in ComfyUI.';
  } catch (e) { el('job').textContent = 'Could not reach ComfyUI. ' + e.message; }
  updateSite();
};

function maskCanvas() {
  const [w, h] = size(), c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff'; ctx.beginPath(); poly.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill();
  const d = ctx.getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = d[4 * i] > 127 ? 1 : 0;
  return {png: c.toDataURL('image/png').split(',')[1], mask};
}
async function imageData(dataUrl, canvas) {
  const img = new Image(); img.src = dataUrl; await img.decode();
  if (img.naturalWidth !== src.width || img.naturalHeight !== src.height) throw Error('ComfyUI returned a different image size.');
  const off = document.createElement('canvas'); off.width = img.naturalWidth; off.height = img.naturalHeight;
  const ctx = off.getContext('2d', {willReadFrequently: true}); ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, off.width, off.height);
  if (canvas) canvas.getContext('2d').drawImage(img, 0, 0);
  return data;
}

const mode = () => el('mode').value;
el('mode').onchange = () => {
  for (const d of document.querySelectorAll('[data-mode]')) d.hidden = d.dataset.mode !== mode();
  el('duo').hidden = mode() !== 'depth'; el('layerStrip').hidden = mode() !== 'stack';
  el('paintTag').textContent = mode() === 'depth' ? 'Painted site · depth, white is near' : 'One painting per storey, bottom to top';
};
el('mode').onchange();
const intents = () => el('intents').value.split('\n').map(s => s.trim()).filter(Boolean);

async function job(body, label, status = el('job')) {
  const {id} = await api('sense', body);
  for (let n = 0; ; n++) {
    if (n > 300) throw Error('Timed out. Check the ComfyUI queue for ' + id);
    const r = await api('sense/' + id);
    status.textContent = label + ' · ' + r.state;
    if (r.state === 'complete') return {id, ...r};
    await new Promise(res => setTimeout(res, 1200));
  }
}

el('sense').onclick = async () => {
  const {mask, base} = senseBase();
  el('sense').disabled = true; el('job').textContent = 'Submitting…';
  try {
    if (mode() === 'depth') {
      const r = await job({...base, prompt: el('prompt').value}, 'painting + depth');
      const paint = await imageData(r.paint, el('paint')), depth = await imageData(r.depth);
      const preview = new ImageData(new Uint8ClampedArray(depth.data), depth.width, depth.height);
      for (let i = 0; i < preview.data.length; i += 4) preview.data[i + 1] = preview.data[i];
      el('depth').getContext('2d').putImageData(preview, 0, 0);
      last = {mode: 'depth', paint, depth, mask, run: {id: r.id, ...base, aerial: undefined, mask: undefined, prompt: el('prompt').value}};
    } else {
      el('layerStrip').replaceChildren();
      const {paints, runs} = await paintStack(base, el('style').value.trim(), (k, intent, c) => {
        const fig = document.createElement('figure');
        fig.append(c, Object.assign(document.createElement('figcaption'), {textContent: 'L' + (k + 1) + ' · ' + intent}));
        el('layerStrip').append(fig); fill('e2');
      }, el('job'), '');
      last = {mode: 'stack', paints, mask, run: {denoise: base.denoise, checkpoint: base.checkpoint, layers: runs}};
    }
    el('job').textContent = 'Sensed';
    fill('e2'); step(2, last.mode === 'depth' ? '1 painting' : last.paints.length + ' paintings');
    applySense();
  } catch (e) { el('job').textContent = 'Sensing failed. ' + e.message; }
  finally { updateSite(); }
};

function senseBase() {
  const {png, mask} = maskCanvas();
  return {mask, base: {aerial: src.toDataURL('image/jpeg', .92).split(',')[1], mask: png,
    seed: Number(el('seed').value), denoise: Number(el('denoise').value), checkpoint: el('checkpoint').value}};
}
// One SD painting per storey intent, all in one style. show(k, intent, canvas) places each painting.
async function paintStack(base, style, show, status, label) {
  const list = intents().slice(0, 8);
  if (!list.length) throw Error('Write at least one intent.');
  const paints = [], runs = [];
  for (const [k, intent] of list.entries()) {
    const prompt = intent + (style ? ', ' + style : ''), seed = (base.seed + k) % 2147483648;
    const {id, state, ...r} = await job({...base, seed, prompt, depth: false}, label + 'storey ' + (k + 1) + ' / ' + list.length, status);
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    show(k, intent, c);
    paints.push(await imageData(r.paint, c));
    runs.push({id, intent, prompt, seed});
  }
  return {paints, runs};
}

// Re-derive the cloud from the last ComfyUI result (no new render needed).
let last = null;
function applySense() {
  if (!last) return;
  sensed = last.mode === 'depth'
    ? sense(last.paint, last.depth, last.mask, {mpp: mpp(), maxHeight: Number(el('maxH').value), flatten: el('flatten').checked})
    : senseStack(last.paints, last.mask, {mpp: mpp(), openShare: Number(el('voidT').value) / 100, softness: Number(el('soft').value)});
  sensed.run = last.run;
  showCloud();
  startGrowth();
}
el('flatten').onchange = applySense;
el('maxH').onchange = applySense;
el('voidT').oninput = () => { el('voidOut').textContent = el('voidT').value + '%'; };
el('voidT').onchange = applySense;
el('voidOut').textContent = el('voidT').value + '%';

// ---- 3 · Point cloud ------------------------------------------------------------
function showCloud() {
  if (!sensed) return;
  const first = !cloudView.layers.length;
  cloudView.clear();
  const c = cloud(sensed, el('context').checked, Number(el('seed').value));
  cloudView.pointSize = sensed.layers ? 2 - .7 * sensed.softness : 2;
  cloudView.addPoints(c);
  fill('e3'); step(3, Math.round(c.pos.length / 3000) + 'k points');
  if (first) { cloudView.frame(); cloudView.pitch = .3; cloudView.dist *= .7; cloudView.draw(); } else cloudView.draw();
  el('cloudStats').textContent = 'Site pixels  ' + fmt(sensed.sitePixels) + '\nShown points ' + fmt(c.pos.length / 3) +
    (sensed.layers ? '\nStoreys      ' + sensed.layers.length + ' paintings stacked, ' + LEVEL + ' m apart\nSolid share  ' +
      sensed.layers.map(l => Math.round(100 * l.solid.reduce((a, b) => a + b, 0) / sensed.sitePixels) + '%').join(' · ')
      : '\nHeights      0 – ' + sensed.maxHeight + ' m (relative depth, scaled)');
  el('plyBtn').disabled = false;
}
el('context').onchange = showCloud;
el('plyBtn').onclick = () => sensed && download('morph-site-cloud.ply', ply(sensed, Number(el('seed').value)), 'application/octet-stream');
el('soft').oninput = () => { el('softOut').textContent = el('soft').value; };
el('soft').onchange = () => { el('soft').oninput(); applySense(); };
el('softOut').textContent = el('soft').value;

// ---- 4 · Agents -----------------------------------------------------------------
const sliders = {cell: ['cellOut', ' m'], density: ['densOut', ''], steps: ['stepsOut', ''], sens: ['sensOut', ''], speed: ['speedOut', ' steps/frame']};
for (const [id, [out, unit]] of Object.entries(sliders)) {
  const show = () => { el(out).textContent = el(id).value + unit; };
  el(id).addEventListener('input', show); show();
}

function startGrowth() {
  if (!sensed) return;
  cancelAnimationFrame(raf);
  vox = voxelize(sensed, Number(el('cell').value));
  asm = null;
  showBuilt('mass', true);
  if (!vox.levels) { el('growStats').textContent = 'No cell reaches one storey. Raise the tallest point or draw a larger site.'; return; }
  growth = new Growth(vox, {density: Number(el('density').value), steps: Number(el('steps').value),
    sensitivity: Number(el('sens').value), seed: Number(el('agentSeed').value)});
  fill('e4'); step(4, growth.levels.reduce((n, l) => n + l.agents.length, 0) + ' agents');
  el('grow').disabled = false; el('skip').disabled = false;
  const tick = () => {
    growth.step(Number(el('speed').value));
    drawPlans(el('plans'), growth, 'agents');
    el('growStats').textContent = growthText();
    if (growth.done) finishGrowth(); else raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
function growthText() {
  const g = growth, agents = g.levels.reduce((n, l) => n + l.agents.length, 0);
  const slabs = g.levels.reduce((n, l) => n + l.slab.reduce((a, b) => a + b, 0), 0);
  return 'Grid       ' + vox.cols + ' × ' + vox.rows + ' cells of ' + vox.cell + ' m\nStoreys    ' + vox.levels + ' (' + LEVEL + ' m each)\nAgents     ' + agents +
    '\nStep       ' + g.t + ' / ' + g.steps + '\nSlab cells ' + fmt(slabs) + ' (' + fmt(slabs * vox.cell ** 2) + ' m²)';
}
function finishGrowth() {
  cancelAnimationFrame(raf);
  growth.finish();
  drawPlans(el('plans'), growth, 'agents');
  el('growStats').textContent = growthText();
  buildModules('asm');
}
// Read the agents' plans per module and pick a typology for each (no regrowth needed).
function buildModules(view) {
  if (!growth || !growth.done) return;
  const ch = character(vox);
  if (el('formAuto').checked) setForm(formFrom(ch));
  asm = assemble(growth, assemblyOptions());
  drawPlans(el('asmPlans'), growth, 'assembly');
  el('legend').innerHTML = Object.entries(kinds(asm)).map(([t, m]) => '<span><i style="background:rgb(' + m.color + ')"></i>' + m.label + ' ' + (asm.counts[t] || 0) + '</span>').join('');
  if (asm.kind === 'organic') {
    const f = asm.form;
    el('asmStats').textContent = 'Pieces  ' + asm.pieces.length + ' · ' + Object.keys(asm.counts).length + ' kinds · ' + fmt(asm.stats.wallLength) + ' m of wall\n' +
      'Form    curve ' + f.curve + ' · frag ' + f.frag + ' · vert ' + f.vert + (el('formAuto').checked ? ' (from painting)' : ' (set by hand)') + '\n' +
      'Paint   edge ' + ch.edge.toFixed(3) + ' · hardness ' + ch.hardness.toFixed(2) + ' · saturation ' + ch.sat.toFixed(2);
  } else {
    const S = asm.size * asm.cell;
    el('asmStats').textContent = 'Modules ' + fmt(asm.mods.length) + ' of ' + fmt(S) + ' × ' + fmt(S) + ' m · ' +
      Object.keys(asm.counts).length + ' typologies · ' + fmt(asm.mods.length * S * S) + ' m² of floor\n' + linkText(asm.links);
  }
  el('objBtn').disabled = el('planPng').disabled = false;
  step(5, unitCount(asm) + (asm.kind === 'organic' ? ' pieces' : ' modules'));
  showBuilt(view || showing);
}
function assemblyOptions(form) {
  return {form: el('form').value, size: Number(el('modSize').value), seed: Number(el('agentSeed').value),
    ...(form || {curve: Number(el('curve').value), frag: Number(el('frag').value), vert: Number(el('vert').value)})};
}
function setForm(f) { for (const k of ['curve', 'frag', 'vert']) { el(k).value = f[k]; el(k + 'Out').textContent = f[k]; } }
function rebuildAll() { buildModules(); rebuildSeries(); }
for (const k of ['curve', 'frag', 'vert']) {
  el(k).oninput = () => { el(k + 'Out').textContent = el(k).value; };
  el(k).onchange = () => { el('formAuto').checked = false; el(k).oninput(); rebuildAll(); };
  el(k).oninput();
}
el('formAuto').onchange = rebuildAll;
el('form').onchange = () => {
  for (const d of document.querySelectorAll('[data-form]')) d.hidden = d.dataset.form !== el('form').value;
  rebuildAll();
};
el('modSize').oninput = () => { el('modOut').textContent = el('modSize').value + ' cells'; };
el('modSize').onchange = () => { el('modSize').oninput(); rebuildAll(); };
el('modOut').textContent = el('modSize').value + ' cells';
const linkText = l => 'Halls   ' + l.halls + ' (largest ' + l.largest + ' modules) · ' + l.corridors + ' corridors\nDoors   ' + l.doors + ' between territories · ' + l.stairs + ' stairs';
const colorBy = () => el('colorBy').value;
el('colorBy').onchange = () => { showBuilt(showing); if (series.length) showSeries(); };
el('grow').onclick = startGrowth;
el('skip').onclick = () => { if (growth && !growth.done) { cancelAnimationFrame(raf); growth.step(growth.steps); finishGrowth(); } };

function drawPlans(canvas, g, mode) {
  const v = g.v, n = g.levels.length, cols = n <= 2 ? n : n <= 6 ? 3 : 4, rows = Math.ceil(n / cols);
  const top = 24, tw = canvas.width / cols, sc = (tw - 24) / v.cols, th = v.rows * sc + 34;
  if (canvas.height !== Math.ceil(top + rows * th)) canvas.height = Math.ceil(top + rows * th);
  const ctx = canvas.getContext('2d'), dark = mode === 'agents';
  ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  g.levels.forEach((lev, idx) => {
    const ox = (idx % cols) * tw + 12, oy = top + Math.floor(idx / cols) * th + 26;
    const X = i => ox + i * sc, Y = j => oy + (v.rows - j) * sc;
    for (let j = 0; j < v.rows; j++) for (let i = 0; i < v.cols; i++) {
      const k = j * v.cols + i;
      if (dark) {
        if (v.occ[lev.L][k]) { ctx.fillStyle = '#141414'; ctx.fillRect(X(i), Y(j + 1), sc, sc); }
        if (lev.slab[k]) { ctx.fillStyle = '#3a3a3a'; ctx.fillRect(X(i), Y(j + 1), sc, sc); }
      }
    }
    if (!dark && asm && asm.kind === 'organic') {
      // Organic plans: each piece's outline filled, its walls (and fins) drawn on top.
      const PX = x => X(x / v.cell), PY = y => Y(y / v.cell), K = kinds(asm);
      for (const pc of asm.pieces) if (pc.L === lev.L) {
        ctx.fillStyle = 'rgb(' + (colorBy() === 'paint' ? pc.paint : K[pc.type].color) + ')';
        ctx.beginPath();
        for (const poly of pc.polys) poly.forEach(([x, y], k) => k ? ctx.lineTo(PX(x), PY(y)) : ctx.moveTo(PX(x), PY(y)));
        ctx.fill();
        ctx.strokeStyle = '#ededed'; ctx.lineWidth = Math.max(1.2, sc / 5); ctx.beginPath();
        for (const [a, b] of pc.wsegs) { ctx.moveTo(PX(a[0]), PY(a[1])); ctx.lineTo(PX(b[0]), PY(b[1])); }
        ctx.stroke();
      }
    } else if (!dark && asm) {
      // Module plans: footprint by typology, thick lines on walled sides.
      const M = asm.size;
      for (const m of asm.mods) if (m.L === lev.L) {
        // Joined sides (link 2) are filled to the module edge so a hall reads as one room.
        const g = m.link.map(k => k === 2 ? 0 : 1.5), w = M * sc;
        const x0 = X(m.a * M) + g[2], y0 = Y((m.b + 1) * M) + g[1], x1 = X(m.a * M) + w - g[0], y1 = Y((m.b + 1) * M) + w - g[3];
        ctx.fillStyle = 'rgb(' + kinds(asm)[m.type].color + ')'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        const side = d => d === 0 ? [x1, y0, x1, y1] : d === 1 ? [x0, y0, x1, y0] : d === 2 ? [x0, y0, x0, y1] : [x0, y1, x1, y1];
        ctx.strokeStyle = '#ededed';
        for (const [dash, width, test] of [[[], Math.max(1.5, sc / 3), d => m.closed[d]], [[4, 3], 1.2, d => m.link[d] === 1]]) {
          ctx.setLineDash(dash); ctx.lineWidth = width; ctx.beginPath();
          for (let d = 0; d < 4; d++) if (test(d)) { const [a, b, c, e] = side(d); ctx.moveTo(a, b); ctx.lineTo(c, e); }
          ctx.stroke();
        }
        ctx.setLineDash([]);
        if (m.stair) { ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x0 + 3, y0 + 3); ctx.lineTo(x1 - 3, y1 - 3); ctx.moveTo(x1 - 3, y0 + 3); ctx.lineTo(x0 + 3, y1 - 3); ctx.stroke(); }
      }
    }
    if (!dark) { ctx.fillStyle = '#a1a1a6'; ctx.font = '12px Consolas, monospace';
      ctx.fillText('L' + (lev.L + 1) + '  +' + (lev.L * LEVEL).toFixed(1) + ' m  ·  ' + (asm ? (asm.kind === 'organic' ? asm.pieces : asm.mods).filter(m => m.L === lev.L).length : 0) + (asm && asm.kind === 'organic' ? ' pieces' : ' modules'), ox, oy - 9);
      return; }
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.2, sc / 6); ctx.beginPath();
    for (let j = 0; j < v.rows; j++) for (let i = 0; i <= v.cols; i++) if (lev.V[j * (v.cols + 1) + i]) { ctx.moveTo(X(i), Y(j)); ctx.lineTo(X(i), Y(j + 1)); }
    for (let j = 0; j <= v.rows; j++) for (let i = 0; i < v.cols; i++) if (lev.H[j * v.cols + i]) { ctx.moveTo(X(i), Y(j)); ctx.lineTo(X(i + 1), Y(j)); }
    ctx.stroke();
    if (dark && !g.done) for (const a of lev.agents) {
      ctx.fillStyle = 'rgb(' + a.col + ')'; ctx.beginPath(); ctx.arc(X(a.i + .5), Y(a.j + .5), Math.max(2, sc / 3), 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#a1a1a6'; ctx.font = '12px Consolas, monospace';
    ctx.fillText('L' + (lev.L + 1) + '  +' + (lev.L * LEVEL).toFixed(1) + ' m  ·  ' + lev.agents.length + ' agents', ox, oy - 9);
  });
}

// ---- 5 · Built preview ------------------------------------------------------------
let lastView = '';
function showBuilt(which, reframe) {
  showing = (which === 'asm' || which === 'cat') && asm ? which : 'mass';
  builtView.clear();
  const byType = colorBy();
  let tag = 'Voxel mass, ' + (vox ? vox.cell : '') + ' m cells';
  if (showing === 'asm') {
    builtView.addMesh(assemblyMesh(asm, byType));
    tag = asm.kind === 'organic' ? 'Organic assembly · ' + asm.pieces.length + ' pieces · top storey open as a cutaway'
      : 'Discrete assembly · ' + asm.mods.length + ' modules · ' + asm.links.halls + ' halls · ' + asm.links.stairs + ' stairs';
  } else if (showing === 'cat') {
    const {mesh, order} = assemblyCatalogue(asm, byType);
    builtView.addMesh(mesh);
    tag = 'Catalogue · ' + (asm.kind === 'organic' ? 'one row per kind · ' : '') + order.map(t => kinds(asm)[t].label).join(' · ');
  } else if (vox) builtView.addMesh(massMesh(vox));
  if (vox) fill('e5');
  if (reframe || showing !== lastView) builtView.frame(); else builtView.draw();
  lastView = showing;
  for (const [id, v] of [['showMass', 'mass'], ['showAsm', 'asm'], ['showCat', 'cat']]) el(id).setAttribute('aria-pressed', showing === v);
  el('builtTag').textContent = tag;
}
el('showMass').onclick = () => showBuilt('mass');
el('showAsm').onclick = () => showBuilt('asm');
el('showCat').onclick = () => showBuilt('cat');
el('objBtn').onclick = () => asm && download('morph-site-' + (asm.kind === 'organic' ? 'pieces' : 'modules') + '.obj', assemblyOBJ(asm), 'text/plain');
el('planPng').onclick = () => download('morph-site-plans.png', el('asmPlans').toDataURL('image/png'));

// ---- 6 · Variant series -------------------------------------------------------------
// The same site, intents, seed and agent settings, painted in several styles: each style
// grows its own building, so the module catalogues can be compared side by side.
let series = [], seriesShow = 'asm';
const seriesView = new Viewer(el('series'));
window.morphViews.seriesView = seriesView;
const variants = () => el('variants').value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 6);

// Each variant reads its own form from its own painting (unless the form is set by hand).
function variantRes(v) {
  if (!v.g) return null;
  const ch = character(v.v);
  v.form = el('formAuto').checked ? formFrom(ch) : null;
  return Object.assign(assemble(v.g, assemblyOptions(v.form)), {paintChar: ch});
}
function growVariant(paints, mask) {
  const s = senseStack(paints, mask, {mpp: mpp(), openShare: Number(el('voidT').value) / 100, softness: Number(el('soft').value)});
  const v = voxelize(s, Number(el('cell').value));
  if (!v.levels) return {v, g: null, res: null};
  const g = new Growth(v, {density: Number(el('density').value), steps: Number(el('steps').value),
    sensitivity: Number(el('sens').value), seed: Number(el('agentSeed').value)});
  g.step(g.steps); g.finish();
  const out = {v, g};
  out.res = variantRes(out);
  return out;
}

el('runSeries').onclick = async () => {
  const list = variants();
  if (!list.length) { el('seriesJob').textContent = 'Write at least one variant style'; return; }
  busy = true; updateSite();
  const {mask, base} = senseBase();
  series = []; el('seriesStrip').replaceChildren(); el('seriesTable').replaceChildren();
  try {
    for (const [n, style] of list.entries()) {
      const fig = document.createElement('figure'), row = document.createElement('div');
      row.style.cssText = 'display:grid;grid-template-columns:repeat(' + Math.min(intents().length, 8) + ',1fr);gap:1px';
      fig.append(row, Object.assign(document.createElement('figcaption'), {textContent: 'V' + (n + 1) + ' · ' + style}));
      el('seriesStrip').append(fig);
      const {paints, runs} = await paintStack(base, style, (k, intent, c) => { c.style.width = '100%'; row.append(c); },
        el('seriesJob'), 'variant ' + (n + 1) + ' / ' + list.length + ' · ');
      series.push({style, runs, ...growVariant(paints, mask)});
      fill('e6'); step(6, series.length + (series.length === 1 ? ' variant' : ' variants'));
      showSeries(true); seriesTable();
    }
    el('seriesJob').textContent = 'Series complete: ' + series.length + ' variants.';
    el('seriesCsv').disabled = false;
  } catch (e) { el('seriesJob').textContent = 'Series failed. ' + e.message; }
  finally { busy = false; updateSite(); }
};

// Form changes re-read every variant's plans (no new paintings or growth).
function rebuildSeries() {
  if (!series.length) return;
  for (const v of series) v.res = variantRes(v);
  showSeries(true); seriesTable();
}

function showSeries(reframe) {
  seriesView.clear();
  const cols = Math.ceil(Math.sqrt(series.length)), W = Math.max(0, ...series.map(v => v.res ? v.res.width : 0)) + 15,
    D = Math.max(0, ...series.map(v => v.res ? v.res.depth : 0)) + 15;
  series.forEach((v, k) => {
    if (!v.res) return;
    if (seriesShow === 'cat') seriesView.addMesh(assemblyCatalogue(v.res, colorBy(), k).mesh);
    else seriesView.addMesh(assemblyMesh(v.res, colorBy(), (k % cols) * W, -Math.floor(k / cols) * D));
  });
  if (seriesView.layers.length) { if (reframe) seriesView.frame(); else seriesView.draw(); }
  for (const [id, s] of [['seriesAsm', 'asm'], ['seriesCat', 'cat']]) el(id).setAttribute('aria-pressed', seriesShow === s);
  const K = series[0] && series[0].res ? kinds(series[0].res) : {};
  el('seriesTag').textContent = seriesShow === 'cat'
    ? 'Catalogues · one row per variant · columns: ' + Object.values(K).map(m => m.label).join(' · ')
    : 'Assemblies · V1 – V' + series.length + ' on a grid, ' + cols + ' per row · counts in the table below';
}
el('seriesAsm').onclick = () => { seriesShow = 'asm'; showSeries(true); };
el('seriesCat').onclick = () => { seriesShow = 'cat'; showSeries(true); };

// Extra columns: the form values for organic pieces, the connections for modules.
const EXTRA = {
  organic: [['curve', 'curve', r => r.form.curve], ['frag', 'frag', r => r.form.frag], ['vert', 'vert', r => r.form.vert],
    ['wall_m', 'wall (m)', r => Math.round(r.stats.wallLength)], ['compact', 'mean compactness', r => r.stats.meanCompact.toFixed(2)],
    ['paint_edge', 'paint edge', r => r.paintChar.edge.toFixed(3)], ['paint_hardness', 'paint hardness', r => r.paintChar.hardness.toFixed(2)],
    ['paint_sat', 'paint saturation', r => r.paintChar.sat.toFixed(2)]],
  modules: [['halls', 'halls', r => r.links.halls], ['largest', 'largest hall', r => r.links.largest], ['corridors', 'corridors', r => r.links.corridors],
    ['doors', 'doors', r => r.links.doors], ['stairs', 'stairs', r => r.links.stairs]],
};
function seriesCols() {
  const r = (series.find(v => v.res) || {}).res;
  return r ? {K: kinds(r), extra: EXTRA[r.kind], unit: r.kind === 'organic' ? 'pieces' : 'modules'} : {K: {}, extra: [], unit: 'units'};
}
function seriesRows() {
  const {K, extra} = seriesCols();
  return series.map((v, k) => ({name: 'V' + (k + 1), style: v.style, total: v.res ? unitCount(v.res) : 0,
    counts: Object.keys(K).map(t => v.res ? v.res.counts[t] || 0 : 0), extra: extra.map(([, , get]) => v.res ? get(v.res) : '')}));
}
function seriesTable() {
  const {K, extra, unit} = seriesCols(), rows = seriesRows(), esc = s => s.replace(/[&<>"]/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[ch]);
  const head = '<tr><th>Variant</th><th>' + unit[0].toUpperCase() + unit.slice(1) + '</th>' + Object.values(K).map(m => '<th><i style="display:inline-block;width:9px;height:9px;margin-right:4px;background:rgb(' + m.color + ')"></i>' + m.label + '</th>').join('') +
    extra.map(([, label]) => '<th>' + label + '</th>').join('') + '</tr>';
  el('seriesTable').innerHTML = head + rows.map(r => '<tr><td title="' + esc(r.style) + '">' + r.name + ' · ' + esc(r.style.slice(0, 28)) + '</td><td>' + r.total + '</td>' +
    r.counts.map(n => '<td>' + n + '<i style="width:' + (r.total ? Math.round(40 * n / r.total) : 0) + 'px"></i></td>').join('') +
    r.extra.map(n => '<td>' + n + '</td>').join('') + '</tr>').join('');
}
el('seriesCsv').onclick = () => {
  const q = s => '"' + String(s).replace(/"/g, '""') + '"', {K, extra, unit} = seriesCols();
  const lines = [['variant', 'style', unit, ...Object.keys(K), ...extra.map(([key]) => key)].join(',')];
  for (const r of seriesRows()) lines.push([r.name, q(r.style), r.total, ...r.counts, ...r.extra].join(','));
  download('morph-variant-series.csv', lines.join('\n') + '\n', 'text/csv');
};
