/* GPU VRAM Estimator for LLMs
   Weights + KV cache + runtime allowance, checked against common GPUs.
   All arithmetic runs in the browser. Settings persist in localStorage
   and can be shared through the URL. */

(function () {
    'use strict';

    var STORAGE_KEY = 'gpu-vram-estimator-v1';

    /* Model shapes from the published Llama configs. */
    var PRESETS = {
        'llama31-8b': { paramsB: 8.03, layers: 32, kvHeads: 8, headDim: 128 },
        'llama33-70b': { paramsB: 70.55, layers: 80, kvHeads: 8, headDim: 128 },
        'llama32-1b': { paramsB: 1.24, layers: 16, kvHeads: 8, headDim: 64 },
        'llama2-7b': { paramsB: 7, layers: 32, kvHeads: 32, headDim: 128 }
    };

    /* NVIDIA published memory and bandwidth, checked December 2026. */
    var GPUS = [
        { name: 'RTX 4090', vramGB: 24, bandwidthGBs: 1008, type: 'GDDR6X' },
        { name: 'RTX 5090', vramGB: 32, bandwidthGBs: 1792, type: 'GDDR7' },
        { name: 'A100 40GB', vramGB: 40, bandwidthGBs: 1600, type: 'HBM2e' },
        { name: 'L40S', vramGB: 48, bandwidthGBs: 864, type: 'GDDR6 ECC' },
        { name: 'A100 80GB', vramGB: 80, bandwidthGBs: 2039, type: 'HBM2e' },
        { name: 'H100 SXM', vramGB: 80, bandwidthGBs: 3350, type: 'HBM3' },
        { name: 'H200', vramGB: 141, bandwidthGBs: 4800, type: 'HBM3e' }
    ];

    var SAMPLES = {
        home8b: { preset: 'llama31-8b', quant: '5', kvBytes: '2', context: 32768, batch: 4, overhead: 1.5 },
        serve70b: { preset: 'llama33-70b', quant: '8', kvBytes: '2', context: 8192, batch: 8, overhead: 1.5 },
        quant70b: { preset: 'llama33-70b', quant: '5', kvBytes: '2', context: 4096, batch: 1, overhead: 1.5 }
    };

    var FIELDS = ['preset', 'paramsB', 'layers', 'kvHeads', 'headDim', 'quant', 'kvBytes', 'context', 'batch', 'overhead'];
    var lastRows = [];

    function el(id) { return document.getElementById(id); }

    function fmtGB(gb) {
        if (gb >= 100) return gb.toFixed(0) + ' GB';
        if (gb >= 10) return gb.toFixed(1) + ' GB';
        return gb.toFixed(2) + ' GB';
    }

    function fmtInt(n) {
        return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function readInputs() {
        return {
            preset: el('preset').value,
            paramsB: parseFloat(el('paramsB').value),
            layers: parseFloat(el('layers').value),
            kvHeads: parseFloat(el('kvHeads').value),
            headDim: parseFloat(el('headDim').value),
            quant: parseFloat(el('quant').value),
            kvBytes: parseFloat(el('kvBytes').value),
            context: parseFloat(el('context').value),
            batch: parseFloat(el('batch').value),
            overhead: parseFloat(el('overhead').value)
        };
    }

    function validate(v) {
        if (!(v.paramsB > 0)) return 'Enter the parameter count in billions, for example 8.03.';
        if (!(v.layers >= 1)) return 'Enter the number of layers from the model config.';
        if (!(v.kvHeads >= 1)) return 'Enter the KV head count (num_key_value_heads in config.json).';
        if (!(v.headDim >= 16)) return 'Enter the head dimension, usually 128.';
        if (!(v.context >= 128)) return 'Context length should be at least 128 tokens.';
        if (!(v.batch >= 1)) return 'Concurrent requests should be at least 1.';
        if (!(v.overhead >= 0)) return 'Runtime allowance cannot be negative.';
        return null;
    }

    function estimate(v) {
        var weightsGB = v.paramsB * v.quant / 8;
        var kvPerTokenBytes = 2 * v.layers * v.kvHeads * v.headDim * v.kvBytes;
        var kvGB = kvPerTokenBytes * v.context * v.batch / 1e9;
        var totalGB = weightsGB + kvGB + v.overhead;
        return {
            weightsGB: weightsGB,
            kvPerTokenBytes: kvPerTokenBytes,
            kvGB: kvGB,
            totalGB: totalGB
        };
    }

    function gpuRows(v, est) {
        return GPUS.map(function (gpu) {
            var headroomGB = gpu.vramGB - est.totalGB;
            var status = 'no';
            if (est.totalGB <= gpu.vramGB * 0.95) status = 'yes';
            else if (est.totalGB <= gpu.vramGB) status = 'tight';
            var roomForKvGB = gpu.vramGB - est.weightsGB - v.overhead;
            var maxContext = roomForKvGB > 0
                ? Math.floor(roomForKvGB * 1e9 / (est.kvPerTokenBytes * v.batch))
                : 0;
            var maxBatch = roomForKvGB > 0
                ? Math.floor(roomForKvGB * 1e9 / (est.kvPerTokenBytes * v.context))
                : 0;
            var decodeCeiling = est.weightsGB > 0 ? gpu.bandwidthGBs / est.weightsGB : 0;
            return {
                gpu: gpu,
                status: status,
                headroomGB: headroomGB,
                maxContext: maxContext,
                maxBatch: maxBatch,
                decodeCeiling: decodeCeiling
            };
        });
    }

    function render() {
        var v = readInputs();
        var error = validate(v);
        var errorBox = el('formError');
        if (error) {
            errorBox.textContent = error;
            errorBox.hidden = false;
            return;
        }
        errorBox.hidden = true;

        var est = estimate(v);
        var rows = gpuRows(v, est);
        lastRows = rows;

        el('resultTotal').textContent = fmtGB(est.totalGB);
        el('resultTotalSub').textContent = 'weights + KV cache + ' + fmtGB(v.overhead) + ' runtime room';
        el('resultWeights').textContent = fmtGB(est.weightsGB);
        el('resultWeightsSub').textContent = v.paramsB + 'B params at ' + v.quant + ' bits per weight';
        el('resultKv').textContent = fmtGB(est.kvGB);
        el('resultKvSub').textContent = fmtInt(v.context) + ' tokens x ' + fmtInt(v.batch) + (v.batch === 1 ? ' request' : ' requests');

        var fitting = rows.filter(function (r) { return r.status !== 'no'; });
        var comfortable = rows.filter(function (r) { return r.status === 'yes'; });
        if (fitting.length) {
            el('resultGpu').textContent = fitting[0].gpu.name;
            el('resultGpuSub').textContent = fitting[0].gpu.vramGB + ' GB, ' + fmtGB(fitting[0].headroomGB) + ' to spare'
                + (fitting[0].status === 'tight' ? ' (tight)' : '');
        } else {
            el('resultGpu').textContent = 'None listed';
            el('resultGpuSub').textContent = 'Even the H200 at 141 GB is short. Quantize more or cut context or batch.';
        }

        var verdict = el('verdictBox');
        var kvShare = est.totalGB > 0 ? Math.round(est.kvGB / est.totalGB * 100) : 0;
        var text;
        if (comfortable.length) {
            text = 'At ' + fmtGB(est.totalGB) + ' total, the smallest comfortable fit is the '
                + comfortable[0].gpu.name + ' (' + comfortable[0].gpu.vramGB + ' GB), leaving '
                + fmtGB(comfortable[0].headroomGB) + ' of headroom. The KV cache is ' + kvShare
                + '% of the bill, so context length and concurrent requests move this number more than small weight changes do.';
        } else if (fitting.length) {
            text = 'At ' + fmtGB(est.totalGB) + ' total, this only just fits on the '
                + fitting[0].gpu.name + ' (' + fitting[0].gpu.vramGB + ' GB) with '
                + fmtGB(fitting[0].headroomGB) + ' to spare. Real runtimes often need more than the allowance here, so treat that as risky: step up a card, or trim context, batch, or precision.';
        } else {
            text = 'At ' + fmtGB(est.totalGB) + ' total, none of the GPUs listed holds this on one card. The KV cache alone is '
                + fmtGB(est.kvGB) + ' (' + kvShare + '% of the total). Shorter context, fewer concurrent requests, an FP8 KV cache, or stronger weight quantization are the levers, roughly in that order.';
        }
        el('verdictText').textContent = text;
        verdict.hidden = false;

        var total = est.totalGB || 1;
        el('segWeights').style.width = (est.weightsGB / total * 100) + '%';
        el('segKv').style.width = (est.kvGB / total * 100) + '%';
        el('segOverhead').style.width = (v.overhead / total * 100) + '%';
        el('legendWeights').textContent = '(' + fmtGB(est.weightsGB) + ')';
        el('legendKv').textContent = '(' + fmtGB(est.kvGB) + ')';
        el('legendOverhead').textContent = '(' + fmtGB(v.overhead) + ')';
        el('kvPerTokenNote').textContent = 'KV cache per token: 2 x ' + v.layers + ' layers x ' + v.kvHeads
            + ' KV heads x ' + v.headDim + ' head dimension x ' + v.kvBytes + ' bytes = '
            + fmtInt(est.kvPerTokenBytes) + ' bytes (' + (est.kvPerTokenBytes / 1024).toFixed(0)
            + ' KiB) for every token of every concurrent request.';

        var tbody = el('gpuBody');
        tbody.innerHTML = '';
        rows.forEach(function (r) {
            var tr = document.createElement('tr');
            var badge = r.status === 'yes' ? '<span class="fit-badge fit-yes">Fits</span>'
                : r.status === 'tight' ? '<span class="fit-badge fit-tight">Tight</span>'
                : '<span class="fit-badge fit-no">No</span>';
            tr.innerHTML =
                '<td class="gpu-name">' + r.gpu.name + '<br><span class="gpu-sub">' + r.gpu.type + '</span></td>' +
                '<td>' + r.gpu.vramGB + ' GB</td>' +
                '<td>' + badge + '</td>' +
                '<td>' + (r.headroomGB >= 0 ? fmtGB(r.headroomGB) : '-' + fmtGB(-r.headroomGB)) + '</td>' +
                '<td>' + (r.maxContext > 0 ? fmtInt(r.maxContext) + ' tokens' : 'weights alone do not fit') + '</td>' +
                '<td>' + (r.maxBatch > 0 ? fmtInt(r.maxBatch) : '0') + '</td>' +
                '<td>about ' + fmtInt(r.decodeCeiling) + ' tok/s</td>';
            tbody.appendChild(tr);
        });

        save(v);
    }

    function save(v) {
        try {
            var data = {};
            FIELDS.forEach(function (f) { data[f] = el(f).value; });
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (e) { /* storage unavailable; the tool still works */ }
    }

    function applyValues(data) {
        FIELDS.forEach(function (f) {
            if (data[f] !== undefined && data[f] !== null && data[f] !== '') el(f).value = data[f];
        });
    }

    function applyPreset(name) {
        var p = PRESETS[name];
        if (!p) return;
        el('paramsB').value = p.paramsB;
        el('layers').value = p.layers;
        el('kvHeads').value = p.kvHeads;
        el('headDim').value = p.headDim;
    }

    function applySample(name) {
        var s = SAMPLES[name];
        if (!s) return;
        el('preset').value = s.preset;
        applyPreset(s.preset);
        el('quant').value = s.quant;
        el('kvBytes').value = s.kvBytes;
        el('context').value = s.context;
        el('batch').value = s.batch;
        el('overhead').value = s.overhead;
        render();
    }

    function init() {
        var params = new URLSearchParams(window.location.search);
        var fromUrl = {};
        var hasUrl = false;
        FIELDS.forEach(function (f) {
            if (params.has(f)) { fromUrl[f] = params.get(f); hasUrl = true; }
        });

        if (hasUrl) {
            applyValues(fromUrl);
        } else {
            var saved = null;
            try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (e) { saved = null; }
            if (saved) {
                applyValues(saved);
            } else {
                applySample('home8b');
                return;
            }
        }
        render();
    }

    el('calcForm').addEventListener('submit', function (e) {
        e.preventDefault();
        render();
    });

    FIELDS.forEach(function (f) {
        el(f).addEventListener('input', function () {
            if (f === 'preset') {
                applyPreset(el('preset').value);
            } else if (['paramsB', 'layers', 'kvHeads', 'headDim'].indexOf(f) !== -1) {
                var p = PRESETS[el('preset').value];
                if (p) {
                    var v = readInputs();
                    if (v.paramsB !== p.paramsB || v.layers !== p.layers || v.kvHeads !== p.kvHeads || v.headDim !== p.headDim) {
                        el('preset').value = 'custom';
                    }
                }
            }
            render();
        });
        el(f).addEventListener('change', render);
    });

    document.querySelectorAll('.preset-btn').forEach(function (btn) {
        btn.addEventListener('click', function () { applySample(btn.getAttribute('data-preset')); });
    });

    el('sampleBtn').addEventListener('click', function () { applySample('home8b'); });

    el('resetBtn').addEventListener('click', function () {
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
        applySample('home8b');
    });

    el('copyLinkBtn').addEventListener('click', function () {
        var params = new URLSearchParams();
        FIELDS.forEach(function (f) { params.set(f, el(f).value); });
        var url = window.location.origin + window.location.pathname + '?' + params.toString();
        function done() {
            el('copyNote').hidden = false;
            setTimeout(function () { el('copyNote').hidden = true; }, 3000);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).then(done, done);
        } else {
            done();
        }
    });

    el('exportCsvBtn').addEventListener('click', function () {
        var v = readInputs();
        var est = estimate(v);
        var lines = ['GPU,VRAM GB,Memory type,Fits,Headroom GB,Max context tokens at batch,Max requests at context,Rough decode ceiling tok/s'];
        lastRows.forEach(function (r) {
            lines.push([r.gpu.name, r.gpu.vramGB, r.gpu.type, r.status, r.headroomGB.toFixed(2),
                r.maxContext, r.maxBatch, Math.round(r.decodeCeiling)].join(','));
        });
        lines.push('');
        lines.push('Weights GB,' + est.weightsGB.toFixed(2));
        lines.push('KV cache GB,' + est.kvGB.toFixed(2));
        lines.push('Runtime allowance GB,' + v.overhead);
        lines.push('Total GB,' + est.totalGB.toFixed(2));
        var blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'gpu-vram-estimate.csv';
        a.click();
        URL.revokeObjectURL(a.href);
    });

    init();
})();
