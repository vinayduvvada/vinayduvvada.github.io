/* Options Expected Move Calculator — all logic runs in the browser.
   Formula: expected move = price x IV x sqrt(days / 365).
   1 SD ~ 68% of outcomes, 2 SD ~ 95%, under a normal model.
   Straddle shortcut: ATM straddle price ~ 0.8 x one-SD move, so the
   straddle-implied move is straddle / 0.8.
   No data leaves the page; inputs are saved only in localStorage. */
(function () {
    'use strict';

    var STORAGE_KEY = 'em-calculator-v1';
    var DTE_LIST = [1, 2, 7, 14, 30, 45, 90];

    function $(id) { return document.getElementById(id); }

    function fmtMoney(n) {
        return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    function fmtPct(n) {
        return (n * 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
    }

    /* Standard normal CDF (Abramowitz & Stegun 7.1.26, error < 1.5e-7). */
    function normCdf(x) {
        var t = 1 / (1 + 0.2316419 * Math.abs(x));
        var d = 0.3989423 * Math.exp(-x * x / 2);
        var p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
        return x > 0 ? 1 - p : p;
    }

    function readInputs() {
        return {
            ticker: $('ticker').value.trim().toUpperCase(),
            price: parseFloat($('price').value),
            iv: parseFloat($('iv').value),
            dte: parseInt($('dte').value, 10),
            straddle: $('straddle').value === '' ? null : parseFloat($('straddle').value),
            target: $('target').value === '' ? null : parseFloat($('target').value)
        };
    }

    function validate(inp) {
        if (!isFinite(inp.price) || inp.price <= 0) return 'Enter a current price greater than 0.';
        if (!isFinite(inp.iv) || inp.iv <= 0 || inp.iv > 300) return 'Enter an implied volatility between 0 and 300%.';
        if (!isFinite(inp.dte) || inp.dte < 0 || inp.dte > 365) return 'Enter days to expiration between 0 and 365.';
        if (inp.straddle !== null && (!isFinite(inp.straddle) || inp.straddle < 0)) return 'Straddle price must be 0 or more.';
        if (inp.target !== null && (!isFinite(inp.target) || inp.target <= 0)) return 'Target price must be greater than 0.';
        return null;
    }

    function expectedMove(price, ivDecimal, days) {
        return price * ivDecimal * Math.sqrt(days / 365);
    }

    function calculate() {
        var errEl = $('formError');
        var inp = readInputs();
        var err = validate(inp);
        if (err) {
            errEl.textContent = err;
            errEl.hidden = false;
            return;
        }
        errEl.hidden = true;

        var ivDec = inp.iv / 100;
        /* 0 DTE = same-day expiry: treat as ~1/3 of a day (one session left). */
        var effDays = inp.dte === 0 ? 1 / 3 : inp.dte;
        var em = expectedMove(inp.price, ivDec, effDays);
        var daily = expectedMove(inp.price, ivDec, 1);
        var label = inp.ticker || 'Underlying';

        $('resultMove').textContent = '\u00B1' + fmtMoney(em);
        $('resultMoveSub').textContent = fmtPct(em / inp.price) + ' of price \u00B7 ' + inp.dte + ' day' + (inp.dte === 1 ? '' : 's') + ' to expiry';
        $('resultRange').textContent = fmtMoney(inp.price - em) + ' \u2013 ' + fmtMoney(inp.price + em);
        $('resultRangeSub').textContent = '1 SD range \u00B7 about 68% of outcomes land inside it';
        $('resultRange2').textContent = fmtMoney(inp.price - 2 * em) + ' \u2013 ' + fmtMoney(inp.price + 2 * em);
        $('resultRange2Sub').textContent = '2 SD range \u00B7 about 95% of outcomes land inside it';
        $('resultDaily').textContent = '\u00B1' + fmtMoney(daily);
        $('resultDailySub').textContent = fmtPct(daily / inp.price) + ' per day \u00B7 IV \u00F7 16 is the same shortcut';

        /* Straddle cross-check */
        var straddleBox = $('straddleBox');
        if (inp.straddle !== null && inp.straddle > 0) {
            var straddleEm = inp.straddle / 0.8;
            var diffPct = (straddleEm - em) / em * 100;
            var verdict = Math.abs(diffPct) < 10
                ? 'The straddle and the IV formula agree — the options market is pricing one consistent move.'
                : 'The straddle and the IV formula disagree by ' + Math.abs(diffPct).toFixed(0) +
                  '%. That usually means skew or a single expiry priced rich into an event.';
            $('straddleText').innerHTML =
                'An at-the-money straddle costs <strong>' + fmtMoney(inp.straddle) + '</strong>, so the ' +
                'straddle-implied move is <strong>\u00B1' + fmtMoney(straddleEm) + '</strong> versus ' +
                '<strong>\u00B1' + fmtMoney(em) + '</strong> from IV. ' + verdict +
                ' Straddle breakevens: <strong>' + fmtMoney(inp.price - inp.straddle) + '</strong> and ' +
                '<strong>' + fmtMoney(inp.price + inp.straddle) + '</strong>.';
            straddleBox.hidden = false;
        } else {
            straddleBox.hidden = true;
        }

        /* Target probability (normal model, SD = expected move) */
        var targetBox = $('targetBox');
        if (inp.target !== null) {
            var z = (inp.target - inp.price) / em;
            var pAbove = (1 - normCdf(z)) * 100;
            var pBelow = normCdf(z) * 100;
            var pInside = null;
            if (inp.target > inp.price) {
                pInside = (normCdf(z) - normCdf(-z)) * 100; /* P(price ends between target and its mirror) */
            }
            $('targetText').innerHTML =
                'At expiry, <strong>' + label + '</strong> has about a <strong>' + pAbove.toFixed(1) + '%</strong> chance ' +
                'of finishing above <strong>' + fmtMoney(inp.target) + '</strong> and about <strong>' + pBelow.toFixed(1) + '%</strong> ' +
                'of finishing below it. That is the normal-model probability — real returns have fatter tails, ' +
                'so treat it as a rough guide, not a forecast.' +
                (pInside !== null ? ' The chance of finishing between ' + fmtMoney(2 * inp.price - inp.target) + ' and ' +
                    fmtMoney(inp.target) + ' is about ' + pInside.toFixed(1) + '%.' : '');
            targetBox.hidden = false;
        } else {
            targetBox.hidden = true;
        }

        renderScenarios(inp, ivDec, effDays);
        drawChart(inp, em);
        saveInputs(inp);
        updateShareLink(inp);
    }

    function renderScenarios(inp, ivDec, effDays) {
        var body = $('scenarioBody');
        var rows = '';
        DTE_LIST.forEach(function (d) {
            var m = expectedMove(inp.price, ivDec, d);
            rows += '<tr><td>' + d + ' day' + (d === 1 ? '' : 's') + '</td><td>\u00B1' + fmtMoney(m) + '</td>' +
                '<td>' + fmtPct(m / inp.price) + '</td>' +
                '<td>' + fmtMoney(inp.price - m) + ' \u2013 ' + fmtMoney(inp.price + m) + '</td></tr>';
        });
        /* IV sensitivity at the chosen horizon */
        [0.75, 1, 1.25].forEach(function (f) {
            var m = expectedMove(inp.price, ivDec * f, effDays);
            var tag = f === 1 ? ' (current IV)' : (f < 1 ? ' (IV \u221225%)' : ' (IV +25%)');
            rows += '<tr><td>' + inp.dte + ' days' + tag + '</td><td>\u00B1' + fmtMoney(m) + '</td>' +
                '<td>' + fmtPct(m / inp.price) + '</td>' +
                '<td>' + fmtMoney(inp.price - m) + ' \u2013 ' + fmtMoney(inp.price + m) + '</td></tr>';
        });
        body.innerHTML = rows;
    }

    function drawChart(inp, em) {
        var canvas = $('distChart');
        if (!canvas || !canvas.getContext) return;
        var ctx = canvas.getContext('2d');
        var W = canvas.width, H = canvas.height;
        ctx.clearRect(0, 0, W, H);

        var lo = inp.price - 3 * em, hi = inp.price + 3 * em;
        var padL = 46, padR = 16, padT = 14, padB = 30;
        var plotW = W - padL - padR, plotH = H - padT - padB;
        function x(v) { return padL + (v - lo) / (hi - lo) * plotW; }
        function pdf(v) {
            var z = (v - inp.price) / em;
            return Math.exp(-z * z / 2) / (em * Math.sqrt(2 * Math.PI));
        }
        var peak = pdf(inp.price);
        function y(v) { return padT + plotH - (pdf(v) / peak) * plotH; }

        /* 2 SD band */
        ctx.fillStyle = 'rgba(140, 140, 140, 0.12)';
        ctx.beginPath();
        ctx.moveTo(x(inp.price - 2 * em), y(inp.price - 2 * em));
        for (var v = inp.price - 2 * em; v <= inp.price + 2 * em; v += em / 40) ctx.lineTo(x(v), y(v));
        ctx.lineTo(x(inp.price + 2 * em), padT + plotH);
        ctx.lineTo(x(inp.price - 2 * em), padT + plotH);
        ctx.closePath(); ctx.fill();

        /* 1 SD band */
        ctx.fillStyle = 'rgba(229, 9, 20, 0.20)';
        ctx.beginPath();
        ctx.moveTo(x(inp.price - em), y(inp.price - em));
        for (var w = inp.price - em; w <= inp.price + em; w += em / 40) ctx.lineTo(x(w), y(w));
        ctx.lineTo(x(inp.price + em), padT + plotH);
        ctx.lineTo(x(inp.price - em), padT + plotH);
        ctx.closePath(); ctx.fill();

        /* Curve */
        ctx.strokeStyle = '#e50914';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (var u = lo; u <= hi; u += (hi - lo) / 200) {
            if (u === lo) ctx.moveTo(x(u), y(u)); else ctx.lineTo(x(u), y(u));
        }
        ctx.stroke();

        /* Center line at current price */
        ctx.strokeStyle = '#e5e5e5';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(x(inp.price), padT); ctx.lineTo(x(inp.price), padT + plotH); ctx.stroke();
        ctx.setLineDash([]);

        /* Straddle breakevens, if given */
        if (inp.straddle !== null && inp.straddle > 0) {
            ctx.strokeStyle = '#f5c518';
            ctx.lineWidth = 1.5;
            [inp.price - inp.straddle, inp.price + inp.straddle].forEach(function (b) {
                ctx.beginPath(); ctx.moveTo(x(b), padT); ctx.lineTo(x(b), padT + plotH); ctx.stroke();
            });
        }

        /* Axis labels */
        ctx.fillStyle = '#8c8c8c';
        ctx.font = '11px Inter, sans-serif';
        ctx.textAlign = 'center';
        [[-2, '2 SD low'], [-1, '1 SD low'], [0, 'Now'], [1, '1 SD high'], [2, '2 SD high']].forEach(function (pair) {
            var px = inp.price + pair[0] * em;
            ctx.fillText(fmtMoney(px), x(px), H - 16);
            ctx.fillText(pair[1], x(px), H - 4);
        });
        ctx.textAlign = 'left';
        ctx.fillText('Price at expiry — red band: 68% range, grey band: 95% range' + (inp.straddle ? ', gold lines: straddle breakevens' : ''), padL, 12);
    }

    function fillForm(inp) {
        $('ticker').value = inp.ticker || '';
        $('price').value = inp.price;
        $('iv').value = inp.iv;
        $('dte').value = inp.dte;
        $('straddle').value = inp.straddle === null || inp.straddle === undefined ? '' : inp.straddle;
        $('target').value = inp.target === null || inp.target === undefined ? '' : inp.target;
    }

    function saveInputs(inp) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(inp)); } catch (e) { /* private mode */ }
    }

    function loadSaved() {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    function loadFromHash() {
        if (!location.hash || location.hash.length < 2) return null;
        try {
            var p = new URLSearchParams(location.hash.slice(1));
            if (!p.get('price')) return null;
            return {
                ticker: p.get('t') || '',
                price: parseFloat(p.get('price')),
                iv: parseFloat(p.get('iv')),
                dte: parseInt(p.get('dte'), 10),
                straddle: p.get('s') ? parseFloat(p.get('s')) : null,
                target: p.get('g') ? parseFloat(p.get('g')) : null
            };
        } catch (e) { return null; }
    }

    function updateShareLink(inp) {
        var p = new URLSearchParams();
        if (inp.ticker) p.set('t', inp.ticker);
        p.set('price', inp.price);
        p.set('iv', inp.iv);
        p.set('dte', inp.dte);
        if (inp.straddle !== null) p.set('s', inp.straddle);
        if (inp.target !== null) p.set('g', inp.target);
        $('copyLinkBtn').dataset.link = location.pathname + '#' + p.toString();
    }

    function exportCsv() {
        var inp = readInputs();
        if (validate(inp)) { calculate(); return; }
        var ivDec = inp.iv / 100;
        var lines = ['Horizon,Expected move ($),Expected move (%),1 SD low,1 SD high'];
        DTE_LIST.forEach(function (d) {
            var m = expectedMove(inp.price, ivDec, d);
            lines.push(d + ' days,' + m.toFixed(2) + ',' + (m / inp.price * 100).toFixed(2) + '%,' +
                (inp.price - m).toFixed(2) + ',' + (inp.price + m).toFixed(2));
        });
        var blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'expected-move-' + (inp.ticker || 'underlying') + '.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }

    var SAMPLE = { ticker: 'SPY', price: 689.81, iv: 30, dte: 7, straddle: 22.93, target: null };

    $('calcForm').addEventListener('submit', function (e) { e.preventDefault(); calculate(); });
    $('sampleBtn').addEventListener('click', function () { fillForm(SAMPLE); calculate(); });
    $('resetBtn').addEventListener('click', function () {
        fillForm({ ticker: '', price: '', iv: '', dte: '', straddle: null, target: null });
        $('formError').hidden = true;
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
    });
    $('exportCsvBtn').addEventListener('click', exportCsv);
    $('copyLinkBtn').addEventListener('click', function () {
        calculate();
        var hash = ($('copyLinkBtn').dataset.link || '').split('#')[1] || '';
        var url = location.href.split('#')[0] + '#' + hash;
        var done = function () {
            var note = $('copyNote');
            note.hidden = false;
            setTimeout(function () { note.hidden = true; }, 3000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).then(done, done);
        } else { done(); }
    });

    /* Presets */
    document.querySelectorAll('[data-preset]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var kind = btn.getAttribute('data-preset');
            if (kind === 'spy') fillForm(SAMPLE);
            if (kind === 'qqq') fillForm({ ticker: 'QQQ', price: 620, iv: 32, dte: 30, straddle: null, target: null });
            if (kind === 'day') fillForm({ ticker: '', price: '', iv: '', dte: 1, straddle: null, target: null });
            calculate();
        });
    });

    /* Start: link hash wins, then saved inputs, then sample. */
    var initial = loadFromHash() || loadSaved() || SAMPLE;
    fillForm(initial);
    calculate();
})();
