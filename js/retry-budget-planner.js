/* Retry Budget Planner: all logic runs in the browser.
   Ceiling before retry n (n from 0): min(cap, base * multiplier^n).
   Full jitter: random(0, ceiling). Equal jitter: ceiling/2 + random(0, ceiling/2).
   Decorrelated jitter: min(cap, random(base, 3 * previous sleep)), previous
   starts at base. No jitter: exactly the ceiling.
   Expected delays are exact for full, equal, and none. The p95 total and the
   decorrelated expected values come from 4000 simulated runs with a fixed
   seed, so identical settings always produce identical results here.
   No data leaves the page; inputs are saved only in localStorage. */
(function () {
    'use strict';

    var STORAGE_KEY = 'retry-budget-planner-v1';
    var SIM_RUNS = 4000;
    var SIM_SEED = 42;

    var SAMPLES = {
        api:     { jitter: 'full',         baseDelay: 200,  multiplier: 2, capDelay: 5000,   attempts: 5, attemptMs: 300,  budgetSec: 5,   failPct: 30 },
        job:     { jitter: 'decorrelated', baseDelay: 1000, multiplier: 2, capDelay: 60000,  attempts: 8, attemptMs: 2000, budgetSec: 300, failPct: 50 },
        webhook: { jitter: 'full',         baseDelay: 5000, multiplier: 2, capDelay: 300000, attempts: 6, attemptMs: 1000, budgetSec: 900, failPct: 40 }
    };

    var lastRows = [];
    var lastInputs = null;

    function $(id) { return document.getElementById(id); }

    function fmtDur(ms) {
        if (!isFinite(ms)) return '—';
        if (ms < 1000) return Math.round(ms) + ' ms';
        if (ms < 60000) return (ms / 1000).toFixed(2).replace(/0$/, '') + ' s';
        var totalSec = ms / 1000;
        var m = Math.floor(totalSec / 60);
        var s = totalSec - m * 60;
        if (m < 60) return m + ' min ' + (Math.abs(s - Math.round(s)) < 0.05 ? Math.round(s) : s.toFixed(1)) + ' s';
        var h = Math.floor(m / 60);
        return h + ' h ' + (m - h * 60) + ' min';
    }

    /* Deterministic PRNG so the simulation is stable between visits. */
    function mulberry32(seed) {
        var a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            var t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function ceiling(inp, retryIndex) {
        return Math.min(inp.capDelay, inp.baseDelay * Math.pow(inp.multiplier, retryIndex));
    }

    /* One simulated sleep. prev is the previous sleep, used by decorrelated. */
    function drawSleep(inp, retryIndex, prev, rand) {
        var temp = ceiling(inp, retryIndex);
        if (inp.jitter === 'full') return rand() * temp;
        if (inp.jitter === 'equal') return temp / 2 + rand() * (temp / 2);
        if (inp.jitter === 'decorrelated') {
            var hi = Math.max(prev * 3, inp.baseDelay);
            return Math.min(inp.capDelay, inp.baseDelay + rand() * (hi - inp.baseDelay));
        }
        return temp;
    }

    /* Min, expected, and max delay per retry. Expected is null for
       decorrelated until the simulation fills it in. */
    function delayRanges(inp) {
        var rows = [];
        var decorrelatedMax = inp.baseDelay;
        for (var i = 0; i < inp.attempts - 1; i++) {
            var temp = ceiling(inp, i);
            var row = { retry: i + 1, ceiling: temp, min: 0, expected: null, max: temp };
            if (inp.jitter === 'full') { row.min = 0; row.expected = temp / 2; }
            if (inp.jitter === 'equal') { row.min = temp / 2; row.expected = temp * 0.75; }
            if (inp.jitter === 'none') { row.min = temp; row.expected = temp; }
            if (inp.jitter === 'decorrelated') {
                decorrelatedMax = Math.min(inp.capDelay, decorrelatedMax * 3);
                row.min = Math.min(inp.baseDelay, inp.capDelay);
                row.max = decorrelatedMax;
                row.ceiling = decorrelatedMax;
            }
            rows.push(row);
        }
        return rows;
    }

    /* Simulate the total wait when every attempt fails. Returns the mean and
       p95 total, plus the mean sleep per retry. */
    function simulate(inp) {
        var rand = mulberry32(SIM_SEED);
        var retries = inp.attempts - 1;
        var totals = new Array(SIM_RUNS);
        var perRetrySum = new Array(retries).fill(0);
        for (var run = 0; run < SIM_RUNS; run++) {
            var prev = inp.baseDelay;
            var total = 0;
            for (var i = 0; i < retries; i++) {
                var sleep = drawSleep(inp, i, prev, rand);
                prev = sleep;
                total += sleep;
                perRetrySum[i] += sleep;
            }
            totals[run] = total;
        }
        totals.sort(function (a, b) { return a - b; });
        var mean = totals.reduce(function (a, b) { return a + b; }, 0) / SIM_RUNS;
        return {
            mean: mean,
            p95: totals[Math.min(SIM_RUNS - 1, Math.floor(0.95 * SIM_RUNS))],
            perRetryMean: perRetrySum.map(function (s) { return s / SIM_RUNS; })
        };
    }

    function readInputs() {
        function num(id) {
            var v = String($(id).value).trim();
            return v === '' ? null : parseFloat(v);
        }
        return {
            jitter: $('jitter').value,
            baseDelay: num('baseDelay'),
            multiplier: num('multiplier'),
            capDelay: num('capDelay'),
            attempts: num('attempts'),
            attemptMs: num('attemptMs'),
            budgetSec: num('budgetSec'),
            failPct: num('failPct')
        };
    }

    function validate(inp) {
        if (['full', 'equal', 'decorrelated', 'none'].indexOf(inp.jitter) < 0) return 'Pick a jitter strategy.';
        if (!isFinite(inp.baseDelay) || inp.baseDelay < 1 || inp.baseDelay > 3600000) return 'Enter a base delay between 1 ms and 3,600,000 ms.';
        if (!isFinite(inp.multiplier) || inp.multiplier < 1 || inp.multiplier > 10) return 'Enter a multiplier between 1 and 10. Use 1 for a fixed delay.';
        if (!isFinite(inp.capDelay) || inp.capDelay < 1 || inp.capDelay > 86400000) return 'Enter a delay cap between 1 ms and 86,400,000 ms.';
        if (!isFinite(inp.attempts) || inp.attempts !== Math.floor(inp.attempts) || inp.attempts < 2 || inp.attempts > 20) return 'Enter max attempts as a whole number between 2 and 20, including the first try.';
        if (inp.attemptMs !== null && (!isFinite(inp.attemptMs) || inp.attemptMs < 0 || inp.attemptMs > 3600000)) return 'Time per attempt must be between 0 and 3,600,000 ms, or blank.';
        if (inp.budgetSec !== null && (!isFinite(inp.budgetSec) || inp.budgetSec <= 0 || inp.budgetSec > 86400)) return 'Total budget must be greater than 0 seconds, or blank.';
        if (inp.failPct !== null && (!isFinite(inp.failPct) || inp.failPct < 0 || inp.failPct > 100)) return 'Failure chance must be between 0 and 100 percent, or blank.';
        return null;
    }

    function fillForm(inp) {
        $('jitter').value = inp.jitter;
        ['baseDelay', 'multiplier', 'capDelay', 'attempts', 'attemptMs', 'budgetSec', 'failPct'].forEach(function (id) {
            $(id).value = inp[id] === null || inp[id] === undefined ? '' : inp[id];
        });
    }

    function save(inp) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(inp)); } catch (e) { /* ignore */ }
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
            var params = new URLSearchParams(location.hash.slice(1));
            if (!params.get('jitter')) return null;
            function num(key) {
                var v = params.get(key);
                return v === null || v === '' ? null : parseFloat(v);
            }
            return {
                jitter: params.get('jitter'),
                baseDelay: num('base'), multiplier: num('mult'), capDelay: num('cap'),
                attempts: num('attempts'), attemptMs: num('attemptMs'),
                budgetSec: num('budget'), failPct: num('fail')
            };
        } catch (e) { return null; }
    }
    function hashFor(inp) {
        var params = new URLSearchParams();
        params.set('jitter', inp.jitter);
        params.set('base', inp.baseDelay);
        params.set('mult', inp.multiplier);
        params.set('cap', inp.capDelay);
        params.set('attempts', inp.attempts);
        if (inp.attemptMs !== null) params.set('attemptMs', inp.attemptMs);
        if (inp.budgetSec !== null) params.set('budget', inp.budgetSec);
        if (inp.failPct !== null) params.set('fail', inp.failPct);
        return params.toString();
    }

    function drawChart(rows) {
        var canvas = $('delayChart');
        var ctx = canvas.getContext('2d');
        var W = canvas.width, H = canvas.height;
        ctx.clearRect(0, 0, W, H);
        var padL = 64, padR = 16, padT = 18, padB = 34;
        var plotW = W - padL - padR, plotH = H - padT - padB;
        var maxVal = Math.max.apply(null, rows.map(function (r) { return r.max; }).concat([1]));
        var slot = plotW / rows.length;
        var barW = Math.min(52, slot * 0.55);
        var dark = document.documentElement.getAttribute('data-theme') !== 'light';
        var axis = dark ? '#8c8c8c' : '#666666';
        var grid = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';

        ctx.font = '11px Inter, sans-serif';
        for (var g = 0; g <= 4; g++) {
            var val = maxVal * g / 4;
            var y = padT + plotH - plotH * g / 4;
            ctx.strokeStyle = grid;
            ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
            ctx.fillStyle = axis;
            ctx.textAlign = 'right';
            ctx.fillText(fmtDur(val), padL - 8, y + 4);
        }
        rows.forEach(function (row, i) {
            var cx = padL + slot * i + slot / 2;
            var yMax = padT + plotH - (row.max / maxVal) * plotH;
            var yMin = padT + plotH - (row.min / maxVal) * plotH;
            var yExp = padT + plotH - (row.expected / maxVal) * plotH;
            ctx.fillStyle = 'rgba(229,9,20,0.55)';
            ctx.fillRect(cx - barW / 2, yMax, barW, Math.max(2, yMin - yMax));
            ctx.strokeStyle = '#f5c518';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(cx - barW / 2 - 4, yExp);
            ctx.lineTo(cx + barW / 2 + 4, yExp);
            ctx.stroke();
            ctx.lineWidth = 1;
            ctx.fillStyle = axis;
            ctx.textAlign = 'center';
            ctx.fillText('Retry ' + row.retry, cx, H - 12);
        });
    }

    function codeFor(inp, lang) {
        var base = Math.round(inp.baseDelay);
        var cap = Math.round(inp.capDelay);
        var mult = inp.multiplier;
        var attempts = inp.attempts;
        if (lang === 'java') {
            var body;
            if (inp.jitter === 'full') body = '        long ceiling = Math.min(CAP_MS, (long) (BASE_MS * Math.pow(MULTIPLIER, retry)));\n        return ThreadLocalRandom.current().nextLong(ceiling + 1);';
            else if (inp.jitter === 'equal') body = '        long ceiling = Math.min(CAP_MS, (long) (BASE_MS * Math.pow(MULTIPLIER, retry)));\n        return ceiling / 2 + ThreadLocalRandom.current().nextLong(ceiling / 2 + 1);';
            else if (inp.jitter === 'decorrelated') body = '        long hi = Math.max(previousSleepMs * 3, BASE_MS);\n        long sleep = BASE_MS + ThreadLocalRandom.current().nextLong(hi - BASE_MS + 1);\n        return Math.min(CAP_MS, sleep);';
            else body = '        return Math.min(CAP_MS, (long) (BASE_MS * Math.pow(MULTIPLIER, retry)));';
            var sig = inp.jitter === 'decorrelated'
                ? '    // previousSleepMs starts at BASE_MS; pass back the last returned value.\n    static long nextDelayMs(long previousSleepMs) {'
                : '    // retry starts at 0 for the first retry.\n    static long nextDelayMs(int retry) {';
            return 'import java.util.concurrent.ThreadLocalRandom;\n\n'
                + 'final class RetryPolicy {\n'
                + '    static final long BASE_MS = ' + base + ';\n'
                + '    static final long CAP_MS = ' + cap + ';\n'
                + (inp.jitter === 'decorrelated' ? '' : '    static final double MULTIPLIER = ' + mult + ';\n')
                + '    static final int MAX_ATTEMPTS = ' + attempts + '; // including the first try\n\n'
                + sig + '\n' + body + '\n    }\n}';
        }
        if (lang === 'python') {
            var pyBody;
            if (inp.jitter === 'full') pyBody = '    ceiling = min(CAP_MS, BASE_MS * MULTIPLIER ** retry)\n    return random.uniform(0, ceiling)';
            else if (inp.jitter === 'equal') pyBody = '    ceiling = min(CAP_MS, BASE_MS * MULTIPLIER ** retry)\n    return ceiling / 2 + random.uniform(0, ceiling / 2)';
            else if (inp.jitter === 'decorrelated') pyBody = '    hi = max(previous_sleep_ms * 3, BASE_MS)\n    return min(CAP_MS, random.uniform(BASE_MS, hi))';
            else pyBody = '    return min(CAP_MS, BASE_MS * MULTIPLIER ** retry)';
            var pySig = inp.jitter === 'decorrelated'
                ? '# previous_sleep_ms starts at BASE_MS; pass back the last returned value.\ndef next_delay_ms(previous_sleep_ms):'
                : '# retry starts at 0 for the first retry.\ndef next_delay_ms(retry):';
            return 'import random\n\n'
                + 'BASE_MS = ' + base + '\n'
                + 'CAP_MS = ' + cap + '\n'
                + (inp.jitter === 'decorrelated' ? '' : 'MULTIPLIER = ' + mult + '\n')
                + 'MAX_ATTEMPTS = ' + attempts + '  # including the first try\n\n'
                + pySig + '\n' + pyBody;
        }
        var jsBody;
        if (inp.jitter === 'full') jsBody = '  const ceiling = Math.min(CAP_MS, BASE_MS * MULTIPLIER ** retry);\n  return Math.random() * ceiling;';
        else if (inp.jitter === 'equal') jsBody = '  const ceiling = Math.min(CAP_MS, BASE_MS * MULTIPLIER ** retry);\n  return ceiling / 2 + Math.random() * (ceiling / 2);';
        else if (inp.jitter === 'decorrelated') jsBody = '  const hi = Math.max(previousSleepMs * 3, BASE_MS);\n  return Math.min(CAP_MS, BASE_MS + Math.random() * (hi - BASE_MS));';
        else jsBody = '  return Math.min(CAP_MS, BASE_MS * MULTIPLIER ** retry);';
        var jsSig = inp.jitter === 'decorrelated'
            ? '// previousSleepMs starts at BASE_MS; pass back the last returned value.\nfunction nextDelayMs(previousSleepMs) {'
            : '// retry starts at 0 for the first retry.\nfunction nextDelayMs(retry) {';
        return 'const BASE_MS = ' + base + ';\n'
            + 'const CAP_MS = ' + cap + ';\n'
            + (inp.jitter === 'decorrelated' ? '' : 'const MULTIPLIER = ' + mult + ';\n')
            + 'const MAX_ATTEMPTS = ' + attempts + '; // including the first try\n\n'
            + jsSig + '\n' + jsBody + '\n}';
    }

    function renderCode() {
        if (!lastInputs) { $('codeBlock').textContent = ''; return; }
        $('codeBlock').textContent = codeFor(lastInputs, $('codeLang').value);
    }

    function calculate() {
        var inp = readInputs();
        var error = validate(inp);
        var errorBox = $('formError');
        if (error) {
            errorBox.textContent = error;
            errorBox.hidden = false;
            return;
        }
        errorBox.hidden = true;
        lastInputs = inp;
        save(inp);
        $('copyLinkBtn').dataset.link = '#' + hashFor(inp);

        var attemptMs = inp.attemptMs || 0;
        var rows = delayRanges(inp);
        var sim = simulate(inp);
        rows.forEach(function (row, i) {
            if (row.expected === null) row.expected = sim.perRetryMean[i];
        });

        var expectedWait = rows.reduce(function (a, r) { return a + r.expected; }, 0);
        var worstWait = rows.reduce(function (a, r) { return a + r.max; }, 0);
        var attemptsTime = attemptMs * inp.attempts;
        var retries = inp.attempts - 1;

        $('resultExpected').textContent = fmtDur(expectedWait);
        $('resultExpectedSub').textContent = 'of waiting across ' + retries + (retries === 1 ? ' retry' : ' retries') + ', if every attempt fails';
        $('resultP95').textContent = fmtDur(sim.p95);
        $('resultP95Sub').textContent = '95% of simulated runs wait less than this';
        $('resultWorst').textContent = fmtDur(worstWait);
        $('resultWorstSub').textContent = 'every sleep at its maximum';

        if (inp.failPct === null) {
            $('resultSuccess').textContent = '—';
            $('resultSuccessSub').textContent = 'add a failure chance to see the odds';
        } else {
            var pFail = inp.failPct / 100;
            var success = 1 - Math.pow(pFail, inp.attempts);
            var expectedCalls = pFail >= 1 ? inp.attempts : (1 - Math.pow(pFail, inp.attempts)) / (1 - pFail);
            $('resultSuccess').textContent = (success * 100).toFixed(success > 0.999 ? 2 : 1) + '%';
            $('resultSuccessSub').textContent = 'at ' + inp.failPct + '% failure per attempt; ' + expectedCalls.toFixed(2) + ' calls expected';
        }

        /* Verdict: budget first, then the warnings worth saying out loud. */
        var notes = [];
        if (inp.budgetSec !== null) {
            var budgetMs = inp.budgetSec * 1000;
            var expectedElapsed = expectedWait + attemptsTime;
            var worstElapsed = worstWait + attemptsTime;
            if (worstElapsed <= budgetMs) {
                notes.push('This fits your ' + fmtDur(budgetMs) + ' budget even in the worst case: ' + fmtDur(worstElapsed) + ' all in, including ' + fmtDur(attemptsTime) + ' spent inside the attempts themselves.');
            } else if (expectedElapsed <= budgetMs) {
                notes.push('This fits your ' + fmtDur(budgetMs) + ' budget on an average run (' + fmtDur(expectedElapsed) + ' all in), but not in the worst case (' + fmtDur(worstElapsed) + '). If the budget is a hard deadline, cut an attempt or lower the cap, and enforce the deadline in code so a late retry never starts.');
            } else {
                notes.push('This does not fit your ' + fmtDur(budgetMs) + ' budget: even the expected run takes ' + fmtDur(expectedElapsed) + ' all in, and the worst case is ' + fmtDur(worstElapsed) + '. Cut attempts, lower the base or cap, or raise the budget on purpose rather than by accident.');
            }
        }
        if (inp.jitter === 'none') {
            notes.push('No jitter means every client that failed together retries together, in waves. That is the thundering herd the jitter formulas exist to prevent. Full jitter costs nothing to add.');
        }
        if (inp.capDelay < inp.baseDelay) {
            notes.push('Your cap is below your base delay, so the ceiling is the cap from the first retry and the multiplier never gets a chance to matter.');
        }
        if (inp.attempts >= 8 && inp.failPct !== null && inp.failPct >= 50) {
            notes.push('With this failure rate and attempt count, a struggling dependency receives several times its normal load from retries alone. Consider a circuit breaker alongside the retry policy.');
        }
        var verdictBox = $('verdictBox');
        if (notes.length) {
            $('verdictText').textContent = notes.join(' ');
            verdictBox.hidden = false;
        } else {
            verdictBox.hidden = true;
        }

        /* Table with running elapsed times. */
        var cumExpected = attemptMs;
        var cumWorst = attemptMs;
        lastRows = rows.map(function (row) {
            cumExpected += row.expected + attemptMs;
            cumWorst += row.max + attemptMs;
            return {
                retry: row.retry, ceiling: row.ceiling, min: row.min,
                expected: row.expected, max: row.max,
                elapsedExpected: cumExpected, elapsedWorst: cumWorst
            };
        });
        $('scenarioBody').innerHTML = lastRows.map(function (row) {
            return '<tr><td>Retry ' + row.retry + '</td>'
                + '<td>' + fmtDur(row.ceiling) + '</td>'
                + '<td>' + fmtDur(row.min) + '</td>'
                + '<td>' + fmtDur(row.expected) + '</td>'
                + '<td>' + fmtDur(row.max) + '</td>'
                + '<td>' + fmtDur(row.elapsedExpected) + '</td>'
                + '<td>' + fmtDur(row.elapsedWorst) + '</td></tr>';
        }).join('');

        drawChart(rows);
        renderCode();
    }

    function exportCsv() {
        if (!lastRows.length) return;
        var lines = ['retry,ceiling_ms,min_delay_ms,expected_delay_ms,max_delay_ms,elapsed_expected_ms,elapsed_worst_ms'];
        lastRows.forEach(function (row) {
            lines.push([row.retry, Math.round(row.ceiling), Math.round(row.min),
                Math.round(row.expected), Math.round(row.max),
                Math.round(row.elapsedExpected), Math.round(row.elapsedWorst)].join(','));
        });
        var blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'retry-budget-planner.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    $('calcForm').addEventListener('submit', function (e) { e.preventDefault(); calculate(); });
    ['jitter', 'baseDelay', 'multiplier', 'capDelay', 'attempts', 'attemptMs', 'budgetSec', 'failPct'].forEach(function (id) {
        $(id).addEventListener('change', calculate);
    });
    $('sampleBtn').addEventListener('click', function () { fillForm(SAMPLES.api); calculate(); });
    $('resetBtn').addEventListener('click', function () {
        fillForm({ jitter: 'full', baseDelay: '', multiplier: '', capDelay: '', attempts: '', attemptMs: '', budgetSec: '', failPct: '' });
        $('formError').hidden = true;
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
    });
    $('exportCsvBtn').addEventListener('click', exportCsv);
    $('codeLang').addEventListener('change', renderCode);
    $('copyCodeBtn').addEventListener('click', function () {
        var done = function () {
            var note = $('copyCodeNote');
            note.hidden = false;
            setTimeout(function () { note.hidden = true; }, 3000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText($('codeBlock').textContent).then(done, done);
        } else { done(); }
    });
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
    document.querySelectorAll('[data-preset]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var preset = SAMPLES[btn.getAttribute('data-preset')];
            if (preset) { fillForm(preset); calculate(); }
        });
    });

    /* Start: link hash wins, then saved inputs, then the API sample. */
    var initial = loadFromHash() || loadSaved() || SAMPLES.api;
    if (validate(initial)) initial = SAMPLES.api;
    fillForm(initial);
    calculate();
})();
