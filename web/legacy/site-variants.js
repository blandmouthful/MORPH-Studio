// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
import {regions, cloud, ply, plans, Builder, builtMesh, catalogueMesh, builtOBJ, ruleText, layerOf, LEVEL, S} from './morph.js';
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
const num = id => Number(el(id).value);
const rgb = c => 'rgb(' + c.join(',') + ')';

// Range read-outs.
const OUTS = {k: ['kOut', ''], maxH: ['maxHOut', ' m'], open: ['openOut', '%', 100], soft: ['softOut', ''], cell: ['cellOut', ' m'],
  smooth: ['smoothOut', ' passes'], island: ['islandOut', ' cells'], types: ['typesOut', ''], reuse: ['reuseOut', ''], caps: ['capsOut', '%', 100], variety: ['varietyOut', ''],
  agents: ['agentsOut', ''], speed: ['speedOut', ' steps/frame']};
for (const [id, [out, unit, k]] of Object.entries(OUTS)) {
  const show = () => { el(out).textContent = Math.round(num(id) * (k || 1) * 100) / 100 + unit; };
  el(id).addEventListener('input', show); show();
}

// ---- 1 · Aerial and boundary -------------------------------------------------
const src = document.createElement('canvas');
src.width = src.height = 0;   // no image yet
let poly = [], closed = false, busy = false;
let last = null, site = null, plan = null, build = null, raf = 0, showing = 'asm';
const cloudView = new Viewer(el('cloud')), builtView = new Viewer(el('built')), seriesView = new Viewer(el('series'));
window.morphViews = {cloudView, builtView, seriesView}; // for scripted screenshots

function size() { return [src.width, src.height]; }
function mpp() { return num('widthM') / src.width; }

el('file').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const img = await createImageBitmap(file);
    const s = 640 / Math.max(img.width, img.height);
    const w = Math.max(256, Math.floor(img.width * s / 64) * 64), h = Math.max(256, Math.floor(img.height * s / 64) * 64);
    src.width = w; src.height = h;
    const k = Math.max(w / img.width, h / img.height), ctx = src.getContext('2d');
    ctx.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
    for (const id of ['aerial', 'paint', 'regionMap']) { el(id).width = w; el(id).height = h; }
    for (const id of ['paint', 'regionMap']) el(id).getContext('2d').clearRect(0, 0, w, h);
    poly = []; closed = false;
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
  el('sense').disabled = !(closed && el('checkpoint').value) || busy;
  el('runSeries').disabled = busy || (el('seriesMode').value === 'seeds' ? !plan : !(closed && el('checkpoint').value));
}

// ---- 2 · Sensing: one painting -------------------------------------------------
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
function senseBase() {
  const {png, mask} = maskCanvas();
  return {mask, base: {aerial: src.toDataURL('image/jpeg', .92).split(',')[1], mask: png,
    seed: num('seed'), denoise: num('denoise'), checkpoint: el('checkpoint').value, depth: false}};
}
async function paintOnce(prompt, canvas, label, status) {
  const {mask, base} = senseBase();
  const r = await job({...base, prompt}, label, status);
  return {paint: await imageData(r.paint, canvas), mask, run: {id: r.id, prompt, seed: base.seed, denoise: base.denoise, checkpoint: base.checkpoint}};
}

el('sense').onclick = async () => {
  busy = true; updateSite(); el('job').textContent = 'Submitting…';
  try {
    last = await paintOnce(el('prompt').value, el('paint'), 'painting');
    el('job').textContent = 'Sensed';
    fill('e2'); step(2, '1 painting');
    applySense();
  } catch (e) { el('job').textContent = 'Sensing failed. ' + e.message; }
  finally { busy = false; updateSite(); }
};

const regionOpts = () => ({mpp: mpp(), k: num('k'), maxH: num('maxH'), open: num('open'), seed: num('seed')});
// Re-derive everything after the painting from the last ComfyUI result (no new render needed).
function applySense() {
  if (!last) return;
  site = regions(last.paint, last.mask, regionOpts());
  site.run = last.run;
  drawRegionMap(el('regionMap'), site);
  showCloud(true);
  slice();
}
function drawRegionMap(c, s) {
  const ctx = c.getContext('2d'), G = s.grain;
  ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, c.width, c.height);
  for (let gy = 0; gy < s.gh; gy++) for (let gx = 0; gx < s.gw; gx++) {
    const g = gy * s.gw + gx; if (!s.site[g]) continue;
    const q = s.regions[s.label[g]], f = .25 + .75 * s.H[g] / (s.top || 1);
    ctx.fillStyle = rgb(q.rgb.map(v => Math.round(v * f))); ctx.fillRect(gx * G, gy * G, G, G);
  }
  ctx.fillStyle = '#08090a';
  for (let gy = 0; gy < s.gh; gy++) for (let gx = 0; gx < s.gw; gx++) {
    const g = gy * s.gw + gx; if (!s.site[g]) continue;
    if (gx + 1 < s.gw && s.site[g + 1] && s.label[g + 1] !== s.label[g]) ctx.fillRect(gx * G + G - .5, gy * G, 1, G);
    if (gy + 1 < s.gh && s.site[g + s.gw] && s.label[g + s.gw] !== s.label[g]) ctx.fillRect(gx * G, gy * G + G - .5, G, 1);
  }
}

// ---- 3 · Point cloud ------------------------------------------------------------
function showCloud(reframe) {
  if (!site) return;
  const first = !cloudView.layers.length;
  cloudView.clear();
  const c = cloud(site, {context: el('context').checked, soft: num('soft'), seed: num('seed')});
  cloudView.pointSize = 2 - .6 * num('soft');
  cloudView.addPoints(c);
  fill('e3'); step(3, Math.round(c.pos.length / 3000) + 'k points');
  // Near eye level, looking across the site, like a walk through the cloud.
  if (first || reframe) { cloudView.frame(); cloudView.pitch = .16; cloudView.dist *= .62; cloudView.target[2] = site.top * .3; cloudView.draw(); } else cloudView.draw();
  const byH = [...site.regions].sort((a, b) => b.height - a.height);
  el('cloudStats').textContent = 'Regions  ' + site.regions.length + ' from ' + site.k + ' colours · ' + site.regions.filter(q => !q.height).length + ' open\n' +
    'Heights  0 – ' + fmt(site.top) + ' m\nPoints   ' + fmt(c.pos.length / 3) + '\n' +
    byH.slice(0, 6).map(q => '  ' + String(Math.round(q.height)).padStart(3) + ' m  ' + fmt(q.area) + ' m²  sat ' + q.sat.toFixed(2)).join('\n');
  el('plyBtn').disabled = false;
}
for (const id of ['k', 'maxH', 'open']) el(id).onchange = applySense;
el('soft').onchange = () => showCloud();
el('context').onchange = () => showCloud();
el('plyBtn').onclick = () => site && download('morph-site-cloud.ply', ply(site, {soft: num('soft'), seed: num('seed')}), 'application/octet-stream');

// ---- 4 · Abstracted floor plans ------------------------------------------------------
const planOpts = () => ({cell: num('cell'), smooth: num('smooth'), minIsland: num('island')});
function slice() {
  if (!site) return;
  plan = plans(site, planOpts());
  drawPlans(el('plans'), plan, null);
  if (!plan.levels) { el('planStats').textContent = 'No plan cell reaches one storey. Raise the tallest region or lower the open ground.'; return; }
  fill('e4'); step(4, plan.levels + (plan.levels === 1 ? ' storey' : ' storeys'));
  el('planStats').textContent = 'Grid     ' + plan.cols + ' × ' + plan.rows + ' cells of ' + plan.cell + ' m\n' +
    plan.areas.map((a, L) => 'L' + (L + 1) + ' +' + (L * LEVEL).toFixed(0).padStart(2) + ' m  ' + fmt(a).padStart(6) + ' m²').join('\n');
  startBuild();
  updateSite();
}
for (const id of ['cell', 'smooth', 'island']) el(id).onchange = slice;

// Plan tiles, one per storey, cropped to the built extent. With a builder: plan cells dim, each placed
// module drawn with its floor pattern, unbuilt cells crossed once their storey is done, agents on top.
function drawPlans(canvas, v, b) {
  const ctx = canvas.getContext('2d');
  let i0 = v.cols, i1 = -1, j0 = v.rows, j1 = -1;
  for (const o of v.occ) for (let k = 0; k < o.length; k++) if (o[k]) {
    const i = k % v.cols, j = (k - i) / v.cols; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
  }
  if (i1 < 0) { ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, canvas.width, canvas.height); return; }
  i0 = Math.max(0, i0 - 1); j0 = Math.max(0, j0 - 1); i1 = Math.min(v.cols - 1, i1 + 1); j1 = Math.min(v.rows - 1, j1 + 1);
  const W = i1 - i0 + 1, Hn = j1 - j0 + 1, n = v.levels, cols = n <= 2 ? n : n <= 6 ? 3 : 4, rows = Math.ceil(n / cols);
  const top = 40, tw = canvas.width / cols, sc = Math.min((tw - 24) / W, 640 / Hn), th = Hn * sc + 34;
  if (canvas.height !== Math.ceil(top + rows * th)) canvas.height = Math.ceil(top + rows * th);
  ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const by = el('colorBy').value;
  for (let L = 0; L < n; L++) {
    const ox = (L % cols) * tw + 12, oy = top + Math.floor(L / cols) * th + 26, o = v.occ[L];
    const X = i => ox + (i - i0) * sc, Y = j => oy + (j1 + 1 - j) * sc;
    const levelDone = b && (b.done || b.L > L);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * v.cols + i; if (!o[k]) continue;
      const c = [...v.color.subarray(3 * k, 3 * k + 3)];
      if (!b) { ctx.fillStyle = rgb(c.map(x => Math.round(x * .62))); ctx.fillRect(X(i), Y(j + 1), sc, sc); continue; }
      const m = b.placed[L][k];
      ctx.fillStyle = '#232325'; ctx.fillRect(X(i), Y(j + 1), sc, sc);
      if (m >= 0) {
        const mod = b.mods[m], col = by === 'type' ? b.types[mod.type].color : by === 'paint' ? c : [232, 232, 226];
        ctx.fillStyle = rgb(col.map(x => Math.round(x * .35))); ctx.fillRect(X(i), Y(j + 1), sc, sc);
        const lay = layerOf(b, mod, 0), q = sc / S;
        ctx.fillStyle = rgb(col);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (lay[y * S + x]) ctx.fillRect(X(i) + x * q + .5, Y(j + 1) + (S - 1 - y) * q + .5, q - 1, q - 1);
        if (mod.cantilever) { ctx.strokeStyle = '#ededed'; ctx.lineWidth = 1; ctx.strokeRect(X(i) + 1.5, Y(j + 1) + 1.5, sc - 3, sc - 3); }
      } else if (levelDone) {
        ctx.strokeStyle = '#85858b'; ctx.lineWidth = 1; ctx.beginPath();
        ctx.moveTo(X(i) + 3, Y(j + 1) + 3); ctx.lineTo(X(i + 1) - 3, Y(j) - 3); ctx.moveTo(X(i + 1) - 3, Y(j + 1) + 3); ctx.lineTo(X(i) + 3, Y(j) - 3); ctx.stroke();
      }
    }
    // Region edges (plans only), then the storey outline.
    const edges = (test, style, width) => {
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.beginPath();
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * v.cols + i;
        if (i < i1 && test(k, k + 1)) { ctx.moveTo(X(i + 1), Y(j)); ctx.lineTo(X(i + 1), Y(j + 1)); }
        if (j < j1 && test(k, k + v.cols)) { ctx.moveTo(X(i), Y(j + 1)); ctx.lineTo(X(i + 1), Y(j + 1)); }
        if (i === i0 && o[k]) { ctx.moveTo(X(i), Y(j)); ctx.lineTo(X(i), Y(j + 1)); }
        if (j === j0 && o[k]) { ctx.moveTo(X(i), Y(j)); ctx.lineTo(X(i + 1), Y(j)); }
      }
      ctx.stroke();
    };
    if (!b) edges((a, c) => o[a] && o[c] && v.region[a] !== v.region[c], 'rgba(8,9,10,.9)', 1);
    edges((a, c) => o[a] !== o[c], '#ededed', Math.max(1.2, sc / 8));
    if (b && !b.done && L === b.L) for (const a of b.agents) {
      ctx.strokeStyle = 'rgba(232,105,60,.7)'; ctx.lineWidth = 1.5; ctx.beginPath();
      [...a.trail, [a.i, a.j]].forEach(([x, y], t) => t ? ctx.lineTo(X(x + .5), Y(y + .5)) : ctx.moveTo(X(x + .5), Y(y + .5)));
      ctx.stroke();
      ctx.fillStyle = '#fafafa'; ctx.beginPath(); ctx.arc(X(a.i + .5), Y(a.j + .5), Math.max(2.5, sc / 3), 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#a1a1a6'; ctx.font = '12px Consolas, monospace';
    const count = b ? b.mods.filter(m => m.L === L).length + ' modules' : fmt(v.areas[L]) + ' m²';
    ctx.fillText('L' + (L + 1) + '  +' + (L * LEVEL).toFixed(1) + ' m  ·  ' + count, ox, oy - 9);
  }
}

// ---- 5 · Agents and catalogue -------------------------------------------------------
const buildOpts = seed => ({seed: seed === undefined ? num('agentSeed') : seed, maxTypes: num('types'), reuse: num('reuse'), agents: num('agents'), caps: num('caps'), variety: num('variety')});
function startBuild() {
  cancelAnimationFrame(raf);
  if (!plan || !plan.levels) return;
  build = new Builder(plan, buildOpts());
  el('grow').disabled = false; el('skip').disabled = false;
  fill('e5');
  let frame = 0, level = build.L;
  const tick = () => {
    build.step(num('speed'));
    drawPlans(el('asmPlans'), plan, build);
    el('asmStats').textContent = buildText(build);
    step(5, build.mods.length + ' modules · ' + build.types.length + ' types');
    if (build.done) { finishBuild(); return; }
    if (++frame % 20 === 0 || build.L !== level) { level = build.L; showBuilt(frame === 20); legend(); }
    raf = requestAnimationFrame(tick);
  };
  showBuilt(true);
  raf = requestAnimationFrame(tick);
}
function finishBuild() {
  cancelAnimationFrame(raf);
  build.finish();
  drawPlans(el('asmPlans'), plan, build);
  el('asmStats').textContent = buildText(build);
  step(5, build.mods.length + ' modules · ' + build.types.length + ' types');
  legend();
  el('objBtn').disabled = el('planPng').disabled = false;
  el('skip').disabled = true;
  showBuilt(true);
  updateSite();
}
function buildText(b) {
  const s = b.stats();
  return 'Modules  ' + fmt(s.modules) + ' on ' + s.storeys + (s.storeys === 1 ? ' storey' : ' storeys') + ' · ' + fmt(s.floor) + ' m² of floor\n' +
    'Types    ' + s.types + ' grown · ' + s.used + ' used · mean fit ' + s.meanFit.toFixed(2) + '\n' +
    'Open     ' + s.voids + ' plan cells unbuilt · ' + s.cantilevers + ' cantilevers\n' +
    (b.done ? 'Done     step ' + b.t : 'Storey   L' + (b.L + 1) + ' · step ' + b.t + ' · ' + b.front.length + ' cells waiting');
}
function legend() {
  const counts = build.counts();
  el('legend').innerHTML = build.types.map((t, n) => '<span title="' + t.origin + '"><i style="background:' + rgb(t.color) + '"></i>' + t.name + ' ' + ruleText(t.rule) + ' · ' + counts[n] + '</span>').join('');
}
function showBuilt(reframe) {
  if (!build) return;
  builtView.clear();
  if (showing === 'cat') builtView.addMesh(catalogueMesh(build, {colorBy: el('colorBy').value === 'white' ? 'white' : 'type'}));
  else builtView.addMesh(builtMesh(build, el('colorBy').value, {plates: el('plates').checked}));
  if (reframe) { builtView.frame(); builtView.dist *= showing === 'cat' ? .75 : .68; builtView.pitch = .45; builtView.draw(); } else builtView.draw();
  for (const [id, v] of [['showAsm', 'asm'], ['showCat', 'cat']]) el(id).setAttribute('aria-pressed', showing === v);
  el('builtTag').textContent = showing === 'cat'
    ? 'Catalogue · ' + build.types.length + ' types in the order they were grown · bars are counts'
    : 'Assembly · ' + build.mods.length + ' modules · ' + build.types.length + ' types · seed ' + build.seed;
}
el('showAsm').onclick = () => { showing = 'asm'; showBuilt(true); };
el('showCat').onclick = () => { showing = 'cat'; showBuilt(true); };
for (const id of ['agentSeed', 'types', 'reuse', 'agents', 'caps', 'variety']) el(id).onchange = startBuild;
el('grow').onclick = startBuild;
el('skip').onclick = () => { if (build && !build.done) finishBuild(); };
el('plates').onchange = () => { showBuilt(); if (series.length) showSeries(); };
el('colorBy').onchange = () => { showBuilt(); if (plan && build) drawPlans(el('asmPlans'), plan, build); if (series.length) showSeries(); };
el('objBtn').onclick = () => build && download('morph-site-assembly.obj', builtOBJ(build, el('plates').checked), 'text/plain');
el('planPng').onclick = () => download('morph-site-plans.png', el('asmPlans').toDataURL('image/png'));

// ---- 6 · Variant series -------------------------------------------------------------
// Seeds: the same plans, a new catalogue and building per seed (instant). Prompts: one new painting
// per prompt, read with the current settings, built with the current seed.
let series = [], seriesShow = 'asm';
const variants = () => el('variants').value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 8);
el('seriesMode').onchange = () => {
  const seeds = el('seriesMode').value === 'seeds';
  el('seriesHint').textContent = seeds ? 'Seeds are instant: the painting, cloud and plans stay, and only the agents and their catalogue change'
    : 'Each prompt is one SD run with the same site, seed and denoise. Its regions, cloud and plans use the settings above, and it is built with the catalogue seed above';
  if (seeds && !/^[\d\s]+$/.test(el('variants').value)) el('variants').value = '7\n21\n64\n135';
  if (!seeds && /^[\d\s]+$/.test(el('variants').value)) el('variants').value = 'terracotta rooftops and courtyards, realistic aerial painting\npink and green swirling brushstrokes, soft organic shapes\ncubist composition of red, yellow and blue rectangles, hard edges\nflower garden mural, dense blossoms, pastel';
  updateSite();
};
el('runSeries').onclick = async () => {
  const list = variants(), seeds = el('seriesMode').value === 'seeds';
  if (!list.length) { el('seriesJob').textContent = 'Write at least one line'; return; }
  busy = true; updateSite();
  series = []; el('seriesStrip').replaceChildren(); el('seriesTable').replaceChildren();
  try {
    for (const [n, line] of list.entries()) {
      let v = plan, label = 'seed ' + line;
      if (seeds) {
        if (!Number.isFinite(Number(line))) throw Error('"' + line + '" is not a seed number');
        el('seriesJob').textContent = 'Variant ' + (n + 1) + ' / ' + list.length + ' · growing';
        await new Promise(res => setTimeout(res, 0));
      } else {
        const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
        const fig = document.createElement('figure');
        fig.append(c, Object.assign(document.createElement('figcaption'), {textContent: 'V' + (n + 1) + ' · ' + line}));
        el('seriesStrip').append(fig);
        const r = await paintOnce(line, c, 'variant ' + (n + 1) + ' / ' + list.length, el('seriesJob'));
        v = plans(regions(r.paint, r.mask, regionOpts()), planOpts());
        label = line;
      }
      const b = new Builder(v, buildOpts(seeds ? Number(line) : undefined));
      b.finish();
      series.push({label, b});
      fill('e6'); step(6, series.length + (series.length === 1 ? ' variant' : ' variants'));
      showSeries(true); seriesTable();
    }
    el('seriesJob').textContent = 'Series complete: ' + series.length + ' variants.';
    el('seriesCsv').disabled = false;
  } catch (e) { el('seriesJob').textContent = 'Series failed. ' + e.message; }
  finally { busy = false; updateSite(); }
};
function extent(b) {
  const c = b.v.cell, is = b.mods.map(m => m.i), js = b.mods.map(m => m.j);
  return is.length ? {x0: Math.min(...is) * c, y0: Math.min(...js) * c, w: (Math.max(...is) + 1) * c - Math.min(...is) * c, d: (Math.max(...js) + 1) * c - Math.min(...js) * c} : {x0: 0, y0: 0, w: 0, d: 0};
}
function showSeries(reframe) {
  seriesView.clear();
  const ex = series.map(v => extent(v.b)), cols = Math.ceil(Math.sqrt(series.length));
  const W = Math.max(0, ...ex.map(e => e.w)) + 12, D = Math.max(0, ...ex.map(e => e.d)) + 12;
  series.forEach((v, k) => {
    if (!v.b.mods.length) return;
    if (seriesShow === 'cat') seriesView.addMesh(catalogueMesh(v.b, {row: k}));
    else seriesView.addMesh(builtMesh(v.b, el('colorBy').value, {plates: el('plates').checked, dx: (k % cols) * W - ex[k].x0, dy: -Math.floor(k / cols) * D - ex[k].y0}));
  });
  if (seriesView.layers.length) { if (reframe) seriesView.frame(); else seriesView.draw(); }
  for (const [id, s] of [['seriesAsm', 'asm'], ['seriesCat', 'cat']]) el(id).setAttribute('aria-pressed', seriesShow === s);
  el('seriesTag').textContent = seriesShow === 'cat'
    ? 'Catalogues · one row per variant, V1 nearest · each row is that variant\'s own types'
    : 'Assemblies · V1 – V' + series.length + ' on a grid, ' + cols + ' per row';
}
el('seriesAsm').onclick = () => { seriesShow = 'asm'; showSeries(true); };
el('seriesCat').onclick = () => { seriesShow = 'cat'; showSeries(true); };

const COLS = [['modules', 'Modules', s => s.modules], ['types', 'Types grown', s => s.types], ['used', 'Used', s => s.used],
  ['storeys', 'Storeys', s => s.storeys], ['floor_m2', 'Floor m²', s => Math.round(s.floor)], ['unbuilt', 'Unbuilt cells', s => s.voids],
  ['cantilevers', 'Cantilevers', s => s.cantilevers], ['mean_fit', 'Mean fit', s => s.meanFit.toFixed(2)]];
function seriesTable() {
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[ch]);
  const head = '<tr><th>Variant</th>' + COLS.map(([, h]) => '<th>' + h + '</th>').join('') + '<th>Catalogue, most used first</th></tr>';
  el('seriesTable').innerHTML = head + series.map((v, k) => {
    const s = v.b.stats(), order = v.b.types.map((t, n) => [t, s.counts[n]]).sort((a, b) => b[1] - a[1]);
    return '<tr><td title="' + esc(v.label) + '">V' + (k + 1) + ' · ' + esc(v.label.slice(0, 28)) + '</td>' + COLS.map(([, , get]) => '<td>' + get(s) + '</td>').join('') +
      '<td>' + order.map(([t, c]) => '<i style="display:inline-block;width:9px;height:9px;margin:0 4px 0 8px;background:' + rgb(t.color) + '"></i>' + t.name + ' ' + ruleText(t.rule) + ' ' + c).join('') + '</td></tr>';
  }).join('');
}
el('seriesCsv').onclick = () => {
  const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const lines = [['variant', 'label', ...COLS.map(([key]) => key), 'catalogue'].join(',')];
  series.forEach((v, k) => {
    const s = v.b.stats();
    lines.push(['V' + (k + 1), q(v.label), ...COLS.map(([, , get]) => get(s)), q(v.b.types.map((t, n) => t.name + ' ' + ruleText(t.rule) + ' x' + s.counts[n]).join('; '))].join(','));
  });
  download('morph-variant-series.csv', lines.join('\n') + '\n', 'text/csv');
};
el('seriesMode').onchange();
