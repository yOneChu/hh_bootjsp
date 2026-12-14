(function () {
    'use strict';

    /* ════════════════════════════════════════════════════════════
       블럭 수량 동향 분석
       - 조회: /dash/searchMissPartofProduct (제품-자재 Analytics 와 같은 API, 수정 없이 재사용)
         API 가 '제품 수정일 년도' 하나만 받으므로 분석 기간의 년도마다 한 번씩 호출한다.
       - 집계: 같은 호기(제품번호+버전)의 이 블럭 자재 수량을 합친 값 = 그 호기의 수량
       - 담당자: /dash/searchPartRelation/managers 로 따로 받아 표에만 채운다
       ════════════════════════════════════════════════════════════ */

    const API_URL = '/dash/searchMissPartofProduct';
    const MANAGER_URL = '/dash/searchPartRelation/managers';
    const CONCURRENCY = 3;              // 동시에 보낼 년도 조회 수
    const TABLE_LIMIT = 300;            // 상세 표 최대 렌더 행 수
    const STORE_KEY = 'oneBlock.lastCond';
    const RECENT_KEY = 'oneBlock.recent';
    const SIM_API = '/simulateup/calcBlockQty';   // PID 시뮬레이터 [수량 계산] (pidSimulatorUpCalPopUp 과 같은 API)
    const SIM_CONCURRENCY = 2;                    // 시뮬레이터는 호기마다 PID 를 여러 번 실행하므로 동시 호출을 적게
    const Z_MIN_N = 5;                            // 기종 내 비교 최소 호기 수 (미만이면 '표본 부족')
    const SIM_CONFIRM_OVER = 100;                 // 이보다 많은 호기를 계산하면 한 번 확인

    const $id = (id) => document.getElementById(id);
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const fmt = (n, d) => (n == null || isNaN(n) || !isFinite(n)) ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d == null ? 1 : d });
    const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const round = (n) => Math.round(n * 1000) / 1000;
    const toNum = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(n) ? 0 : n; };
    /* 실제 BOM 수량 : 공사수량(WORK_QTY)이 있으면 그 값, 없으면 QTY — 숫자가 아니면 0 (서버 SimUtil.getRealQty 와 같은 규칙)
       QTY 가 수식 코드('A…', 'CE…')이거나 설계자가 수량을 고친 자재는 WORK_QTY 에 실제 값이 있다 */
    const strictNum = (s) => { const t = String(s).trim(); return t !== '' && isFinite(+t) ? +t : 0; };
    const realQty = (qty, workQty) => (workQty != null && String(workQty).trim() !== '') ? strictNum(workQty) : strictNum(qty == null ? '' : qty);
    const ICON = {
        up:   '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>',
        down: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7l10 10M17 9v8H9"/></svg>',
        warn: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8v5M12 17h.01"/><circle cx="12" cy="12" r="9"/></svg>',
        info: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 11v6M12 7h.01"/></svg>'
    };

    /* 결과 상태 */
    let ROWS = [];                 // 호기 단위 집계 결과
    let COND = null;               // 마지막 조회 조건
    let GRAIN = 'M', DIM = 'atyp', SORT = { key: 'date', dir: -1 };
    let busy = false;
    const GRAIN_LABEL = { M: '월', Q: '분기', Y: '년' };

    /* ═════════════ 입력 ═════════════ */
    (function initYears() {
        const now = new Date().getFullYear();
        ['obFrom', 'obTo'].forEach((id) => {
            const sel = $id(id);
            for (let y = now; y >= 2020; y--) sel.add(new Option(y + '년', String(y)));
        });
        $id('obFrom').value = String(now - 2);
        $id('obTo').value = String(now);
    })();

    /* 브랜드 · 기종 코드 목록 (searchPartRelationView 와 같은 /dash/findCodeList) */
    function loadCodeList(typeName, listId) {
        fetch('/dash/findCodeList', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: new URLSearchParams({ typeName: typeName })
        }).then((res) => (res.ok ? res.json() : []))
          .then((data) => {
              $id(listId).innerHTML = (data || []).map((d) =>
                  '<option value="' + esc(d.code) + '">' + esc(d.code) + ' → (' + esc(d.name) + ')</option>').join('');
          })
          .catch((err) => console.error('코드 목록 조회 실패', typeName, err));
    }
    loadCodeList('EL_ABRAND', 'obBrandList');
    loadCodeList('EL_ATYP', 'obAtypList');

    function upperInput() {
        const pos = this.selectionStart;
        const up = this.value.toUpperCase();
        if (up !== this.value) { this.value = up; this.setSelectionRange(pos, pos); }
    }
    document.querySelectorAll('.ob-upper').forEach((el) => el.addEventListener('input', upperInput));
    $id('obBlock').addEventListener('input', upperInput);
    const codeVal = (id) => ($id(id).value || '').trim().toUpperCase() || '-';

    /* 최근 조회 블럭 */
    function getRecent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { return []; } }
    function pushRecent(b) {
        const list = [b].concat(getRecent().filter((x) => x !== b)).slice(0, 5);
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) { /* 무시 */ }
        renderRecent();
    }
    function renderRecent() {
        const list = getRecent();
        $id('obRecent').innerHTML = list.length
            ? '최근 ' + list.map((b) => '<button type="button" data-b="' + esc(b) + '">' + esc(b) + '</button>').join('')
            : '<span id="obBlockHelp">블럭번호 1개 · 해당 블럭 자재 수량을 호기별로 합산</span>';
    }
    renderRecent();

    /* ═════════════ 상태 표시 ═════════════ */
    function syncStatusRow() {
        const hidden = $id('obProgress').classList.contains('ob-hide') && $id('obMsg').classList.contains('ob-hide');
        $id('obStatusRow').classList.toggle('ob-hide', hidden);
    }
    function showMsg(text) {
        $id('obMsg').textContent = text || '';
        $id('obMsg').classList.toggle('ob-hide', !text);
        syncStatusRow();
    }
    function setProgress(done, total, label) {
        const pct = total ? Math.round(done / total * 100) : 0;
        $id('obProgress').classList.remove('ob-hide');
        $id('obProgressBar').setAttribute('aria-valuenow', String(pct));
        $id('obProgressBar').firstElementChild.style.width = pct + '%';
        $id('obProgressText').textContent = label || (done + ' / ' + total + ' 년도 조회 완료');
        syncStatusRow();
    }
    function showEmpty(title, html, isBusy) {
        $id('obResult').classList.add('ob-hide');
        $id('obEmpty').classList.remove('ob-hide');
        $id('obEmpty').classList.toggle('ob-busy', !!isBusy);
        $id('obEmptyTitle').textContent = title;
        $id('obEmptyText').innerHTML = html;
    }

    /* ═════════════ 조회 ═════════════ */
    function fetchYear(blockNo, year, status, brand, atyp) {
        const body = new URLSearchParams({
            partNo: '', year: year, blockNo: blockNo, cmt: '', status: status, spec: '',
            brand: brand, EL_ASPSCD: '-', EL_ATYP: atyp, EL_ETHRU: '', EL_COB: '',
            EL_ZFDA: '', EL_ZFDA_TYPE: '=', EL_ZFDC: '', EL_ZFDC_TYPE: '=', EL_BWALLT: '', kvConditions: '[]'
        });
        return fetch(API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: body
        }).then((res) => {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        });
    }

    async function runSearch() {
        if (busy) return;
        const block = ($id('obBlock').value || '').trim().toUpperCase().split(/[\s,;]+/)[0] || '';
        if (!block) {
            $id('obBlock').setAttribute('aria-invalid', 'true');
            $id('obBlock').focus();
            showMsg('블럭번호를 입력하세요.');
            return;
        }
        $id('obBlock').value = block;
        $id('obBlock').removeAttribute('aria-invalid');
        showMsg('');

        let from = Number($id('obFrom').value), to = Number($id('obTo').value);
        if (from > to) { const t = from; from = to; to = t; $id('obFrom').value = String(from); $id('obTo').value = String(to); }
        const years = [];
        for (let y = from; y <= to; y++) years.push(String(y));
        const status = $id('obStatus').value;
        const brand = codeVal('obBrand');
        const atyp = codeVal('obAtyp');
        try { localStorage.setItem(STORE_KEY, JSON.stringify({ block, from, to, status, brand, atyp })); } catch (e) { /* 무시 */ }
        pushRecent(block);

        busy = true;
        $id('obSearch').disabled = true;
        showEmpty(block + ' 블럭을 조회하고 있습니다',
            years.length + '개 년도(' + from + ' ~ ' + to + ')를 차례로 조회합니다. 년도마다 제품-자재 Analytics 조회를 한 번씩 호출하므로 시간이 조금 걸립니다.', true);

        const started = performance.now();
        const results = {}, failed = [];
        let done = 0;
        setProgress(0, years.length);
        const queue = years.slice();
        async function worker() {
            while (queue.length) {
                const y = queue.shift();
                try {
                    const data = await fetchYear(block, y, status, brand, atyp);
                    results[y] = Array.isArray(data) ? data : [];
                } catch (err) {
                    console.error('년도 조회 실패', y, err);
                    failed.push(y + '년 (' + err.message + ')');
                    results[y] = [];
                }
                setProgress(++done, years.length);
            }
        }
        const workers = [];
        for (let i = 0; i < Math.min(CONCURRENCY, years.length); i++) workers.push(worker());
        await Promise.all(workers);

        const sec = ((performance.now() - started) / 1000).toFixed(1);
        setProgress(years.length, years.length, years.length + '개 년도 조회 완료 · ' + sec + '초');
        busy = false;
        $id('obSearch').disabled = false;

        COND = { block, from, to, years, status, brand, atyp };
        ROWS = aggregate(years, results);
        resetSim();

        const msgs = [];
        if (failed.length) msgs.push('조회 실패: ' + failed.join(', '));
        const emptyYears = years.filter((y) => !ROWS.some((r) => r.year === y) && !failed.some((f) => f.indexOf(y) === 0));
        if (ROWS.length && emptyYears.length) msgs.push('결과 없는 년도: ' + emptyYears.join(', '));
        showMsg(msgs.join(' · '));

        if (!ROWS.length) {
            showEmpty(block + ' 블럭을 사용하는 호기가 없습니다',
                '기간 <b>' + from + ' ~ ' + to + '</b> · ' + (status ? '릴리즈' : '전체 상태') +
                (brand !== '-' ? ' · 브랜드 ' + esc(brand) : '') + (atyp !== '-' ? ' · 기종 ' + esc(atyp) : '') +
                ' 범위에서 결과가 없습니다.<br>블럭번호 · 기간 · 제품 상태 · 브랜드 · 기종을 확인해 주세요.', false);
            return;
        }
        $id('obEmpty').classList.add('ob-hide');
        $id('obResult').classList.remove('ob-hide');
        SORT = { key: 'date', dir: -1 };
        renderAll();
        loadManagers();
    }

    /* ═════════════ 집계 : 자재 행 → 호기 ═════════════ */
    /* 분석 대상에서 빼는 호기 : 'V' · '0' 으로 시작하거나, 번호 중간(첫 글자 이후)에 'Y' 또는 'NC' 가 들어간 호기 */
    function isExcludedProduct(productNo) {
        const no = String(productNo || '').trim().toUpperCase();
        return /^[V0]/.test(no) || no.indexOf('Y', 1) > 0 || no.indexOf('NC', 1) > 0;
    }

    function aggregate(years, results) {
        const map = new Map();
        years.forEach((y) => {
            (results[y] || []).forEach((d) => {
                if (isExcludedProduct(d.productNo)) return;
                const key = (d.productNo || '') + '|' + (d.productVersion || '');
                let p = map.get(key);
                if (!p) {
                    const date = String(d.productModDate || '').slice(0, 10);
                    p = { key, productNo: d.productNo || '', version: d.productVersion || '', year: y,
                          brand: d.brand || '', atyp: d.gisong || '', aspscd: d.aspscd || '',
                          date: date || (y + '-01-01'), ym: (date || (y + '-01')).slice(0, 7), modDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
                          qty: 0, partMap: new Map(), owner: null };
                    map.set(key, p);
                }
                /* 첫 행에 브랜드 · 기종이 비어 있으면 같은 호기의 다른 행 값으로 채움 */
                if (!p.brand && d.brand) p.brand = d.brand;
                if (!p.atyp && d.gisong) p.atyp = d.gisong;
                const q = realQty(d.qty, d.workQty);
                p.qty += q;                                         // 같은 블럭 자재 수량은 합산
                const pn = d.partNo || '(자재번호 없음)';
                const prev = p.partMap.get(pn);
                if (d.partNo) rememberPart(d.partNo, d.partName, d.spec, d.partSize);
                p.partMap.set(pn, { name: d.partName || (prev ? prev.name : ''), spec: d.spec || (prev ? prev.spec : '') || '', size: d.partSize || (prev ? prev.size : '') || '', qty: (prev ? prev.qty : 0) + q,
                                    mod: (prev ? prev.mod : false) || String(d.ucheck || '').trim() === '1' });   // ucheck 1 = 수량 수정
            });
        });
        const rows = Array.from(map.values());
        rows.forEach((p) => {
            p.qty = round(p.qty);
            const parts = Array.from(p.partMap.entries()).filter((e) => round(e[1].qty) !== 0);
            p.partCnt = parts.length;
            p.parts = parts.map((e) => e[0] + ' ×' + fmt(round(e[1].qty), 3)).join(', ');           // 검색 · CSV 용
            p.partsHtml = parts.map((e) => '<span class="ob-pq">' + esc(e[0]) + '<em>×' + fmt(round(e[1].qty), 3) + '</em>' +
                (e[1].mod ? '<i class="ob-pq-mod" title="수량 수정된 자재">●</i>' : '') + '</span>').join('');
            p.partTitle = Array.from(p.partMap.entries()).map((e) => e[0] + (e[1].name ? ' ' + e[1].name : '') + ' : ' + fmt(e[1].qty, 3) + (e[1].mod ? ' (수정)' : '')).join('\n');
            p.mod = Array.from(p.partMap.values()).some((v) => v.mod);
        });
        /* 편차(Z) = 같은 기종 안에서 비교 : (수량 − 기종 평균) / 기종 표준편차
           기종 호기가 Z_MIN_N 대 미만이면 평균 · 표준편차를 믿기 어려워 판정하지 않음(zNa) */
        const groups = new Map();
        rows.forEach((r) => { const k = r.atyp || '(미지정)'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
        groups.forEach((g) => {
            const qs = g.map((r) => r.qty), m = mean(qs), s = std(qs), ok = g.length >= Z_MIN_N;
            g.forEach((r) => { r.grpAvg = round(m); r.grpN = g.length; r.zNa = !ok; r.z = ok && s ? (r.qty - m) / s : 0; });
        });
        return rows;
    }

    /* 기계담당자 (ELV_INFO$VF.MANAGER_M) — 표 · 주의 호기에만 채운다 */
    let managerReq = 0;
    function loadManagers() {
        const rows = ROWS;
        if (!rows.length) return;
        const reqId = ++managerReq;
        const body = new URLSearchParams();
        Array.from(new Set(rows.map((r) => r.productNo).filter(Boolean))).forEach((no) => body.append('productNos', no));
        fetch(MANAGER_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: body
        }).then((res) => (res.ok ? res.json() : {}))
          .catch((err) => { console.error('기계담당자 조회 실패', err); return {}; })
          .then((map) => {
              if (reqId !== managerReq || ROWS !== rows) return;    // 그사이 다시 조회했으면 버림
              rows.forEach((r) => { r.owner = (map && map[r.productNo]) || ''; });
              renderOutliers();
              renderTable();
              if (ROWS.some((r) => r.simState && r.simState !== 'wait')) renderSimTable(ROWS.filter((r) => r.simState && r.simState !== 'wait'));
              renderProj();
          });
    }

    /* ═════════════ 통계 도우미 ═════════════ */
    function mean(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0; }
    function std(a) { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); }
    function mode(a) {
        if (!a.length) return null;
        const c = new Map();
        a.forEach((v) => c.set(v, (c.get(v) || 0) + 1));
        return Array.from(c.entries()).sort((x, y) => y[1] - x[1] || x[0] - y[0])[0][0];
    }
    const keyOf = (ym, g) => g === 'Y' ? ym.slice(0, 4) : g === 'Q' ? ym.slice(0, 4) + ' Q' + Math.ceil(Number(ym.slice(5, 7)) / 3) : ym;
    const pct = (a, b) => b ? (a - b) / b * 100 : null;
    function signed(v, d) { return v == null || isNaN(v) ? '-' : (v > 0 ? '+' : '') + fmt(v, d == null ? 1 : d); }

    function groupBy(rows, g) {
        const map = new Map();
        rows.forEach((r) => { const k = keyOf(r.ym, g); if (!map.has(k)) map.set(k, []); map.get(k).push(r.qty); });
        return Array.from(map.entries()).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, q]) => ({
            k, n: q.length, avg: mean(q), min: Math.min.apply(null, q), max: Math.max.apply(null, q), sum: q.reduce((s, v) => s + v, 0)
        }));
    }
    function regress(ys) {
        const n = ys.length, xs = ys.map((_, i) => i), mx = mean(xs), my = mean(ys);
        let sxy = 0, sxx = 0, syy = 0;
        xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
        const slope = sxx ? sxy / sxx : 0;
        return { n, slope, icpt: my - slope * mx, r2: (sxx && syy) ? (sxy * sxy) / (sxx * syy) : 0 };
    }
    function summarizeBy(dim, rows) {
        const map = new Map();
        rows.forEach((r) => { const k = r[dim] || '(미지정)'; if (!map.has(k)) map.set(k, []); map.get(k).push(r.qty); });
        return Array.from(map.entries()).map(([k, q]) => ({ k, n: q.length, avg: mean(q) }));
    }
    const rowsOfYear = (y) => ROWS.filter((r) => r.ym.slice(0, 4) === y);

    /* ═════════════ Highcharts 공통 ═════════════ */
    const charts = {};
    function baseOpts() {
        const ink2 = css('--ink-2'), ink3 = css('--ink-3'), rule = css('--rule-soft');
        return {
            chart: { backgroundColor: 'transparent', style: { fontFamily: "'Pretendard Variable', Pretendard, sans-serif" }, spacing: [10, 6, 6, 6] },
            title: { text: null }, credits: { enabled: false },
            exporting: { buttons: { contextButton: { symbolStroke: ink3, theme: { fill: 'transparent' } } } },
            legend: { itemStyle: { color: ink2, fontWeight: '600', fontSize: '12px' }, itemHoverStyle: { color: css('--ink') } },
            xAxis: { lineColor: css('--rule'), tickColor: css('--rule'), labels: { style: { color: ink3, fontSize: '11px' } } },
            yAxis: { gridLineColor: rule, labels: { style: { color: ink3, fontSize: '11px' } }, title: { style: { color: ink3, fontSize: '11px', fontWeight: '600' } } },
            tooltip: { backgroundColor: css('--sheet'), borderColor: css('--rule'), borderRadius: 8, shadow: { color: 'rgba(0,0,0,.12)', width: 6 },
                       style: { color: css('--ink'), fontSize: '12px' }, shared: true, valueDecimals: 1 },
            plotOptions: { series: { animation: { duration: 700 } } }
        };
    }
    function draw(id, opts) {
        if (charts[id]) charts[id].destroy();
        charts[id] = Highcharts.chart(id, Highcharts.merge(baseOpts(), opts));
    }
    function spark(id, data, color, area) {
        if (charts[id]) charts[id].destroy();
        charts[id] = Highcharts.chart(id, {
            chart: { backgroundColor: 'transparent', margin: [2, 0, 2, 0], animation: false },
            title: { text: null }, credits: { enabled: false }, legend: { enabled: false }, exporting: { enabled: false },
            xAxis: { visible: false }, yAxis: { visible: false, startOnTick: false, endOnTick: false },
            tooltip: { enabled: false },
            plotOptions: { series: { animation: false, enableMouseTracking: false, marker: { enabled: data.length === 1 }, lineWidth: 2 } },
            series: [{ type: area ? 'areaspline' : 'spline', data, color,
                       fillColor: { linearGradient: { x1: 0, y1: 0, x2: 0, y2: 1 }, stops: [ [0, Highcharts.color(color).setOpacity(.28).get()], [1, Highcharts.color(color).setOpacity(0).get()] ] } }]
        });
    }

    /* ═════════════ 렌더 ═════════════ */
    function renderAll() {
        renderHeroAndKpis();
        renderTrend();
        renderDist();
        renderMix();
        renderByType();
        renderOutliers();
        renderTable();
        renderSim();
        renderProj();
    }

    function renderHeroAndKpis() {
        const { block, from, to, status, brand, atyp } = COND;
        const months = groupBy(ROWS, 'M'), years = groupBy(ROWS, 'Y');
        const allQ = ROWS.map((r) => r.qty), m = mean(allQ);
        const reg = regress(months.map((x) => x.avg));
        const firstY = years[0], lastY = years[years.length - 1], prevY = years.length > 1 ? years[years.length - 2] : null;

        /* 히어로 */
        $id('obHeroBlock').textContent = block;
        $id('obHeroRange').textContent = from + ' – ' + to + ' · ' + (status ? '릴리즈' : '전체 상태')
            + (brand !== '-' ? ' · ' + brand : '') + (atyp !== '-' ? ' · ' + atyp : '') + ' · 호기 ' + fmt(ROWS.length, 0) + '대';
        const dir = reg.n < 3 ? 'flat' : reg.slope > 0.01 ? 'up' : reg.slope < -0.01 ? 'down' : 'flat';
        if (years.length > 1) {
            $id('obHeroTitle').innerHTML = '호기당 평균 수량이 <em>' + esc(firstY.k) + '년 ' + fmt(firstY.avg) + '개 → ' + esc(lastY.k) + '년 ' + fmt(lastY.avg) + '개</em>로 ' +
                (dir === 'up' ? '늘어나는 추세입니다.' : dir === 'down' ? '줄어드는 추세입니다.' : '큰 변화 없이 유지되고 있습니다.');
        } else {
            $id('obHeroTitle').innerHTML = esc(lastY.k) + '년 이 블럭을 쓰는 호기는 <em>' + fmt(lastY.n, 0) + '대</em>, 호기당 평균 <em>' + fmt(lastY.avg) + '개</em>입니다.';
        }
        const outN = ROWS.filter((r) => Math.abs(r.z) >= 2).length;
        const types = summarizeBy('atyp', ROWS).sort((a, b) => b.n - a.n);
        const topType = types[0];
        const points = [
            [prevY && lastY.n >= prevY.n ? 'ob-d-up' : 'ob-d-info', prevY && lastY.n < prevY.n ? ICON.down : ICON.up,
             esc(lastY.k) + '년 사용 호기 <b>' + fmt(lastY.n, 0) + '대</b>' + (prevY ? ' (전년 대비 <b>' + signed(pct(lastY.n, prevY.n)) + '%</b>)' : '') + ' · 총 수량 <b>' + fmt(lastY.sum) + '개</b>'],
            ['ob-d-info', ICON.info, '가장 많이 쓰는 기종은 <b>' + esc(topType.k) + '</b> (' + fmt(topType.n, 0) + '대) — 호기당 <b>' + fmt(topType.avg) + '개</b>, 전체 평균 ' + fmt(m) + '개'],
            [outN ? 'ob-d-warn' : 'ob-d-info', outN ? ICON.warn : ICON.info,
             outN ? '평균에서 크게 벗어난 호기 <b>' + outN + '대</b> — 설계 확인 필요 (아래 5번)' : '평균에서 크게 벗어난 호기는 없습니다']
        ];
        $id('obHeroPoints').innerHTML = points.map((p) => '<li><span class="ob-dot ' + p[0] + '">' + p[1] + '</span><span>' + p[2] + '</span></li>').join('');

        const r2 = Math.round(reg.r2 * 100);
        const ring = $id('obRing');
        ring.style.stroke = dir === 'up' ? 'var(--green)' : dir === 'down' ? 'var(--danger)' : 'var(--ink-3)';
        ring.setAttribute('stroke-dashoffset', '169.6');
        requestAnimationFrame(() => requestAnimationFrame(() => ring.setAttribute('stroke-dashoffset', String(169.6 * (1 - reg.r2)))));
        $id('obRingText').textContent = reg.n < 3 ? '-' : r2 + '%';
        $id('obVerdict').textContent = reg.n < 3 ? '판단 보류' : { up: '증가 추세', down: '감소 추세', flat: '보합' }[dir];
        $id('obVerdict').className = 'ob-verdict-v ob-' + dir;
        $id('obVerdictSub').textContent = reg.n < 3 ? '월 데이터가 3개 미만이라 추세를 판단하지 않습니다'
            : '월 평균 수량 기울기 ' + signed(reg.slope * 12, 2) + '개/년 · 추세 신뢰도 R² ' + r2 + '%';
        spark('obHeroSpark', months.map((x) => round(x.avg)), css('--accent'), true);

        /* KPI */
        const lastRows = rowsOfYear(lastY.k), prevRows = prevY ? rowsOfYear(prevY.k) : [];
        const modeLast = mode(lastRows.map((r) => r.qty)), modePrev = mode(prevRows.map((r) => r.qty));
        const cvLast = lastY.avg ? std(lastRows.map((r) => r.qty)) / lastY.avg * 100 : null;
        const cvPrev = prevY && prevY.avg ? std(prevRows.map((r) => r.qty)) / prevY.avg * 100 : null;
        const sub = prevY ? lastY.k + '년 · 전년 대비' : lastY.k + '년';
        const kpi = [
            { t: '사용 호기', v: fmt(lastY.n, 0), u: '대', d: prevY ? pct(lastY.n, prevY.n) : null, sub, s: months.map((x) => x.n), c: '--accent', ct: '--accent-tint',
              ico: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/>' },
            { t: '호기당 평균 수량', v: fmt(lastY.avg), u: '개', d: prevY ? pct(lastY.avg, prevY.avg) : null, sub, s: months.map((x) => x.avg), c: '--violet', ct: '--t-violet',
              ico: '<path d="M3 17l5-5 4 4 8-8"/>' },
            { t: '총 사용 수량', v: fmt(lastY.sum), u: '개', d: prevY ? pct(lastY.sum, prevY.sum) : null, sub, s: months.map((x) => x.sum), c: '--teal', ct: '--t-teal',
              ico: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>' },
            { t: '대표 수량 (최빈값)', v: fmt(modeLast), u: '개', d: null,
              sub: lastY.k + '년' + (prevY ? ' · 전년 ' + fmt(modePrev) + '개' : ''), s: months.map((x) => x.avg), c: '--amber', ct: '--t-amber',
              ico: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>' },
            { t: '수량 편차 (변동계수)', v: fmt(cvLast, 0), u: '%', d: null,
              sub: (prevY ? '전년 ' + fmt(cvPrev, 0) + '% · ' : '') + '낮을수록 표준화', s: months.map((x) => x.max - x.min), c: '--danger', ct: '--t-danger',
              ico: '<path d="M2 12h4l3-8 6 16 3-8h4"/>' }
        ];
        $id('obKpis').innerHTML = kpi.map((k, i) => {
            const dd = k.d == null ? '' : '<span class="ob-delta ob-' + (k.d > .5 ? 'up' : k.d < -.5 ? 'down' : 'flat') + '">' + (k.d > .5 ? ICON.up : k.d < -.5 ? ICON.down : '') + signed(k.d) + '%</span>';
            return '<article class="ob-kpi ob-reveal" style="--c: var(' + k.c + '); --c-t: var(' + k.ct + ');">' +
                '<div class="ob-kpi-h"><span class="ob-ico"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + k.ico + '</svg></span>' + k.t + '</div>' +
                '<p class="ob-kpi-v">' + k.v + '<small>' + k.u + '</small></p>' +
                '<p class="ob-kpi-d">' + dd + '<span>' + esc(k.sub) + '</span></p>' +
                '<div class="ob-kpi-spark" id="obKs' + i + '" aria-hidden="true"></div></article>';
        }).join('');
        kpi.forEach((k, i) => { spark('obKs' + i, k.s.map((v) => round(+v)), css(k.c), false); });
    }

    function renderTrend() {
        const g = groupBy(ROWS, GRAIN);
        const reg = regress(g.map((x) => x.avg));
        const accent = css('--accent'), violet = css('--violet'), unit = GRAIN_LABEL[GRAIN];
        $id('obTrendGrainWord').textContent = unit;
        /* 평균 점 라벨 : 점이 적으면(≤ 12) 모두, 많으면 최고 · 최저 · 마지막만 */
        const iPeak = g.reduce((b, x, i) => x.avg > g[b].avg ? i : b, 0), iLow = g.reduce((b, x, i) => x.avg < g[b].avg ? i : b, 0), iLast = g.length - 1;
        const tagOf = (i) => i === iPeak && g.length > 1 ? '최고 ' : i === iLow && g.length > 2 ? '최저 ' : i === iLast ? '최근 ' : '';
        const showAll = g.length <= 12;
        const avgData = g.map((x, i) => {
            const key = i === iPeak || i === iLow || i === iLast;
            return { y: round(x.avg),
                     marker: key && g.length > 1 ? { radius: 6, fillColor: violet, lineColor: css('--sheet'), lineWidth: 2 } : undefined,
                     dataLabels: { enabled: showAll || key, format: (showAll ? '' : tagOf(i)) + fmt(x.avg) } };
        });
        const dPct = (a, b) => { const v = pct(a, b); return v == null ? '' : '<span class="ob-' + (v > .5 ? 'up' : v < -.5 ? 'down' : 'flat') + '">' + signed(v) + '%</span>'; };
        draw('obTrend', {
            chart: { spacing: [14, 6, 6, 6] },
            xAxis: { categories: g.map((x) => x.k), crosshair: { color: css('--accent-tint') },
                     title: { text: 'BOM 수정 ' + unit, style: { color: css('--ink-3'), fontSize: '11px', fontWeight: '600' } } },
            yAxis: [
                { title: { text: '사용 호기 (대) — 막대' }, opposite: true, gridLineWidth: 0, allowDecimals: false },
                { title: { text: '호기당 수량 (개) — 선' }, min: 0, reversedStacks: false }   // 먼저 온 '최소'가 바닥에 쌓이도록
            ],
            legend: { enabled: false },   // 위 '읽는 법' 버튼이 범례 역할
            tooltip: {
                shared: true, useHTML: true, padding: 10,
                formatter: function () {
                    const i = this.points && this.points.length ? this.points[0].point.index : -1;
                    const x = g[i]; if (!x) return false;
                    const p = i > 0 ? g[i - 1] : null;
                    const rows = [
                        ['<i style="background:' + violet + '"></i>호기당 평균 수량', fmt(x.avg) + ' 개', p ? dPct(x.avg, p.avg) : ''],
                        ['<i style="background:' + Highcharts.color(accent).setOpacity(.45).get() + '"></i>사용 호기', fmt(x.n, 0) + ' 대', p ? dPct(x.n, p.n) : ''],
                        ['<i style="background:' + Highcharts.color(violet).setOpacity(.25).get() + '"></i>최소 ~ 최대', fmt(x.min) + ' ~ ' + fmt(x.max) + ' 개', ''],
                        ['<i style="background:transparent"></i>총 사용 수량', fmt(x.sum) + ' 개', '']
                    ];
                    if (g.length > 2) rows.push(['<i style="background:transparent"></i>추세선 값', fmt(reg.icpt + reg.slope * i) + ' 개', '']);
                    return '<div class="ob-tt"><div class="ob-tt-h"><b>' + esc(x.k) + '</b><small>BOM 수정 ' + unit + ' · ' + fmt(x.n, 0) + '대 기준' +
                        (tagOf(i) ? ' · ' + tagOf(i).trim() + (tagOf(i).trim() === '최근' ? '' : ' 평균') : '') + '</small></div>' +
                        '<table>' + rows.map((r) => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>').join('') + '</table>' +
                        '<div class="ob-tt-f">' + (p ? '% = 이전 ' + unit + '(' + esc(p.k) + ') 대비' : '첫 ' + unit + '이라 비교 대상 없음') + '</div></div>';
                }
            },
            series: [
                { name: '사용 호기', type: 'column', yAxis: 0, data: g.map((x) => x.n), color: Highcharts.color(accent).setOpacity(.22).get(),
                  states: { hover: { color: Highcharts.color(accent).setOpacity(.4).get() } }, borderRadius: 3, borderWidth: 0 },
                /* 최소~최대 범위: highcharts-more(arearange) 가 로컬에 없어 누적 area 두 개로 표현 */
                { name: '최소', type: 'area', yAxis: 1, stacking: 'normal', data: g.map((x) => x.min), color: 'transparent', fillOpacity: 0,
                  lineWidth: 0, marker: { enabled: false }, showInLegend: false, enableMouseTracking: false },
                { name: '최소~최대', type: 'area', yAxis: 1, stacking: 'normal', color: violet, fillOpacity: .12, lineWidth: 0,
                  marker: { enabled: false }, data: g.map((x) => round(x.max - x.min)) },
                { name: '평균 수량', type: 'spline', yAxis: 1, data: avgData, color: violet, lineWidth: 3,
                  marker: { enabled: g.length < 40, radius: g.length < 20 ? 4 : 3, fillColor: css('--sheet'), lineWidth: 2, lineColor: violet, symbol: 'circle' },
                  dataLabels: { y: -8, style: { color: css('--ink'), fontSize: '11px', fontWeight: '700', textOutline: '2px ' + css('--sheet') } } },
                { name: '추세선', type: 'line', yAxis: 1, data: g.length > 2 ? g.map((_, i) => round(reg.icpt + reg.slope * i)) : [], color: css('--ink-3'),
                  dashStyle: 'ShortDash', lineWidth: 1.5, marker: { enabled: false }, enableMouseTracking: false }
            ]
        });
        /* '읽는 법' 버튼 상태를 새로 그린 그래프에 반영 ('최소~최대' 를 끄면 바닥용 '최소' 도 같이 끔) */
        document.querySelectorAll('.ob-tkey-i').forEach((b) => {
            const on = b.getAttribute('aria-pressed') !== 'false', s = +b.dataset.s, ch = charts.obTrend;
            if (!on && ch && ch.series[s]) { ch.series[s].setVisible(false, false); if (s === 2) ch.series[1].setVisible(false, false); }
        });
        if (charts.obTrend) charts.obTrend.redraw();
        const peak = g.reduce((a, b) => b.avg > a.avg ? b : a, g[0]);
        const busiest = g.reduce((a, b) => b.n > a.n ? b : a, g[0]);
        $id('obTrendFoot').innerHTML = [
            ['기간 최고 평균', peak.k + ' · ' + fmt(peak.avg) + '개'],
            ['최다 사용 기간', busiest.k + ' · ' + fmt(busiest.n, 0) + '대'],
            ['추세 기울기', g.length > 2 ? signed(reg.slope, 2) + '개 / ' + GRAIN_LABEL[GRAIN] : '-'],
            ['최대 수량', fmt(Math.max.apply(null, g.map((x) => x.max))) + '개']
        ].map((x) => '<div><p>' + x[0] + '</p><p>' + esc(x[1]) + '</p></div>').join('');
    }

    function renderDist() {
        const years = Array.from(new Set(ROWS.map((r) => r.ym.slice(0, 4)))).sort();
        const ly = years[years.length - 1], py = years.length > 1 ? years[years.length - 2] : null;
        const maxQ = Math.max(1, Math.min(15, Math.max.apply(null, ROWS.map((r) => Math.round(r.qty)))));
        const cats = [];
        for (let q = 0; q <= maxQ; q++) cats.push(q === maxQ && ROWS.some((r) => Math.round(r.qty) > maxQ) ? maxQ + '+' : String(q));
        const hist = (y) => {
            const c = new Array(maxQ + 1).fill(0), rs = rowsOfYear(y);
            rs.forEach((r) => c[Math.max(0, Math.min(Math.round(r.qty), maxQ))]++);
            return c.map((v) => rs.length ? round(v / rs.length * 100) : 0);
        };
        const series = [];
        if (py) series.push({ name: py + '년', data: hist(py), color: Highcharts.color(css('--ink-3')).setOpacity(.35).get(), pointPadding: 0 });
        series.push({ name: ly + '년', data: hist(ly), color: css('--accent'), pointPadding: py ? .22 : .08 });
        draw('obDist', {
            chart: { type: 'column' },
            xAxis: { categories: cats, title: { text: '호기당 수량 (개, 반올림)', style: { color: css('--ink-3') } } },
            yAxis: { title: { text: '호기 비중 (%)' }, labels: { format: '{value}%' } },
            legend: { align: 'right', verticalAlign: 'top', floating: true },
            tooltip: { valueSuffix: '%' },
            plotOptions: { column: { grouping: false, borderWidth: 0, borderRadius: 3, groupPadding: .1 } },
            series
        });
    }

    function renderMix() {
        const bucket = (q) => q <= 3 ? '3개 이하' : q <= 5 ? '4~5개' : q <= 7 ? '6~7개' : '8개 이상';
        const names = ['3개 이하', '4~5개', '6~7개', '8개 이상'];
        const g = Array.from(new Set(ROWS.map((r) => keyOf(r.ym, 'Q')))).sort();
        const colors = [css('--rule'), Highcharts.color(css('--accent')).setOpacity(.45).get(), css('--accent'), css('--violet')];
        draw('obMix', {
            chart: { type: 'column' },
            xAxis: { categories: g },
            yAxis: { max: 100, title: { text: null }, labels: { format: '{value}%' } },
            legend: { align: 'right', verticalAlign: 'top', reversed: true },
            tooltip: { pointFormat: '<span style="color:{series.color}">●</span> {series.name}: <b>{point.percentage:.1f}%</b> ({point.y}대)<br/>' },
            plotOptions: { column: { stacking: 'percent', borderWidth: 0, pointPadding: .06, groupPadding: .08 } },
            series: names.map((n, i) => ({ name: n, color: colors[i],
                data: g.map((k) => ROWS.filter((r) => keyOf(r.ym, 'Q') === k && bucket(r.qty) === n).length) })).reverse()
        });
    }

    function renderByType() {
        const years = Array.from(new Set(ROWS.map((r) => r.ym.slice(0, 4)))).sort();
        const ly = years[years.length - 1], py = years.length > 1 ? years[years.length - 2] : null;
        const lastRows = rowsOfYear(ly);
        const cur = summarizeBy(DIM, lastRows).sort((a, b) => b.n - a.n).slice(0, 12);
        const prev = new Map(py ? summarizeBy(DIM, rowsOfYear(py)).map((x) => [x.k, x.avg]) : []);
        const total = mean(lastRows.map((r) => r.qty));
        const violet = css('--violet');
        const series = [
            { name: ly + '년 평균', data: cur.map((x) => ({ y: round(x.avg), color: x.avg >= total ? violet : Highcharts.color(violet).setOpacity(.45).get() })), color: violet }
        ];
        if (py) series.push({ name: py + '년 평균', type: 'scatter', data: cur.map((x) => prev.has(x.k) ? round(prev.get(x.k)) : null), color: css('--ink'),
                              marker: { symbol: 'diamond', radius: 5 }, tooltip: { pointFormat: '{series.name}: <b>{point.y:.1f}</b>' } });
        draw('obByType', {
            chart: { type: 'bar' },
            xAxis: { categories: cur.map((x) => x.k + '  (' + x.n + '대)'), labels: { style: { color: css('--ink-2'), fontSize: '12px', fontWeight: '600' } } },
            yAxis: { min: 0, title: { text: '호기당 평균 수량 (개)' },
                     plotLines: [{ value: total, color: css('--ink-3'), dashStyle: 'Dash', width: 1.5, zIndex: 5,
                                   label: { text: '전체 평균 ' + fmt(total), style: { color: css('--ink-2'), fontSize: '11px', fontWeight: '700' } } }] },
            legend: { align: 'right', verticalAlign: 'top' },
            plotOptions: { bar: { borderRadius: 4, borderWidth: 0, pointPadding: .12, groupPadding: .1,
                                  dataLabels: { enabled: true, format: '{y:.1f}', style: { color: css('--ink'), textOutline: 'none', fontSize: '11px' } } } },
            series
        });
    }

    function ownerText(r) { return r.owner == null ? '…' : (r.owner || '-'); }

    function zTitle(r) {
        return r.zNa ? '기종 ' + (r.atyp || '(미지정)') + ' 호기가 ' + r.grpN + '대뿐이라 판정하지 않음 (' + Z_MIN_N + '대 이상부터)'
                     : '기종 ' + (r.atyp || '(미지정)') + ' 평균 ' + fmt(r.grpAvg, 2) + '개 (' + r.grpN + '대) 대비 ' + signed(r.z, 2) + 'σ';
    }

    function renderOutliers() {
        const list = ROWS.filter((r) => Math.abs(r.z) >= 2).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 7);
        $id('obOutliers').innerHTML = list.length ? list.map((r) =>
            '<li><span class="ob-o-badge ' + (r.z > 0 ? 'ob-o-hi' : 'ob-o-lo') + '">' + fmt(r.qty) + '</span>' +
            '<div class="ob-o-main"><b>' + esc(r.productNo) + '</b>' + (r.mod ? '<span class="ob-modtag" title="BOM 수량을 고친 자재가 있음">수정</span>' : '') +
            '<p>' + esc(r.brand || '-') + ' · ' + esc(r.atyp || '-') + ' · ' + esc(r.date) + ' · ' + esc(ownerText(r)) + '</p></div>' +
            '<span class="ob-o-z" title="' + esc(zTitle(r)) + '">기종 평균 ' + fmt(r.grpAvg, 2) + ' 대비 ' + signed(r.z, 1) + 'σ</span></li>'
        ).join('') : '<li style="justify-content:center; color:var(--ink-3); padding:32px;">같은 기종 평균에서 크게 벗어난 호기가 없습니다</li>';
    }

    /* ═════════════ BOM vs PID 시뮬레이터 ═════════════
       호기마다 /simulateup/calcBlockQty?project=호기&pid=블럭 을 실행한다 (pidSimulatorUp [수량 계산] 과 같은 API)
       - 응답 runs[] : 자재수배 결과변수(PICK)마다 블럭 PID 를 실행한 결과. pickValue = 자재번호, resultMap.QTY = 수량
       - 시뮬 수량 = 자재번호가 있는 PICK 의 QTY 합. 오류 PICK 이 하나라도 있으면 결과 = 오류 (합이 불완전하므로)
       - 행 상태 r.simState : undefined(미계산) · wait(계산 중) · ok(일치) · diff(불일치) · err(오류) */
    const SIM_LABEL = { wait: '계산 중', ok: '일치', diff: '불일치', err: '오류' };
    const SIM_ORDER = { err: 0, diff: 1, ok: 2, wait: 3 };
    const SIM = { req: 0, running: false, stop: false, open: null, sort: { key: 'simDiffAbs', dir: -1 } };
    const EPS = 1e-6;
    let simRaf = 0;

    function resetSim() {
        SIM.req++;
        SIM.stop = true;
        SIM.running = false;
        SIM.open = null;
        setSimBusy(false);
        $id('obSimProgress').classList.add('ob-hide');
    }

    function setSimBusy(b) {
        $id('obSimRun').disabled = b;
        $id('obSimRunMod').disabled = b;
        $id('obSimAsOf').disabled = b;
        $id('obSimScope').disabled = b;
        $id('obSimStop').classList.toggle('ob-hide', !b);
    }
    function setSimProgress(done, total, label) {
        const pct = total ? Math.round(done / total * 100) : 0;
        $id('obSimProgress').classList.remove('ob-hide');
        $id('obSimBar').setAttribute('aria-valuenow', String(pct));
        $id('obSimBar').firstElementChild.style.width = pct + '%';
        $id('obSimProgressText').textContent = label || (done + ' / ' + total + ' 호기 계산');
    }

    function simTargets() {
        const scope = $id('obSimScope').value;
        if (scope === 'outlier') return ROWS.filter((r) => Math.abs(r.z) >= 2);
        if (scope === 'all') return ROWS.slice();
        return filteredRows();
    }
    /* 설계자가 BOM 수량을 고친(ucheck=1) 자재가 있는 호기 — 대상 선택과 관계없이 조회 결과 전체에서 */
    function modTargets() { return ROWS.filter((r) => r.mod); }
    function updateSimRunLabel() {
        if (SIM.running) return;
        const n = ROWS.length ? simTargets().length : 0;
        $id('obSimRunLabel').textContent = '시뮬레이터 계산 (' + fmt(n, 0) + '대)';
        const m = modTargets().length;
        $id('obSimRunModLabel').textContent = '수정 호기만 계산 (' + fmt(m, 0) + '대)';
        $id('obSimRunMod').title = m ? 'BOM 수량을 고친 자재(수정)가 있는 호기 ' + fmt(m, 0) + '대만 시뮬레이터로 계산합니다' : '수정된 자재가 있는 호기가 없습니다';
    }
    $id('obSimScope').addEventListener('change', updateSimRunLabel);

    /* 시뮬 기준 시점 : 'mod' = 호기 수정일(그날까지 등록된 가장 최근 PID 버전, 하위 PID 포함) · 'latest' = 최신 PID */
    function simAsOf(row) { return $id('obSimAsOf').value === 'mod' ? row.modDate : ''; }
/* ───── 자재 정보 (이름 · SPEC) : 시뮬이 고른 자재가 BOM 에 없으면 /api/findPartInfoWithList 로 조회 ───── */
    const PART_API = '/api/findPartInfoWithList';
    const PART_INFO = new Map();            // partNo → { name, spec } (null = 조회했지만 없음)
    const partPending = new Set();
    let partTimer = 0;
    function rememberPart(pn, name, spec, size) {
        const cur = PART_INFO.get(pn);
        if (!cur || (!cur.spec && spec) || (!cur.name && name) || (!cur.size && size))
            PART_INFO.set(pn, { name: name || (cur && cur.name) || '', spec: spec || (cur && cur.spec) || '', size: size || (cur && cur.size) || '' });
    }
    function requestPartInfo(pns) {
        pns.forEach((pn) => { if (pn && !PART_INFO.has(pn)) partPending.add(pn); });
        if (!partPending.size || partTimer) return;
        partTimer = setTimeout(flushPartInfo, 300);          // 계산이 이어지는 동안 모아서 한 번에
    }
    async function flushPartInfo() {
        partTimer = 0;
        const all = Array.from(partPending);
        partPending.clear();
        for (let i = 0; i < all.length; i += 300) {
            const chunk = all.slice(i, i + 300);
            chunk.forEach((pn) => PART_INFO.set(pn, null));   // 중복 요청 방지
            try {
                const res = await fetch(PART_API, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                                                    body: new URLSearchParams({ key: 'subae', PartNoList: chunk.join(',') }) });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                (await res.json() || []).forEach((p) => { if (p && p.partNo) rememberPart(p.partNo, p.partName, p.spec, p.partSize); });
            } catch (e) {
                console.warn('자재 정보 조회 실패', e);
                chunk.forEach((pn) => { if (PART_INFO.get(pn) === null) PART_INFO.delete(pn); });
            }
        }
        scheduleSimRender();
    }
    function partInfo(pn) { return PART_INFO.get(pn) || null; }
    /* 시뮬 자재 목록 (수량 0 제외) : [{ pn, qty, name, spec, inBom }] */
    function simPartList(r) {
        if (!r.simParts) return [];
        return Array.from(r.simParts.entries()).filter((e) => round(e[1]) !== 0).map(([pn, qty]) => {
            const b = r.partMap.get(pn), inf = partInfo(pn);
            return { pn, qty: round(qty), name: (b && b.name) || (inf && inf.name) || '', spec: (b && b.spec) || (inf && inf.spec) || '', size: (b && b.size) || (inf && inf.size) || '', inBom: !!(b && round(b.qty) !== 0) };
        });
    }
    /* 자재 칩 : 자재번호 · SPEC · 단위중량(SPEC 에서 추출) · ×수량 */
    function chipHtml(x, kind, isNew) {
        const pw = partWeight(x.spec, x.size), kg = pw.kg;
        const tip = x.pn + (x.name ? ' ' + x.name : '') + (x.spec ? '\nSPEC : ' + x.spec : '\nSPEC 없음') + (x.size ? '\nSIZE : ' + x.size : '') +
            '\n단위중량 : ' + (kg == null ? '추출 못함 (SPEC · SIZE 모두)' : fmt(kg, 3) + ' kg (' + pw.src + ' 에서)') + '\n' + kind + ' 수량 : ' + fmt(x.qty, 3) +
            (kg == null ? '' : '\n중량 : ' + fmt(round(kg * x.qty), 3) + ' kg') + (isNew ? '\nBOM 에 없는 자재' : '');
        return '<span class="ob-spart' + (isNew ? ' ob-spart-new' : '') + '" title="' + esc(tip) + '"><b>' + esc(x.pn) + '</b>' +
            (x.spec ? '<i>' + esc(x.spec) + '</i>' : '') +
            (kg == null ? '<u class="ob-kg-miss">무게?</u>' : '<u' + (pw.src === 'SIZE' ? ' class="ob-kg-size"' : '') + '>' + fmt(kg, 3) + 'kg' + (pw.src === 'SIZE' ? '<sup>SIZE</sup>' : '') + '</u>') +
            '<em>×' + fmt(x.qty, 3) + '</em></span>';
    }
    function chipsCell(list, kind, isNewFn) {
        if (!list.length) return '<span style="color:var(--ink-3);">-</span>';
        return list.slice(0, 3).map((x) => chipHtml(x, kind, isNewFn ? isNewFn(x) : false)).join('') +
            (list.length > 3 ? '<span class="ob-spart-more" title="' + esc(list.slice(3).map((x) => x.pn).join('\n')) + '">+' + (list.length - 3) + '</span>' : '');
    }
    /* 현재 BOM 에 수배된 자재 (수량 0 제외) : [{ pn, qty, name, spec, mod }] */
    function bomPartList(r) {
        return Array.from(r.partMap.entries()).filter((e) => round(e[1].qty) !== 0).map(([pn, v]) => {
            const inf = partInfo(pn);
            return { pn, qty: round(v.qty), name: v.name || (inf && inf.name) || '', spec: v.spec || (inf && inf.spec) || '', size: v.size || (inf && inf.size) || '', mod: !!v.mod };
        });
    }
    function bomPartsCell(r) { return chipsCell(bomPartList(r), 'BOM', null); }
    function simPartsCell(r) { return chipsCell(simPartList(r), '시뮬', (x) => !x.inBom); }

    /* ───── 총중량 : SPEC 에서 무게(kg)를 뽑아 Σ 수량 × 무게 ─────
       SPEC 에서 먼저 찾고 없으면 SIZE 에서 같은 규칙으로 찾는다. 기본 규칙 : kg 가 붙은 숫자만 — '12.5kg' · '12.5 KG' · '12.5㎏' · 'SS440, 10KG' → 10
       시각화분석 화면에서 정규식(첫 번째 괄호 = kg 숫자)을 지정하면 localStorage 'oneBlock.weightRule' 로 공유 */
    const WEIGHT_KEY = 'oneBlock.weightRule';
    /* 잡힌 숫자 문자열 → kg. '1,200' 처럼 올바른 천 단위 쉼표만 지우고, '400,10.0' 처럼 쉼표로 붙은 값은 마지막 쉼표 뒤(10.0)만 쓴다 */
    function kgNum(raw) {
        let t = String(raw).trim();
        if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
        else if (t.indexOf(',') >= 0) t = t.slice(t.lastIndexOf(',') + 1).trim();
        return t !== '' && isFinite(+t) ? +t : null;
    }
    function parseWeight(spec) {
        if (!spec) return null;
        const s = String(spec);
        const custom = localStorage.getItem(WEIGHT_KEY);
        if (custom) {
            /* 사용자 규칙도 SPEC 원문 그대로 찾는다 (쉼표를 먼저 지우면 'SS400,10.0KG' → 'SS40010.0KG' → 40010 이 됨). 찾은 값의 천 단위 쉼표만 지운다 */
            try { const m = s.match(new RegExp(custom, 'i')); const v = m && m[1] != null ? kgNum(m[1]) : null; return v; }
            catch (e) { /* 잘못된 규칙이면 기본 규칙 */ }
        }
        /* kg 가 붙은 숫자만 무게로 본다. 쉼표를 지우지 않으므로 'SS440, 10KG' → 10 (재질코드 SS440 과 붙지 않음)
           숫자는 영문·숫자·점 바로 뒤에서 시작하지 않아야 한다 (SS440KG 같은 재질코드 일부 제외) · '1,200KG' 처럼 천 단위 쉼표는 허용 */
        const m = s.match(/(?<![A-Za-z0-9.])(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(\.\d+)?\s*(?:kgs?|kgf|㎏)(?![a-z])/i);
        /* 소수점이 0 이면 버리고(10.0kg → 10), 아니면 그대로(10.4kg → 10.4) — 숫자로 바꾸면 자연히 그렇게 된다 */
        return m ? +(m[1].replace(/,/g, '') + (m[2] || '')) : null;
    }
    /* 단위중량 : SPEC 에서 먼저 찾고, 없으면 SIZE(PART_SIZE) 에서 찾는다 → { kg, src: 'SPEC' | 'SIZE' | '' } */
    function partWeight(spec, size) {
        let kg = parseWeight(spec);
        if (kg != null) return { kg, src: 'SPEC' };
        kg = parseWeight(size);
        return kg != null ? { kg, src: 'SIZE' } : { kg: null, src: '' };
    }
    function unitWeight(pn, bomPart) {
        const inf = partInfo(pn);
        return partWeight((bomPart && bomPart.spec) || (inf && inf.spec) || '', (bomPart && bomPart.size) || (inf && inf.size) || '').kg;
    }
    /* list : [{ pn, qty, spec }] → { w: 총중량, miss: 무게를 못 뽑은 자재번호 } */
    function weighList(list) {
        let w = 0; const miss = [];
        list.filter((x) => round(x.qty) !== 0).forEach((x) => {
            const inf = partInfo(x.pn);
            const kg = partWeight(x.spec || (inf && inf.spec) || '', x.size || (inf && inf.size) || '').kg;
            if (kg == null) miss.push(x.pn); else w += kg * x.qty;
        });
        return { w: round(w), miss };
    }
    function rowWeights(r) {
        const bom = weighList(Array.from(r.partMap.entries()).map(([pn, v]) => ({ pn, qty: v.qty, spec: v.spec, size: v.size })));
        const sim = r.simParts ? weighList(simPartList(r)) : null;
        const miss = Array.from(new Set(bom.miss.concat(sim ? sim.miss : [])));
        return { bom, sim, miss, diff: sim ? round(sim.w - bom.w) : null };
    }
    function weightCells(r) {
        const w = rowWeights(r);
        const missTag = w.miss.length ? '<span class="ob-wt-miss" title="' + esc('SPEC 에서 무게를 못 뽑은 자재 (총중량에서 빠짐)\n' + w.miss.join('\n')) + '">미확인 ' + w.miss.length + '</span>' : '';
        return '<td class="ob-num ob-wt">' + (w.sim ? fmt(w.sim.w, 2) : '-') + ' → <b>' + fmt(w.bom.w, 2) + '</b><small>kg</small>' + missTag + '</td>' +
               '<td class="ob-num ob-wt">' + (w.diff == null ? '' : diffHtml(round(-w.diff))) + '</td>';
    }
    window.addEventListener('storage', (e) => { if (e.key === WEIGHT_KEY && ROWS.length) scheduleSimRender(); });   // 시각화 화면에서 규칙을 바꾸면 반영

    function fetchSim(row) {
        const qs = new URLSearchParams({ project: row.productNo, pid: COND.block });
        const asOf = simAsOf(row);
        if (asOf) qs.set('asOfDate', asOf);
        row.simAsOf = asOf;                          // 이번 계산에 쓴 기준일 ('' = 최신)
        return fetch(SIM_API + '?' + qs, { headers: { Accept: 'application/json' } }).then(async (res) => {
            let json = null;
            try { json = await res.json(); } catch (e) { /* 본문이 JSON 이 아님 */ }
            if (!res.ok || !json || json.error) throw new Error((json && json.error) || ('HTTP ' + res.status + ' ' + res.statusText));
            return json;
        });
    }

    function applySim(row, json) {
        const runs = (json.runs || []).filter((run) => String(run.pickValue == null ? '' : run.pickValue).trim());   // 자재번호 없는 PICK 제외 (팝업과 같은 기준)
        const parts = new Map(), errs = [];
        let qty = 0;
        runs.forEach((run) => {
            if (run.error) { errs.push((run.pick || '') + ' : ' + run.error); return; }
            const m = run.resultMap || {};
            const key = Object.keys(m).find((k) => k.toUpperCase() === 'QTY');
            const q = key ? toNum(m[key]) : 0;
            const pn = String(run.pickValue).trim();
            qty += q;
            parts.set(pn, (parts.get(pn) || 0) + q);
        });
        row.simQty = round(qty);
        row.simDiff = round(qty - row.qty);
        row.bomDev = round(row.qty - qty);              // 시뮬 기준으로 현 BOM 이 얼마나 다른지 (BOM − 시뮬)
        row.simParts = parts;
        requestPartInfo(Array.from(parts.keys()));
        row.simErr = errs.join('\n');
        row.simWarn = (json.warnings || []).join('\n');
        row.simState = errs.length ? 'err' : Math.abs(row.simDiff) < EPS ? 'ok' : 'diff';
    }

    async function calcRow(row, req) {
        row.simState = 'wait';
        scheduleSimRender();
        try {
            const json = await fetchSim(row);
            if (req !== SIM.req) return;
            applySim(row, json);
        } catch (e) {
            if (req !== SIM.req) return;
            console.error('시뮬레이터 계산 실패', row.productNo, e);
            row.simState = 'err';
            row.simErr = e.message;
            row.simWarn = '';
            row.simQty = null;
            row.simDiff = null;
            row.bomDev = null;
            row.simParts = null;
        }
        scheduleSimRender();
    }

    /* 기준 시점을 바꾸면 이전 방식으로 계산한 결과와 섞이지 않게 지운다 */
    function clearSimResults() {
        ROWS.forEach((r) => { r.simState = null; r.simQty = null; r.simDiff = null; r.bomDev = null; r.simParts = null; r.simErr = ''; r.simWarn = ''; r.simAsOf = undefined; });
        SIM.open = null;
        $id('obSimProgress').classList.add('ob-hide');
        scheduleSimRender();
    }
    $id('obSimAsOf').addEventListener('change', function () {
        localStorage.setItem('oneBlock.simAsOf', this.value);
        if (ROWS.some((r) => r.simState === 'ok' || r.simState === 'diff' || r.simState === 'err')) clearSimResults();
    });
    (function () { const v = localStorage.getItem('oneBlock.simAsOf'); if (v === 'mod' || v === 'latest') $id('obSimAsOf').value = v; })();

    async function runSimBatch(onlyMod) {
        if (SIM.running || !ROWS.length) return;
        const targets = (onlyMod ? modTargets() : simTargets()).filter((r) => r.simState !== 'wait');
        if (!targets.length) { alert(onlyMod ? '수정된 자재가 있는 호기가 없습니다.' : '계산할 호기가 없습니다. 대상을 바꾸거나 6번 표의 필터를 확인하세요.'); return; }
        if (targets.length > SIM_CONFIRM_OVER &&
            !confirm(fmt(targets.length, 0) + '대 호기를 PID 시뮬레이터로 계산합니다.\n호기마다 PID 를 여러 번 실행하므로 시간이 꽤 걸릴 수 있습니다. 계속할까요?')) return;

        const req = SIM.req;
        SIM.running = true;
        SIM.stop = false;
        setSimBusy(true);
        $id(onlyMod ? 'obSimRunModLabel' : 'obSimRunLabel').textContent = '계산 중…';
        const started = performance.now();
        const queue = targets.slice();
        let done = 0;
        setSimProgress(0, targets.length);
        async function worker() {
            while (queue.length && !SIM.stop && req === SIM.req) {
                const r = queue.shift();
                await calcRow(r, req);
                if (req === SIM.req) setSimProgress(++done, targets.length);
            }
        }
        const workers = [];
        for (let i = 0; i < Math.min(SIM_CONCURRENCY, targets.length); i++) workers.push(worker());
        await Promise.all(workers);
        if (req !== SIM.req) return;                 // 그사이 다시 조회했으면 끝

        const sec = ((performance.now() - started) / 1000).toFixed(1);
        const stopped = queue.length > 0;
        SIM.running = false;
        setSimBusy(false);
        setSimProgress(done, targets.length, (stopped ? '중지 · ' : '완료 · ') + fmt(done, 0) + ' / ' + fmt(targets.length, 0) + ' 호기 · ' + sec + '초');
        scheduleSimRender();
    }
    $id('obSimRun').addEventListener('click', () => runSimBatch(false));
    $id('obSimRunMod').addEventListener('click', () => runSimBatch(true));
    $id('obSimStop').addEventListener('click', () => { SIM.stop = true; $id('obSimProgressText').textContent = '진행 중인 계산을 마치고 멈춥니다…'; });

    /* 6번 표 [계산] 버튼 : 그 호기만 계산 */
    $id('obDetailBody').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-sim]');
        if (!btn) return;
        const row = ROWS.find((r) => r.key === btn.getAttribute('data-sim'));
        if (row && row.simState !== 'wait') calcRow(row, SIM.req);
    });

    /* 결과가 올 때마다 다시 그리되, 한 프레임에 한 번만 */
    function scheduleSimRender() {
        if (simRaf) return;
        simRaf = requestAnimationFrame(() => {
            simRaf = 0;
            renderTable();
            renderSim();
            renderProj();
        });
    }

    function diffHtml(d) {
        if (d == null) return '';
        if (Math.abs(d) < EPS) return '<span class="ob-st ob-st-ok">0</span>';
        return '<span class="' + (d > 0 ? 'ob-diff-pos' : 'ob-diff-neg') + '">' + signed(d, 3) + '</span>';
    }
    function stateHtml(r) {
        const s = r.simState;
        if (!s) return '';
        const cls = { ok: 'ob-st-ok', diff: 'ob-st-diff', err: 'ob-st-err', wait: 'ob-st-wait' }[s];
        const title = s === 'err' ? r.simErr : (r.simWarn || '');
        return '<span class="ob-st ' + cls + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + SIM_LABEL[s] + '</span>';
    }

    /* 6번 표의 시뮬 · 차이 셀 */
    function simCells(r) {
        if (r.simState === 'wait') return '<td class="ob-num"><span class="ob-st ob-st-wait">계산 중</span></td><td></td>';
        if (!r.simState) return '<td class="ob-num"><button type="button" class="ob-simbtn" data-sim="' + esc(r.key) + '" aria-label="' + esc(r.productNo) + ' 시뮬레이터 계산">계산</button></td><td></td>';
        if (r.simQty == null) return '<td class="ob-num">' + stateHtml(r) + '</td><td></td>';
        return '<td class="ob-num"' + (r.simErr ? ' title="' + esc(r.simErr) + '"' : '') + '><b>' + fmt(r.simQty, 3) + '</b>' +
            (r.simState === 'err' ? ' <span class="ob-st ob-st-err">!</span>' : '') + '</td><td class="ob-num">' + diffHtml(r.bomDev) + '</td>';
    }

    /* 7번 카드 */
    function renderSim() {
        const done = ROWS.filter((r) => r.simState && r.simState !== 'wait');
        updateSimRunLabel();
        $id('obSimEmpty').classList.toggle('ob-hide', done.length > 0);
        $id('obSimResult').classList.toggle('ob-hide', done.length === 0);
        if (!done.length) return;

        const cnt = { ok: 0, diff: 0, err: 0 };
        done.forEach((r) => { cnt[r.simState]++; });
        const withQty = done.filter((r) => r.simQty != null);
        const bomSum = withQty.reduce((s, r) => s + r.qty, 0), simSum = withQty.reduce((s, r) => s + r.simQty, 0);
        const over = done.filter((r) => r.simState === 'diff' && r.bomDev > 0).length;
        const under = done.filter((r) => r.simState === 'diff' && r.bomDev < 0).length;
        const judged = cnt.ok + cnt.diff;
        const rate = judged ? cnt.ok / judged * 100 : null;
        const kp = [
            ['비교 완료', fmt(done.length, 0), '대', '전체 ' + fmt(ROWS.length, 0) + '대 중', ''],
            ['일치율', rate == null ? '-' : fmt(rate, 1), rate == null ? '' : '%', '일치 ' + fmt(cnt.ok, 0) + '대', rate == null ? '' : rate >= 95 ? 'ob-up' : rate < 80 ? 'ob-down' : ''],
            ['불일치', fmt(cnt.diff, 0), '대', 'BOM 이 많음 ' + over + ' · BOM 이 적음 ' + under, cnt.diff ? 'ob-down' : ''],
            ['오류', fmt(cnt.err, 0), '대', '계산 실패 또는 일부 PICK 오류', ''],
            ['수량 합계 (시뮬 → BOM)', fmt(simSum) + ' → ' + fmt(bomSum), '개', 'BOM 변경 ' + signed(round(bomSum - simSum), 3) + '개 · 오류 제외', '']
        ];
        $id('obSimKpis').innerHTML = kp.map((k) => '<div><p>' + k[0] + '</p><p class="ob-sk-v ' + k[4] + '">' + k[1] + '<small>' + k[2] + '</small></p><p class="ob-sk-s">' + esc(k[3]) + '</p></div>').join('');

        renderSimChart(withQty);
        renderSimTable(done);
        renderWeightTop(done);
    }

    function renderSimChart(rows) {
        const maxV = Math.max(1, ...rows.map((r) => Math.max(r.qty, r.simQty)));
        const pts = (st) => rows.filter((r) => r.simState === st).map((r) => ({ x: r.simQty, y: r.qty, name: r.productNo, key: r.key }));
        const series = [
            { type: 'line', name: '일치선', data: [ [0, 0], [maxV, maxV] ], color: css('--ink-3'), dashStyle: 'ShortDash', lineWidth: 1,
              marker: { enabled: false }, enableMouseTracking: false, showInLegend: false },
            { name: '일치', data: pts('ok'), color: css('--green') },
            { name: '불일치', data: pts('diff'), color: css('--danger') },
            { name: '오류 포함', data: pts('err'), color: css('--amber') }
        ];
        draw('obSimChart', {
            chart: { type: 'scatter', zoomType: 'xy' },
            xAxis: { min: 0, title: { text: '시뮬레이터 수량 (개, 기준)', style: { color: css('--ink-3') } }, gridLineWidth: 1, gridLineColor: css('--rule-soft') },
            yAxis: { min: 0, title: { text: '현 BOM 수량 (개)' } },
            legend: { align: 'right', verticalAlign: 'top' },
            tooltip: { shared: false, headerFormat: '', pointFormat: '<b>{point.name}</b><br/>시뮬 {point.x} → BOM {point.y}' },
            plotOptions: { scatter: { marker: { radius: 5, symbol: 'circle', lineWidth: 1, lineColor: css('--sheet') }, opacity: .85, cursor: 'pointer',
                                      point: { events: { click: function () { openSimRow(this.options.key); } } } } },
            series
        });
    }

    function openSimRow(key) {
        SIM.open = key;
        const row = ROWS.find((r) => r.key === key);
        if (row && row.simState === 'ok' && $id('obSimDiffOnly').checked) $id('obSimDiffOnly').checked = false;   // 일치 호기를 눌러도 보이게
        renderSimTable(ROWS.filter((r) => r.simState && r.simState !== 'wait'));
        const tr = document.querySelector('#obSimBody tr[data-key="' + CSS.escape(key) + '"]');
        if (tr) tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    function simSortVal(r, k) {
        if (k === 'simDiffAbs') return r.simDiff == null ? -1 : Math.abs(r.simDiff);
        if (k === 'simState') return SIM_ORDER[r.simState];
        if (k === 'modDate') return r.modDate || '';
        if (k === 'owner') return r.owner || '\uFFFF';           // 담당자 없는 호기는 맨 뒤
        const v = r[k];
        return v == null ? '' : v;
    }

    /* 7-2 수정일 · 기계담당자 셀 */
    function simDateHtml(r) {
        if (!r.modDate) return '<span class="ob-sim-muted" title="BOM 수정일 없음 (조회 년도 1월 1일로 집계)">-</span>';
        return '<span class="ob-num-t">' + esc(r.modDate) + '</span>' + (r.mod ? '<span class="ob-modtag" title="BOM 수량을 고친 자재가 있음">수정</span>' : '');
    }
    function simOwnerHtml(r) {
        if (r.owner == null) return '<span class="ob-sim-muted" title="기계담당자 조회 중">조회 중…</span>';
        return r.owner ? '<span title="' + esc(r.owner) + '">' + esc(r.owner) + '</span>' : '<span class="ob-sim-muted">-</span>';
    }
    function renderSimTable(done) {
        const diffOnly = $id('obSimDiffOnly').checked;
        const { key: sk, dir } = SIM.sort;
        let rows = done.filter((r) => !diffOnly || r.simState !== 'ok');
        rows = rows.slice().sort((a, b) => {
            if (sk === 'simDiffAbs') {                                   // 기본 : 오류 → 차이 큰 순
                const s = SIM_ORDER[a.simState] - SIM_ORDER[b.simState];
                if (s) return s;
            }
            const x = simSortVal(a, sk), y = simSortVal(b, sk);
            return (x < y ? -1 : x > y ? 1 : 0) * dir;
        });
        document.querySelectorAll('.ob-sim-table th[data-sk]').forEach((th) => {
            const on = th.getAttribute('data-sk') === sk;
            th.setAttribute('aria-sort', on ? (dir > 0 ? 'ascending' : 'descending') : 'none');
        });
        $id('obSimNote').textContent = fmt(rows.length, 0) + '대' + (rows.length > TABLE_LIMIT ? ' · 상위 ' + TABLE_LIMIT + '행' : '');
        $id('obSimBody').innerHTML = rows.length ? rows.slice(0, TABLE_LIMIT).map((r) => {
            const open = SIM.open === r.key;
            return '<tr class="ob-sim-row' + (open ? ' ob-open' : '') + '" data-key="' + esc(r.key) + '" tabindex="0" aria-expanded="' + open + '">' +
                '<td class="ob-mono"><b>' + esc(r.productNo) + '</b></td><td>' + esc(r.atyp || '-') + '</td>' +
                '<td class="ob-sim-date">' + simDateHtml(r) + '</td><td class="ob-sim-owner">' + simOwnerHtml(r) + '</td>' +
                '<td class="ob-num">' + (r.simQty == null ? '-' : fmt(r.simQty, 3)) + '</td><td class="ob-num"><b>' + fmt(r.qty, 3) + '</b></td>' +
                '<td class="ob-num">' + diffHtml(r.bomDev) + '</td><td class="ob-spart-cell">' + simPartsCell(r) + '</td><td class="ob-spart-cell">' + bomPartsCell(r) + '</td>' + weightCells(r) + '<td>' + stateHtml(r) + '</td></tr>' +
                (open ? '<tr class="ob-sim-parts"><td colspan="12">' + simPartsHtml(r) + '</td></tr>' : '');
        }).join('') : '<tr><td colspan="12" style="text-align:center; padding:28px; color:var(--ink-3);">' +
            (diffOnly ? '불일치 · 오류 호기가 없습니다 — 계산한 호기가 모두 일치합니다' : '계산한 호기가 없습니다') + '</td></tr>';
    }

    /* 자재별 BOM / 시뮬 수량 (펼친 행) */
    function simPartsHtml(r) {
        let html = '<p style="margin:2px 0 6px; font-size:11.5px; color:var(--ink-3);">PID 기준 시점 : <b style="color:var(--ink-2);">' +
            (r.simAsOf ? esc(r.simAsOf) + ' (호기 수정일) 까지 등록된 버전' : r.simAsOf === '' && $id('obSimAsOf').value === 'mod' ? '최신 버전 (수정일 정보가 없어 최신으로 계산)' : '최신 버전') + '</b></p>';
        if (r.simErr) html += '<p class="ob-msg" style="margin:4px 0 8px;">' + esc(r.simErr).replace(/\n/g, '<br>') + '</p>';
        if (r.simWarn) html += '<p class="ob-msg" style="margin:4px 0 8px;">' + esc(r.simWarn).replace(/\n/g, '<br>') + '</p>';
        const keys = [];
        r.partMap.forEach((v, pn) => { if (round(v.qty) !== 0 || (r.simParts && r.simParts.has(pn))) keys.push(pn); });
        if (r.simParts) r.simParts.forEach((v, pn) => { if (!keys.includes(pn)) keys.push(pn); });
        if (!keys.length) return html + '<p style="color:var(--ink-3); font-size:12px;">비교할 자재가 없습니다</p>';
        html += '<table><thead><tr><th>자재번호</th><th>자재명</th><th>SPEC</th><th class="ob-num">단위중량</th><th class="ob-num">시뮬</th><th class="ob-num">BOM</th><th class="ob-num">BOM 변경</th><th class="ob-num">중량 시뮬 → BOM</th></tr></thead><tbody>';
        keys.forEach((pn) => {
            const b = r.partMap.get(pn), bq = b ? round(b.qty) : 0;
            const sq = r.simParts ? round(r.simParts.get(pn) || 0) : null;
            html += '<tr><td class="ob-pc ob-mono">' + esc(pn) + (b && b.mod ? '<span class="ob-modtag">수정</span>' : '') + '</td>' +
                '<td class="ob-pc">' + esc((b && b.name) || (partInfo(pn) && partInfo(pn).name) || '') + (b ? '' : ' <span style="color:var(--danger);">(BOM 에 없음 · 시뮬이 고른 자재)</span>') + '</td>' +
                '<td class="ob-pc">' + esc((b && b.spec) || (partInfo(pn) && partInfo(pn).spec) || (PART_INFO.has(pn) ? '' : '조회 중…')) + '</td>' +
                '<td class="ob-pc ob-num">' + (unitWeight(pn, b) == null ? '<span style="color:var(--amber);">?</span>' : fmt(unitWeight(pn, b), 3) + ' kg') + '</td>' +
                '<td class="ob-pc ob-num">' + (sq == null ? '-' : fmt(sq, 3)) + '</td><td class="ob-pc ob-num"><b>' + fmt(bq, 3) + '</b></td>' +
                '<td class="ob-pc ob-num">' + (sq == null ? '' : diffHtml(round(bq - sq))) + '</td>' +
                '<td class="ob-pc ob-num">' + (unitWeight(pn, b) == null ? '' : (sq == null ? '-' : fmt(round(sq * unitWeight(pn, b)), 2)) + ' → <b>' + fmt(round(bq * unitWeight(pn, b)), 2) + '</b>') + '</td></tr>';
        });
        return html + '</tbody></table>';
    }

    /* 중량 변경 큰 호기 TOP 10 : 시뮬 총중량 기준으로 현 BOM 총중량이 얼마나 다른지 (무게를 모두 확인한 호기만)
       원인 자재 = (BOM 수량 − 시뮬 수량) × 단위중량 이 큰 자재 */
    let WT_TOP_MODE = 'abs';
    const WT_TOP_N = 10;
    function weightDrivers(r) {
        const pns = new Set();
        r.partMap.forEach((v, pn) => { if (round(v.qty) !== 0) pns.add(pn); });
        if (r.simParts) r.simParts.forEach((q, pn) => { if (round(q) !== 0) pns.add(pn); });
        return Array.from(pns).map((pn) => {
            const b = r.partMap.get(pn), bq = b ? round(b.qty) : 0, sq = round((r.simParts && r.simParts.get(pn)) || 0);
            const inf = partInfo(pn), pw = partWeight((b && b.spec) || (inf && inf.spec) || '', (b && b.size) || (inf && inf.size) || '');
            return { pn, bq, sq, dq: round(bq - sq), kg: pw.kg, src: pw.src, dw: pw.kg == null ? 0 : round((bq - sq) * pw.kg) };
        }).filter((x) => Math.abs(x.dw) > EPS).sort((a, b) => Math.abs(b.dw) - Math.abs(a.dw));
    }
    function renderWeightTop(done) {
        const all = done.filter((r) => r.simParts && r.simState !== 'err').map((r) => {
            const w = rowWeights(r);
            return { r, sim: w.sim.w, bom: w.bom.w, d: round(w.bom.w - w.sim.w), full: !w.miss.length };
        });
        const full = all.filter((x) => x.full), changed = full.filter((x) => Math.abs(x.d) > EPS);
        const pool = changed.filter((x) => WT_TOP_MODE === 'pos' ? x.d > 0 : WT_TOP_MODE === 'neg' ? x.d < 0 : true);
        const top = pool.sort((a, b) => WT_TOP_MODE === 'pos' ? b.d - a.d : WT_TOP_MODE === 'neg' ? a.d - b.d : Math.abs(b.d) - Math.abs(a.d)).slice(0, WT_TOP_N);
        const maxAbs = Math.max(EPS, ...top.map((x) => Math.abs(x.d)));
        $id('obWtTopNote').textContent = '중량 계산 ' + fmt(full.length, 0) + '대 중 변경 ' + fmt(changed.length, 0) + '대' +
            (all.length > full.length ? ' · 무게 미확인 자재가 있는 ' + fmt(all.length - full.length, 0) + '대 제외' : '');
        $id('obWtTop').innerHTML = top.length ? top.map((x, i) => {
            const r = x.r, pct = x.sim ? x.d / x.sim * 100 : null, drv = weightDrivers(r).slice(0, 2);
            return '<li tabindex="0" data-key="' + esc(r.key) + '">' +
                '<span class="ob-top-rank' + (i < 3 ? ' ob-top-rank-hi' : '') + '">' + (i + 1) + '</span>' +
                '<div class="ob-top-id"><b>' + esc(r.productNo) + '</b>' + (r.mod ? '<span class="ob-modtag">수정</span>' : '') +
                    '<span>' + esc(r.atyp || '-') + ' · ' + esc(r.brand || '-') + ' · ' + esc(r.date) + (r.simAsOf ? ' · PID ' + esc(r.simAsOf) : '') + '</span></div>' +
                '<div class="ob-top-bar" aria-hidden="true"><i class="' + (x.d > 0 ? 'ob-top-pos' : 'ob-top-neg') + '" style="width:' + (Math.abs(x.d) / maxAbs * 50).toFixed(1) + '%"></i></div>' +
                '<div class="ob-top-w"><span>시뮬 ' + fmt(x.sim, 2) + ' → BOM <b>' + fmt(x.bom, 2) + '</b> kg</span>' +
                    '<strong class="' + (x.d > 0 ? 'ob-diff-pos' : 'ob-diff-neg') + '">' + signed(x.d, 2) + ' kg' + (pct == null ? '' : ' <small>(' + signed(pct, 1) + '%)</small>') + '</strong></div>' +
                '<div class="ob-top-drv">' + (drv.length ? drv.map((d) =>
                    '<span title="' + esc(d.pn + '\n시뮬 ' + fmt(d.sq, 3) + ' → BOM ' + fmt(d.bq, 3) + ' (' + signed(d.dq, 3) + ')\n단위중량 ' + fmt(d.kg, 3) + ' kg (' + d.src + ' 에서)\n중량 영향 ' + signed(d.dw, 3) + ' kg') + '">' +
                    '<b>' + esc(d.pn) + '</b> ' + signed(d.dq, 3) + '개 × ' + fmt(d.kg, 2) + 'kg = <em class="' + (d.dw > 0 ? 'ob-diff-pos' : 'ob-diff-neg') + '">' + signed(d.dw, 2) + '</em></span>').join('')
                    : '<span style="color:var(--ink-3);">-</span>') + '</div></li>';
        }).join('') : '<li class="ob-top-empty">' + (!full.length ? '무게를 모두 확인한 호기가 없습니다 — SPEC · SIZE 에서 무게를 못 뽑은 자재가 있습니다' :
                                                     changed.length ? '해당하는 호기가 없습니다' : '계산한 호기의 시뮬 · BOM 총중량이 모두 같습니다') + '</li>';
    }
    bindSeg('obWtTopMode', 'data-m', (m) => { WT_TOP_MODE = m; renderWeightTop(ROWS.filter((r) => r.simState && r.simState !== 'wait')); });
    $id('obWtTop').addEventListener('click', (e) => { const li = e.target.closest('li[data-key]'); if (li) openSimRow(li.getAttribute('data-key')); });
    $id('obWtTop').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('li[data-key]')) { e.preventDefault(); e.target.click(); } });

    /* ═════════════ 7번 분석 결과 내보내기 (CSV · Excel) ═════════════
       화면 필터(불일치만 등)와 상관없이 : 호기별 결과 · 자재별 상세 = 조회한 호기 전부 (미계산 · 계산 중 호기는 현 BOM 만)
       중량 변경 순위 · 오류/경고 = 계산한 호기 · 자재별 합계 = 비교(시뮬 있는 호기) 기준 + 전체 BOM 합계
       시트 = { name, head?, rows, widths, filter }  · rows 의 원소는 배열 또는 { s: 스타일, v: 배열 } */
    function simExportSheets() {
        const done = ROWS.filter((r) => r.simState && r.simState !== 'wait')
            .sort((a, b) => SIM_ORDER[a.simState] - SIM_ORDER[b.simState] || Math.abs(b.bomDev || 0) - Math.abs(a.bomDev || 0) || (a.productNo < b.productNo ? -1 : 1));
        /* 전체 호기 : 계산한 호기(위 순서) 뒤에 미계산 · 계산 중 호기 (호기번호 순) */
        const doneSet = new Set(done);
        const all = done.concat(ROWS.filter((r) => !doneSet.has(r)).sort((a, b) => (a.productNo < b.productNo ? -1 : a.productNo > b.productNo ? 1 : 0)));
        const stateTxt = (r) => SIM_LABEL[r.simState] || '미계산';
        const allBomSum = round(ROWS.reduce((s, r) => s + r.qty, 0));
        const num = (v) => (v == null || v === '' || isNaN(v)) ? '' : round(+v);
        const asOfTxt = (r) => r.simAsOf == null ? '' : (r.simAsOf || '최신');
        const pList = (list) => list.map((x) => x.pn + ' ×' + x.qty).join(', ');
        const cnt = { ok: 0, diff: 0, err: 0 };
        done.forEach((r) => { cnt[r.simState] = (cnt[r.simState] || 0) + 1; });
        const withQty = done.filter((r) => r.simQty != null);
        const simSum = round(withQty.reduce((s, r) => s + r.simQty, 0)), bomSum = round(withQty.reduce((s, r) => s + r.qty, 0));
        const judged = cnt.ok + cnt.diff;
        const W = done.filter((r) => r.simParts && r.simState !== 'err').map((r) => {
            const w = rowWeights(r);
            return { r, sim: w.sim.w, bom: w.bom.w, d: round(w.bom.w - w.sim.w), miss: w.miss, full: !w.miss.length };
        });
        const full = W.filter((x) => x.full);
        const ss = round(full.reduce((s, x) => s + x.sim, 0)), sb = round(full.reduce((s, x) => s + x.bom, 0));

        /* 1. 요약 */
        const T = (t) => ({ s: 3, v: [t] });
        const summary = [
            { s: 2, v: ['블럭 수량 동향 · 시뮬 → BOM 비교 결과'] }, [],
            T('조회 조건'),
            ['블럭번호', COND ? COND.block : ''], ['기간', COND ? COND.from + ' ~ ' + COND.to : ''],
            ['PID 시점', $id('obSimAsOf').value === 'mod' ? '호기 수정일 시점 (그 날짜까지 등록된 최근 PID 버전)' : '최신 PID'],
            ['비교 기준', '시뮬 = 기준 · BOM 변경 = 현 BOM − 시뮬 (＋ = BOM 이 많음 / 무거움)'],
            ['무게 추출 규칙', localStorage.getItem(WEIGHT_KEY) ? '사용자 정규식 : ' + localStorage.getItem(WEIGHT_KEY) : '기본 규칙 (SPEC 에서, 없으면 SIZE 에서)'],
            ['내보낸 시각', new Date().toLocaleString('ko-KR')], [],
            T('수량 비교'),
            ['전체 호기', ROWS.length], ['비교 완료', done.length], ['미계산 (계산 중 포함)', ROWS.length - done.length], ['일치', cnt.ok], ['불일치', cnt.diff], ['오류', cnt.err],
            ['일치율(%)', judged ? round(cnt.ok / judged * 100) : ''],
            ['BOM 이 많음 (호기)', done.filter((r) => r.simState === 'diff' && r.bomDev > 0).length],
            ['BOM 이 적음 (호기)', done.filter((r) => r.simState === 'diff' && r.bomDev < 0).length],
            ['현 BOM 수량 합계 (전체 호기)', allBomSum],
            ['시뮬 수량 합계 (시뮬 수량 있는 ' + withQty.length + '대)', simSum], ['현 BOM 수량 합계 (같은 ' + withQty.length + '대)', bomSum], ['BOM 변경 합계 (같은 ' + withQty.length + '대)', round(bomSum - simSum)], [],
            T('총중량 비교 (무게를 모두 확인한 호기)'),
            ['중량 비교 호기', full.length], ['무게 미확인 자재가 있어 제외', W.length - full.length],
            ['시뮬 총중량(kg)', ss], ['현 BOM 총중량(kg)', sb], ['총중량 변경(kg)', round(sb - ss)], ['총중량 변경(%)', ss ? round((sb - ss) / ss * 100) : ''],
            ['중량 다른 호기', full.filter((x) => Math.abs(x.d) > EPS).length],
            ['BOM 이 무거운 호기', full.filter((x) => x.d > EPS).length], ['BOM 이 가벼운 호기', full.filter((x) => x.d < -EPS).length], [],
            T('시트 안내'),
            ['호기별 결과', '조회한 호기 전부 (미계산 호기는 시뮬 칸 빈칸) · 수량 / 자재 / 총중량 / 기종 편차 / 오류'],
            ['자재별 상세', '호기 × 자재 (조회한 호기 전부) : 시뮬 수량 · BOM 수량 · 단위중량(SPEC / SIZE) · 중량'],
            ['중량 변경 순위', '총중량 변경 큰 순 전부 (화면의 TOP 10 포함) · 원인 자재'],
            ['자재별 합계', '자재 기준 합산 · (비교) = 시뮬 수량이 있는 호기만 · (전체) = 조회한 호기 전부의 현 BOM'],
            ['BOM 수량 기준', '공사수량(WORK_QTY)이 있으면 그 값, 없으면 QTY (PID 시뮬레이터 · 오더 BOM 과 같은 기준)'],
            ['오류·경고', '시뮬 계산 오류 · PICK 경고']
        ];

        /* 수정일 : 실제 BOM 수정일만 (없으면 빈칸) · 담당자 : 조회 전이면 '조회 중' */
        const modDateTxt = (r) => r.modDate || '';
        const ownerTxt = (r) => r.owner == null ? '조회 중' : r.owner;
        /* 2. 호기별 결과 */
        const hoHead = ['호기', '버전', '브랜드', '기종', 'BOM 수정일', '수정 여부', '기계담당자', 'PID 기준일', '결과', '시뮬 수량', '현 BOM 수량', 'BOM 변경(BOM-시뮬)',
            '시뮬 자재 (×수량)', 'BOM 자재 (×수량)', '시뮬 총중량(kg)', 'BOM 총중량(kg)', '총중량 변경(kg)', '총중량 변경(%)', '무게 미확인 자재',
            '기종 평균 수량', '기종 호기수', '기종 내 편차(σ)', '구분', '오류', '경고'];
        const ho = all.map((r) => {
            const w = rowWeights(r), sw = w.sim ? w.sim.w : null;   // BOM 총중량은 시뮬 결과와 상관없이 항상 (화면 weightCells 와 같음)
            return [r.productNo, r.version, r.brand, r.atyp, modDateTxt(r), r.mod ? 'Y' : '', ownerTxt(r), asOfTxt(r), stateTxt(r), num(r.simQty), num(r.qty), num(r.bomDev),
                pList(simPartList(r)), pList(bomPartList(r)), sw == null ? '' : sw, w.bom.w, sw == null ? '' : round(w.bom.w - sw),
                sw ? round((w.bom.w - sw) / sw * 100) : '', w.miss.join(', '),
                num(r.grpAvg), r.grpN, r.zNa ? '' : num(r.z), r.zNa ? '표본 부족' : r.z >= 2 ? '과다' : r.z <= -2 ? '과소' : '정상', r.simErr || '', r.simWarn || ''];
        });

        /* 3. 자재별 상세 (호기 × 자재) + 5. 자재별 합계 */
        const dtHead = ['호기', '버전', '기종', 'BOM 수정일', '기계담당자', '결과', 'PID 기준일', '자재번호', '자재명', 'SPEC', 'SIZE', '단위중량(kg)', '중량 출처', '구분', '수량 수정',
            '시뮬 수량', 'BOM 수량', 'BOM 변경(BOM-시뮬)', '시뮬 중량(kg)', 'BOM 중량(kg)', '중량 변경(kg)'];
        const dt = [], agg = new Map();
        all.forEach((r) => {
            const pns = [];
            r.partMap.forEach((v, pn) => { if (round(v.qty) !== 0 || (r.simParts && r.simParts.has(pn))) pns.push(pn); });
            if (r.simParts) r.simParts.forEach((q, pn) => { if (round(q) !== 0 && !pns.includes(pn)) pns.push(pn); });
            pns.forEach((pn) => {
                const b = r.partMap.get(pn), inf = partInfo(pn);
                const bq = b ? round(b.qty) : 0, sq = r.simParts ? round(r.simParts.get(pn) || 0) : null;
                const spec = (b && b.spec) || (inf && inf.spec) || '', size = (b && b.size) || (inf && inf.size) || '', name = (b && b.name) || (inf && inf.name) || '';
                const pw = partWeight(spec, size), kg = pw.kg;
                const kind = sq == null ? (doneSet.has(r) ? '시뮬 없음' : '미계산') : bq !== 0 && sq !== 0 ? '공통' : sq !== 0 ? '시뮬에만' : 'BOM 에만';
                dt.push([r.productNo, r.version, r.atyp, modDateTxt(r), ownerTxt(r), stateTxt(r), asOfTxt(r), pn, name, spec, size, kg == null ? '' : kg, pw.src || '추출 못함', kind, b && b.mod ? 'Y' : '',
                    sq == null ? '' : sq, bq, sq == null ? '' : round(bq - sq),
                    kg == null || sq == null ? '' : round(kg * sq), kg == null ? '' : round(kg * bq), kg == null || sq == null ? '' : round(kg * (bq - sq))]);
                let a = agg.get(pn);
                if (!a) { a = { pn, name, spec, size, kg, src: pw.src, sN: 0, sQ: 0, bN: 0, bQ: 0, bad: 0, n: 0, tN: 0, tQ: 0 }; agg.set(pn, a); }
                if (bq !== 0) { a.tN++; a.tQ += bq; }                 // 전체 : 시뮬 결과와 상관없이 현 BOM
                if (sq == null) return;                                // 이하 비교 : 시뮬 수량이 있는 호기만
                a.n++;
                if (sq !== 0) { a.sN++; a.sQ += sq; }
                if (bq !== 0) { a.bN++; a.bQ += bq; }
                if (Math.abs(bq - sq) > EPS) a.bad++;
            });
        });
        const agHead = ['자재번호', '자재명', 'SPEC', 'SIZE', '단위중량(kg)', '중량 출처', '비교 호기', '수량 다른 호기',
            '시뮬 사용 호기', '시뮬 수량 합', '시뮬 중량 합(kg)', 'BOM 사용 호기(비교)', 'BOM 수량 합(비교)', 'BOM 중량 합(비교, kg)', 'BOM 변경 수량', '중량 변경(kg)',
            'BOM 사용 호기(전체)', 'BOM 수량 합(전체)', 'BOM 중량 합(전체, kg)'];
        const ag = Array.from(agg.values()).map((a) => Object.assign(a, { dW: a.kg == null || !a.n ? null : round(a.kg * (a.bQ - a.sQ)) }))
            .sort((x, y) => Math.abs(y.dW || 0) - Math.abs(x.dW || 0) || y.bad - x.bad || y.tQ - x.tQ)
            .map((a) => {
                const cmp = a.n > 0;   // 시뮬 수량이 있는 호기에서 한 번이라도 나온 자재
                return [a.pn, a.name, a.spec, a.size, a.kg == null ? '' : a.kg, a.src || '추출 못함', a.n, cmp ? a.bad : '',
                    cmp ? a.sN : '', cmp ? round(a.sQ) : '', cmp && a.kg != null ? round(a.kg * a.sQ) : '',
                    cmp ? a.bN : '', cmp ? round(a.bQ) : '', cmp && a.kg != null ? round(a.kg * a.bQ) : '', cmp ? round(a.bQ - a.sQ) : '', a.dW == null ? '' : a.dW,
                    a.tN, round(a.tQ), a.kg == null ? '' : round(a.kg * a.tQ)];
            });

        /* 4. 중량 변경 순위 (전부) */
        const rkHead = ['순위', '호기', '버전', '기종', '브랜드', 'BOM 수정일', '수정 여부', '기계담당자', 'PID 기준일', '시뮬 총중량(kg)', 'BOM 총중량(kg)', '중량 변경(kg)', '변경(%)', '방향',
            '원인 자재 1', '원인 자재 2', '원인 자재 3'];
        const rk = full.filter((x) => Math.abs(x.d) > EPS).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).map((x, i) => {
            const drv = weightDrivers(x.r).slice(0, 3).map((d) => d.pn + ' : 시뮬 ' + d.sq + ' → BOM ' + d.bq + ' (' + signed(d.dq, 3) + ') × ' + d.kg + 'kg = ' + signed(d.dw, 3) + 'kg');
            return [i + 1, x.r.productNo, x.r.version, x.r.atyp, x.r.brand, modDateTxt(x.r), x.r.mod ? 'Y' : '', ownerTxt(x.r), asOfTxt(x.r), x.sim, x.bom, x.d, x.sim ? round(x.d / x.sim * 100) : '',
                x.d > 0 ? 'BOM 이 무거움' : 'BOM 이 가벼움', drv[0] || '', drv[1] || '', drv[2] || ''];
        });

        /* 6. 오류 · 경고 */
        const erHead = ['호기', '버전', '기종', 'BOM 수정일', '기계담당자', '결과', 'PID 기준일', '오류', '경고'];
        const er = done.filter((r) => r.simErr || r.simWarn).map((r) => [r.productNo, r.version, r.atyp, modDateTxt(r), ownerTxt(r), SIM_LABEL[r.simState] || '', asOfTxt(r), r.simErr || '', r.simWarn || '']);

        return [
            { name: '요약', rows: summary, widths: [30, 70] },
            { name: '호기별 결과', head: hoHead, rows: ho, filter: true,
              widths: [14, 7, 10, 12, 11, 8, 12, 11, 8, 10, 11, 12, 34, 34, 13, 13, 13, 12, 22, 12, 10, 12, 9, 40, 40] },
            { name: '자재별 상세', head: dtHead, rows: dt, filter: true, widths: [14, 7, 12, 11, 12, 8, 11, 16, 24, 30, 20, 12, 10, 10, 9, 10, 10, 13, 12, 12, 12] },
            { name: '중량 변경 순위', head: rkHead, rows: rk, filter: true, widths: [6, 14, 7, 12, 10, 11, 8, 12, 11, 13, 13, 12, 9, 13, 52, 52, 52] },
            { name: '자재별 합계', head: agHead, rows: ag, filter: true, widths: [16, 24, 30, 20, 12, 10, 10, 12, 12, 12, 14, 14, 14, 16, 13, 12, 14, 14, 16] },
            { name: '오류·경고', head: erHead, rows: er, filter: true, widths: [14, 7, 12, 11, 12, 8, 11, 70, 70] }
        ];
    }
    function simExportName(ext) {
        const d = new Date(), p = (n) => String(n).padStart(2, '0');
        return '시뮬BOM비교_' + (COND ? COND.block + '_' + COND.from + '-' + COND.to : '') + '_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '.' + ext;
    }
    function saveBlob(blob, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    }
    /* CSV : 한 파일에 시트별 구역 ([시트 이름] 줄로 구분) */
    function simCsvText(sheets) {
        const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const out = [];
        sheets.forEach((sh, i) => {
            if (i) out.push('');
            out.push(cell('[' + sh.name + ']'));
            if (sh.head) out.push(sh.head.map(cell).join(','));
            sh.rows.forEach((r) => out.push((Array.isArray(r) ? r : r.v).map(cell).join(',')));
            if (sh.head && !sh.rows.length) out.push(cell('(없음)'));
        });
        return '﻿' + out.join('\r\n');
    }
    /* Excel (.xlsx) : JSZip 으로 OOXML 을 직접 만든다 · 스타일 1 = 머리글, 2 = 제목, 3 = 구역 제목 */
    function buildXlsx(sheets, JSZipLib) {
        const xe = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
        const colName = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
        const cellXml = (v, ref, st) => {
            if (v == null || v === '') return st ? '<c r="' + ref + '" s="' + st + '"/>' : '';
            const s = st ? ' s="' + st + '"' : '';
            if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + s + '><v>' + v + '</v></c>';
            return '<c r="' + ref + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + xe(v) + '</t></is></c>';
        };
        const safeName = (n, used) => {
            let s = String(n).replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31) || 'Sheet', k = 2;
            while (used.has(s)) s = s.slice(0, 28) + ' ' + (k++);
            used.add(s); return s;
        };
        const zip = new JSZipLib(), used = new Set(), names = [], defs = [];
        sheets.forEach((sh, si) => {
            const name = safeName(sh.name, used); names.push(name);
            const rows = [];
            let maxC = sh.head ? sh.head.length : 0;
            if (sh.head) rows.push({ s: 1, v: sh.head });
            sh.rows.forEach((r) => rows.push(Array.isArray(r) ? { s: 0, v: r } : r));
            rows.forEach((r) => { maxC = Math.max(maxC, r.v.length); });
            const data = rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.v.map((v, ci) => cellXml(v, colName(ci) + (ri + 1), r.s)).join('') + '</row>').join('');
            const cols = (sh.widths || []).map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('');
            const last = colName(Math.max(maxC, 1) - 1) + Math.max(rows.length, 1);
            const flt = sh.filter && sh.head && rows.length > 1;
            if (flt) defs.push('<definedName name="_xlnm._FilterDatabase" localSheetId="' + si + '" hidden="1">\'' + xe(name).replace(/'/g, "''") + '\'!$A$1:$' + last.replace(/\d+$/, '') + '$' + rows.length + '</definedName>');
            zip.file('xl/worksheets/sheet' + (si + 1) + '.xml',
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
                '<dimension ref="A1:' + last + '"/>' +
                '<sheetViews><sheetView workbookViewId="0"' + (si === 0 ? ' tabSelected="1"' : '') + '>' +
                (sh.head ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : '') + '</sheetView></sheetViews>' +
                '<sheetFormatPr defaultRowHeight="15"/>' + (cols ? '<cols>' + cols + '</cols>' : '') +
                '<sheetData>' + data + '</sheetData>' + (flt ? '<autoFilter ref="A1:' + last + '"/>' : '') + '</worksheet>');
        });
        zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
            names.map((n, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>');
        zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
        zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            names.map((n, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
            '<Relationship Id="rId' + (names.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
        zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
            '<bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
            names.map((n, i) => '<sheet name="' + xe(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets>' +
            (defs.length ? '<definedNames>' + defs.join('') + '</definedNames>' : '') + '</workbook>');
        const font = (b, sz) => '<font>' + (b ? '<b/>' : '') + '<sz val="' + sz + '"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font>';
        zip.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
            '<fonts count="3">' + font(false, 10) + font(true, 10) + font(true, 13) + '</fonts>' +
            '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
            '<fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF6"/><bgColor indexed="64"/></patternFill></fill></fills>' +
            '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8C96A3"/></bottom><diagonal/></border></borders>' +
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
            '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
            '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
            '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
            '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
            '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
        return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' });
    }
    function simExportReady() {
        if (!ROWS.length) { alert('내보낼 데이터가 없습니다. 먼저 조회하세요.'); return false; }
        if (ROWS.some((r) => r.simState && r.simState !== 'wait')) return true;
        /* 시뮬 계산 전이어도 현 BOM 은 내보낼 수 있다 */
        return confirm('시뮬레이터 계산 결과가 없습니다. 현 BOM 수량만 내보낼까요?');
    }
    $id('obSimCsv').addEventListener('click', () => {
        if (!simExportReady()) return;
        saveBlob(new Blob([simCsvText(simExportSheets())], { type: 'text/csv;charset=utf-8' }), simExportName('csv'));
    });
    $id('obSimXlsx').addEventListener('click', async () => {
        if (!simExportReady()) return;
        if (typeof window.JSZip !== 'function') { alert('Excel 모듈(JSZip)을 불러오지 못했습니다. CSV 로 받아 주세요.'); return; }
        const btn = $id('obSimXlsx');
        btn.disabled = true;
        try { saveBlob(await buildXlsx(simExportSheets(), window.JSZip), simExportName('xlsx')); }
        catch (e) { console.error('Excel 내보내기 실패', e); alert('Excel 파일을 만들지 못했습니다 : ' + e.message); }
        finally { btn.disabled = false; }
    });

    /* ═════════════ 8. 프로젝트별 결과 ═════════════
       프로젝트번호 = 현장(호기)번호에서 'L' 앞까지 (예 209718L02 → 209718). 'L' 이 없으면 앞 6자리.
       같은 프로젝트의 호기는 수량 · 시뮬 결과 · BOM 자재가 같다는 전제 → 대표 호기 1대의 결과로 프로젝트를 표시하고,
       호기끼리 BOM 수량 · 자재(또는 시뮬 결과)가 다르면 '호기간 차이' 로 알려 준다. 7번에서 계산이 끝날 때마다 다시 그린다. */
    const PJ = { view: 'done', open: null, sort: { key: 'issue', dir: -1 } };
    const PJ_LIMIT = 300;
    function projectOf(no) {
        const s = String(no || '').trim();
        const i = s.toUpperCase().indexOf('L');
        return i > 0 ? s.slice(0, i) : s.slice(0, 6);
    }
    const bomSig = (r) => fmt(r.qty, 3) + '|' + bomPartList(r).map((x) => x.pn + '×' + x.qty).sort().join(',');
    const simSig = (r) => (r.simQty == null ? '-' : fmt(r.simQty, 3)) + '|' + simPartList(r).map((x) => x.pn + '×' + x.qty).sort().join(',');
    const isDone = (r) => r.simState === 'ok' || r.simState === 'diff' || r.simState === 'err';
    function projectGroups() {
        const map = new Map();
        ROWS.forEach((r) => { const k = projectOf(r.productNo); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
        return Array.from(map.entries()).map(([k, rows]) => {
            rows = rows.slice().sort((a, b) => (a.productNo < b.productNo ? -1 : a.productNo > b.productNo ? 1 : 0));
            const done = rows.filter(isDone);
            /* 대표 호기 : 계산 끝난 호기(일치 · 불일치 우선) → 계산 중 → 첫 호기 */
            const rep = done.find((r) => r.simState !== 'err') || done[0] || rows.find((r) => r.simState === 'wait') || rows[0];
            const bomSet = new Set(rows.map(bomSig)), simSet = new Set(done.filter((r) => r.simState !== 'err').map(simSig));
            const st = { ok: 0, diff: 0, err: 0 };
            done.forEach((r) => { st[r.simState]++; });
            const modDates = rows.map((r) => r.modDate).filter(Boolean).sort();
            const owners = Array.from(new Set(rows.map((r) => r.owner).filter(Boolean)));
            const qtys = rows.map((r) => r.qty);
            const g = { key: k, rows, n: rows.length, done, rep, st, bomVar: bomSet.size > 1, simVar: simSet.size > 1,
                        atyp: Array.from(new Set(rows.map((r) => r.atyp).filter(Boolean))).join(', '),
                        modDate: modDates.length ? modDates[modDates.length - 1] : '', modFirst: modDates[0] || '',
                        owners, ownerLoading: rows.some((r) => r.owner == null), mod: rows.some((r) => r.mod),
                        qMin: Math.min.apply(null, qtys), qMax: Math.max.apply(null, qtys),
                        waiting: rows.some((r) => r.simState === 'wait') };
            /* 프로젝트 결과 : 계산한 호기가 모두 같은 판정이면 그 판정, 섞이면 '혼재' */
            const kinds = ['err', 'diff', 'ok'].filter((s) => st[s]);
            g.state = !done.length ? (g.waiting ? 'wait' : '') : kinds.length === 1 ? kinds[0] : 'mix';
            g.issue = (g.state === 'err' ? 4 : g.state === 'mix' ? 3.5 : g.state === 'diff' ? 3 : 0) + (g.bomVar || g.simVar ? 2 : 0);
            return g;
        });
    }
    const PJ_STATE = { ok: ['ob-st-ok', '일치'], diff: ['ob-st-diff', '불일치'], err: ['ob-st-err', '오류'], mix: ['ob-st-diff', '혼재'], wait: ['ob-st-wait', '계산 중'] };
    function pjStateHtml(g) {
        if (!g.state) return '<span class="ob-pj-muted">미계산</span>';
        const s = PJ_STATE[g.state];
        const cnt = g.done.length ? '<small class="ob-pj-cnt">' + fmt(g.done.length, 0) + '/' + fmt(g.n, 0) + '대 계산</small>' : '';
        const tip = g.state === 'mix' ? '일치 ' + g.st.ok + ' · 불일치 ' + g.st.diff + ' · 오류 ' + g.st.err : '';
        return '<span class="ob-st ' + s[0] + '"' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + s[1] + '</span>' + cnt;
    }
    function pjVarHtml(g) {
        const t = [];
        if (g.bomVar) t.push('BOM');
        if (g.simVar) t.push('시뮬');
        if (!t.length) return g.n > 1 ? '<span class="ob-pj-same" title="이 프로젝트 호기의 BOM 수량 · 자재가 모두 같음">동일</span>' : '<span class="ob-pj-muted">1대</span>';
        return '<span class="ob-pj-var" title="같은 프로젝트인데 호기마다 ' + t.join(' · ') + ' 가 다릅니다 — 행을 눌러 확인">호기간 차이 · ' + t.join(' · ') + '</span>';
    }
    function pjHogiHtml(g) {
        const sfx = (r) => { const s = r.productNo.slice(g.key.length); return s || r.productNo; };
        const show = g.rows.slice(0, 6).map((r) => '<span class="ob-pj-h' + (isDone(r) ? ' ob-pj-h-done' : '') + '" title="' + esc(r.productNo + (isDone(r) ? ' · ' + SIM_LABEL[r.simState] : ' · 미계산')) + '">' + esc(sfx(r)) + '</span>').join('');
        return show + (g.n > 6 ? '<span class="ob-pj-h ob-pj-more" title="' + esc(g.rows.slice(6).map((r) => r.productNo).join('\n')) + '">+' + (g.n - 6) + '</span>' : '');
    }
    function pjSortVal(g, k) {
        if (k === 'issue') return g.issue;
        if (k === 'simQty') return g.rep.simQty == null ? -1 : g.rep.simQty;
        if (k === 'qty') return g.rep.qty;
        if (k === 'bomDev') return g.rep.bomDev == null ? -1e9 : g.rep.bomDev;
        if (k === 'owner') return g.owners.join(', ') || '￿';
        const v = g[k];
        return v == null ? '' : v;
    }
    function renderProj() {
        const card = $id('obProjCard');
        if (!card) return;
        const groups = projectGroups();
        const doneG = groups.filter((g) => g.done.length);
        const anyDone = doneG.length > 0;
        $id('obProjEmpty').classList.toggle('ob-hide', anyDone);
        $id('obProjResult').classList.toggle('ob-hide', !anyDone);
        $id('obProjEmptyCnt').textContent = fmt(ROWS.length, 0) + '대 → 프로젝트 ' + fmt(groups.length, 0) + '개';
        if (!anyDone) return;

        const c = { ok: 0, diff: 0, err: 0, mix: 0 };
        doneG.forEach((g) => { c[g.state] = (c[g.state] || 0) + 1; });
        const varN = doneG.filter((g) => g.bomVar || g.simVar).length;
        const cover = doneG.reduce((s, g) => s + g.n, 0);
        const kp = [
            ['계산된 프로젝트', fmt(doneG.length, 0), '개', '전체 ' + fmt(groups.length, 0) + '개 중 · 호기 ' + fmt(cover, 0) + '대 포함', ''],
            ['일치', fmt(c.ok, 0), '개', '계산 호기가 모두 BOM = 시뮬', c.ok ? 'ob-up' : ''],
            ['불일치 · 혼재', fmt(c.diff + c.mix, 0), '개', '불일치 ' + c.diff + ' · 혼재 ' + c.mix, c.diff + c.mix ? 'ob-down' : ''],
            ['오류', fmt(c.err, 0), '개', '계산 실패 또는 일부 PICK 오류', ''],
            ['호기간 차이', fmt(varN, 0), '개', '같은 프로젝트인데 BOM 또는 시뮬이 다름', varN ? 'ob-down' : '']
        ];
        $id('obProjKpis').innerHTML = kp.map((k) => '<div><p>' + k[0] + '</p><p class="ob-sk-v ' + k[4] + '">' + k[1] + '<small>' + k[2] + '</small></p><p class="ob-sk-s">' + esc(k[3]) + '</p></div>').join('');

        let rows = PJ.view === 'all' ? groups : PJ.view === 'issue' ? doneG.filter((g) => g.issue > 0) : doneG;
        const { key: sk, dir } = PJ.sort;
        rows = rows.slice().sort((a, b) => {
            const x = pjSortVal(a, sk), y = pjSortVal(b, sk);
            return ((x < y ? -1 : x > y ? 1 : 0) * dir) || (a.key < b.key ? -1 : 1);
        });
        document.querySelectorAll('.ob-pj-table th[data-pk]').forEach((th) => {
            const on = th.getAttribute('data-pk') === sk;
            th.setAttribute('aria-sort', on ? (dir > 0 ? 'ascending' : 'descending') : 'none');
        });
        $id('obProjNote').textContent = fmt(rows.length, 0) + '개 프로젝트' + (rows.length > PJ_LIMIT ? ' · 상위 ' + PJ_LIMIT + '행' : '');
        $id('obProjBody').innerHTML = rows.length ? rows.slice(0, PJ_LIMIT).map((g) => {
            const r = g.rep, open = PJ.open === g.key, done = g.done.length > 0;
            const qty = g.qMin === g.qMax ? '<b>' + fmt(r.qty, 3) + '</b>'
                : '<b class="ob-pj-warn" title="호기마다 BOM 수량이 다름">' + fmt(g.qMin, 3) + ' ~ ' + fmt(g.qMax, 3) + '</b>';
            const owner = g.owners.length ? '<span title="' + esc(g.owners.join('\n')) + '">' + esc(g.owners[0]) + (g.owners.length > 1 ? ' 외 ' + (g.owners.length - 1) : '') + '</span>'
                : (g.ownerLoading ? '<span class="ob-pj-muted">조회 중…</span>' : '<span class="ob-pj-muted">-</span>');
            const date = g.modDate ? '<span class="ob-num-t"' + (g.modFirst !== g.modDate ? ' title="' + esc('호기 수정일 ' + g.modFirst + ' ~ ' + g.modDate) + '"' : '') + '>' + esc(g.modDate) + '</span>' +
                (g.mod ? '<span class="ob-modtag" title="수량을 고친 자재가 있는 호기가 있음">수정</span>' : '') : '<span class="ob-pj-muted">-</span>';
            return '<tr class="ob-pj-row' + (open ? ' ob-open' : '') + '" data-pk="' + esc(g.key) + '" tabindex="0" aria-expanded="' + open + '">' +
                '<td class="ob-mono"><b>' + esc(g.key) + '</b></td>' +
                '<td class="ob-num">' + fmt(g.n, 0) + '</td><td class="ob-pj-hogi">' + pjHogiHtml(g) + '</td>' +
                '<td>' + esc(g.atyp || '-') + '</td><td class="ob-pj-date">' + date + '</td><td class="ob-pj-owner">' + owner + '</td>' +
                '<td class="ob-num">' + (done && r.simQty != null ? '<b>' + fmt(r.simQty, 3) + '</b>' : '<span class="ob-pj-muted">-</span>') + '</td>' +
                '<td class="ob-num">' + qty + '</td>' +
                '<td class="ob-num">' + (done ? diffHtml(r.bomDev) : '') + '</td>' +
                '<td class="ob-spart-cell">' + (done ? simPartsCell(r) : '<span class="ob-pj-muted">-</span>') + '</td><td class="ob-spart-cell">' + bomPartsCell(r) + '</td>' +
                (done ? weightCells(r) : '<td class="ob-num ob-wt"><span class="ob-pj-muted">-</span></td><td></td>') +
                '<td class="ob-pj-res">' + pjStateHtml(g) + '</td><td>' + pjVarHtml(g) + '</td></tr>' +
                (open ? '<tr class="ob-sim-parts"><td colspan="15">' + pjDetailHtml(g) + '</td></tr>' : '');
        }).join('') : '<tr><td colspan="15" style="text-align:center; padding:28px; color:var(--ink-3);">' +
            (PJ.view === 'issue' ? '문제 있는 프로젝트가 없습니다 — 계산한 프로젝트가 모두 일치하고 호기끼리도 같습니다' : '표시할 프로젝트가 없습니다') + '</td></tr>';
    }
    /* 펼침 : 프로젝트에 속한 호기 하나하나 (대표 호기와 BOM / 시뮬이 다르면 표시) */
    function pjDetailHtml(g) {
        const repB = bomSig(g.rep), repDone = isDone(g.rep) && g.rep.simState !== 'err', repS = repDone ? simSig(g.rep) : null;
        let html = '<p style="margin:2px 0 6px; font-size:11.5px; color:var(--ink-3);">대표 호기 <b style="color:var(--ink-2);">' + esc(g.rep.productNo) + '</b> 의 결과로 프로젝트를 표시합니다' +
            (g.bomVar || g.simVar ? ' · <b style="color:var(--danger);">붉은 칸</b> = 대표 호기와 다름' : ' · 모든 호기의 BOM 이 같습니다') + '</p>';
        html += '<table><thead><tr><th>호기</th><th>수정일</th><th>기계담당자</th><th class="ob-num">시뮬</th><th class="ob-num">현 BOM</th><th class="ob-num">BOM 변경</th><th>BOM 자재 (×수량)</th><th>결과</th></tr></thead><tbody>';
        g.rows.forEach((r) => {
            const bDiff = bomSig(r) !== repB, sDiff = repS != null && isDone(r) && r.simState !== 'err' && simSig(r) !== repS;
            const bad = ' style="color:var(--danger); font-weight:700;"';
            html += '<tr><td class="ob-pc ob-mono">' + esc(r.productNo) + (r === g.rep ? ' <span class="ob-pj-rep">대표</span>' : '') + '</td>' +
                '<td class="ob-pc">' + esc(r.modDate || '-') + (r.mod ? '<span class="ob-modtag">수정</span>' : '') + '</td>' +
                '<td class="ob-pc">' + esc(r.owner == null ? '조회 중…' : (r.owner || '-')) + '</td>' +
                '<td class="ob-pc ob-num"' + (sDiff ? bad : '') + '>' + (isDone(r) && r.simQty != null ? fmt(r.simQty, 3) : '-') + '</td>' +
                '<td class="ob-pc ob-num"' + (bDiff ? bad : '') + '><b>' + fmt(r.qty, 3) + '</b></td>' +
                '<td class="ob-pc ob-num">' + (isDone(r) ? diffHtml(r.bomDev) : '') + '</td>' +
                '<td class="ob-pc"' + (bDiff ? bad : '') + '>' + esc(bomPartList(r).map((x) => x.pn + ' ×' + fmt(x.qty, 3)).join(', ') || '-') + '</td>' +
                '<td class="ob-pc">' + (isDone(r) || r.simState === 'wait' ? stateHtml(r) : '<span class="ob-pj-muted">미계산 (대표 결과 적용)</span>') + '</td></tr>';
        });
        return html + '</tbody></table>';
    }
    /* CSV : 프로젝트 1행 + 호기 목록 */
    function projCsv() {
        const groups = projectGroups().filter((g) => PJ.view === 'all' || g.done.length).sort((a, b) => (a.key < b.key ? -1 : 1));
        const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = ['프로젝트', '호기 수', '호기', '기종', '최근 수정일', '수정 여부', '기계담당자', '대표 호기', '시뮬 수량', '현 BOM 수량', 'BOM 변경(BOM-시뮬)',
            '시뮬 자재 (×수량)', 'BOM 자재 (×수량)', '시뮬 총중량(kg)', 'BOM 총중량(kg)', '총중량 변경(kg)', '결과', '계산 호기', '일치', '불일치', '오류', '호기간 차이'];
        const lines = [head.map(cell).join(',')].concat(groups.map((g) => {
            const r = g.rep, done = g.done.length > 0, w = done && r.simParts ? rowWeights(r) : null, sw = w && w.sim ? w.sim.w : null;
            const st = g.state ? (g.state === 'mix' ? '혼재' : PJ_STATE[g.state][1]) : '미계산';
            const vr = [g.bomVar ? 'BOM' : '', g.simVar ? '시뮬' : ''].filter(Boolean).join(' · ');
            return [g.key, g.n, g.rows.map((x) => x.productNo).join(' '), g.atyp, g.modDate, g.mod ? 'Y' : '', g.owners.join(', '), r.productNo,
                done && r.simQty != null ? r.simQty : '', g.qMin === g.qMax ? r.qty : g.qMin + '~' + g.qMax, done && r.bomDev != null ? r.bomDev : '',
                done ? simPartList(r).map((x) => x.pn + ' ×' + x.qty).join(', ') : '', bomPartList(r).map((x) => x.pn + ' ×' + x.qty).join(', '),
                sw == null ? '' : sw, w ? w.bom.w : rowWeights(r).bom.w, sw == null ? '' : round(w.bom.w - sw),
                st, g.done.length, g.st.ok, g.st.diff, g.st.err, vr || (g.n > 1 ? '동일' : '')].map(cell).join(',');
        }));
        const d = new Date(), p = (n) => String(n).padStart(2, '0');
        const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = '블럭수량_프로젝트별_' + (COND.block || '') + '_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '.csv';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    if ($id('obProjCard')) {
        $id('obProjView').addEventListener('click', (e) => {
            const b = e.target.closest('button[data-v]'); if (!b) return;
            $id('obProjView').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
            PJ.view = b.getAttribute('data-v');
            renderProj();
        });
        $id('obProjCsv').addEventListener('click', () => { if (ROWS.length) projCsv(); });
        document.querySelector('.ob-pj-table thead').addEventListener('click', (e) => {
            const th = e.target.closest('th[data-pk]'); if (!th) return;
            const k = th.getAttribute('data-pk');
            PJ.sort = { key: k, dir: PJ.sort.key === k ? -PJ.sort.dir : (k === 'key' || k === 'atyp' || k === 'owner' ? 1 : -1) };
            renderProj();
        });
        const toggle = (tr) => { const k = tr.getAttribute('data-pk'); PJ.open = PJ.open === k ? null : k; renderProj(); };
        $id('obProjBody').addEventListener('click', (e) => { const tr = e.target.closest('tr.ob-pj-row'); if (tr) toggle(tr); });
        $id('obProjBody').addEventListener('keydown', (e) => {
            const tr = e.target.closest('tr.ob-pj-row');
            if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(tr); }
        });
    }

    $id('obSimDiffOnly').addEventListener('change', () => renderSim());
    $id('obSimBody').addEventListener('click', (e) => {
        const tr = e.target.closest('tr.ob-sim-row');
        if (!tr) return;
        const k = tr.getAttribute('data-key');
        SIM.open = SIM.open === k ? null : k;
        renderSimTable(ROWS.filter((r) => r.simState && r.simState !== 'wait'));
    });
    $id('obSimBody').addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.ob-sim-row')) { e.preventDefault(); e.target.click(); }
    });
    document.querySelector('.ob-sim-table thead').addEventListener('click', (e) => {
        const th = e.target.closest('th[data-sk]');
        if (!th) return;
        const k = th.getAttribute('data-sk');
        SIM.sort = { key: k, dir: SIM.sort.key === k ? -SIM.sort.dir : (k === 'productNo' || k === 'atyp' || k === 'owner' ? 1 : -1) };
        renderSimTable(ROWS.filter((r) => r.simState && r.simState !== 'wait'));
    });

    /* ───── 상세 표 ───── */
    const COLS = [
        { k: 'productNo', t: '호기' }, { k: 'brand', t: '브랜드' }, { k: 'atyp', t: '기종' }, { k: 'date', t: '수정일' },
        { k: 'qty', t: '수량', num: true }, { k: 'simQty', t: '시뮬', num: true }, { k: 'bomDev', t: '차이(BOM−시뮬)', num: true }, { k: 'parts', t: '자재' }, { k: 'bomWt', t: 'BOM 총중량(kg)', num: true }, { k: 'grpAvg', t: '기종 평균', num: true }, { k: 'z', t: '기종 평균 대비 편차' }, { k: 'zTag', t: '구분' }, { k: 'owner', t: '기계담당자' }
    ];
    function filteredRows() {
        ROWS.forEach((r) => { const w = rowWeights(r).bom; r.bomWt = w.w; r.bomWtMiss = w.miss; });   // 정렬 · 표시용 (추출 규칙이 바뀔 수 있어 매번 계산)
        const q = ($id('obFilter').value || '').trim().toUpperCase(), dv = $id('obDevFilter').value, md = $id('obModFilter').value;
        let rows = ROWS.filter((r) => (!q || (r.productNo + ' ' + r.brand + ' ' + r.atyp + ' ' + r.parts + ' ' + (r.owner || '')).toUpperCase().includes(q)) &&
                                      (!dv || (dv === 'hi' ? r.z >= 2 : r.z <= -2)) &&
                                      (!md || (md === 'mod' ? r.mod : !r.mod)));
        const k = SORT.key === 'zTag' ? 'z' : SORT.key;
        return rows.slice().sort((a, b) => {
            const x = a[k] == null ? '' : a[k], y = b[k] == null ? '' : b[k];
            return (x < y ? -1 : x > y ? 1 : 0) * SORT.dir;
        });
    }
    function renderTable() {
        syncModFilter();
        $id('obDetailHead').innerHTML = COLS.map((c) => '<th' + (c.num ? ' class="ob-num"' : '') + ' data-k="' + c.k + '" aria-sort="' +
            (SORT.key === c.k ? (SORT.dir > 0 ? 'ascending' : 'descending') : 'none') + '">' + c.t + (SORT.key === c.k ? (SORT.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>').join('');
        const rows = filteredRows();
        $id('obDetailNote').textContent = fmt(rows.length, 0) + '대' + (rows.length > TABLE_LIMIT ? ' · 상위 ' + TABLE_LIMIT + '행 표시 (전체는 CSV)' : '');
        $id('obDetailBody').innerHTML = rows.length ? rows.slice(0, TABLE_LIMIT).map((r) => {
            const w = Math.min(100, Math.abs(r.z) / 3 * 100);
            const tag = r.zNa ? '<span class="ob-tag ob-t-norm" title="' + esc(zTitle(r)) + '" style="opacity:.7;">표본 부족</span>'
                : r.z >= 2 ? '<span class="ob-tag ob-t-hi">과다</span>' : r.z <= -2 ? '<span class="ob-tag ob-t-lo">과소</span>' : '<span class="ob-tag ob-t-norm">정상</span>';
            return '<tr><td class="ob-mono"><b>' + esc(r.productNo) + '</b></td><td>' + esc(r.brand) + '</td><td>' + esc(r.atyp) + '</td><td>' + esc(r.date) + '</td>' +
                '<td class="ob-num"><b>' + fmt(r.qty, 3) + '</b></td>' + simCells(r) +
                '<td class="ob-mono ob-pq-cell" title="' + esc(r.partTitle) + '">' + (r.partsHtml || '-') + (r.partCnt > 1 ? '<span class="ob-multi">' + r.partCnt + '자재</span>' : '') +
                (r.mod ? '<span class="ob-modtag">수정</span>' : '') + '</td>' +
                '<td class="ob-num ob-wt" title="' + esc(bomPartList(r).map((x) => { const pw = partWeight(x.spec, x.size), kg = pw.kg; return x.pn + ' : ' + (pw.src === 'SIZE' ? 'SIZE ' + x.size : (x.spec || 'SPEC 없음')) + ' → ' + (kg == null ? '무게 추출 못함 (SPEC · SIZE 모두)' : fmt(kg, 3) + 'kg × ' + fmt(x.qty, 3) + ' = ' + fmt(round(kg * x.qty), 3) + 'kg'); }).join('\n')) + '">' +
                fmt(r.bomWt, 2) + (r.bomWtMiss.length ? '<span class="ob-wt-miss">미확인 ' + r.bomWtMiss.length + '</span>' : '') + '</td>' +
                '<td class="ob-num" title="' + esc(zTitle(r)) + '">' + fmt(r.grpAvg, 2) + '<span style="color:var(--ink-3); font-size:11px;"> (' + r.grpN + '대)</span></td>' +
                '<td><div class="ob-dev" title="' + esc(zTitle(r)) + '"><span>' + (r.z < 0 ? '<i style="width:' + w + '%"></i>' : '') + '</span><span>' + (r.z > 0 ? '<i style="width:' + w + '%"></i>' : '') + '</span></div></td>' +
                '<td>' + tag + '</td><td>' + esc(ownerText(r)) + '</td></tr>';
        }).join('') : '<tr><td colspan="' + COLS.length + '" style="text-align:center; padding:32px; color:var(--ink-3);">조건에 맞는 호기가 없습니다</td></tr>';
        updateSimRunLabel();   // '6번 표에 걸러진 호기' 대상 수를 맞춤
    }
    $id('obDetailHead').addEventListener('click', (e) => {
        const th = e.target.closest('th[data-k]'); if (!th) return;
        const k = th.getAttribute('data-k');
        SORT = { key: k, dir: SORT.key === k ? -SORT.dir : 1 };
        renderTable();
    });
    $id('obFilter').addEventListener('input', renderTable);
    $id('obDevFilter').addEventListener('change', renderTable);
    $id('obModFilter').addEventListener('change', () => { syncModFilter(); renderTable(); });
    /* 수정 필터 : 건수 표시 + 켜져 있으면 강조 (설계자가 BOM 수량을 고친 자재 = ucheck 1) */
    function syncModFilter() {
        const sel = $id('obModFilter'), m = ROWS.filter((r) => r.mod).length;
        sel.options[1].textContent = '수정 호기만 (' + fmt(m, 0) + ')';
        sel.options[2].textContent = '수정 없는 호기 (' + fmt(ROWS.length - m, 0) + ')';
        sel.classList.toggle('ob-filter-on', !!sel.value);
    }

    /* CSV (걸러진 전체 행) */
    $id('obCsv').addEventListener('click', () => {
        if (!ROWS.length) return;
        const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = ['호기', '버전', '브랜드', '기종', '수정일', 'BOM 수량', '시뮬 수량', '차이(BOM-시뮬)', '시뮬 결과', '시뮬 기준일', '시뮬 자재 (SPEC×수량)', '시뮬 총중량(kg)', 'BOM 총중량(kg)', '총중량 변경(kg, BOM-시뮬)', '무게 미확인 자재', '자재수', '자재', '수정여부', '기종 평균', '기종 호기수', '기종 내 편차(σ)', '구분', '기계담당자'];
        const lines = [head.map(cell).join(',')].concat(filteredRows().map((r) => [
            r.productNo, r.version, r.brand, r.atyp, r.date, r.qty, r.simQty, r.bomDev, SIM_LABEL[r.simState] || '', r.simAsOf == null ? '' : (r.simAsOf || '최신'),
            simPartList(r).map((x) => x.pn + (x.spec ? '(' + x.spec + ')' : '') + '×' + x.qty).join(' ; '),
            ...(function () { const w = rowWeights(r); return [w.sim ? w.sim.w : '', w.bom.w, w.diff == null ? '' : round(-w.diff), w.miss.join(' ')]; })(),
            r.partCnt, r.parts, r.mod ? 'Y' : '', r.grpAvg, r.grpN, r.zNa ? '' : round(r.z),
            r.zNa ? '표본 부족' : r.z >= 2 ? '과다' : r.z <= -2 ? '과소' : '정상', r.owner || ''
        ].map(cell).join(',')));
        const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = '블럭수량동향_' + COND.block + '_' + COND.from + '-' + COND.to + '.csv';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });

    /* ═════════════ 토글 / 버튼 ═════════════ */
    function bindSeg(id, attr, fn) {
        $id(id).addEventListener('click', (e) => {
            const b = e.target.closest('button[' + attr + ']'); if (!b) return;
            $id(id).querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
            fn(b.getAttribute(attr));
        });
    }
    bindSeg('obGrain', 'data-g', (g) => { GRAIN = g; if (ROWS.length) renderTrend(); });
    /* 1번 '읽는 법' 버튼 : 누르면 해당 표시를 켜고 끔 */
    document.querySelectorAll('.ob-tkey-i').forEach((b) => b.addEventListener('click', () => {
        const on = b.getAttribute('aria-pressed') === 'false', s = +b.dataset.s, ch = charts.obTrend;
        b.setAttribute('aria-pressed', String(on));
        if (!ch || !ch.series[s]) return;
        ch.series[s].setVisible(on, false);
        if (s === 2) ch.series[1].setVisible(on, false);   // 범위 바닥용 '최소' 시리즈도 같이
        ch.redraw();
    }));
    bindSeg('obDim', 'data-d', (d) => { DIM = d; if (ROWS.length) renderByType(); });
    $id('obSearch').addEventListener('click', runSearch);
    document.querySelectorAll('.ob-cond input').forEach((el) => el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); runSearch(); }
    }));
    $id('obRecent').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-b]');
        if (b) { $id('obBlock').value = b.getAttribute('data-b'); runSearch(); }
    });

    /* 마지막 조건 복원 */
    try {
        const last = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
        if (last) {
            if (last.block) $id('obBlock').value = last.block;
            if (last.from && Array.from($id('obFrom').options).some((o) => o.value === String(last.from))) $id('obFrom').value = String(last.from);
            if (last.to && Array.from($id('obTo').options).some((o) => o.value === String(last.to))) $id('obTo').value = String(last.to);
            if (last.status != null) $id('obStatus').value = last.status;
            if (last.brand && last.brand !== '-') $id('obBrand').value = last.brand;
            if (last.atyp && last.atyp !== '-') $id('obAtyp').value = last.atyp;
        }
    } catch (e) { /* 무시 */ }

    /* ═════════════ 다크모드 (localStorage 'theme' 공유) ═════════════ */
    (function initTheme() {
        const dark = localStorage.getItem('theme') !== 'light';
        document.documentElement.classList.toggle('dark', dark);
        $id('darkModeToggle').checked = dark;
        $id('themeLabel').textContent = dark ? '다크모드' : '라이트모드';
    })();
    $id('darkModeToggle').addEventListener('change', function () {
        document.documentElement.classList.toggle('dark', this.checked);
        localStorage.setItem('theme', this.checked ? 'dark' : 'light');
        $id('themeLabel').textContent = this.checked ? '다크모드' : '라이트모드';
        if (ROWS.length) renderAll();   // 차트 색을 새 테마로 다시 그림
    });

    /* ═════════════ 시각화분석 (새 탭 : /dash/analyzeOneBlock/graph) ═════════════
       searchPartRelation 과 같은 방식: window.__obGraph 로 바로 넘기고, 새로 고침 대비 localStorage 에도 담는다.
       Map 은 JSON 으로 못 넘기므로 배열로 바꾼다. 시각화 화면의 [다시 불러오기] 는 __obGraphRefresh 로 최신 값(시뮬 포함)을 다시 받는다 */
    const GRAPH_URL = '/dash/analyzeOneBlock/graph', GRAPH_KEY = 'oneBlock.graphPayload';
    function graphPayload() {
        return {
            v: 1, at: Date.now(),
            cond: { block: COND.block, from: COND.from, to: COND.to, status: COND.status, brand: COND.brand, atyp: COND.atyp, simAsOfMode: $id('obSimAsOf').value },
            rows: ROWS.map((r) => {
                const done = r.simState === 'ok' || r.simState === 'diff' || r.simState === 'err';
                return {
                    productNo: r.productNo, version: r.version, year: r.year, brand: r.brand, atyp: r.atyp, aspscd: r.aspscd,
                    date: r.date, ym: r.ym, qty: r.qty, mod: !!r.mod, z: round(r.z), owner: r.owner,
                    parts: Array.from(r.partMap.entries()).filter((e) => round(e[1].qty) !== 0)
                        .map((e) => ({ pn: e[0], name: e[1].name || '', spec: e[1].spec || '', size: e[1].size || '', qty: round(e[1].qty), mod: !!e[1].mod })),
                    modDate: r.modDate || '',
                    simState: done ? r.simState : null,
                    simQty: done ? r.simQty : null,
                    simDiff: done ? r.simDiff : null,
                    simAsOf: done && r.simAsOf != null ? r.simAsOf : null,      // 'yyyy-MM-dd' = 그 날짜 시점 PID · '' = 최신 PID
                    simParts: done && r.simParts ? simPartList(r).map((x) => ({ pn: x.pn, qty: x.qty, name: x.name, spec: x.spec, size: x.size })) : null
                };
            })
        };
    }
    function publishGraph() {
        const payload = graphPayload();
        window.__obGraph = payload;
        try { localStorage.setItem(GRAPH_KEY, JSON.stringify(payload)); }
        catch (e) { try { localStorage.removeItem(GRAPH_KEY); } catch (e2) { /* 용량 초과 등 — 무시 */ } }
    }
    window.__obGraphRefresh = publishGraph;
    $id('obGraph').addEventListener('click', () => {
        if (!ROWS.length) return;
        publishGraph();
        const w = window.open(GRAPH_URL, 'oneBlockGraph');
        if (!w) location.href = GRAPH_URL;
        else w.focus();
    });

    /* 사이드바 현재 메뉴 활성화 (메뉴가 있을 때만) */
    const link = document.querySelector('#sidebar a[href="/dash/analyzeOneBlock"]');
    if (link) {
        document.querySelectorAll('#sidebar .sb-link').forEach((a) => a.classList.remove('active'));
        link.classList.add('active');
    }
})();
