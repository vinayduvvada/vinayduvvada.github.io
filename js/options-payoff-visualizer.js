/* Options Payoff Visualizer — all logic runs in the browser.
   Payoff at expiry is exact arithmetic, no model and no probability:
   long call:  max(S-K,0) - premium;  short call: premium - max(S-K,0)
   long put:   max(K-S,0) - premium;  short put:  premium - max(K-S,0)
   One contract = 100 shares. Breakeven: call K + premium, put K - premium.
   Bull call spread: buy the lower strike, sell the higher; net debit is the
   max loss and (width - net debit) is the max profit. Bear put spread is the
   mirror image. No data leaves the page; inputs are saved only in localStorage. */
(function () {
    'use strict';

    var STORAGE_KEY = 'payoff-visualizer-v1';
    var MULTIPLIER = 100;

    var STRATEGIES = {
        'long-call':  { label: 'Long Call',  legs: [{ kind: 'call', side: 'long' }],  leg2: false },
        'long-put':   { label: 'Long Put',   legs: [{ kind: 'put',  side: 'long' }],  leg2: false },
        'short-call': { label: 'Short Call', legs: [{ kind: 'call', side: 'short' }], leg2: false },
        'short-put':  { label: 'Short Put',  legs: [{ kind: 'put',  side: 'short' }], leg2: false },
        'bull-call-spread': { label: 'Bull Call Spread', legs: [
            { kind: 'call', side: 'long' }, { kind: 'call', side: 'short' } ], leg2: true },
        'bear-put-spread': { label: 'Bear Put Spread', legs: [
            { kind: 'put', side: 'long' }, { kind: 'put', side: 'short' } ], leg2: true }
    };

    function $(id) { return document.getElementById(id); }

    function fmtMoney(n, sign) {
        var s = (sign && n > 0 ? '+' : '') + '$' +
            Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return n < 0 ? '-' + s : s;
    }
    function fmtPrice(n) {
        return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function readInputs() {
        return {
            strategy: $('strategy').value,
            ticker: $('ticker').value.trim().toUpperCase(),
            price: parseFloat($('price').value),
            contracts: parseInt($('contracts').value, 10),
            k1: parseFloat($('strike1').value),
            p1: parseFloat($('premium1').value),
            k2: $('strike2').value === '' ? null : parseFloat($('strike2').value),
            p2: $('premium2').value === '' ? null : parseFloat($('premium2').value)
        };
    }

    function validate(inp) {
        if (!STRATEGIES[inp.strategy]) return 'Pick a strategy.';
        if (!isFinite(inp.price) || inp.price <= 0) return 'Enter a current price greater than 0.';
        if (!isFinite(inp.contracts) || inp.contracts < 1 || inp.contracts > 1000) return 'Enter contracts between 1 and 1000.';
        if (!isFinite(inp.k1) || inp.k1 <= 0) return 'Enter a strike price greater than 0.';
        if (!isFinite(inp.p1) || inp.p1 < 0) return 'Enter a premium of 0 or more.';
        if (STRATEGIES[inp.strategy].leg2) {
            if (!isFinite(inp.k2) || inp.k2 <= 0) return 'Enter the second strike price greater than 0.';
            if (!isFinite(inp.p2) || inp.p2 < 0) return 'Enter the second premium of 0 or more.';
            if (inp.k2 <= inp.k1) return 'For a vertical spread the second strike must be higher than the first.';
        }
        return null;
    }

    /* Legs with the entered strikes and premiums attached. */
    function legsFor(inp) {
        var cfg = STRATEGIES[inp.strategy];
        var legs = cfg.legs.map(function (leg, i) {
            return {
                kind: leg.kind, side: leg.side,
                strike: i === 0 ? inp.k1 : inp.k2,
                premium: i === 0 ? inp.p1 : inp.p2
            };
        });
        return legs;
    }

    function legPayoff(leg, s) {
        var intrinsic = leg.kind === 'call' ? Math.max(s - leg.strike, 0) : Math.max(leg.strike - s, 0);
        return leg.side === 'long' ? intrinsic - leg.premium : leg.premium - intrinsic;
    }

    /* P/L per share at expiry for underlying price s. */
    function payoffPerShare(legs, s) {
        var total = 0;
        legs.forEach(function (leg) { total += legPayoff(leg, s); });
        return total;
    }

    function payoffTotal(legs, s, contracts) {
        return payoffPerShare(legs, s) * MULTIPLIER * contracts;
    }

    /* Price window for the chart and table, anchored on the strikes and
       the current price so every kink and breakeven is visible. */
    function priceWindow(inp) {
        var anchors = [inp.price, inp.k1];
        if (inp.k2 !== null) anchors.push(inp.k2);
        var minA = Math.min.apply(null, anchors);
        var maxA = Math.max.apply(null, anchors);
        var span = maxA - minA;
        if (span < inp.price * 0.2) span = inp.price * 0.2;
        var lo = Math.max(0, minA - span * 0.5);
        var hi = maxA + span * 0.5;
        if (hi - lo < 1) hi = lo + 1;
        return { lo: lo, hi: hi };
    }

    /* Breakevens: scan for sign changes, then bisect each one. */
    function findBreakevens(legs, win) {
        var N = 400, prevS = win.lo, prevV = payoffPerShare(legs, prevS), out = [];
        for (var i = 1; i <= N; i++) {
            var s = win.lo + (win.hi - win.lo) * i / N;
            var v = payoffPerShare(legs, s);
            if ((prevV < 0 && v >= 0) || (prevV > 0 && v <= 0)) {
                var a = prevS, b = s, fa = prevV;
                for (var j = 0; j < 60; j++) {
                    var m = (a + b) / 2, fm = payoffPerShare(legs, m);
                    if ((fa < 0 && fm >= 0) || (fa > 0 && fm <= 0)) b = m; else { a = m; fa = fm; }
                }
                out.push((a + b) / 2);
            }
            prevS = s; prevV = v;
        }
        return out;
    }

    function maxMin(legs, win) {
        var N = 400, max = -Infinity, min = Infinity;
        [0, win.lo, win.hi].forEach(function (s) {
            var v = payoffPerShare(legs, s);
            if (v > max) max = v;
            if (v < min) min = v;
        });
        for (var i = 0; i <= N; i++) {
            var v = payoffPerShare(legs, win.lo + (win.hi - win.lo) * i / N);
            if (v > max) max = v;
            if (v < min) min = v;
        }
        return { max: max, min: min };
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

        var legs = legsFor(inp);
        var win = priceWindow(inp);
        var bes = findBreakevens(legs, win);
        var mm = maxMin(legs, win);
        var label = inp.ticker || 'Underlying';
        var perContract = MULTIPLIER * inp.contracts;
        var atNow = payoffTotal(legs, inp.price, inp.contracts);

        /* Unlimited cases: a long call keeps rising with price; a short
           call keeps falling. Every other strategy here is bounded. */
        var maxProfitUnlimited = inp.strategy === 'long-call';
        var maxLossUnlimited = inp.strategy === 'short-call';

        $('resultMaxProfit').textContent = maxProfitUnlimited ? 'Unlimited' : fmtMoney(mm.max * perContract, true);
        $('resultMaxProfitSub').textContent = maxProfitUnlimited
            ? 'A long call has no ceiling: profit grows $1 per $1 above breakeven'
            : 'Best case at expiry, ' + inp.contracts + ' contract' + (inp.contracts === 1 ? '' : 's') + ' × 100 shares';
        $('resultMaxLoss').textContent = maxLossUnlimited ? 'Unlimited' : fmtMoney(mm.min * perContract, true);
        $('resultMaxLossSub').textContent = maxLossUnlimited
            ? 'A short call has no floor: loss grows $1 per $1 above breakeven'
            : 'Worst case at expiry, ' + inp.contracts + ' contract' + (inp.contracts === 1 ? '' : 's') + ' × 100 shares';
        $('resultBreakeven').textContent = bes.length
            ? bes.map(fmtPrice).join('  ·  ') : 'None in range';
        $('resultBreakevenSub').textContent = bes.length === 1
            ? 'Price at expiry where the trade breaks even'
            : bes.length > 1 ? 'Prices at expiry where the trade breaks even' : 'No breakeven inside the chart range';
        $('resultNow').textContent = fmtMoney(atNow, true);
        $('resultNowSub').textContent = 'P/L if ' + label + ' expired today at ' + fmtPrice(inp.price) +
            '. The option would be worth only its intrinsic value';

        /* Net debit / credit line */
        var net = 0;
        legs.forEach(function (leg) { net += leg.side === 'long' ? -leg.premium : leg.premium; });
        var netBox = $('netBox');
        if (STRATEGIES[inp.strategy].leg2) {
            var debit = net < 0;
            $('netText').innerHTML = 'You ' + (debit ? 'pay a net debit' : 'collect a net credit') + ' of <strong>' +
                fmtPrice(Math.abs(net)) + ' per share</strong> (' + fmtMoney(Math.abs(net) * perContract) +
                ' for ' + inp.contracts + ' contract' + (inp.contracts === 1 ? '' : 's') + '). ' +
                (debit ? 'That debit is the most this spread can lose; the most it can make is the width between the strikes minus the debit.'
                       : 'That credit is the most this spread can make; the most it can lose is the width between the strikes minus the credit.');
            netBox.hidden = false;
        } else {
            netBox.hidden = true;
        }

        renderTable(legs, win, inp);
        drawChart(legs, win, bes, inp);
        saveInputs(inp);
        updateShareLink(inp);
    }

    function renderTable(legs, win, inp) {
        var body = $('scenarioBody');
        var rows = '';
        var STEPS = 8;
        for (var i = 0; i <= STEPS; i++) {
            var s = win.lo + (win.hi - win.lo) * i / STEPS;
            var total = payoffTotal(legs, s, inp.contracts);
            var perShare = payoffPerShare(legs, s);
            var cls = total > 0 ? 'pl-profit' : total < 0 ? 'pl-loss' : '';
            rows += '<tr><td>' + fmtPrice(s) + '</td><td class="' + cls + '">' + fmtMoney(perShare, true) +
                '</td><td class="' + cls + '">' + fmtMoney(total, true) + '</td></tr>';
        }
        body.innerHTML = rows;
    }

    function drawChart(legs, win, bes, inp) {
        var canvas = $('payoffChart');
        if (!canvas || !canvas.getContext) return;
        var ctx = canvas.getContext('2d');
        var W = canvas.width, H = canvas.height;
        ctx.clearRect(0, 0, W, H);

        var mm = maxMin(legs, win);
        var yMax = Math.max(Math.abs(mm.max), Math.abs(mm.min), 0.01) * 1.15;
        var padL = 64, padR = 16, padT = 14, padB = 30;
        var plotW = W - padL - padR, plotH = H - padT - padB;
        function x(v) { return padL + (v - win.lo) / (win.hi - win.lo) * plotW; }
        function y(v) { return padT + plotH / 2 - (v / yMax) * (plotH / 2); }

        /* Profit / loss shading under the payoff line */
        ctx.beginPath();
        ctx.moveTo(x(win.lo), y(0));
        for (var s = win.lo; s <= win.hi; s += (win.hi - win.lo) / 200) ctx.lineTo(x(s), y(payoffPerShare(legs, s)));
        ctx.lineTo(x(win.hi), y(0));
        ctx.closePath();
        ctx.fillStyle = 'rgba(46, 160, 90, 0.10)';
        ctx.fill();
        /* Re-draw the same region clipped below zero in red. Simpler: fill
           the whole polygon red first, then green above zero via a second pass. */
        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, y(0), plotW, padT + plotH - y(0));
        ctx.clip();
        ctx.beginPath();
        ctx.moveTo(x(win.lo), y(0));
        for (var t = win.lo; t <= win.hi; t += (win.hi - win.lo) / 200) ctx.lineTo(x(t), y(payoffPerShare(legs, t)));
        ctx.lineTo(x(win.hi), y(0));
        ctx.closePath();
        ctx.fillStyle = 'rgba(229, 9, 20, 0.12)';
        ctx.fill();
        ctx.restore();

        /* Zero line */
        ctx.strokeStyle = '#8c8c8c';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, y(0)); ctx.lineTo(padL + plotW, y(0)); ctx.stroke();

        /* Payoff line */
        ctx.strokeStyle = '#e50914';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        for (var u = win.lo; u <= win.hi; u += (win.hi - win.lo) / 240) {
            if (u === win.lo) ctx.moveTo(x(u), y(payoffPerShare(legs, u)));
            else ctx.lineTo(x(u), y(payoffPerShare(legs, u)));
        }
        ctx.stroke();

        /* Breakeven markers */
        ctx.strokeStyle = '#f5c518';
        ctx.lineWidth = 1.5;
        bes.forEach(function (b) {
            ctx.beginPath(); ctx.moveTo(x(b), padT); ctx.lineTo(x(b), padT + plotH); ctx.stroke();
        });

        /* Current price marker */
        ctx.strokeStyle = '#e5e5e5';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(x(inp.price), padT); ctx.lineTo(x(inp.price), padT + plotH); ctx.stroke();
        ctx.setLineDash([]);

        /* Axis labels */
        ctx.fillStyle = '#8c8c8c';
        ctx.font = '11px Inter, sans-serif';
        ctx.textAlign = 'center';
        [0, 0.25, 0.5, 0.75, 1].forEach(function (f) {
            var px = win.lo + (win.hi - win.lo) * f;
            ctx.fillText(fmtPrice(px), x(px), H - 16);
        });
        ctx.fillText('Underlying price at expiry', padL + plotW / 2, H - 4);
        ctx.textAlign = 'right';
        ctx.fillText(fmtMoney(yMax, true) + ' / share', padL - 6, padT + 8);
        ctx.fillText('$0', padL - 6, y(0) + 4);
        ctx.fillText(fmtMoney(-yMax, true) + ' / share', padL - 6, padT + plotH);
        ctx.textAlign = 'left';
        ctx.fillText('P/L per share at expiry. Gold lines: breakeven, dashed line: current price', padL, 12);
    }

    function updateLegLabels() {
        var s = $('strategy').value;
        var two = STRATEGIES[s].leg2;
        $('leg2Group').hidden = !two;
        var l1s = $('labelStrike1'), l1p = $('labelPremium1');
        if (s === 'bull-call-spread') {
            l1s.textContent = 'Buy call: strike';
            l1p.textContent = 'Premium paid (per share)';
            $('labelStrike2').textContent = 'Sell call: strike (higher)';
            $('labelPremium2').textContent = 'Premium received (per share)';
        } else if (s === 'bear-put-spread') {
            l1s.textContent = 'Buy put: strike (higher)';
            l1p.textContent = 'Premium paid (per share)';
            $('labelStrike2').textContent = 'Sell put: strike (lower)';
            $('labelPremium2').textContent = 'Premium received (per share)';
        } else if (s === 'short-call' || s === 'short-put') {
            l1s.textContent = 'Strike';
            l1p.textContent = 'Premium received (per share)';
        } else {
            l1s.textContent = 'Strike';
            l1p.textContent = 'Premium paid (per share)';
        }
    }

    function fillForm(inp) {
        $('strategy').value = inp.strategy;
        updateLegLabels();
        $('ticker').value = inp.ticker || '';
        $('price').value = inp.price;
        $('contracts').value = inp.contracts;
        $('strike1').value = inp.k1;
        $('premium1').value = inp.p1;
        $('strike2').value = inp.k2 === null || inp.k2 === undefined ? '' : inp.k2;
        $('premium2').value = inp.p2 === null || inp.p2 === undefined ? '' : inp.p2;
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
                strategy: p.get('s') || 'long-call',
                ticker: p.get('t') || '',
                price: parseFloat(p.get('price')),
                contracts: parseInt(p.get('c'), 10) || 1,
                k1: parseFloat(p.get('k1')),
                p1: parseFloat(p.get('p1')),
                k2: p.get('k2') ? parseFloat(p.get('k2')) : null,
                p2: p.get('p2') ? parseFloat(p.get('p2')) : null
            };
        } catch (e) { return null; }
    }

    function updateShareLink(inp) {
        var p = new URLSearchParams();
        p.set('s', inp.strategy);
        if (inp.ticker) p.set('t', inp.ticker);
        p.set('price', inp.price);
        p.set('c', inp.contracts);
        p.set('k1', inp.k1);
        p.set('p1', inp.p1);
        if (inp.k2 !== null) p.set('k2', inp.k2);
        if (inp.p2 !== null) p.set('p2', inp.p2);
        $('copyLinkBtn').dataset.link = location.pathname + '#' + p.toString();
    }

    function exportCsv() {
        var inp = readInputs();
        if (validate(inp)) { calculate(); return; }
        var legs = legsFor(inp);
        var win = priceWindow(inp);
        var lines = ['Price at expiry ($),P/L per share ($),P/L total ($)'];
        for (var i = 0; i <= 20; i++) {
            var s = win.lo + (win.hi - win.lo) * i / 20;
            lines.push(s.toFixed(2) + ',' + payoffPerShare(legs, s).toFixed(2) + ',' +
                payoffTotal(legs, s, inp.contracts).toFixed(2));
        }
        var blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'payoff-' + (inp.ticker || 'underlying') + '-' + inp.strategy + '.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }

    var SAMPLES = {
        'long-call': { strategy: 'long-call', ticker: 'SPY', price: 689.81, contracts: 1, k1: 700, p1: 12.50, k2: null, p2: null },
        'long-put': { strategy: 'long-put', ticker: 'QQQ', price: 620, contracts: 1, k1: 600, p1: 8.25, k2: null, p2: null },
        'bull-call-spread': { strategy: 'bull-call-spread', ticker: 'SPY', price: 689.81, contracts: 1, k1: 690, p1: 15, k2: 710, p2: 6, }
    };

    $('strategy').addEventListener('change', function () {
        updateLegLabels();
        var s = $('strategy').value;
        if (STRATEGIES[s].leg2 && ($('strike2').value === '' || $('premium2').value === '')) {
            var d = s === 'bull-call-spread'
                ? { k2: 710, p2: 6 } : { k2: 680, p2: 4 };
            if ($('strike2').value === '') $('strike2').value = d.k2;
            if ($('premium2').value === '') $('premium2').value = d.p2;
        }
        calculate();
    });
    $('calcForm').addEventListener('submit', function (e) { e.preventDefault(); calculate(); });
    $('sampleBtn').addEventListener('click', function () {
        fillForm(SAMPLES['long-call']);
        calculate();
    });
    $('resetBtn').addEventListener('click', function () {
        fillForm({ strategy: 'long-call', ticker: '', price: '', contracts: 1, k1: '', p1: '', k2: null, p2: null });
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
            if (kind === 'long-call') fillForm(SAMPLES['long-call']);
            if (kind === 'long-put') fillForm(SAMPLES['long-put']);
            if (kind === 'bull-spread') fillForm(SAMPLES['bull-call-spread']);
            calculate();
        });
    });

    /* Start: link hash wins, then saved inputs, then sample. */
    var initial = loadFromHash() || loadSaved() || SAMPLES['long-call'];
    if (!STRATEGIES[initial.strategy]) initial.strategy = 'long-call';
    fillForm(initial);
    calculate();
})();
