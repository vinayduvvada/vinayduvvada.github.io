/* Will I get sick tomorrow? — simulation pipeline.
   Pure client-side. Seeded generator, logistic regression by gradient descent,
   calibration, Poisson count model, live predictor. */

'use strict';

/* ---------------------------------------------------------------- utils */

const C = {
  teal: '#35d0ba', amber: '#f5a524', red: '#ff5f5f', blue: '#5b9dff',
  violet: '#a78bfa', line: '#1e2a3a', line2: '#2a3a4f',
  muted: '#7d8fa6', dim: '#55677d', text: '#dde7f3', bg: '#0c1119'
};
const MONO = '11px ui-monospace, "SF Mono", Menlo, monospace';
const MONO_SM = '10px ui-monospace, "SF Mono", Menlo, monospace';

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rnd) {
  let u = 0, v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const sigmoid = z => 1 / (1 + Math.exp(-z));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const logit = p => Math.log(p / (1 - p));
const pct = p => (p * 100).toFixed(1) + '%';
const f2 = x => x.toFixed(2);

function setupCanvas(cv, h) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(240, cv.parentElement.clientWidth);
  cv.style.height = h + 'px';
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function axis(ctx, x0, y0, x1, y1) {
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); ctx.lineTo(x1, y1);
  ctx.stroke();
}

function label(ctx, text, x, y, color, align, font) {
  ctx.fillStyle = color || C.dim;
  ctx.font = font || MONO_SM;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

/* ---------------------------------------------------------------- data */

const FEATS = [
  { key: 'rhr',   label: 'Resting HR',    short: 'RHR',   unit: 'σ', min: -2, max: 4,  step: 0.1 },
  { key: 'temp',  label: 'Wrist temp',    short: 'Temp',  unit: 'σ', min: -2, max: 3,  step: 0.1 },
  { key: 'hrv',   label: 'HRV drop',      short: 'HRV',   unit: 'σ', min: -3, max: 2,  step: 0.1 },
  { key: 'resp',  label: 'Resp rate',     short: 'Resp',  unit: 'σ', min: -2, max: 3,  step: 0.1 },
  { key: 'sleep', label: 'Sleep debt',    short: 'Sleep', unit: 'h', min: 0,  max: 4,  step: 0.1 }
];

const TRUE_W = { rhr: 0.9, temp: 1.2, hrv: 0.75, resp: 0.55, sleep: 0.3 };
const TRUE_B = -2.6;
const N_TOTAL = 300;
const N_TEST = 60;

function makeData() {
  const rnd = mulberry32(20261202);
  const rows = [];
  for (let i = 0; i < N_TOTAL; i++) {
    const x = {
      rhr: gauss(rnd) * 1.0,
      temp: gauss(rnd) * 0.85,
      hrv: gauss(rnd) * 0.9,
      resp: gauss(rnd) * 0.8,
      sleep: Math.abs(gauss(rnd)) * 0.9
    };
    let z = TRUE_B;
    for (const f of FEATS) z += TRUE_W[f.key] * x[f.key];
    // unobserved stressor: the part of illness the wearable never sees
    z += gauss(rnd) * 1.0;
    const y = rnd() < sigmoid(z) ? 1 : 0;
    rows.push({ x, y });
  }
  // seeded shuffle, then split
  const r2 = mulberry32(777);
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(r2() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return { train: rows.slice(0, N_TOTAL - N_TEST), test: rows.slice(N_TOTAL - N_TEST) };
}

/* ---------------------------------------------------------------- model */

function trainLogistic(rows, keys, opts) {
  const o = Object.assign({ iters: 600, lr: 0.4, l2: 0.02 }, opts || {});
  const d = keys.length;
  const w = new Array(d).fill(0);
  let b = 0;
  const n = rows.length;
  const pos = rows.reduce((s, r) => s + r.y, 0);
  b = logit(clamp(pos / n, 0.02, 0.98));
  const loss = [];

  for (let it = 0; it < o.iters; it++) {
    const gw = new Array(d).fill(0);
    let gb = 0, L = 0;
    for (const r of rows) {
      let z = b;
      for (let k = 0; k < d; k++) z += w[k] * r.x[keys[k]];
      const p = sigmoid(z);
      const e = p - r.y;
      for (let k = 0; k < d; k++) gw[k] += e * r.x[keys[k]];
      gb += e;
      L += -(r.y * Math.log(p + 1e-12) + (1 - r.y) * Math.log(1 - p + 1e-12));
    }
    for (let k = 0; k < d; k++) {
      gw[k] = gw[k] / n + o.l2 * w[k];
      w[k] -= o.lr * gw[k];
    }
    b -= o.lr * (gb / n);
    L = L / n + 0.5 * o.l2 * w.reduce((s, v) => s + v * v, 0);
    loss.push(L);
  }
  return { w, b, keys, loss };
}

function predict(m, x) {
  let z = m.b;
  for (let k = 0; k < m.keys.length; k++) z += m.w[k] * x[m.keys[k]];
  return sigmoid(z);
}

function auroc(pairs) {
  const pos = pairs.filter(p => p.y === 1);
  const neg = pairs.filter(p => p.y === 0);
  if (!pos.length || !neg.length) return NaN;
  let s = 0;
  for (const p of pos) for (const q of neg) {
    s += p.p > q.p ? 1 : (p.p === q.p ? 0.5 : 0);
  }
  return s / (pos.length * neg.length);
}

function auprc(pairs) {
  const sorted = pairs.slice().sort((a, b) => b.p - a.p);
  const total = sorted.reduce((s, r) => s + r.y, 0);
  if (!total) return NaN;
  let tp = 0, fp = 0, ap = 0, prevRecall = 0;
  for (const r of sorted) {
    if (r.y === 1) tp++; else fp++;
    const recall = tp / total;
    const precision = tp / (tp + fp);
    ap += (recall - prevRecall) * precision;
    prevRecall = recall;
  }
  return ap;
}

const brier = pairs => pairs.reduce((s, r) => s + (r.p - r.y) ** 2, 0) / pairs.length;

function quantile(arr, q) {
  const a = arr.slice().sort((x, y) => x - y);
  const i = clamp((a.length - 1) * q, 0, a.length - 1);
  const lo = Math.floor(i), hi = Math.ceil(i);
  return a[lo] + (a[hi] - a[lo]) * (i - lo);
}

/* ---------------------------------------------------------------- state */

const S = {
  step: 0,
  unlocked: 0,
  data: null,
  model: null,
  w1: 0,
  gd: null,
  gdAnim: null,
  feats: { rhr: true, temp: true, hrv: true, resp: true, sleep: true },
  evaluated: false,
  lam: 2.2,
  lamTouched: false,
  live: { rhr: 0.6, temp: 0.4, hrv: 0.3, resp: 0.2, sleep: 0.6 },
  conformal: 0.2
};

const activeKeys = () => FEATS.filter(f => S.feats[f.key]).map(f => f.key);

/* ---------------------------------------------------------------- step 1 */

function renderDots() {
  const cv = document.getElementById('dotCanvas');
  const { ctx, w, h } = setupCanvas(cv, 150);
  const rows = S.data.train.concat(S.data.test);
  const cols = 30, pad = 6;
  const cw = (w - pad * 2) / cols;
  const ch = Math.min(cw, (h - pad * 2) / Math.ceil(rows.length / cols));
  const r = Math.max(1.6, Math.min(cw, ch) * 0.3);

  rows.forEach((row, i) => {
    const cx = pad + (i % cols) * cw + cw / 2;
    const cy = pad + Math.floor(i / cols) * ch + ch / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = row.y ? C.red : 'rgba(53,208,186,0.42)';
    ctx.fill();
    if (row.y) {
      ctx.strokeStyle = 'rgba(255,95,95,0.35)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  });
}

function revealPrior() {
  const all = S.data.train.concat(S.data.test);
  const pos = all.reduce((s, r) => s + r.y, 0);
  const p = pos / all.length;
  document.getElementById('priorNum').textContent = pct(p);
  document.getElementById('priorBar').style.width = (p * 100).toFixed(1) + '%';
  document.getElementById('priorFrac').textContent = pos + ' onset days out of ' + all.length;
  document.getElementById('chipPrev').textContent = pct(p);
  document.getElementById('revealPrior').disabled = true;
  unlock(0);
}

/* ---------------------------------------------------------------- step 2 */

function llSingle(w) {
  const b = logit(clamp(S.data.train.reduce((s, r) => s + r.y, 0) / S.data.train.length, 0.02, 0.98));
  let L = 0;
  for (const r of S.data.train) {
    const p = sigmoid(b + w * r.x.rhr);
    L += r.y * Math.log(p + 1e-12) + (1 - r.y) * Math.log(1 - p + 1e-12);
  }
  return L;
}

function renderSigmoid() {
  const cv = document.getElementById('sigCanvas');
  const { ctx, w, h } = setupCanvas(cv, 210);
  const padL = 42, padR = 14, padT = 14, padB = 26;
  const x0 = padL, x1 = w - padR, y0 = h - padB, y1 = padT;
  const xmin = -3, xmax = 4;
  const X = v => x0 + (v - xmin) / (xmax - xmin) * (x1 - x0);
  const Y = p => y0 - p * (y0 - y1);

  // grid
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  for (let g = 0; g <= 1.0001; g += 0.25) {
    ctx.beginPath(); ctx.moveTo(x0, Y(g)); ctx.lineTo(x1, Y(g)); ctx.stroke();
    label(ctx, (g * 100).toFixed(0) + '%', x0 - 8, Y(g), C.dim, 'right');
  }
  for (let v = -2; v <= 4; v += 2) {
    label(ctx, (v > 0 ? '+' : '') + v + 'σ', X(v), y0 + 12, C.dim, 'center');
  }
  axis(ctx, x0, y0, x1, y1);

  // points, jittered vertically by label
  const rows = S.data.train;
  rows.forEach(r => {
    const jx = (Math.sin(r.x.rhr * 91.7) * 0.5) * 0.16;
    const py = r.y ? Y(0.93) - 4 : Y(0.07) + 4;
    ctx.beginPath();
    ctx.arc(X(r.x.rhr) + jx * 10, py, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = r.y ? 'rgba(255,95,95,0.75)' : 'rgba(53,208,186,0.5)';
    ctx.fill();
  });

  // curve
  const b = logit(clamp(rows.reduce((s, r) => s + r.y, 0) / rows.length, 0.02, 0.98));
  ctx.beginPath();
  for (let i = 0; i <= 160; i++) {
    const v = xmin + (xmax - xmin) * i / 160;
    const p = sigmoid(b + S.w1 * v);
    const px = X(v), py = Y(p);
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.strokeStyle = C.blue;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // probe
  const pz = 2.2;
  const pp = sigmoid(b + S.w1 * pz);
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = 'rgba(245,165,36,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(X(pz), y0); ctx.lineTo(X(pz), Y(pp)); ctx.lineTo(x0, Y(pp)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(X(pz), Y(pp), 4.5, 0, Math.PI * 2);
  ctx.fillStyle = C.amber; ctx.fill();

  document.getElementById('probeP').textContent = pct(pp);
  document.getElementById('probeLL').textContent = llSingle(S.w1).toFixed(1);
  document.getElementById('wVal').textContent = f2(S.w1);
  document.getElementById('wNote').textContent = 'w = ' + f2(S.w1);
}

function snapWeight() {
  let best = -Infinity, bw = 0;
  for (let wv = -0.5; wv <= 3.0001; wv += 0.01) {
    const L = llSingle(wv);
    if (L > best) { best = L; bw = wv; }
  }
  const start = S.w1, t0 = performance.now(), dur = 520;
  const slider = document.getElementById('wSlider');
  function tick(t) {
    const k = clamp((t - t0) / dur, 0, 1);
    const e = 1 - Math.pow(1 - k, 3);
    S.w1 = start + (bw - start) * e;
    slider.value = S.w1;
    renderSigmoid();
    if (k < 1) requestAnimationFrame(tick);
    else { S.w1 = bw; slider.value = bw; renderSigmoid(); unlock(1); }
  }
  requestAnimationFrame(tick);
}

/* ---------------------------------------------------------------- step 3 */

function renderLoss(progress) {
  const cv = document.getElementById('lossCanvas');
  const { ctx, w, h } = setupCanvas(cv, 190);
  const padL = 46, padR = 14, padT = 14, padB = 26;
  const x0 = padL, x1 = w - padR, y0 = h - padB, y1 = padT;
  const loss = S.gd ? S.gd.loss : [];
  const n = loss.length || 1;
  const lmax = loss.length ? Math.max(...loss) : 1;
  const lmin = loss.length ? Math.min(...loss) : 0;
  const span = Math.max(1e-6, lmax - lmin);

  const X = i => x0 + (i / Math.max(1, n - 1)) * (x1 - x0);
  const Y = v => y0 - ((v - lmin) / span) * (y0 - y1) * 0.92 - 6;

  ctx.strokeStyle = C.line;
  for (let g = 0; g <= 4; g++) {
    const yy = y1 + (y0 - y1) * g / 4;
    ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x1, yy); ctx.stroke();
    label(ctx, (lmin + span * (1 - g / 4)).toFixed(3), x0 - 8, yy, C.dim, 'right');
  }
  axis(ctx, x0, y0, x1, y1);
  label(ctx, 'iteration', (x0 + x1) / 2, y0 + 14, C.dim, 'center');

  if (!loss.length) {
    label(ctx, 'press run to start', (x0 + x1) / 2, (y0 + y1) / 2, C.dim, 'center', MONO);
    return;
  }

  const upto = Math.max(2, Math.floor(n * progress));
  ctx.beginPath();
  for (let i = 0; i < upto; i++) {
    const px = X(i), py = Y(loss[i]);
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.strokeStyle = C.teal;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.lineTo(X(upto - 1), y0); ctx.lineTo(X(0), y0); ctx.closePath();
  const g = ctx.createLinearGradient(0, y1, 0, y0);
  g.addColorStop(0, 'rgba(53,208,186,0.22)');
  g.addColorStop(1, 'rgba(53,208,186,0)');
  ctx.fillStyle = g; ctx.fill();

  ctx.beginPath();
  ctx.arc(X(upto - 1), Y(loss[upto - 1]), 3.5, 0, Math.PI * 2);
  ctx.fillStyle = C.teal; ctx.fill();
}

function renderWeights() {
  const tbody = document.querySelector('#wtable tbody');
  const m = S.gd;
  tbody.innerHTML = '';
  const keys = m ? m.keys : FEATS.map(f => f.key);
  keys.forEach((k, i) => {
    const f = FEATS.find(x => x.key === k);
    const val = m ? f2(m.w[i]) : '—';
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td>' + f.label + '</td>' +
      '<td class="n" style="color:' + (m ? C.teal : C.dim) + '">' + val + '</td>' +
      '<td class="n" style="color:' + C.dim + '">' + f2(TRUE_W[k]) + '</td>';
    tbody.appendChild(tr);
  });
  const tr = document.createElement('tr');
  tr.innerHTML = '<td style="color:' + C.muted + '">intercept</td>' +
    '<td class="n" style="color:' + (m ? C.teal : C.dim) + '">' + (m ? f2(m.b) : '—') + '</td>' +
    '<td class="n" style="color:' + C.dim + '">' + f2(TRUE_B) + '</td>';
  tbody.appendChild(tr);
}

function runGd() {
  if (S.gdAnim) cancelAnimationFrame(S.gdAnim);
  const keys = FEATS.map(f => f.key);
  S.gd = trainLogistic(S.data.train, keys);
  document.getElementById('runGd').disabled = true;
  document.getElementById('gdNote').textContent = 'training…';
  const t0 = performance.now(), dur = 1100;
  function tick(t) {
    const k = clamp((t - t0) / dur, 0, 1);
    const e = 1 - Math.pow(1 - k, 2.2);
    renderLoss(e);
    renderWeights();
    if (k < 1) S.gdAnim = requestAnimationFrame(tick);
    else {
      S.gdAnim = null;
      renderLoss(1);
      document.getElementById('gdNote').textContent =
        'final loss ' + S.gd.loss[S.gd.loss.length - 1].toFixed(4) + ' · 600 iters';
      document.getElementById('runGd').disabled = false;
      S.model = S.gd;
      unlock(2);
    }
  }
  S.gdAnim = requestAnimationFrame(tick);
}

function resetGd() {
  if (S.gdAnim) cancelAnimationFrame(S.gdAnim);
  S.gdAnim = null;
  S.gd = null;
  document.getElementById('gdNote').textContent = 'not started';
  document.getElementById('runGd').disabled = false;
  renderLoss(0);
  renderWeights();
}

/* ---------------------------------------------------------------- step 4 */

function buildToggles() {
  const box = document.getElementById('featToggles');
  box.innerHTML = '';
  FEATS.forEach(f => {
    const el = document.createElement('button');
    el.className = 'toggle on';
    el.dataset.key = f.key;
    el.innerHTML = '<span class="dot"></span>' + f.label;
    el.addEventListener('click', () => {
      const on = activeKeys();
      if (S.feats[f.key] && on.length === 1) return; // keep at least one
      S.feats[f.key] = !S.feats[f.key];
      el.classList.toggle('on', S.feats[f.key]);
      document.getElementById('featNote').textContent = activeKeys().length + ' of 5';
      S.evaluated = false;
      document.getElementById('metricNote').textContent = 'stale — re-evaluate';
      refit();
    });
    box.appendChild(el);
  });
}

function refit() {
  S.model = trainLogistic(S.data.train, activeKeys());
  renderCalibration();
  if (S.evaluated) evaluate();
  renderGauge();
  renderContribs();
}

function currentModel() {
  const keys = activeKeys();
  if (!S.model || S.model.keys.join() !== keys.join()) {
    S.model = trainLogistic(S.data.train, keys);
  }
  return S.model;
}

function calPairs() {
  const m = currentModel();
  return S.data.test.map(r => ({ p: predict(m, r.x), y: r.y }));
}

function renderCalibration() {
  const cv = document.getElementById('calCanvas');
  const { ctx, w, h } = setupCanvas(cv, 200);
  const padL = 40, padR = 14, padT = 14, padB = 26;
  const x0 = padL, x1 = w - padR, y0 = h - padB, y1 = padT;
  const X = v => x0 + v * (x1 - x0);
  const Y = v => y0 - v * (y0 - y1);

  ctx.strokeStyle = C.line;
  for (let g = 0; g <= 1.0001; g += 0.25) {
    ctx.beginPath(); ctx.moveTo(x0, Y(g)); ctx.lineTo(x1, Y(g)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(g), y0); ctx.lineTo(X(g), y1); ctx.stroke();
    label(ctx, (g * 100).toFixed(0) + '%', x0 - 8, Y(g), C.dim, 'right');
    label(ctx, (g * 100).toFixed(0) + '%', X(g), y0 + 12, C.dim, 'center');
  }
  axis(ctx, x0, y0, x1, y1);

  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = C.line2;
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(1), Y(1)); ctx.stroke();
  ctx.setLineDash([]);

  const pairs = calPairs();
  const bins = 5, acc = Array.from({ length: bins }, () => ({ p: 0, y: 0, n: 0 }));
  pairs.forEach(r => {
    const b = clamp(Math.floor(r.p * bins), 0, bins - 1);
    acc[b].p += r.p; acc[b].y += r.y; acc[b].n++;
  });
  const pts = acc.filter(b => b.n > 0).map(b => ({ p: b.p / b.n, y: b.y / b.n, n: b.n }));

  ctx.beginPath();
  pts.forEach((pt, i) => i ? ctx.lineTo(X(pt.p), Y(pt.y)) : ctx.moveTo(X(pt.p), Y(pt.y)));
  ctx.strokeStyle = C.teal;
  ctx.lineWidth = 2;
  ctx.stroke();

  pts.forEach(pt => {
    ctx.beginPath();
    ctx.arc(X(pt.p), Y(pt.y), 3 + Math.min(4, pt.n / 3), 0, Math.PI * 2);
    ctx.fillStyle = C.teal; ctx.fill();
    ctx.strokeStyle = C.bg; ctx.lineWidth = 2; ctx.stroke();
  });

  label(ctx, 'predicted', (x0 + x1) / 2, h - 4, C.dim, 'center');
}

function evaluate() {
  const m = currentModel();
  const pairs = S.data.test.map(r => ({ p: predict(m, r.x), y: r.y }));
  const events = pairs.reduce((s, r) => s + r.y, 0);
  const keys = m.keys;

  const a = auroc(pairs), ap = auprc(pairs), br = brier(pairs);
  document.getElementById('mAuroc').textContent = isNaN(a) ? '—' : a.toFixed(3);
  document.getElementById('mAuprc').textContent = isNaN(ap) ? '—' : ap.toFixed(3);
  document.getElementById('mBrier').textContent = br.toFixed(3);
  document.getElementById('mEvents').textContent = events + ' / ' + pairs.length;
  document.getElementById('metricNote').textContent = keys.length + ' features · n=' + pairs.length;

  S.conformal = quantile(pairs.map(r => Math.abs(r.y - r.p)), 0.8);
  S.evaluated = true;
  unlock(3);
}

/* ---------------------------------------------------------------- step 5 */

function poissonPmf(lam, k) {
  let lp = -lam + k * Math.log(lam);
  for (let i = 2; i <= k; i++) lp -= Math.log(i);
  return Math.exp(lp);
}

function renderPoisson() {
  const cv = document.getElementById('poisCanvas');
  const { ctx, w, h } = setupCanvas(cv, 200);
  const padL = 40, padR = 14, padT = 14, padB = 26;
  const x0 = padL, x1 = w - padR, y0 = h - padB, y1 = padT;
  const kmax = 12;
  const pmf = Array.from({ length: kmax + 1 }, (_, k) => poissonPmf(S.lam, k));
  const pmax = Math.max(...pmf);
  const bw = (x1 - x0) / (kmax + 1);
  const Y = v => y0 - (v / pmax) * (y0 - y1) * 0.9;

  ctx.strokeStyle = C.line;
  for (let g = 0; g <= 4; g++) {
    const yy = y1 + (y0 - y1) * g / 4;
    ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x1, yy); ctx.stroke();
    label(ctx, (pmax * (1 - g / 4) * 100).toFixed(0) + '%', x0 - 8, yy, C.dim, 'right');
  }
  axis(ctx, x0, y0, x1, y1);

  pmf.forEach((p, k) => {
    const bx = x0 + k * bw + bw * 0.18;
    const bwidth = bw * 0.64;
    const bh = Math.max(1, y0 - Y(p));
    const g = ctx.createLinearGradient(0, Y(p), 0, y0);
    g.addColorStop(0, k >= 3 ? C.amber : C.teal);
    g.addColorStop(1, k >= 3 ? 'rgba(245,165,36,0.18)' : 'rgba(53,208,186,0.18)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, Y(p), bwidth, bh, 2) : ctx.rect(bx, Y(p), bwidth, bh);
    ctx.fill();
    label(ctx, String(k), bx + bwidth / 2, y0 + 12, C.dim, 'center');
  });
  label(ctx, 'episodes in 30 days', (x0 + x1) / 2, h - 4, C.dim, 'center');

  const p1 = 1 - pmf[0];
  const p3 = 1 - pmf.slice(0, 3).reduce((s, v) => s + v, 0);
  let mode = 0;
  pmf.forEach((v, k) => { if (v > pmf[mode]) mode = k; });
  document.getElementById('p1').textContent = pct(p1);
  document.getElementById('p3').textContent = pct(p3);
  document.getElementById('pmode').textContent = mode + ' days';
  document.getElementById('pday').textContent = pct(S.lam / 30);
  document.getElementById('lamVal').textContent = S.lam.toFixed(1);
  document.getElementById('lamNote').textContent = 'λ = ' + S.lam.toFixed(1);
}

/* ---------------------------------------------------------------- step 6 */

function buildLiveFields() {
  const box = document.getElementById('liveFields');
  box.innerHTML = '';
  FEATS.forEach(f => {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    wrap.innerHTML =
      '<label for="live-' + f.key + '">' + f.label + ' <span class="val" id="livev-' + f.key + '"></span></label>' +
      '<input type="range" id="live-' + f.key + '" min="' + f.min + '" max="' + f.max +
      '" step="' + f.step + '" value="' + S.live[f.key] + '" />';
    box.appendChild(wrap);
    const inp = wrap.querySelector('input');
    inp.addEventListener('input', () => {
      S.live[f.key] = parseFloat(inp.value);
      renderGauge();
      renderContribs();
    });
  });
  syncLiveLabels();
}

function syncLiveLabels() {
  FEATS.forEach(f => {
    const el = document.getElementById('livev-' + f.key);
    if (el) el.textContent = (S.live[f.key] >= 0 ? '+' : '') + S.live[f.key].toFixed(1) + f.unit;
  });
}

function liveModel() {
  const m = currentModel();
  return { m, p: predict(m, S.live) };
}

function renderGauge() {
  const cv = document.getElementById('gaugeCanvas');
  if (!cv) return;
  const { ctx, w, h } = setupCanvas(cv, 170);
  const { p } = liveModel();
  const cx = w / 2, cy = h - 18, r = Math.min(w / 2 - 16, h - 44);
  const a0 = Math.PI, a1 = 2 * Math.PI;

  ctx.lineCap = 'round';
  ctx.lineWidth = 12;
  ctx.strokeStyle = C.line;
  ctx.beginPath(); ctx.arc(cx, cy, r, a0, a1); ctx.stroke();

  const grad = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
  grad.addColorStop(0, C.teal);
  grad.addColorStop(0.55, C.amber);
  grad.addColorStop(1, C.red);
  ctx.strokeStyle = grad;
  ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + (a1 - a0) * clamp(p, 0.001, 0.999)); ctx.stroke();

  ctx.lineCap = 'butt';
  ctx.fillStyle = C.text;
  ctx.font = '600 30px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(pct(p), cx, cy - 6);

  ctx.font = MONO_SM;
  ctx.fillStyle = C.dim;
  ctx.fillText('0%', cx - r, cy + 14);
  ctx.fillText('100%', cx + r, cy + 14);

  document.getElementById('liveP').textContent = pct(p);
  const lo = clamp(p - S.conformal, 0, 1), hi = clamp(p + S.conformal, 0, 1);
  document.getElementById('liveCI').textContent = pct(lo) + ' – ' + pct(hi);
  document.getElementById('riskNote').textContent =
    p < 0.15 ? 'baseline range' : p < 0.35 ? 'watch' : p < 0.6 ? 'elevated' : 'high strain';
  document.getElementById('riskNote').style.color =
    p < 0.15 ? C.teal : p < 0.35 ? C.muted : p < 0.6 ? C.amber : C.red;
  syncLiveLabels();
}

function renderContribs() {
  const box = document.getElementById('contribs');
  if (!box) return;
  const { m } = liveModel();
  const items = m.keys.map((k, i) => ({
    k, v: m.w[i] * S.live[k], w: m.w[i]
  }));
  const maxAbs = Math.max(0.4, ...items.map(it => Math.abs(it.v)));
  box.innerHTML = '';
  items.sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).forEach(it => {
    const f = FEATS.find(x => x.key === it.k);
    const frac = Math.abs(it.v) / maxAbs;
    const row = document.createElement('div');
    row.className = 'contrib-row';
    const color = it.v >= 0 ? C.red : C.teal;
    row.innerHTML =
      '<span style="color:' + C.muted + '">' + f.short + '</span>' +
      '<span class="contrib-track"><i style="left:50%;width:' + (frac * 50).toFixed(1) + '%;' +
      'background:' + color + ';' + (it.v < 0 ? 'transform:translateX(-100%);' : '') + '"></i></span>' +
      '<span style="text-align:right;color:' + color + '">' + (it.v >= 0 ? '+' : '') + it.v.toFixed(2) + '</span>';
    box.appendChild(row);
  });
}

/* ---------------------------------------------------------------- nav */

function unlock(i) {
  if (i + 1 > S.unlocked) S.unlocked = i + 1;
  const gate = document.getElementById('gate' + i);
  const msg = document.getElementById('gate' + i + 'msg');
  const next = document.getElementById('next' + i);
  if (gate) gate.classList.add('ready');
  if (next) next.disabled = false;
  if (msg && !gate.dataset.done) {
    gate.dataset.done = '1';
    msg.innerHTML = '<b>Unlocked.</b> ' + msg.textContent.replace(/^Locked:\s*/, '');
  }
  const item = document.querySelector('.rail-item[data-step="' + (i + 1) + '"]');
  if (item) item.classList.add('open');
  const cur = document.querySelector('.rail-item[data-step="' + i + '"]');
  if (cur) cur.classList.add('done');
}

function go(i) {
  if (i > S.unlocked) return;
  S.step = i;
  document.querySelectorAll('.step').forEach((el, k) => el.classList.toggle('on', k === i));
  document.querySelectorAll('.rail-item').forEach(el => {
    const k = +el.dataset.step;
    el.classList.toggle('active', k === i);
    el.classList.toggle('open', k <= S.unlocked);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  render();
}

function render() {
  switch (S.step) {
    case 0: renderDots(); break;
    case 1: renderSigmoid(); break;
    case 2: renderLoss(S.gd ? 1 : 0); renderWeights(); break;
    case 3: renderCalibration(); break;
    case 4: renderPoisson(); break;
    case 5: renderGauge(); renderContribs(); break;
  }
}

/* ---------------------------------------------------------------- boot */

function boot() {
  S.data = makeData();
  const all = S.data.train.concat(S.data.test);
  const pos = all.reduce((s, r) => s + r.y, 0);
  document.getElementById('chipN').textContent = all.length;
  document.getElementById('chipTest').textContent = S.data.test.length;
  document.getElementById('dotNote').textContent = all.length + ' subject-days · ' + pos + ' onset';

  buildToggles();
  buildLiveFields();
  refit();
  renderDots();
  renderSigmoid();
  renderLoss(0);
  renderWeights();
  renderCalibration();
  renderPoisson();
  renderGauge();
  renderContribs();

  document.getElementById('revealPrior').addEventListener('click', revealPrior);

  const wSlider = document.getElementById('wSlider');
  wSlider.addEventListener('input', () => {
    S.w1 = parseFloat(wSlider.value);
    renderSigmoid();
  });
  document.getElementById('snapBtn').addEventListener('click', snapWeight);

  document.getElementById('runGd').addEventListener('click', runGd);
  document.getElementById('resetGd').addEventListener('click', resetGd);

  document.getElementById('evalBtn').addEventListener('click', () => {
    evaluate();
    renderCalibration();
  });

  const lam = document.getElementById('lamSlider');
  lam.addEventListener('input', () => {
    S.lam = parseFloat(lam.value);
    renderPoisson();
    if (!S.lamTouched) { S.lamTouched = true; unlock(4); }
  });

  document.querySelectorAll('.rail-item').forEach(el => {
    el.addEventListener('click', () => go(+el.dataset.step));
  });

  for (let i = 0; i < 5; i++) {
    const btn = document.getElementById('next' + i);
    if (btn) btn.addEventListener('click', () => go(i + 1));
  }

  document.getElementById('restart').addEventListener('click', () => {
    S.unlocked = 0;
    document.querySelectorAll('.rail-item').forEach(el => {
      el.classList.remove('done', 'open', 'active');
    });
    document.querySelector('.rail-item[data-step="0"]').classList.add('open', 'active');
    go(0);
  });

  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(render, 120);
  });
}

document.addEventListener('DOMContentLoaded', boot);
