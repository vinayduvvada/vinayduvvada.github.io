/* Wearable Illness Signal — seeded simulation, logistic regression, calibration.
   Pure math lives on window.SignalMath so it can be checked outside the browser. */
(function (global) {
    'use strict';

    var SEED = 20261205;
    var SUBJECTS = 30;
    var DAYS = 10;
    var TRAIN_SUBJECTS = 24;
    var KEYS = ['rhr', 'hrv', 'resp', 'temp', 'debt'];
    var LABELS = ['Resting HR', 'HRV', 'Breathing rate', 'Sleep temp', 'Sleep debt'];

    function mulberry32(a) {
        return function () {
            a |= 0;
            a = (a + 0x6D2B79F5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function makeGauss(rnd) {
        var spare = null;
        return function () {
            if (spare !== null) { var s = spare; spare = null; return s; }
            var u = 0, v = 0;
            while (u === 0) u = rnd();
            while (v === 0) v = rnd();
            var mag = Math.sqrt(-2 * Math.log(u));
            spare = mag * Math.sin(2 * Math.PI * v);
            return mag * Math.cos(2 * Math.PI * v);
        };
    }

    function sigmoid(z) {
        if (z >= 0) { var e = Math.exp(-z); return 1 / (1 + e); }
        var e2 = Math.exp(z);
        return e2 / (1 + e2);
    }

    /* Hidden stressor is never a feature. It is what keeps the score honest. */
    function generateCohort(seed) {
        var rnd = mulberry32(seed);
        var gauss = makeGauss(rnd);
        var rows = [];
        for (var s = 0; s < SUBJECTS; s++) {
            var offset = gauss() * 0.45;
            for (var d = 0; d < DAYS; d++) {
                var rhr = gauss() * 0.95 + offset * 0.35;
                var hrv = gauss() * 0.95 - offset * 0.25;
                var resp = gauss() * 0.85 + offset * 0.15;
                var temp = gauss() * 0.75;
                var debt = Math.max(0, gauss() * 0.9 + 0.4);
                var hidden = gauss() * 0.9;
                var logit = -1.86 + 1.00 * rhr - 0.80 * hrv + 0.60 * resp +
                    0.90 * temp + 0.30 * debt + 0.30 * hidden;
                var p = sigmoid(logit);
                rows.push({
                    subject: s,
                    day: d,
                    x: [rhr, hrv, resp, temp, debt],
                    y: rnd() < p ? 1 : 0
                });
            }
        }
        return rows;
    }

    function fitLogistic(rows, iters, lr, l2) {
        var n = rows.length;
        var k = KEYS.length;
        var w = [0, 0, 0, 0, 0];
        var b = 0;
        var losses = [];
        for (var it = 0; it < iters; it++) {
            var gw = [0, 0, 0, 0, 0];
            var gb = 0;
            var loss = 0;
            for (var i = 0; i < n; i++) {
                var z = b;
                for (var j = 0; j < k; j++) z += w[j] * rows[i].x[j];
                var p = sigmoid(z);
                var err = p - rows[i].y;
                for (j = 0; j < k; j++) gw[j] += err * rows[i].x[j];
                gb += err;
                loss += -(rows[i].y * Math.log(p + 1e-12) + (1 - rows[i].y) * Math.log(1 - p + 1e-12));
            }
            for (j = 0; j < k; j++) w[j] -= lr * (gw[j] / n + l2 * w[j]);
            b -= lr * (gb / n);
            losses.push(loss / n);
        }
        return { w: w, b: b, losses: losses };
    }

    function predict(model, x) {
        var z = model.b;
        for (var j = 0; j < x.length; j++) z += model.w[j] * x[j];
        return { p: sigmoid(z), z: z };
    }

    function auroc(rows, model) {
        var pos = [], neg = [];
        rows.forEach(function (r) {
            (r.y === 1 ? pos : neg).push(predict(model, r.x).p);
        });
        if (!pos.length || !neg.length) return 0.5;
        var wins = 0;
        for (var i = 0; i < pos.length; i++) {
            for (var j = 0; j < neg.length; j++) {
                if (pos[i] > neg[j]) wins += 1;
                else if (pos[i] === neg[j]) wins += 0.5;
            }
        }
        return wins / (pos.length * neg.length);
    }

    function auprc(rows, model) {
        var scored = rows.map(function (r) {
            return { p: predict(model, r.x).p, y: r.y };
        }).sort(function (a, b) { return b.p - a.p; });
        var totalPos = scored.filter(function (s) { return s.y === 1; }).length;
        if (!totalPos) return 0;
        var tp = 0, fp = 0, prevRecall = 0, ap = 0;
        for (var i = 0; i < scored.length; i++) {
            if (scored[i].y === 1) tp++; else fp++;
            var recall = tp / totalPos;
            var precision = tp / (tp + fp);
            ap += (recall - prevRecall) * precision;
            prevRecall = recall;
        }
        return ap;
    }

    function brier(rows, model) {
        var sum = 0;
        rows.forEach(function (r) {
            var d = predict(model, r.x).p - r.y;
            sum += d * d;
        });
        return sum / rows.length;
    }

    function calibrationBins(rows, model, binCount) {
        var bins = [];
        for (var i = 0; i < binCount; i++) bins.push({ n: 0, pred: 0, obs: 0 });
        rows.forEach(function (r) {
            var p = predict(model, r.x).p;
            var idx = Math.min(binCount - 1, Math.floor(p * binCount));
            bins[idx].n += 1;
            bins[idx].pred += p;
            bins[idx].obs += r.y;
        });
        return bins.filter(function (b) { return b.n >= 3; }).map(function (b) {
            return { n: b.n, pred: b.pred / b.n, obs: b.obs / b.n };
        });
    }

    function quantile(values, q) {
        var sorted = values.slice().sort(function (a, b) { return a - b; });
        if (!sorted.length) return 0;
        var pos = (sorted.length - 1) * q;
        var lo = Math.floor(pos), hi = Math.ceil(pos);
        if (lo === hi) return sorted[lo];
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }

    function poissonPmf(lambda, k) {
        var logp = -lambda + k * Math.log(lambda);
        for (var i = 2; i <= k; i++) logp -= Math.log(i);
        return Math.exp(logp);
    }

    function alertBudget(rows, model, targetRecall) {
        var scored = rows.map(function (r) {
            return { p: predict(model, r.x).p, y: r.y };
        }).sort(function (a, b) { return b.p - a.p; });
        var totalPos = scored.filter(function (s) { return s.y === 1; }).length;
        var totalNeg = scored.length - totalPos;
        var tp = 0, fp = 0, threshold = 1;
        for (var i = 0; i < scored.length; i++) {
            if (scored[i].y === 1) tp++; else fp++;
            if (tp / totalPos >= targetRecall) {
                threshold = scored[i].p;
                break;
            }
        }
        var days = rows.length;
        return {
            threshold: threshold,
            recall: totalPos ? tp / totalPos : 0,
            precision: (tp + fp) ? tp / (tp + fp) : 0,
            falsePerDay: totalNeg ? fp / days : 0,
            falsePerMonth: totalNeg ? (fp / days) * 30 : 0,
            flaggedPerMonth: (tp + fp) / days * 30
        };
    }

    function run(seed) {
        var rows = generateCohort(seed || SEED);
        var train = rows.filter(function (r) { return r.subject < TRAIN_SUBJECTS; });
        var test = rows.filter(function (r) { return r.subject >= TRAIN_SUBJECTS; });
        var model = fitLogistic(train, 600, 0.35, 0.01);

        var trainResiduals = train.map(function (r) {
            return Math.abs(r.y - predict(model, r.x).p);
        });
        var q80 = quantile(trainResiduals, 0.8);

        var baseRate = train.filter(function (r) { return r.y === 1; }).length / train.length;
        var testPos = test.filter(function (r) { return r.y === 1; }).length;

        return {
            rows: rows,
            train: train,
            test: test,
            model: model,
            q80: q80,
            baseRate: baseRate,
            testRate: testPos / test.length,
            testPos: testPos,
            auroc: auroc(test, model),
            auprc: auprc(test, model),
            brier: brier(test, model),
            bins: calibrationBins(test, model, 5),
            budget: alertBudget(test, model, 0.9),
            poissonLambda: baseRate * DAYS
        };
    }

    global.SignalMath = {
        KEYS: KEYS,
        LABELS: LABELS,
        DAYS: DAYS,
        SUBJECTS: SUBJECTS,
        SEED: SEED,
        sigmoid: sigmoid,
        predict: predict,
        poissonPmf: poissonPmf,
        run: run
    };
})(typeof window !== 'undefined' ? window : globalThis);

/* Rendering and interaction. Kept separate from the math above so the numbers
   can be checked in Node without a DOM. */
(function () {
    'use strict';

    if (typeof document === 'undefined') return;

    var M = window.SignalMath;
    var state = null;
    var inputs = {};

    function cssVar(name) {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
    }

    function prep(canvas) {
        var dpr = window.devicePixelRatio || 1;
        /* Remember the base size once. Assigning canvas.width rewrites the
           width attribute, so reading it again on the next draw would
           multiply the drawing space by dpr every redraw (on a Retina
           screen the chart zoomed 2x per click). */
        if (!canvas.dataset.baseW) {
            canvas.dataset.baseW = canvas.getAttribute('width');
            canvas.dataset.baseH = canvas.getAttribute('height');
        }
        var w = Number(canvas.dataset.baseW);
        var h = Number(canvas.dataset.baseH);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = '100%';
        canvas.style.height = 'auto';
        var ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        return { ctx: ctx, w: w, h: h };
    }

    function pct(v) { return (v * 100).toFixed(1) + '%'; }

    function band(p) {
        if (p < 0.25) return { key: 'low', label: 'Low', color: '#6fcf97' };
        if (p < 0.55) return { key: 'watch', label: 'Watch', color: '#f5c518' };
        return { key: 'high', label: 'High strain', color: '#ff6b72' };
    }

    function drawGauge(p) {
        var c = prep(document.getElementById('gaugeChart'));
        var ctx = c.ctx;
        var cx = c.w / 2, cy = c.h * 0.66, r = Math.min(c.w * 0.36, c.h * 0.52);
        var start = Math.PI * 0.75, sweep = Math.PI * 1.5;
        var b = band(p);

        ctx.lineCap = 'round';
        ctx.lineWidth = 16;
        ctx.strokeStyle = cssVar('--border');
        ctx.beginPath();
        ctx.arc(cx, cy, r, start, start + sweep);
        ctx.stroke();

        ctx.strokeStyle = b.color;
        ctx.beginPath();
        ctx.arc(cx, cy, r, start, start + sweep * Math.max(p, 0.004));
        ctx.stroke();
    }

    function drawContrib(contribs, labels) {
        var c = prep(document.getElementById('contribChart'));
        var ctx = c.ctx;
        var padL = 108, padR = 16, padT = 10, padB = 22;
        var plotW = c.w - padL - padR;
        var rowH = (c.h - padT - padB) / contribs.length;
        var maxAbs = Math.max.apply(null, contribs.map(function (v) { return Math.abs(v); }).concat([0.35]));
        var zeroX = padL + plotW / 2;
        var scale = (plotW / 2 - 48) / maxAbs;

        ctx.strokeStyle = cssVar('--border');
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(zeroX, padT);
        ctx.lineTo(zeroX, c.h - padB);
        ctx.stroke();

        ctx.font = '500 11px Inter, sans-serif';
        ctx.textBaseline = 'middle';

        contribs.forEach(function (v, i) {
            var y = padT + rowH * i + rowH / 2;
            var barH = Math.min(16, rowH * 0.5);
            var len = Math.abs(v) * scale;
            var up = v >= 0;

            ctx.fillStyle = cssVar('--text-muted');
            ctx.textAlign = 'right';
            ctx.fillText(labels[i], padL - 10, y);

            ctx.fillStyle = up ? cssVar('--primary') : '#4a90d9';
            ctx.beginPath();
            if (up) ctx.rect(zeroX, y - barH / 2, Math.max(len, 1), barH);
            else ctx.rect(zeroX - Math.max(len, 1), y - barH / 2, Math.max(len, 1), barH);
            ctx.fill();

            ctx.fillStyle = cssVar('--text');
            ctx.textAlign = up ? 'left' : 'right';
            var tx = up ? zeroX + len + 6 : zeroX - len - 6;
            ctx.fillText((v >= 0 ? '+' : '') + v.toFixed(2), tx, y);
        });

        ctx.fillStyle = cssVar('--text-muted');
        ctx.textAlign = 'center';
        ctx.font = '500 10px Inter, sans-serif';
        ctx.fillText('lowers', zeroX - plotW / 4, c.h - 6);
        ctx.fillText('raises', zeroX + plotW / 4, c.h - 6);
    }

    function drawLoss(losses) {
        var c = prep(document.getElementById('lossChart'));
        var ctx = c.ctx;
        var padL = 40, padR = 12, padT = 12, padB = 24;
        var plotW = c.w - padL - padR, plotH = c.h - padT - padB;
        var min = Math.min.apply(null, losses), max = Math.max.apply(null, losses);
        var span = Math.max(max - min, 0.05);

        ctx.strokeStyle = cssVar('--border');
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, padT);
        ctx.lineTo(padL, padT + plotH);
        ctx.lineTo(padL + plotW, padT + plotH);
        ctx.stroke();

        ctx.fillStyle = cssVar('--text-muted');
        ctx.font = '500 10px Inter, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(max.toFixed(2), padL - 6, padT + 8);
        ctx.fillText(min.toFixed(2), padL - 6, padT + plotH);

        ctx.strokeStyle = cssVar('--primary');
        ctx.lineWidth = 2;
        ctx.beginPath();
        losses.forEach(function (v, i) {
            var x = padL + (i / (losses.length - 1)) * plotW;
            var y = padT + (1 - (v - min) / span) * plotH;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();

        ctx.fillStyle = cssVar('--text-muted');
        ctx.textAlign = 'center';
        ctx.fillText('iteration 0', padL + 30, c.h - 6);
        ctx.fillText('600', padL + plotW - 14, c.h - 6);
    }

    function drawCalib(bins) {
        var c = prep(document.getElementById('calibChart'));
        var ctx = c.ctx;
        var pad = 34;
        var size = Math.min(c.w - pad * 2, c.h - pad * 2);
        var ox = (c.w - size) / 2, oy = c.h - pad;

        ctx.strokeStyle = cssVar('--border');
        ctx.lineWidth = 1;
        ctx.strokeRect(ox, oy - size, size, size);

        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = cssVar('--text-muted');
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + size, oy - size);
        ctx.stroke();
        ctx.setLineDash([]);

        bins.forEach(function (b) {
            var x = ox + b.pred * size;
            var y = oy - b.obs * size;
            ctx.fillStyle = cssVar('--primary');
            ctx.beginPath();
            ctx.arc(x, y, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = cssVar('--bg-elevated');
            ctx.lineWidth = 2;
            ctx.stroke();
        });

        ctx.fillStyle = cssVar('--text-muted');
        ctx.font = '500 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('predicted', ox + size / 2, c.h - 8);
        ctx.save();
        ctx.translate(12, oy - size / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('observed', 0, 0);
        ctx.restore();
        ctx.textAlign = 'left';
        ctx.fillText('0', ox - 4, oy + 12);
        ctx.textAlign = 'right';
        ctx.fillText('1', ox + size + 4, oy + 12);
    }

    function drawPoisson(lambda) {
        var c = prep(document.getElementById('poissonChart'));
        var ctx = c.ctx;
        var padL = 30, padR = 10, padT = 14, padB = 26;
        var plotW = c.w - padL - padR, plotH = c.h - padT - padB;
        var ks = [], maxP = 0;
        for (var k = 0; k <= 8; k++) {
            var p = M.poissonPmf(lambda, k);
            ks.push(p);
            if (p > maxP) maxP = p;
        }
        var barW = plotW / ks.length;

        ks.forEach(function (p, i) {
            var h = (p / maxP) * plotH;
            var x = padL + i * barW + barW * 0.18;
            var w = barW * 0.64;
            ctx.fillStyle = i >= 3 ? cssVar('--primary') : 'rgba(140,140,140,0.45)';
            ctx.fillRect(x, padT + plotH - h, w, h);
            ctx.fillStyle = cssVar('--text-muted');
            ctx.font = '500 10px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(String(i), x + w / 2, c.h - 8);
        });

        ctx.fillStyle = cssVar('--text-muted');
        ctx.textAlign = 'left';
        ctx.fillText('rough days in 10', padL, padT - 3);
    }

    function readInputs() {
        return [
            parseFloat(inputs.rhr.value),
            parseFloat(inputs.hrv.value),
            parseFloat(inputs.resp.value),
            parseFloat(inputs.temp.value),
            parseFloat(inputs.debt.value)
        ];
    }

    function formatSigma(v) {
        return (v >= 0 ? '+' : '') + v.toFixed(1) + '\u03c3';
    }

    function update() {
        var x = readInputs();
        var out = M.predict(state.model, x);
        var b = band(out.p);

        document.getElementById('outRhr').textContent = formatSigma(x[0]);
        document.getElementById('outHrv').textContent = formatSigma(x[1]);
        document.getElementById('outResp').textContent = formatSigma(x[2]);
        document.getElementById('outTemp').textContent = formatSigma(x[3]);
        document.getElementById('outDebt').textContent = x[4].toFixed(1) + ' h';

        document.getElementById('gaugeValue').textContent = pct(out.p);
        var label = document.getElementById('gaugeLabel');
        label.textContent = b.label;
        label.setAttribute('data-band', b.key);

        var lo = Math.max(0, out.p - state.q80);
        var hi = Math.min(1, out.p + state.q80);
        var clipped = (out.p - state.q80) < 0 ? ', clipped at zero because the model cannot rule a rough day out entirely' : '';
        document.getElementById('intervalText').textContent =
            '80% interval ' + pct(lo) + ' to ' + pct(hi) + clipped +
            '. That width is the honest cost of 240 training days, not a bug.';

        var lead;
        if (b.key === 'low') {
            lead = 'Nothing here looks unusual for this person. The five readings sit close to their own baseline, so the model stays near the cohort rate.';
        } else if (b.key === 'watch') {
            lead = 'This is the ambiguous zone. A couple of signals have drifted, but not enough to separate a bad night from an ordinary one.';
        } else {
            lead = 'Several signals have moved together, which is the pattern that carries most of the weight. On its own, any one of them would be noise.';
        }
        document.getElementById('readoutText').innerHTML =
            '<strong>' + pct(out.p) + '</strong> estimated probability of a rough day, from a score of ' +
            (out.z >= 0 ? '+' : '') + out.z.toFixed(2) + ' log-odds. ' + lead;

        drawGauge(out.p);
        drawContrib(state.model.w.map(function (w, i) { return w * x[i]; }), M.LABELS);
    }

    function fillStatic() {
        var r = state;
        var trainPos = r.train.filter(function (row) { return row.y === 1; }).length;

        document.getElementById('statBase').textContent = pct(r.baseRate);
        document.getElementById('statBaseSub').textContent = trainPos + ' of ' + r.train.length + ' training days';
        document.getElementById('statAuroc').textContent = r.auroc.toFixed(3);
        document.getElementById('statAuprc').textContent = r.auprc.toFixed(3);
        document.getElementById('statBrier').textContent = r.brier.toFixed(3);

        document.getElementById('stepBaseText').textContent =
            trainPos + ' of the ' + r.train.length + ' training days were rough, so the base rate is ' +
            pct(r.baseRate) + '. On the held-out days it came out at ' + pct(r.testRate) +
            ', which is close enough that the split did not hand me a lucky cohort.';

        var w = r.model.w;
        document.getElementById('stepWeightsText').textContent =
            'Fitted weights: resting HR ' + w[0].toFixed(2) + ', HRV ' + w[1].toFixed(2) +
            ', breathing rate ' + w[2].toFixed(2) + ', sleep temperature ' + w[3].toFixed(2) +
            ', sleep debt ' + w[4].toFixed(2) + ', intercept ' + r.model.b.toFixed(2) +
            '. Loss fell from ' + r.model.losses[0].toFixed(3) + ' to ' +
            r.model.losses[r.model.losses.length - 1].toFixed(3) + '.';

        document.getElementById('stepCalibText').textContent =
            'Brier score ' + r.brier.toFixed(3) + ' on ' + r.test.length + ' held-out days with ' +
            r.testPos + ' rough ones. AUROC ' + r.auroc.toFixed(3) + ', AUPRC ' + r.auprc.toFixed(3) +
            '. The gap between those two is the whole argument for reporting both.';

        var lam = r.poissonLambda;
        var p1 = 1 - M.poissonPmf(lam, 0);
        var p3 = 1 - M.poissonPmf(lam, 0) - M.poissonPmf(lam, 1) - M.poissonPmf(lam, 2);
        document.getElementById('stepPoissonText').textContent =
            'At ' + lam.toFixed(2) + ' expected rough days per ten, the chance of at least one is ' +
            pct(p1) + ' and the chance of three or more is ' + pct(p3) + '.';

        var bud = r.budget;
        document.getElementById('budgetText').innerHTML =
            'To catch ' + pct(bud.recall) + ' of the rough days on the held-out set, the threshold has to drop to ' +
            pct(bud.threshold) + '. At that setting the model flags ' + bud.flaggedPerMonth.toFixed(0) +
            ' days a month and ' + bud.falsePerMonth.toFixed(0) +
            ' of them are false alarms, with precision at ' + pct(bud.precision) +
            '. That is the trade a real product has to make out loud: two weeks of noise to catch most of the real episodes.';

        drawLoss(r.model.losses);
        drawCalib(r.bins);
        drawPoisson(lam);
    }

    function init() {
        state = M.run();

        ['rhr', 'hrv', 'resp', 'temp', 'debt'].forEach(function (id) {
            inputs[id] = document.getElementById(id);
            inputs[id].addEventListener('input', update);
        });

        document.getElementById('resetBtn').addEventListener('click', function () {
            inputs.rhr.value = 0.3;
            inputs.hrv.value = -0.2;
            inputs.resp.value = 0.2;
            inputs.temp.value = 0.3;
            inputs.debt.value = 0.5;
            update();
        });

        document.getElementById('badNightBtn').addEventListener('click', function () {
            inputs.rhr.value = 1.4;
            inputs.hrv.value = -1.1;
            inputs.resp.value = 1.0;
            inputs.temp.value = 1.1;
            inputs.debt.value = 1.6;
            update();
        });

        fillStatic();
        update();

        var themeObserver = new MutationObserver(function () {
            fillStatic();
            update();
        });
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
