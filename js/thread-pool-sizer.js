'use strict';

/* Thread Pool Sizer
   Little's law for average busy threads, Erlang C (M/M/c) for queue waits.
   All logic runs in the browser. Settings persist in localStorage only. */

var STORAGE_KEY = 'thread-pool-sizer-settings';

var PRESETS = {
    api: { arrivalRate: 400, serviceMs: 120, currentThreads: 80, targetUtil: 70, burstFactor: 1.5, queueCapacity: 200, poolSize: 120 },
    checkout: { arrivalRate: 900, serviceMs: 250, currentThreads: 500, targetUtil: 70, burstFactor: 2, queueCapacity: 500, poolSize: 200 },
    worker: { arrivalRate: 40, serviceMs: 2000, currentThreads: 140, targetUtil: 80, burstFactor: 1.3, queueCapacity: 1000, poolSize: '' }
};

var FIELDS = ['arrivalRate', 'serviceMs', 'currentThreads', 'targetUtil', 'burstFactor', 'queueCapacity', 'poolSize'];

var lastResult = null;

function $(id) { return document.getElementById(id); }

function fmtNum(value, digits) {
    if (!isFinite(value)) return '—';
    return value.toLocaleString('en-US', {
        minimumFractionDigits: digits || 0,
        maximumFractionDigits: digits || 0
    });
}

function fmtPct(ratio, digits) {
    if (!isFinite(ratio)) return '—';
    return (ratio * 100).toFixed(digits === undefined ? 0 : digits) + '%';
}

function fmtMs(seconds) {
    if (!isFinite(seconds)) return 'grows without bound';
    var ms = seconds * 1000;
    if (ms < 1) return 'under 1 ms';
    if (ms < 1000) return fmtNum(Math.round(ms)) + ' ms';
    return (seconds).toFixed(seconds < 10 ? 2 : 1) + ' s';
}

/* Erlang B by the stable recursion, then Erlang C from it.
   a = offered load in Erlangs, c = servers (threads). */
function erlangC(a, c) {
    if (c <= a) return 1;
    var b = 1;
    for (var n = 1; n <= c; n++) {
        b = (a * b) / (n + a * b);
    }
    var rho = a / c;
    return b / (1 - rho * (1 - b));
}

/* Queue stats for one pool size at one arrival rate.
   lambda: req/s, serviceSec: mean hold time, c: threads. */
function queueStats(lambda, serviceSec, c) {
    var a = lambda * serviceSec;
    var util = a / c;
    var maxRate = c / serviceSec;
    if (util >= 1) {
        return { threads: c, util: util, maxRate: maxRate, probWait: 1, avgWaitSec: Infinity, p95WaitSec: Infinity };
    }
    var pw = erlangC(a, c);
    var drainRate = c / serviceSec - lambda; /* per second */
    var avgWait = pw / drainRate;
    var p95Wait = pw <= 0.05 ? 0 : -Math.log(0.05 / pw) / drainRate;
    return { threads: c, util: util, maxRate: maxRate, probWait: pw, avgWaitSec: avgWait, p95WaitSec: p95Wait };
}

function readInputs() {
    var values = {};
    FIELDS.forEach(function (field) {
        var raw = $(field).value.trim();
        values[field] = raw === '' ? null : Number(raw);
    });
    return values;
}

function validate(v) {
    var required = ['arrivalRate', 'serviceMs', 'currentThreads', 'targetUtil', 'burstFactor'];
    for (var i = 0; i < required.length; i++) {
        if (v[required[i]] === null || !isFinite(v[required[i]])) {
            return 'Fill in requests per second, hold time, current threads, target utilization, and burst multiplier.';
        }
    }
    if (v.arrivalRate <= 0 || v.arrivalRate > 100000) return 'Requests per second must be between 0 and 100,000.';
    if (v.serviceMs <= 0 || v.serviceMs > 60000) return 'Thread hold time must be between 0 and 60,000 ms.';
    if (v.currentThreads < 1 || v.currentThreads > 100000) return 'Current threads must be between 1 and 100,000.';
    if (v.targetUtil < 10 || v.targetUtil > 95) return 'Target utilization must be between 10% and 95%.';
    if (v.burstFactor < 1 || v.burstFactor > 10) return 'Burst multiplier must be between 1 and 10.';
    if (v.queueCapacity !== null && (v.queueCapacity < 0 || v.queueCapacity > 1000000)) return 'Queue capacity must be between 0 and 1,000,000.';
    if (v.poolSize !== null && (v.poolSize < 1 || v.poolSize > 100000)) return 'Connection pool size must be between 1 and 100,000.';
    var offeredBurst = v.arrivalRate * v.burstFactor * v.serviceMs / 1000;
    if (offeredBurst > 50000) {
        return 'That load needs over 50,000 busy threads on average. This page stops there; scale the numbers down per instance first.';
    }
    return null;
}

function calculate(v) {
    var serviceSec = v.serviceMs / 1000;
    var burstRate = v.arrivalRate * v.burstFactor;
    var busyAvg = v.arrivalRate * serviceSec;
    var busyBurst = burstRate * serviceSec;
    var target = v.targetUtil / 100;
    var recommended = Math.max(1, Math.ceil(busyBurst / target));
    var current = queueStats(v.arrivalRate, serviceSec, v.currentThreads);
    var currentBurst = queueStats(burstRate, serviceSec, v.currentThreads);
    var recommendedStats = queueStats(burstRate, serviceSec, recommended);

    var factors = [0.5, 0.75, 1, 1.25, 1.5, 2];
    var seen = {};
    var scenarios = [];
    factors.forEach(function (factor) {
        var threads = Math.max(1, Math.round(recommended * factor));
        if (seen[threads]) return;
        seen[threads] = true;
        scenarios.push(queueStats(burstRate, serviceSec, threads));
    });
    scenarios.sort(function (x, y) { return x.threads - y.threads; });

    return {
        inputs: v,
        serviceSec: serviceSec,
        burstRate: burstRate,
        busyAvg: busyAvg,
        busyBurst: busyBurst,
        target: target,
        recommended: recommended,
        current: current,
        currentBurst: currentBurst,
        recommendedStats: recommendedStats,
        scenarios: scenarios
    };
}

function verdictText(r) {
    var v = r.inputs;
    var parts = [];
    if (r.currentBurst.util >= 1) {
        parts.push('Your current ' + fmtNum(v.currentThreads) + ' threads cannot carry burst traffic: they top out at ' +
            fmtNum(Math.round(r.currentBurst.maxRate)) + ' req/s against ' + fmtNum(Math.round(r.burstRate)) +
            ' arriving, so the queue grows until something times out or gets rejected.');
    } else if (r.currentBurst.util > 0.85) {
        parts.push('Your current ' + fmtNum(v.currentThreads) + ' threads survive the burst on paper, at ' +
            fmtPct(r.currentBurst.util) + ' utilization, but waits will be long and spiky: average queue wait ' +
            fmtMs(r.currentBurst.avgWaitSec) + ', p95 ' + fmtMs(r.currentBurst.p95WaitSec) + '.');
    } else if (r.currentBurst.util >= r.target - 0.1) {
        parts.push('Your current ' + fmtNum(v.currentThreads) + ' threads look about right: ' +
            fmtPct(r.currentBurst.util) + ' utilization at burst, average queue wait ' + fmtMs(r.currentBurst.avgWaitSec) + '.');
    } else {
        parts.push('Your current ' + fmtNum(v.currentThreads) + ' threads are more than this traffic needs: only ' +
            fmtPct(r.currentBurst.util) + ' utilized even at burst. The recommended ' + fmtNum(r.recommended) +
            ' would still hold your ' + fmtPct(r.target) + ' target.');
    }
    if (v.poolSize !== null && r.recommended > v.poolSize) {
        parts.push('Watch the downstream pool: ' + fmtNum(r.recommended) + ' recommended threads against ' +
            fmtNum(v.poolSize) + ' connections means most threads would wait on a connection. Raise the pool, or cut the hold time, before adding threads.');
    }
    if (v.queueCapacity !== null && r.currentBurst.util >= 1) {
        var fillRate = r.burstRate - r.currentBurst.maxRate;
        parts.push('At burst the queue of ' + fmtNum(v.queueCapacity) + ' fills in about ' +
            fmtMs(v.queueCapacity / fillRate) + ', after which new requests are rejected or time out waiting.');
    } else if (v.queueCapacity !== null && v.queueCapacity > 0) {
        parts.push('A full queue of ' + fmtNum(v.queueCapacity) + ' takes about ' +
            fmtMs(v.queueCapacity / r.currentBurst.maxRate) + ' to drain at the current pool size. If that is longer than your request timeout, the queue is too deep: reject early instead of queueing work that will expire.');
    }
    return parts.join(' ');
}

function render(r) {
    var v = r.inputs;
    $('resultThreads').textContent = fmtNum(r.recommended);
    $('resultThreadsSub').textContent = 'at ' + fmtPct(r.target) + ' target, burst ' + fmtNum(Math.round(r.burstRate)) + ' req/s';
    $('resultBusy').textContent = fmtNum(r.busyAvg, r.busyAvg < 10 ? 1 : 0);
    $('resultBusySub').textContent = fmtNum(r.busyBurst, r.busyBurst < 10 ? 1 : 0) + ' busy at burst';
    $('resultUtil').textContent = fmtPct(r.current.util);
    $('resultUtilSub').textContent = fmtPct(r.currentBurst.util) + ' at burst, max ' + fmtNum(Math.round(r.current.maxRate)) + ' req/s';
    $('resultWait').textContent = fmtMs(r.current.avgWaitSec);
    $('resultWaitSub').textContent = 'p95 ' + fmtMs(r.current.p95WaitSec) + ', ' + fmtPct(r.current.probWait) + ' of requests wait';

    $('verdictBox').hidden = false;
    $('verdictText').textContent = verdictText(r);

    var body = $('scenarioBody');
    body.innerHTML = '';
    r.scenarios.forEach(function (s) {
        var row = document.createElement('tr');
        var cells = [
            fmtNum(s.threads) + (s.threads === r.recommended ? ' (recommended)' : ''),
            fmtPct(s.util),
            fmtNum(Math.round(s.maxRate)),
            fmtPct(s.probWait),
            fmtMs(s.avgWaitSec),
            fmtMs(s.p95WaitSec)
        ];
        cells.forEach(function (text, index) {
            var td = document.createElement('td');
            td.textContent = text;
            if (index === 1) td.className = s.util >= 1 ? 'pl-loss' : (s.util <= r.target ? 'pl-profit' : '');
            row.appendChild(td);
        });
        body.appendChild(row);
    });

    drawChart(r);
    renderCode(r);
    lastResult = r;
}

function drawChart(r) {
    var canvas = $('utilChart');
    var ctx = canvas.getContext('2d');
    var width = canvas.width;
    var height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    var styles = getComputedStyle(document.documentElement);
    var textColor = styles.getPropertyValue('--text-muted').trim() || '#8c8c8c';
    var borderColor = styles.getPropertyValue('--border').trim() || '#333333';

    var padLeft = 44;
    var padRight = 12;
    var padTop = 14;
    var padBottom = 34;
    var plotW = width - padLeft - padRight;
    var plotH = height - padTop - padBottom;
    var maxUtil = Math.max(1.15, Math.max.apply(null, r.scenarios.map(function (s) { return s.util; })) * 1.08);

    function y(util) { return padTop + plotH - (util / maxUtil) * plotH; }

    ctx.strokeStyle = borderColor;
    ctx.fillStyle = textColor;
    ctx.font = '11px Inter, sans-serif';
    ctx.lineWidth = 1;
    [0, 0.5, 1].forEach(function (gridUtil) {
        ctx.beginPath();
        ctx.moveTo(padLeft, y(gridUtil));
        ctx.lineTo(width - padRight, y(gridUtil));
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(fmtPct(gridUtil), padLeft - 6, y(gridUtil) + 4);
    });

    var slot = plotW / r.scenarios.length;
    var barW = Math.min(64, slot * 0.6);
    r.scenarios.forEach(function (s, index) {
        var x = padLeft + slot * index + (slot - barW) / 2;
        var top = y(Math.min(s.util, maxUtil));
        ctx.fillStyle = s.util >= 1 ? 'rgba(229, 9, 20, 0.85)' : (s.util <= r.target ? 'rgba(46, 160, 90, 0.75)' : 'rgba(245, 197, 24, 0.8)');
        ctx.fillRect(x, top, barW, padTop + plotH - top);
        ctx.fillStyle = textColor;
        ctx.textAlign = 'center';
        ctx.fillText(fmtNum(s.threads), x + barW / 2, height - 18);
        ctx.fillText(fmtPct(s.util), x + barW / 2, Math.max(padTop + 10, top - 5));
    });
    ctx.fillText('threads', padLeft + plotW / 2, height - 4);

    ctx.strokeStyle = '#f5c518';
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, y(r.target));
    ctx.lineTo(width - padRight, y(r.target));
    ctx.stroke();
    ctx.strokeStyle = '#e5e5e5';
    ctx.beginPath();
    ctx.moveTo(padLeft, y(1));
    ctx.lineTo(width - padRight, y(1));
    ctx.stroke();
    ctx.setLineDash([]);
}

function codeSnippet(r, lang) {
    var v = r.inputs;
    var threads = r.recommended;
    var queue = v.queueCapacity === null ? Math.max(50, threads * 2) : v.queueCapacity;
    var note = 'Sized for ' + fmtNum(Math.round(r.burstRate)) + ' req/s burst, ' + v.serviceMs +
        ' ms hold time, ' + fmtPct(r.target) + ' target utilization.';
    if (lang === 'java') {
        return '// ' + note + '\n' +
            'ThreadPoolExecutor executor = new ThreadPoolExecutor(\n' +
            '    ' + threads + ', ' + threads + ',\n' +
            '    60L, TimeUnit.SECONDS,\n' +
            '    new ArrayBlockingQueue<>(' + Math.max(1, queue) + '),\n' +
            '    new ThreadPoolExecutor.AbortPolicy());\n' +
            '// AbortPolicy rejects when the queue is full. Failing fast beats\n' +
            '// queueing work that will time out before it runs.';
    }
    if (lang === 'python') {
        return '# ' + note + '\n' +
            'from concurrent.futures import ThreadPoolExecutor\n\n' +
            'executor = ThreadPoolExecutor(max_workers=' + threads + ')\n' +
            '# ThreadPoolExecutor has no bounded queue. Guard submissions\n' +
            '# with a semaphore of ' + (threads + Math.max(0, queue)) + ' permits (threads + queue)\n' +
            '# if you need backpressure instead of an unbounded backlog.';
    }
    return '# ' + note + '\n' +
        'server.tomcat.threads.max=' + threads + '\n' +
        'server.tomcat.threads.min-spare=' + Math.max(5, Math.round(threads / 4)) + '\n' +
        'server.tomcat.accept-count=' + Math.max(0, queue) + '\n' +
        '# accept-count is the queue of connections waiting for a thread.\n' +
        '# Past it, new connections are refused. That is the point:\n' +
        '# a refused request can retry elsewhere, a queued one just ages.';
}

function renderCode(r) {
    $('codeBlock').textContent = codeSnippet(r, $('codeLang').value);
}

function saveSettings(v) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(v)); } catch (e) { /* private mode */ }
}

function applyValues(values) {
    FIELDS.forEach(function (field) {
        $(field).value = values[field] === null || values[field] === undefined ? '' : values[field];
    });
}

function run() {
    var v = readInputs();
    var error = validate(v);
    var errorBox = $('formError');
    if (error) {
        errorBox.textContent = error;
        errorBox.hidden = false;
        return false;
    }
    errorBox.hidden = true;
    render(calculate(v));
    saveSettings(v);
    return true;
}

function copyText(text, noteId) {
    function done() {
        var note = $(noteId);
        note.hidden = false;
        setTimeout(function () { note.hidden = true; }, 3000);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else {
        fallbackCopy(text);
        done();
    }
}

function fallbackCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (e) { /* nothing else to do */ }
    document.body.removeChild(area);
}

function exportCsv() {
    if (!lastResult) return;
    var lines = ['threads,utilization_at_burst,max_requests_per_second,chance_of_waiting,avg_queue_wait_ms,p95_queue_wait_ms'];
    lastResult.scenarios.forEach(function (s) {
        lines.push([
            s.threads,
            s.util.toFixed(4),
            Math.round(s.maxRate),
            s.probWait.toFixed(4),
            isFinite(s.avgWaitSec) ? Math.round(s.avgWaitSec * 1000) : '',
            isFinite(s.p95WaitSec) ? Math.round(s.p95WaitSec * 1000) : ''
        ].join(','));
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'thread-pool-sizer.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
}

function init() {
    var params = new URLSearchParams(window.location.search);
    var fromUrl = {};
    var hasUrl = false;
    FIELDS.forEach(function (field) {
        if (params.has(field)) { fromUrl[field] = params.get(field); hasUrl = true; }
    });
    if (hasUrl) {
        applyValues(fromUrl);
    } else {
        var saved = null;
        try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) { saved = null; }
        applyValues(saved || PRESETS.api);
    }
    run();

    $('calcForm').addEventListener('submit', function (event) {
        event.preventDefault();
        run();
    });
    FIELDS.forEach(function (field) {
        $(field).addEventListener('input', run);
    });
    document.querySelectorAll('.preset-btn').forEach(function (button) {
        button.addEventListener('click', function () {
            applyValues(PRESETS[button.getAttribute('data-preset')]);
            run();
        });
    });
    $('sampleBtn').addEventListener('click', function () {
        applyValues(PRESETS.api);
        run();
    });
    $('resetBtn').addEventListener('click', function () {
        applyValues({ arrivalRate: '', serviceMs: '', currentThreads: '', targetUtil: 70, burstFactor: 1.5, queueCapacity: '', poolSize: '' });
        $('formError').hidden = true;
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
    });
    $('copyLinkBtn').addEventListener('click', function () {
        var v = readInputs();
        var query = new URLSearchParams();
        FIELDS.forEach(function (field) {
            if (v[field] !== null && isFinite(v[field])) query.set(field, v[field]);
        });
        copyText(window.location.origin + window.location.pathname + '?' + query.toString(), 'copyNote');
    });
    $('codeLang').addEventListener('change', function () {
        if (lastResult) renderCode(lastResult);
    });
    $('copyCodeBtn').addEventListener('click', function () {
        copyText($('codeBlock').textContent, 'copyCodeNote');
    });
    $('exportCsvBtn').addEventListener('click', exportCsv);
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', init);
}

/* Exported for the verification script; harmless in the browser. */
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { erlangC: erlangC, queueStats: queueStats, calculate: calculate, validate: validate };
}
