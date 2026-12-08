/* ════════════════════════════════════════════════════════════
   블럭 수량 시각화 분석 (analyzeOneBlockGraphy)
   - 데이터: analyzeOneBlock 의 [시각화분석] 이 넘긴 호기 단위 결과
       1) window.opener.__obGraph   2) localStorage 'oneBlock.graphPayload' (새로 고침 대비)
   - 서버 조회 없음. 필터 → 핵심 발견 → 탭(개요 · 추이/관리도 · 분포/파레토 · 교차 · 자재 · 시뮬) → 선택 호기(드릴다운)
   - highcharts-more / heatmap 모듈이 로컬에 없어 범위 · 히트맵은 core 차트와 HTML 표로 그린다
   ════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const GRAPH_KEY = 'oneBlock.graphPayload';
    const SEL_LIMIT = 500;
    const SIM_API = '/simulateup/calcBlockQty', PART_API = '/api/findPartInfoWithList';
    const CMP_CONCURRENCY = 2, CMP_CONFIRM_OVER = 100, CMP_TABLE_LIMIT = 300;

    const $id = (id) => document.getElementById(id);
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const fmt = (n, d) => (n == null || isNaN(n) || !isFinite(n)) ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d == null ? 1 : d });
    const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const round = (n) => Math.round(n * 1000) / 1000;
    const signed = (v, d) => (v == null || isNaN(v)) ? '-' : (v > 0 ? '+' : '') + fmt(v, d == null ? 1 : d);
    const EPS = 1e-6;

    /* ═════════════ 통계 ═════════════ */
    const sum = (a) => a.reduce((s, v) => s + v, 0);
    const mean = (a) => a.length ? sum(a) / a.length : null;
    function std(a) { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); }
    function quantile(sorted, p) {
        if (!sorted.length) return null;
        const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
    }
    function describe(qs) {
        const s = qs.slice().sort((a, b) => a - b), m = mean(s), sd = std(s);
        const freq = new Map(); s.forEach((v) => freq.set(v, (freq.get(v) || 0) + 1));
        const top = Array.from(freq.entries()).sort((x, y) => y[1] - x[1] || x[0] - y[0])[0] || [null, 0];
        return { n: s.length, mean: m, sd, cv: m ? sd / m * 100 : null, min: s[0], max: s[s.length - 1],
                 p10: quantile(s, .1), p25: quantile(s, .25), med: quantile(s, .5), p75: quantile(s, .75), p90: quantile(s, .9),
                 mode: top[0], modeN: top[1] };
    }
    function regress(ys) {
        const n = ys.length, xs = ys.map((_, i) => i), mx = mean(xs) || 0, my = mean(ys) || 0;
        let sxy = 0, sxx = 0, syy = 0;
        xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
        const slope = sxx ? sxy / sxx : 0;
        return { n, slope, icpt: my - slope * mx, r2: (sxx && syy) ? (sxy * sxy) / (sxx * syy) : 0 };
    }
    function groupMap(rows, keyFn) {
        const m = new Map();
        rows.forEach((r) => { const k = keyFn(r); if (k == null) return; if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
        return m;
    }
    const keyOf = (ym, g) => g === 'Y' ? ym.slice(0, 4) : g === 'Q' ? ym.slice(0, 4) + ' Q' + Math.ceil(Number(ym.slice(5, 7)) / 3) : ym;
    const sortedKeys = (m) => Array.from(m.keys()).sort();
    const lbl = (v, empty) => v || empty || '(미지정)';

    /* ═════════════ 데이터 ═════════════ */
    let P = null;          // payload
    let ALL = [];          // 전체 호기
    let ROWS = [];         // 필터 적용 호기
    const F = { year: '', brand: '', atyp: '', owner: '', min: '', max: '', mod: '' };
    let TAB = 'overview';
    const dirty = new Set();
    const charts = {};
    let GRAIN = 'M', CR_ROW = 'atyp', CR_METRIC = 'avg';
    let SEL = null;        // { title, rows }

    function load() {
        let p = null, src = '';
        try {
            if (window.opener && !window.opener.closed && window.opener.__obGraph) {
                p = JSON.parse(JSON.stringify(window.opener.__obGraph));
                src = '분석 화면에서 넘겨받은 결과';
            }
        } catch (e) { p = null; }
        if (!p) {
            try { p = JSON.parse(localStorage.getItem(GRAPH_KEY)); src = '최근 분석 결과'; } catch (e) { p = null; }
        }
        if (!p || !Array.isArray(p.rows) || !p.rows.length) return null;
        if (p.at) src += ' · ' + new Date(p.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        p.src = src;
        p.rows.forEach((r) => {
            r.parts = Array.isArray(r.parts) ? r.parts : [];
            r.simParts = Array.isArray(r.simParts) ? r.simParts : null;
            r.year = String(r.year || String(r.ym || '').slice(0, 4));
            r.ownerL = lbl(r.owner, '(미확인)');
            r.combo = r.parts.map((x) => x.pn).sort().join(' + ') || '(자재 없음)';
            r.modDate = /^\d{4}-\d{2}-\d{2}$/.test(r.modDate || '') ? r.modDate : '';
            r.bomDev = r.simDiff == null ? null : round(-r.simDiff);   // 시뮬 기준으로 현 BOM 이 얼마나 다른지 (BOM − 시뮬)
            r.parts.forEach((x) => rememberPart(x.pn, x.name, x.spec, x.size));
            (r.simParts || []).forEach((x) => rememberPart(x.pn, x.name, x.spec, x.size));
            seedCmp(r);
        });
        return p;
    }

    /* 시뮬 기준일 : 'yyyy-MM-dd' = 호기 수정일 시점 PID · '' = 최신 PID · null = 정보 없음 */
    const asOfText = (r) => r.simAsOf ? r.simAsOf : r.simAsOf === '' ? '최신' : '-';
    function hasSim(r) { return r.simState === 'ok' || r.simState === 'diff' || r.simState === 'err'; }

    /* ═════════════ 필터 ═════════════ */
    function fillSelect(id, values, allLabel) {
        const sel = $id(id), cur = sel.value;
        sel.innerHTML = '<option value="">' + allLabel + '</option>' + values.map((v) => '<option value="' + esc(v.k) + '">' + esc(v.k) + ' (' + v.n + ')</option>').join('');
        if (values.some((v) => v.k === cur)) sel.value = cur;
    }
    function counts(rows, fn) {
        return Array.from(groupMap(rows, fn).entries()).map(([k, a]) => ({ k, n: a.length }));
    }
    function initFilters() {
        fillSelect('fYear', counts(ALL, (r) => r.year).sort((a, b) => b.k.localeCompare(a.k)), '전체 년도');
        fillSelect('fBrand', counts(ALL, (r) => lbl(r.brand)).sort((a, b) => b.n - a.n), '전체 브랜드');
        fillSelect('fAtyp', counts(ALL, (r) => lbl(r.atyp)).sort((a, b) => b.n - a.n), '전체 기종');
        fillSelect('fOwner', counts(ALL, (r) => r.ownerL).sort((a, b) => b.n - a.n), '전체 담당자');
        const m = ALL.filter((r) => r.mod).length, sel = $id('fMod');
        sel.options[1].textContent = '수정 호기만 (' + fmt(m, 0) + ')';
        sel.options[2].textContent = '수정 없는 호기 (' + fmt(ALL.length - m, 0) + ')';
    }
    function applyFilter() {
        F.year = $id('fYear').value; F.brand = $id('fBrand').value; F.atyp = $id('fAtyp').value; F.owner = $id('fOwner').value;
        F.min = $id('fMin').value; F.max = $id('fMax').value; F.mod = $id('fMod').value;
        $id('fMod').classList.toggle('gv-filter-on', !!F.mod);
        const mn = F.min === '' ? null : Number(F.min), mx = F.max === '' ? null : Number(F.max);
        ROWS = ALL.filter((r) => (!F.year || r.year === F.year) && (!F.brand || lbl(r.brand) === F.brand) && (!F.atyp || lbl(r.atyp) === F.atyp) &&
                                 (!F.owner || r.ownerL === F.owner) && (mn == null || r.qty >= mn) && (mx == null || r.qty <= mx) && (!F.mod || (F.mod === 'mod' ? r.mod : !r.mod)));
        $id('gvCount').innerHTML = fmt(ROWS.length, 0) + '<small>대</small>';
        $id('gvCountSub').textContent = ROWS.length === ALL.length ? '전체 호기' : '전체 ' + fmt(ALL.length, 0) + '대 중';
        const simN = ROWS.filter(hasSim).length;
        $id('gvSimBadge').textContent = simN ? fmt(simN, 0) : '';
        $id('gvSimBadge').classList.toggle('gv-hide', !simN);
        renderInsights();
        TABS.forEach((t) => dirty.add(t));
        renderTab(TAB);
        if (SEL) closeSel();
    }
    ['fYear', 'fBrand', 'fAtyp', 'fOwner', 'fMod'].forEach((id) => $id(id).addEventListener('change', applyFilter));
    let numTimer = 0;
    ['fMin', 'fMax'].forEach((id) => $id(id).addEventListener('input', () => { clearTimeout(numTimer); numTimer = setTimeout(applyFilter, 350); }));
    $id('fReset').addEventListener('click', () => {
        ['fYear', 'fBrand', 'fAtyp', 'fOwner', 'fMod', 'fMin', 'fMax'].forEach((id) => { $id(id).value = ''; });
        applyFilter();
    });

    /* ═════════════ Highcharts 공통 ═════════════ */
    function baseOpts() {
        const ink2 = css('--ink-2'), ink3 = css('--ink-3');
        return {
            chart: { backgroundColor: 'transparent', style: { fontFamily: "'Pretendard Variable', Pretendard, sans-serif" }, spacing: [10, 8, 8, 8] },
            title: { text: null }, credits: { enabled: false },
            colors: [css('--accent'), css('--violet'), css('--teal'), css('--amber'), css('--green'), css('--danger'), css('--ink-3'), '#8E6CBF', '#2E9E8F'],
            exporting: { buttons: { contextButton: { symbolStroke: ink3, theme: { fill: 'transparent' } } }, sourceWidth: 1400 },
            legend: { itemStyle: { color: ink2, fontWeight: '600', fontSize: '12px' }, itemHoverStyle: { color: css('--ink') } },
            xAxis: { lineColor: css('--rule'), tickColor: css('--rule'), labels: { style: { color: ink3, fontSize: '11px' } }, title: { style: { color: ink3, fontSize: '11px', fontWeight: '600' } } },
            yAxis: { gridLineColor: css('--rule-soft'), labels: { style: { color: ink3, fontSize: '11px' } }, title: { style: { color: ink3, fontSize: '11px', fontWeight: '600' } } },
            tooltip: { backgroundColor: css('--sheet'), borderColor: css('--rule'), borderRadius: 8, shadow: { color: 'rgba(0,0,0,.12)', width: 6 },
                       style: { color: css('--ink'), fontSize: '12px' }, valueDecimals: 2 },
            plotOptions: { series: { animation: { duration: 600 } }, pie: { borderColor: css('--sheet') } }
        };
    }
    function draw(id, opts) {
        if (charts[id]) { charts[id].destroy(); delete charts[id]; }
        charts[id] = Highcharts.chart(id, Highcharts.merge(baseOpts(), opts));
    }
    function noData(id, text) {
        if (charts[id]) { charts[id].destroy(); delete charts[id]; }
        $id(id).innerHTML = '<div class="gv-ok-note" style="padding-top:120px;">' + esc(text || '표시할 데이터가 없습니다') + '</div>';
    }
    const alpha = (c, a) => Highcharts.color(c).setOpacity(a).get();

    /* ═════════════ 핵심 발견 ═════════════ */
    function insightCard(c, head, value, text) {
        return '<article class="gv-ins" style="--c: var(' + c + ');"><p class="gv-ins-h">' + head + '</p><p class="gv-ins-v">' + value + '</p><p class="gv-ins-t">' + text + '</p></article>';
    }
    function renderInsights() {
        if (!ROWS.length) { $id('gvInsights').innerHTML = ''; return; }
        const out = [];
        const d = describe(ROWS.map((r) => r.qty));

        /* 1. 추세 */
        const months = Array.from(groupMap(ROWS, (r) => r.ym).entries()).sort((a, b) => a[0] < b[0] ? -1 : 1);
        const reg = regress(months.map(([, a]) => mean(a.map((r) => r.qty))));
        if (reg.n >= 3) {
            const perYear = reg.slope * 12, dir = Math.abs(perYear) < 0.05 ? '보합' : perYear > 0 ? '증가' : '감소';
            out.push(insightCard(dir === '감소' ? '--violet' : dir === '증가' ? '--danger' : '--ink-3', '수량 추세', dir + ' <small style="font-size:13px;color:var(--ink-3);">' + signed(perYear, 2) + '개/년</small>',
                '월 평균 수량 회귀 기준 · 추세 신뢰도 <b>R² ' + Math.round(reg.r2 * 100) + '%</b>' + (reg.r2 < .3 ? ' (약한 추세)' : '')));
        } else {
            out.push(insightCard('--ink-3', '수량 추세', '판단 보류', '월 데이터가 3개 미만이라 추세를 계산하지 않았습니다.'));
        }

        /* 2. 표준화 정도 */
        const share = d.n ? d.modeN / d.n * 100 : 0;
        out.push(insightCard(share >= 70 ? '--green' : share >= 40 ? '--amber' : '--danger', '표준화 수준', fmt(share, 0) + '%',
            '호기의 <b>' + fmt(share, 0) + '%</b>가 대표 수량 <b>' + fmt(d.mode, 3) + '개</b>를 사용 · 변동계수 ' + fmt(d.cv, 0) + '%'));

        /* 3. 기종 간 차이 */
        const types = Array.from(groupMap(ROWS, (r) => lbl(r.atyp)).entries()).map(([k, a]) => ({ k, n: a.length, avg: mean(a.map((r) => r.qty)) }))
            .filter((x) => x.n >= 5).sort((a, b) => b.avg - a.avg);
        if (types.length >= 2) {
            const hi = types[0], lo = types[types.length - 1];
            out.push(insightCard('--violet', '기종 간 차이', signed(hi.avg - lo.avg, 1) + '개',
                '<b>' + esc(hi.k) + '</b> ' + fmt(hi.avg) + '개 vs <b>' + esc(lo.k) + '</b> ' + fmt(lo.avg) + '개 (호기 5대 이상 기종)'));
        } else {
            out.push(insightCard('--violet', '기종 간 차이', '-', '비교할 기종(호기 5대 이상)이 2개 미만입니다.'));
        }

        /* 4. 관리 이탈 */
        const spc = spcCalc();
        const r1 = spc.viol.filter((v) => v.rule === 1).length, r2 = spc.viol.filter((v) => v.rule === 2).length;
        out.push(insightCard(r1 + r2 ? '--amber' : '--green', '관리 이탈', (r1 + r2) + '<small style="font-size:13px;color:var(--ink-3);"> 건</small>',
            r1 + r2 ? '한계 밖 <b>' + r1 + '개월</b> · 한쪽 연속 <b>' + r2 + '구간</b> — 추이·관리도 탭에서 확인' : '월 평균이 모두 관리 한계 안에 있습니다.'));

        /* 5. 시뮬 일치율 또는 자재 집중도 */
        const sims = ROWS.filter(hasSim);
        if (sims.length) {
            const ok = sims.filter((r) => r.simState === 'ok').length, diff = sims.filter((r) => r.simState === 'diff').length;
            const rate = ok + diff ? ok / (ok + diff) * 100 : null;
            out.push(insightCard(rate == null ? '--ink-3' : rate >= 95 ? '--green' : rate >= 80 ? '--amber' : '--danger', '시뮬 → BOM 일치율', fmt(rate, 1) + '%',
                '비교 <b>' + fmt(sims.length, 0) + '대</b> 중 불일치 <b>' + diff + '대</b>' + (sims.length - ok - diff ? ' · 오류 ' + (sims.length - ok - diff) + '대' : '')));
        } else {
            const parts = partStats(ROWS);
            const top = parts[0];
            out.push(insightCard('--teal', '자재 집중도', top ? fmt(top.n / ROWS.length * 100, 0) + '%' : '-',
                top ? '가장 많이 쓰는 <b>' + esc(top.pn) + '</b> · 자재 종류 <b>' + parts.length + '개</b>' : '자재 정보가 없습니다.'));
        }
        $id('gvInsights').innerHTML = out.join('');
    }

    /* ═════════════ 탭 ═════════════ */
    const TABS = ['overview', 'trend', 'dist', 'cross', 'part', 'sim', 'asof'];
    function selectTab(t, focus) {
        TAB = t;
        TABS.forEach((x) => {
            const on = x === t, btn = $id('tab-' + x);
            btn.setAttribute('aria-selected', String(on));
            btn.tabIndex = on ? 0 : -1;
            $id('p-' + x).hidden = !on;
            if (on && focus) btn.focus();
        });
        renderTab(t);
        try { history.replaceState(null, '', '#' + t); } catch (e) { /* 무시 */ }
    }
    function renderTab(t) {
        if (!dirty.has(t)) return;
        dirty.delete(t);
        ({ overview: renderOverview, trend: renderTrend, dist: renderDist, cross: renderCross, part: renderPart, sim: renderSim, asof: renderAsOf })[t]();
    }
    $id('gvTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) selectTab(b.getAttribute('data-tab')); });
    $id('gvTabs').addEventListener('keydown', (e) => {
        const i = TABS.indexOf(TAB);
        if (e.key === 'ArrowRight') { e.preventDefault(); selectTab(TABS[(i + 1) % TABS.length], true); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); selectTab(TABS[(i - 1 + TABS.length) % TABS.length], true); }
    });
    function bindSeg(id, fn) {
        $id(id).addEventListener('click', (e) => {
            const b = e.target.closest('button'); if (!b) return;
            $id(id).querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
            fn(b.getAttribute('data-g') || b.getAttribute('data-v'));
        });
    }

    /* ═════════════ 선택 호기 (드릴다운) ═════════════ */
    function openSel(title, rows, quiet) {
        SEL = { title, rows: rows.slice().sort((a, b) => b.qty - a.qty || (a.productNo < b.productNo ? -1 : 1)) };
        $id('gvSelTitle').textContent = title;
        const d = describe(rows.map((r) => r.qty));
        $id('gvSelNote').textContent = fmt(rows.length, 0) + '대 · 평균 ' + fmt(d.mean, 2) + '개 · 범위 ' + fmt(d.min, 3) + ' ~ ' + fmt(d.max, 3) + (rows.length > SEL_LIMIT ? ' · 상위 ' + SEL_LIMIT + '행 표시' : '');
        $id('gvSelBody').innerHTML = SEL.rows.slice(0, SEL_LIMIT).map((r) => {
            const st = r.simState === 'ok' ? '' : r.simState === 'diff' ? ' class="gv-down"' : '';
            return '<tr><td class="gv-mono"><b>' + esc(r.productNo) + '</b></td><td>' + esc(r.brand) + '</td><td>' + esc(r.atyp) + '</td>' +
                '<td class="gv-sel-date">' + selDateHtml(r) + '</td><td class="gv-sel-owner">' + selOwnerHtml(r) + '</td>' +
                '<td class="gv-num">' + (r.simQty == null ? '-' : fmt(r.simQty, 3)) + '</td><td class="gv-spart-cell">' + (hasSim(r) ? partChips(r.simParts, r) : '') + '</td>' +
                '<td class="gv-num"><b>' + fmt(r.qty, 3) + '</b></td><td class="gv-spart-cell">' + partChips(r.parts, null) + '</td>' +
                '<td class="gv-num"' + st + '>' + (r.bomDev == null ? '' : signed(r.bomDev, 3)) + '</td>' +
                '<td class="gv-num">' + weightPairHtml(r.parts, hasSim(r) ? r.simParts : null) + '</td>' +
                '<td class="gv-mono" style="color:var(--ink-2);">' + (hasSim(r) ? esc(asOfText(r)) : '') + '</td></tr>';
        }).join('');
        $id('gvSel').classList.remove('gv-hide');
        if (quiet) return;
        $id('gvSel').scrollIntoView({ behavior: 'smooth', block: 'start' });
        $id('gvSel').focus({ preventScroll: true });
    }
    /* 선택 호기 : 수정일 (실제 BOM 수정일만, '수정' = 수량 고친 자재 있음) · 기계담당자 */
    function selDateHtml(r) {
        if (!r.modDate) return '<span class="gv-sel-muted" title="BOM 수정일 없음">-</span>';
        return '<span>' + esc(r.modDate) + '</span>' + (r.mod ? '<span class="gv-modtag" title="BOM 수량을 고친 자재가 있음">수정</span>' : '');
    }
    function selOwnerHtml(r) {
        return r.owner ? '<span title="' + esc(r.owner) + '">' + esc(r.owner) + '</span>' : '<span class="gv-sel-muted" title="담당자 정보 없음">-</span>';
    }
    function closeSel() { SEL = null; $id('gvSel').classList.add('gv-hide'); }
    $id('gvSelClose').addEventListener('click', closeSel);
    $id('gvSelCsv').addEventListener('click', () => {
        if (!SEL) return;
        const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = ['호기', '버전', '브랜드', '기종', 'BOM 수정일', '수정여부', '기계담당자', '시뮬 수량', '시뮬 자재 (SPEC×수량)', 'BOM 수량', 'BOM 자재', 'BOM 변경(BOM-시뮬)', '시뮬 총중량(kg)', 'BOM 총중량(kg)', '총중량 변경(kg, BOM-시뮬)', '시뮬 기준일'];
        const lines = [head.map(cell).join(',')].concat(SEL.rows.map((r) => [r.productNo, r.version, r.brand, r.atyp, r.modDate || '', r.mod ? 'Y' : '', r.owner || '',
            r.simQty, partsText(r.simParts), r.qty, partsText(r.parts), r.bomDev,
            ...(function () { const b = weighList(r.parts).w, s = hasSim(r) && r.simParts ? weighList(r.simParts).w : null; return [s == null ? '' : s, b, s == null ? '' : round(b - s)]; })(),
            hasSim(r) ? asOfText(r) : ''].map(cell).join(',')));
        const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = '블럭수량_' + (P.cond.block || '') + '_' + SEL.title.replace(/[\\/:*?"<>| ]+/g, '_') + '.csv';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    /* 차트 점/막대 클릭 → 선택 (point.options.sel = 호기 필터 함수 키) */
    const clickSel = (title, fn) => ({ cursor: 'pointer', point: { events: { click: function () { const t = title(this); openSel(t, ROWS.filter(fn(this))); } } } });

    /* ═════════════ 1. 개요 ═════════════ */
    function renderOverview() {
        const d = describe(ROWS.map((r) => r.qty));
        const kp = [
            ['호기', fmt(d.n, 0), '대', (F.year || '전체 기간') + ' · 필터 적용'],
            ['평균 수량', fmt(d.mean, 2), '개', '총 ' + fmt(sum(ROWS.map((r) => r.qty))) + '개'],
            ['중앙값', fmt(d.med, 2), '개', 'P25 ' + fmt(d.p25, 2) + ' · P75 ' + fmt(d.p75, 2)],
            ['대표 수량', fmt(d.mode, 3), '개', fmt(d.n ? d.modeN / d.n * 100 : 0, 0) + '% (' + fmt(d.modeN, 0) + '대)'],
            ['범위', fmt(d.min, 3) + ' ~ ' + fmt(d.max, 3), '개', '최소 ~ 최대'],
            ['변동계수', fmt(d.cv, 0), '%', '표준편차 ' + fmt(d.sd, 2) + ' · 낮을수록 표준화']
        ];
        $id('ovKpis').innerHTML = kp.map((k) => '<div><p>' + k[0] + '</p><p class="gv-kv">' + k[1] + '<small>' + k[2] + '</small></p><p class="gv-ks">' + esc(k[3]) + '</p></div>').join('');
        if (!ROWS.length) { ['ovMonthly', 'ovAtyp', 'ovQty', 'ovBrand'].forEach((id) => noData(id)); return; }

        const mm = groupMap(ROWS, (r) => r.ym), mk = sortedKeys(mm);
        draw('ovMonthly', {
            xAxis: { categories: mk, crosshair: { color: css('--accent-tint') } },
            yAxis: [{ title: { text: '호기 (대)' }, allowDecimals: false, opposite: true, gridLineWidth: 0 }, { title: { text: '평균 수량 (개)' }, min: 0 }],
            tooltip: { shared: true },
            legend: { align: 'left', verticalAlign: 'top' },
            plotOptions: { column: clickSel((p) => p.category + ' 수정 호기', (p) => (r) => r.ym === p.category) },
            series: [
                { type: 'column', name: '사용 호기', data: mk.map((k) => mm.get(k).length), color: alpha(css('--accent'), .25), borderWidth: 0, borderRadius: 3, tooltip: { valueDecimals: 0, valueSuffix: ' 대' } },
                { type: 'spline', name: '평균 수량', yAxis: 1, data: mk.map((k) => round(mean(mm.get(k).map((r) => r.qty)))), color: css('--violet'), lineWidth: 3,
                  marker: { enabled: mk.length < 24, radius: 3.5 }, tooltip: { valueSuffix: ' 개' } }
            ]
        });

        const at = Array.from(groupMap(ROWS, (r) => lbl(r.atyp)).entries()).map(([k, a]) => ({ k, n: a.length })).sort((a, b) => b.n - a.n);
        const top = at.slice(0, 7), rest = at.slice(7);
        const pieData = top.map((x) => ({ name: x.k, y: x.n }));
        if (rest.length) pieData.push({ name: '기타 ' + rest.length + '종', y: sum(rest.map((x) => x.n)), color: css('--rule'), isRest: true });
        draw('ovAtyp', {
            chart: { type: 'pie' },
            tooltip: { pointFormat: '<b>{point.y}대</b> ({point.percentage:.1f}%)' },
            plotOptions: { pie: { innerSize: '62%', borderWidth: 2, cursor: 'pointer',
                dataLabels: { enabled: true, distance: 14, format: '{point.name}<br/><b>{point.percentage:.0f}%</b>', style: { color: css('--ink-2'), fontSize: '11px', fontWeight: '600', textOutline: 'none' } },
                point: { events: { click: function () { const name = this.name, restKeys = rest.map((x) => x.k);
                    openSel(this.options.isRest ? '기타 기종' : '기종 ' + name, ROWS.filter((r) => this.options.isRest ? restKeys.includes(lbl(r.atyp)) : lbl(r.atyp) === name)); } } } } },
            series: [{ name: '호기', data: pieData }],
            subtitle: { text: fmt(ROWS.length, 0) + '<br/><span style="font-size:11px;">대</span>', align: 'center', verticalAlign: 'middle', y: 8, useHTML: true,
                        style: { color: css('--ink'), fontSize: '22px', fontWeight: '780', textAlign: 'center' } }
        });

        const qm = groupMap(ROWS, (r) => r.qty), qk = Array.from(qm.keys()).sort((a, b) => a - b);
        draw('ovQty', {
            chart: { type: 'column' },
            xAxis: { categories: qk.map((q) => fmt(q, 3)), title: { text: '호기당 수량 (개)' } },
            yAxis: { title: { text: '호기 (대)' }, allowDecimals: false },
            legend: { enabled: false },
            tooltip: { headerFormat: '수량 <b>{point.key}개</b><br/>', pointFormat: '{point.y}대 ({point.pct:.1f}%)' },
            plotOptions: { column: Highcharts.merge({ borderWidth: 0, borderRadius: 3, colorByPoint: false }, clickSel((p) => '수량 ' + p.category + '개', (p) => (r) => r.qty === qk[p.index])) },
            series: [{ name: '호기', color: css('--accent'), data: qk.map((q) => ({ y: qm.get(q).length, pct: qm.get(q).length / ROWS.length * 100,
                color: q === d.mode ? css('--violet') : css('--accent') })) }]
        });

        const total = mean(ROWS.map((r) => r.qty));
        const br = Array.from(groupMap(ROWS, (r) => lbl(r.brand)).entries()).map(([k, a]) => ({ k, n: a.length, avg: mean(a.map((r) => r.qty)) })).sort((a, b) => b.n - a.n).slice(0, 12);
        draw('ovBrand', {
            chart: { type: 'bar' },
            xAxis: { categories: br.map((x) => x.k + ' (' + x.n + ')') },
            yAxis: { min: 0, title: { text: '평균 수량 (개)' }, plotLines: [{ value: total, color: css('--ink-3'), dashStyle: 'Dash', width: 1.5, zIndex: 5,
                     label: { text: '전체 ' + fmt(total, 2), style: { color: css('--ink-2'), fontSize: '11px', fontWeight: '700' } } }] },
            legend: { enabled: false },
            tooltip: { pointFormat: '평균 <b>{point.y:.2f}개</b>' },
            plotOptions: { bar: Highcharts.merge({ borderWidth: 0, borderRadius: 4, dataLabels: { enabled: true, format: '{y:.2f}', style: { color: css('--ink'), textOutline: 'none', fontSize: '11px' } } },
                                                 clickSel((p) => '브랜드 ' + br[p.index].k, (p) => (r) => lbl(r.brand) === br[p.index].k)) },
            series: [{ name: '평균', data: br.map((x) => ({ y: round(x.avg), color: x.avg >= total ? css('--violet') : alpha(css('--violet'), .45) })) }]
        });
    }

    /* ═════════════ 2. 추이 · 관리도 ═════════════ */
    function spcCalc() {
        const mm = groupMap(ROWS, (r) => r.ym), keys = sortedKeys(mm);
        const all = ROWS.map((r) => r.qty), cl = mean(all) || 0, sd = std(all);
        const pts = keys.map((k) => { const a = mm.get(k).map((r) => r.qty), n = a.length, m = mean(a), w = n ? 3 * sd / Math.sqrt(n) : 0;
            return { k, n, m, ucl: cl + w, lcl: Math.max(0, cl - w), out: sd > 0 && (m > cl + w + EPS || m < cl - w - EPS) }; });
        const viol = [];
        pts.forEach((p) => { if (p.out) viol.push({ rule: 1, k: p.k, text: '월 평균 ' + fmt(p.m, 2) + '개 — ' + (p.m > p.ucl ? 'UCL ' + fmt(p.ucl, 2) + ' 초과' : 'LCL ' + fmt(p.lcl, 2) + ' 미만') + ' (n=' + p.n + ')', keys: [p.k] }); });
        let run = [], side = 0;
        const flush = () => { if (run.length >= 7) viol.push({ rule: 2, k: run[0].k, text: run[0].k + ' ~ ' + run[run.length - 1].k + ' ' + run.length + '개월 연속 중심선 ' + (side > 0 ? '위' : '아래'), keys: run.map((p) => p.k) }); };
        pts.forEach((p) => {
            const s = Math.abs(p.m - cl) < EPS ? 0 : p.m > cl ? 1 : -1;
            if (s !== 0 && s === side) run.push(p);
            else { flush(); run = s ? [p] : []; side = s; }
        });
        flush();
        pts.forEach((p) => { p.run = viol.some((v) => v.rule === 2 && v.keys.includes(p.k)); });
        return { pts, cl, sd, viol };
    }

    function renderTrend() {
        if (!ROWS.length) { ['trBand', 'trSpc', 'trYoy'].forEach((id) => noData(id)); $id('trViol').innerHTML = ''; return; }
        renderBand();

        const spc = spcCalc(), pts = spc.pts;
        const danger = css('--danger'), amber = css('--amber'), accent = css('--accent');
        draw('trSpc', {
            xAxis: { categories: pts.map((p) => p.k) },
            yAxis: { title: { text: '월 평균 수량 (개)' }, plotLines: [{ value: spc.cl, color: css('--green'), width: 1.5, zIndex: 4,
                     label: { text: 'CL ' + fmt(spc.cl, 2), align: 'right', style: { color: css('--green'), fontSize: '11px', fontWeight: '700' } } }] },
            legend: { align: 'left', verticalAlign: 'top' },
            tooltip: { shared: true, valueDecimals: 2 },
            plotOptions: { line: { marker: { enabled: false } } },
            series: [
                { type: 'line', name: 'UCL', data: pts.map((p) => round(p.ucl)), color: danger, dashStyle: 'ShortDash', lineWidth: 1.2, step: 'center' },
                { type: 'line', name: 'LCL', data: pts.map((p) => round(p.lcl)), color: danger, dashStyle: 'ShortDash', lineWidth: 1.2, step: 'center' },
                Highcharts.merge({ type: 'line', name: '월 평균', color: accent, lineWidth: 2.2,
                    data: pts.map((p) => ({ y: round(p.m), n: p.n, marker: { enabled: true, radius: p.out ? 6 : 4, fillColor: p.out ? danger : p.run ? amber : css('--sheet'), lineColor: p.out ? danger : p.run ? amber : accent, lineWidth: 2 } })),
                    tooltip: { pointFormat: '<span style="color:{series.color}">●</span> 월 평균: <b>{point.y:.2f}</b> (n={point.n})<br/>' } },
                    clickSel((p) => p.category + ' 수정 호기', (p) => (r) => r.ym === p.category))
            ]
        });
        $id('trViolNote').textContent = spc.viol.length ? spc.viol.length + '건' : '';
        $id('trViol').innerHTML = spc.viol.length ? spc.viol.map((v, i) =>
            '<li tabindex="0" data-i="' + i + '"><span class="gv-vk">' + esc(v.k) + '</span><span class="gv-vt">' + esc(v.text) + '</span><span class="gv-vr gv-r' + v.rule + '">규칙 ' + v.rule + '</span></li>').join('')
            : '<li class="gv-ok-note" style="cursor:default;">관리 이탈 신호가 없습니다 — 월 평균이 안정적입니다.</li>';
        $id('trViol').onclick = (e) => { const li = e.target.closest('li[data-i]'); if (!li) return; const v = spc.viol[Number(li.getAttribute('data-i'))];
            openSel(v.k + (v.rule === 2 ? ' 연속 구간' : ' 관리 이탈'), ROWS.filter((r) => v.keys.includes(r.ym))); };
        $id('trViol').onkeydown = (e) => { if (e.key === 'Enter') e.target.click(); };

        /* 년도별 같은 달 */
        const years = sortedKeys(groupMap(ROWS, (r) => r.year));
        const palette = [css('--ink-3'), css('--teal'), css('--amber'), css('--violet'), css('--accent')];
        draw('trYoy', {
            xAxis: { categories: ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'], crosshair: { color: css('--accent-tint') } },
            yAxis: { title: { text: '평균 수량 (개)' } },
            tooltip: { shared: true, valueSuffix: ' 개' },
            legend: { align: 'left', verticalAlign: 'top' },
            series: years.map((y, i) => {
                const mm = groupMap(ROWS.filter((r) => r.year === y), (r) => Number(r.ym.slice(5, 7)));
                const last = i === years.length - 1;
                return { type: 'spline', name: y + '년', color: palette[(palette.length - years.length + i + palette.length * 4) % palette.length], lineWidth: last ? 3.2 : 1.8,
                         marker: { radius: last ? 4 : 2.5 }, connectNulls: false,
                         data: Array.from({ length: 12 }, (_, m) => mm.has(m + 1) ? round(mean(mm.get(m + 1).map((r) => r.qty))) : null) };
            })
        });
    }

    /* 추이 '읽는 법' 버튼 상태 (누르면 켜고 끔) */
    const TR_SHOW = { med: true, mean: true, iqr: true, p1090: true };
    const TR_UNIT = { M: '월', Q: '분기', Y: '년' };
    function renderBand() {
        const gm = groupMap(ROWS, (r) => keyOf(r.ym, GRAIN)), keys = sortedKeys(gm);
        const st = keys.map((k) => describe(gm.get(k).map((r) => r.qty)));
        const accent = css('--accent'), violet = css('--violet'), unit = TR_UNIT[GRAIN] || '월';
        $id('trGrainWord').textContent = unit;
        /* 중앙값 점 라벨 : 점이 적으면(≤ 12) 모두, 많으면 최고 · 최저 · 최근만 */
        const iPeak = st.reduce((b, s, i) => s.med > st[b].med ? i : b, 0), iLow = st.reduce((b, s, i) => s.med < st[b].med ? i : b, 0), iLast = st.length - 1;
        const tagOf = (i) => i === iPeak && st.length > 1 ? '최고' : i === iLow && st.length > 2 ? '최저' : i === iLast ? '최근' : '';
        const showAll = st.length <= 12;
        const medData = st.map((s, i) => {
            const key = i === iPeak || i === iLow || i === iLast;
            return { y: round(s.med),
                     marker: key && st.length > 1 ? { radius: 6, fillColor: violet, lineColor: css('--sheet'), lineWidth: 2 } : undefined,
                     dataLabels: { enabled: showAll || key, format: (showAll || !tagOf(i) ? '' : tagOf(i) + ' ') + fmt(s.med, 1) } };
        });
        const dPct = (a, b) => { if (!b) return ''; const v = (a - b) / b * 100;
            return '<span class="gv-' + (v > .5 ? 'up' : v < -.5 ? 'down' : 'flat') + '">' + signed(v) + '%</span>'; };
        const sw = (c) => '<i style="background:' + c + '"></i>';
        const band = (on, op) => on ? op : 0;   // 띠는 누적이라 숨기면 위 띠가 내려앉음 → 투명하게만
        const sel = clickSel((p) => p.category + ' 호기', (p) => (r) => keyOf(r.ym, GRAIN) === p.category);
        draw('trBand', {
            chart: { spacing: [14, 6, 6, 6] },
            xAxis: { categories: keys, crosshair: { color: css('--accent-tint') },
                     title: { text: 'BOM 수정 ' + unit, style: { color: css('--ink-3'), fontSize: '11px', fontWeight: '600' } } },
            yAxis: { title: { text: '호기당 수량 (개)' }, min: 0, reversedStacks: false },
            legend: { enabled: false },   // 위 '읽는 법' 버튼이 범례 역할
            tooltip: { shared: true, useHTML: true, padding: 10, formatter: function () {
                const i = this.points && this.points.length ? this.points[0].point.index : -1;
                const s = st[i]; if (!s) return false;
                const p = i > 0 ? st[i - 1] : null;
                const rows = [
                    [sw(violet) + '중앙값', fmt(s.med, 2) + ' 개', p ? dPct(s.med, p.med) : ''],
                    [sw(css('--ink-2')) + '평균', fmt(s.mean, 2) + ' 개', p ? dPct(s.mean, p.mean) : ''],
                    [sw(Highcharts.color(accent).setOpacity(.4).get()) + '25 ~ 75%', fmt(s.p25, 1) + ' ~ ' + fmt(s.p75, 1) + ' 개', ''],
                    [sw(Highcharts.color(accent).setOpacity(.15).get()) + '10 ~ 90%', fmt(s.p10, 1) + ' ~ ' + fmt(s.p90, 1) + ' 개', ''],
                    [sw('transparent') + '최소 ~ 최대', fmt(s.min, 1) + ' ~ ' + fmt(s.max, 1) + ' 개', ''],
                    [sw('transparent') + '호기 수', fmt(s.n, 0) + ' 대', p ? dPct(s.n, p.n) : '']
                ];
                const tag = tagOf(i);
                return '<div class="gv-tt"><div class="gv-tt-h"><b>' + esc(keys[i]) + '</b><small>BOM 수정 ' + unit + ' · ' + fmt(s.n, 0) + '대 기준' +
                    (tag ? ' · ' + tag + (tag === '최근' ? '' : ' 중앙값') : '') + '</small></div>' +
                    '<table>' + rows.map((r, k) => '<tr' + (k === 4 ? ' class="gv-tt-sep"' : '') + '><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>').join('') + '</table>' +
                    '<div class="gv-tt-f">' + (p ? '% = 이전 ' + unit + '(' + esc(keys[i - 1]) + ') 대비 · ' : '') + '누르면 이 기간 호기 목록</div></div>';
            } },
            plotOptions: { area: { stacking: 'normal', lineWidth: 0, marker: { enabled: false }, enableMouseTracking: true },
                           series: { states: { inactive: { opacity: 1 } } } },
            series: [
                /* 누적: P10(바닥, 투명) + (P25-P10) + (P75-P25) + (P90-P75) */
                { type: 'area', name: 'base', data: st.map((s) => round(s.p10)), color: 'transparent', fillOpacity: 0, enableMouseTracking: false },
                Highcharts.merge({ type: 'area', name: '10~90%', data: st.map((s) => round(s.p25 - s.p10)), color: accent, fillOpacity: band(TR_SHOW.p1090, .1) }, sel),
                Highcharts.merge({ type: 'area', name: '25~75%', data: st.map((s) => round(s.p75 - s.p25)), color: accent, fillOpacity: band(TR_SHOW.iqr, .28) }, sel),
                Highcharts.merge({ type: 'area', name: '10~90% 상단', data: st.map((s) => round(s.p90 - s.p75)), color: accent, fillOpacity: band(TR_SHOW.p1090, .1) }, sel),
                Highcharts.merge({ type: 'spline', name: '중앙값', data: medData, color: violet, lineWidth: 3, visible: TR_SHOW.med,
                    marker: { enabled: keys.length < 40, radius: keys.length < 20 ? 4 : 3, fillColor: css('--sheet'), lineWidth: 2, lineColor: violet, symbol: 'circle' },
                    dataLabels: { y: -8, style: { color: css('--ink'), fontSize: '11px', fontWeight: '700', textOutline: '2px ' + css('--sheet') } } }, sel),
                Highcharts.merge({ type: 'spline', name: '평균', data: st.map((s) => round(s.mean)), color: css('--ink-2'), dashStyle: 'ShortDash', lineWidth: 1.5,
                    marker: { enabled: false }, visible: TR_SHOW.mean }, sel)
            ]
        });
    }
    bindSeg('trGrain', (g) => { GRAIN = g; if (ROWS.length) renderBand(); });
    document.querySelectorAll('.gv-tkey-i').forEach((b) => b.addEventListener('click', () => {
        const k = b.dataset.k; TR_SHOW[k] = !TR_SHOW[k];
        b.setAttribute('aria-pressed', String(TR_SHOW[k]));
        if (ROWS.length) renderBand();
    }));

    /* ═════════════ 3. 분포 · 파레토 ═════════════ */
    function renderDist() {
        if (!ROWS.length) { ['dsPareto', 'dsCdf', 'dsPoly'].forEach((id) => noData(id)); $id('dsStats').innerHTML = ''; $id('dsParetoNote').textContent = ''; return; }
        const qm = groupMap(ROWS, (r) => r.qty);
        const items = Array.from(qm.entries()).map(([q, a]) => ({ q, n: a.length })).sort((a, b) => b.n - a.n || a.q - b.q).slice(0, 25);
        let cum = 0;
        const cumPct = items.map((x) => { cum += x.n; return round(cum / ROWS.length * 100); });
        const k80 = cumPct.findIndex((v) => v >= 80);
        draw('dsPareto', {
            xAxis: { categories: items.map((x) => fmt(x.q, 3) + '개'), title: { text: '호기당 수량' } },
            yAxis: [{ title: { text: '호기 (대)' }, allowDecimals: false }, { title: { text: '누적 비율' }, opposite: true, max: 100, min: 0, labels: { format: '{value}%' },
                     plotLines: [{ value: 80, color: css('--danger'), dashStyle: 'Dash', width: 1.2, zIndex: 4, label: { text: '80%', align: 'right', style: { color: css('--danger'), fontSize: '11px', fontWeight: '700' } } }] }],
            tooltip: { shared: true },
            legend: { align: 'left', verticalAlign: 'top' },
            series: [
                Highcharts.merge({ type: 'column', name: '호기', data: items.map((x, i) => ({ y: x.n, color: i <= k80 ? css('--accent') : alpha(css('--accent'), .35) })), borderWidth: 0, borderRadius: 3,
                    tooltip: { valueDecimals: 0, valueSuffix: ' 대' } }, clickSel((p) => '수량 ' + p.category, (p) => (r) => r.qty === items[p.index].q)),
                { type: 'line', name: '누적 비율', yAxis: 1, data: cumPct, color: css('--violet'), lineWidth: 2.2, marker: { radius: 3 }, tooltip: { valueSuffix: '%', valueDecimals: 1 } }
            ]
        });
        $id('dsParetoNote').innerHTML = k80 >= 0
            ? '상위 <b>' + (k80 + 1) + '개 수량값</b>이 호기의 80% 를 차지합니다 (수량값 종류 ' + qm.size + '개). 종류가 적을수록 수량이 표준화되어 있습니다.'
            : '수량값 종류 ' + qm.size + '개';

        /* 년도별 CDF · 분포 */
        const years = sortedKeys(groupMap(ROWS, (r) => r.year));
        const palette = [css('--ink-3'), css('--teal'), css('--amber'), css('--violet'), css('--accent')];
        const colorOf = (i) => palette[(palette.length - years.length + i + palette.length * 4) % palette.length];
        const allQ = Array.from(qm.keys()).sort((a, b) => a - b);
        draw('dsCdf', {
            xAxis: { title: { text: '호기당 수량 (개)' }, min: 0 },
            yAxis: { title: { text: '누적 호기 비율' }, max: 100, min: 0, labels: { format: '{value}%' } },
            tooltip: { shared: false, headerFormat: '', pointFormat: '<b>{series.name}</b><br/>수량 {point.x} 이하 : <b>{point.y:.1f}%</b>' },
            legend: { align: 'left', verticalAlign: 'top' },
            series: years.map((y, i) => {
                const qs = ROWS.filter((r) => r.year === y).map((r) => r.qty).sort((a, b) => a - b);
                const data = [];
                allQ.forEach((q) => { let c = 0; while (c < qs.length && qs[c] <= q) c++; data.push([q, round(c / qs.length * 100)]); });
                return { type: 'line', step: 'left', name: y + '년', data, color: colorOf(i), lineWidth: i === years.length - 1 ? 3 : 1.8, marker: { enabled: false } };
            })
        });
        draw('dsPoly', {
            xAxis: { categories: allQ.map((q) => fmt(q, 3)), title: { text: '호기당 수량 (개)' } },
            yAxis: { title: { text: '호기 비중 (%)' }, labels: { format: '{value}%' } },
            tooltip: { shared: true, valueSuffix: '%', valueDecimals: 1 },
            legend: { align: 'left', verticalAlign: 'top' },
            series: years.map((y, i) => {
                const rs = ROWS.filter((r) => r.year === y);
                return { type: 'areaspline', name: y + '년', color: colorOf(i), fillOpacity: i === years.length - 1 ? .18 : .04, lineWidth: i === years.length - 1 ? 3 : 1.6,
                         marker: { radius: 2.5 }, data: allQ.map((q) => round(rs.filter((r) => r.qty === q).length / rs.length * 100)) };
            })
        });

        $id('dsStats').innerHTML = years.concat(years.length > 1 ? ['전체'] : []).map((y) => {
            const rs = y === '전체' ? ROWS : ROWS.filter((r) => r.year === y), d = describe(rs.map((r) => r.qty));
            const b = y === '전체' ? ' style="font-weight:700;"' : '';
            return '<tr' + b + '><td><b>' + esc(y) + '</b></td><td class="gv-num">' + fmt(d.n, 0) + '</td><td class="gv-num"><b>' + fmt(d.mean, 2) + '</b></td><td class="gv-num">' + fmt(d.min, 3) +
                '</td><td class="gv-num">' + fmt(d.p10, 2) + '</td><td class="gv-num">' + fmt(d.p25, 2) + '</td><td class="gv-num"><b>' + fmt(d.med, 2) + '</b></td><td class="gv-num">' + fmt(d.p75, 2) +
                '</td><td class="gv-num">' + fmt(d.p90, 2) + '</td><td class="gv-num">' + fmt(d.max, 3) + '</td><td class="gv-num">' + fmt(d.sd, 2) + '</td><td class="gv-num">' + fmt(d.cv, 0) + '%</td>' +
                '<td>' + fmt(d.mode, 3) + '개 <span style="color:var(--ink-3);">(' + fmt(d.n ? d.modeN / d.n * 100 : 0, 0) + '%)</span></td></tr>';
        }).join('');
    }

    /* ═════════════ 4. 교차분석 (히트맵) ═════════════ */
    const DIM = { atyp: (r) => lbl(r.atyp), brand: (r) => lbl(r.brand), owner: (r) => r.ownerL };
    const DIM_LABEL = { atyp: '기종', brand: '브랜드', owner: '담당자' };
    const METRIC_LABEL = { avg: '평균 수량', n: '호기 수', cv: '변동계수(%)' };
    function metricOf(rows, m) {
        if (!rows.length) return null;
        const q = rows.map((r) => r.qty);
        if (m === 'n') return rows.length;
        if (m === 'cv') { const d = describe(q); return d.cv; }
        return mean(q);
    }
    /* 공통 히트 표: rowKeys × colKeys, cell(rk, ck) → rows */
    function heatTable(boxId, rowTitle, rowKeys, colKeys, cellRows, metric, onPick) {
        const vals = [];
        const grid = rowKeys.map((rk) => colKeys.map((ck) => { const rs = cellRows(rk, ck); const v = metricOf(rs, metric); if (v != null) vals.push(v); return { rs, v }; }));
        const lo = Math.min(...vals), hi = Math.max(...vals);
        const pctOf = (v) => hi > lo ? 8 + (v - lo) / (hi - lo) * 82 : 45;
        const dec = metric === 'n' ? 0 : metric === 'cv' ? 0 : 2;
        let html = '<table class="gv-heat"><thead><tr><th class="gv-rowh">' + esc(rowTitle) + '</th>' + colKeys.map((c) => '<th>' + esc(c) + '</th>').join('') + '<th>전체</th></tr></thead><tbody>';
        rowKeys.forEach((rk, i) => {
            html += '<tr><th class="gv-rowh">' + esc(rk) + '</th>';
            grid[i].forEach((c, j) => {
                if (c.v == null) { html += '<td class="gv-empty">·</td>'; return; }
                const p = pctOf(c.v);
                html += '<td style="--p:' + p.toFixed(0) + '%"' + (p > 55 ? ' class="gv-hot"' : '') + ' data-r="' + i + '" data-c="' + j + '" tabindex="0" title="' +
                    esc(rk + ' · ' + colKeys[j] + ' — ' + c.rs.length + '대, 평균 ' + fmt(mean(c.rs.map((r) => r.qty)), 2)) + '"><b>' + fmt(c.v, dec) + '</b><span>' + c.rs.length + '대</span></td>';
            });
            const rowAll = [].concat(...grid[i].map((c) => c.rs));
            html += '<td class="gv-tot"><b>' + fmt(metricOf(rowAll, metric), dec) + '</b><span>' + rowAll.length + '대</span></td></tr>';
        });
        html += '</tbody></table>';
        const box = $id(boxId);
        box.innerHTML = vals.length ? html : '<div class="gv-ok-note">표시할 데이터가 없습니다</div>';
        box.onclick = (e) => { const td = e.target.closest('td[data-r]'); if (!td) return; const i = +td.getAttribute('data-r'), j = +td.getAttribute('data-c'); onPick(rowKeys[i], colKeys[j], grid[i][j].rs); };
        box.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('td[data-r]')) e.target.click(); };
    }
    function topKeys(rows, fn, n) { return Array.from(groupMap(rows, fn).entries()).sort((a, b) => b[1].length - a[1].length).slice(0, n).map((e) => e[0]); }

    function renderCross() {
        if (!ROWS.length) { $id('crHeat').innerHTML = $id('crBxA').innerHTML = '<div class="gv-ok-note">표시할 데이터가 없습니다</div>'; noData('crOwner'); return; }
        renderHeat();

        const bk = topKeys(ROWS, DIM.brand, 10), ak = topKeys(ROWS, DIM.atyp, 10);
        const bxa = groupMap(ROWS, (r) => DIM.brand(r) + '\u0001' + DIM.atyp(r));
        heatTable('crBxA', '브랜드 \\ 기종', bk, ak, (b, a) => bxa.get(b + '\u0001' + a) || [], 'avg',
            (b, a, rs) => openSel('브랜드 ' + b + ' × 기종 ' + a, rs));

        const total = mean(ROWS.map((r) => r.qty));
        const ow = Array.from(groupMap(ROWS, (r) => r.ownerL).entries()).map(([k, a]) => ({ k, n: a.length, avg: mean(a.map((r) => r.qty)), sd: std(a.map((r) => r.qty)) }))
            .filter((x) => x.n >= 3).sort((a, b) => b.avg - a.avg).slice(0, 20);
        if (!ow.length) { noData('crOwner', '호기 3대 이상인 담당자가 없습니다 (담당자 정보를 불러오기 전이면 분석 화면에서 잠시 후 다시 불러오세요)'); return; }
        draw('crOwner', {
            chart: { type: 'bar' },
            xAxis: { categories: ow.map((x) => x.k + ' (' + x.n + ')') },
            yAxis: { min: 0, title: { text: '평균 수량 (개)' }, plotLines: [{ value: total, color: css('--ink-3'), dashStyle: 'Dash', width: 1.5, zIndex: 5,
                     label: { text: '전체 ' + fmt(total, 2), style: { color: css('--ink-2'), fontSize: '11px', fontWeight: '700' } } }] },
            legend: { enabled: false },
            tooltip: { pointFormat: '평균 <b>{point.y:.2f}개</b> · 표준편차 {point.sd:.2f}' },
            plotOptions: { bar: Highcharts.merge({ borderWidth: 0, borderRadius: 4, dataLabels: { enabled: true, format: '{y:.2f}', style: { color: css('--ink'), textOutline: 'none', fontSize: '11px' } } },
                                                 clickSel((p) => '담당자 ' + ow[p.index].k, (p) => (r) => r.ownerL === ow[p.index].k)) },
            series: [{ name: '평균', data: ow.map((x) => ({ y: round(x.avg), sd: x.sd, color: x.avg > total ? css('--danger') : css('--teal') })) }]
        });
    }
    function renderHeat() {
        const fn = DIM[CR_ROW];
        const rk = topKeys(ROWS, fn, 15);
        const quarters = sortedKeys(groupMap(ROWS, (r) => keyOf(r.ym, 'Q')));
        const grain = quarters.length > 14 ? 'Y' : 'Q';
        const ck = sortedKeys(groupMap(ROWS, (r) => keyOf(r.ym, grain)));
        const cell = groupMap(ROWS, (r) => fn(r) + '\u0001' + keyOf(r.ym, grain));
        $id('crNote').textContent = DIM_LABEL[CR_ROW] + ' × ' + (grain === 'Q' ? '분기' : '년도') + ' · ' + METRIC_LABEL[CR_METRIC];
        heatTable('crHeat', DIM_LABEL[CR_ROW], rk, ck, (r, c) => cell.get(r + '\u0001' + c) || [], CR_METRIC,
            (r, c, rs) => openSel(DIM_LABEL[CR_ROW] + ' ' + r + ' · ' + c, rs));
    }
    bindSeg('crRow', (v) => { CR_ROW = v; if (ROWS.length) renderHeat(); });
    bindSeg('crMetric', (v) => { CR_METRIC = v; if (ROWS.length) renderHeat(); });

    /* ═════════════ 5. 자재 구성 ═════════════ */
    function partStats(rows) {
        const m = new Map();
        rows.forEach((r) => r.parts.forEach((x) => {
            let s = m.get(x.pn);
            if (!s) { s = { pn: x.pn, name: x.name || '', n: 0, sum: 0, mod: 0 }; m.set(x.pn, s); }
            s.n++; s.sum += x.qty; if (x.mod) s.mod++; if (!s.name && x.name) s.name = x.name;
        }));
        return Array.from(m.values()).sort((a, b) => b.n - a.n);
    }
    function renderPart() {
        if (!ROWS.length) { ['ptUse', 'ptMulti', 'ptShare'].forEach((id) => noData(id)); $id('ptCombo').innerHTML = ''; return; }
        const ps = partStats(ROWS), top = ps.slice(0, 15);
        draw('ptUse', {
            xAxis: { categories: top.map((x) => x.pn), labels: { style: { fontFamily: 'Consolas, D2Coding, monospace' } } },
            yAxis: [{ title: { text: '사용 호기 (대)' }, allowDecimals: false }, { title: { text: '호기당 평균 수량' }, opposite: true, min: 0 }],
            chart: { inverted: true },
            tooltip: { shared: true, useHTML: true, headerFormat: '<b>{point.key}</b> <span style="color:var(--ink-3)">{point.point.name}</span><br/>' },
            legend: { align: 'right', verticalAlign: 'top' },
            series: [
                Highcharts.merge({ type: 'column', name: '사용 호기', data: top.map((x) => ({ y: x.n, name: x.name })), color: css('--teal'), borderWidth: 0, borderRadius: 3,
                    tooltip: { pointFormat: '사용 호기 <b>{point.y}대</b><br/>', valueDecimals: 0 } }, clickSel((p) => '자재 ' + top[p.index].pn, (p) => (r) => r.parts.some((x) => x.pn === top[p.index].pn))),
                { type: 'scatter', name: '평균 수량', yAxis: 1, data: top.map((x) => round(x.sum / x.n)), color: css('--violet'), marker: { symbol: 'diamond', radius: 6 },
                  tooltip: { pointFormat: '호기당 평균 <b>{point.y:.2f}개</b>' } }
            ]
        });

        const years = sortedKeys(groupMap(ROWS, (r) => r.year));
        const bucket = (r) => r.parts.length <= 1 ? '단일 자재' : r.parts.length === 2 ? '2자재' : '3자재 이상';
        const names = ['단일 자재', '2자재', '3자재 이상'], cols = [css('--teal'), css('--amber'), css('--danger')];
        draw('ptMulti', {
            chart: { type: 'column' },
            xAxis: { categories: years.map((y) => y + '년') },
            yAxis: { max: 100, title: { text: null }, labels: { format: '{value}%' } },
            legend: { align: 'right', verticalAlign: 'top' },
            tooltip: { pointFormat: '<span style="color:{series.color}">●</span> {series.name}: <b>{point.percentage:.1f}%</b> ({point.y}대)<br/>', shared: true },
            plotOptions: { column: Highcharts.merge({ stacking: 'percent', borderWidth: 0, pointPadding: .08 },
                clickSel((p) => p.category + ' ' + p.series.name, (p) => (r) => r.year === years[p.index] && bucket(r) === p.series.name)) },
            series: names.map((n, i) => ({ name: n, color: cols[i], data: years.map((y) => ROWS.filter((r) => r.year === y && bucket(r) === n).length) }))
        });

        const qk = sortedKeys(groupMap(ROWS, (r) => keyOf(r.ym, 'Q')));
        const topP = ps.slice(0, 6).map((x) => x.pn);
        const pal = [css('--accent'), css('--violet'), css('--teal'), css('--amber'), css('--green'), css('--danger')];
        const shareSeries = topP.map((pn, i) => ({ name: pn, color: pal[i], data: qk.map((k) => ROWS.filter((r) => keyOf(r.ym, 'Q') === k && r.parts.some((x) => x.pn === pn)).length) }));
        if (ps.length > 6) shareSeries.push({ name: '기타', color: css('--rule'), data: qk.map((k) => ROWS.filter((r) => keyOf(r.ym, 'Q') === k && r.parts.some((x) => !topP.includes(x.pn))).length) });
        draw('ptShare', {
            chart: { type: 'area' },
            xAxis: { categories: qk },
            yAxis: { max: 100, title: { text: '사용 비중' }, labels: { format: '{value}%' } },
            tooltip: { shared: true, pointFormat: '<span style="color:{series.color}">●</span> {series.name}: <b>{point.percentage:.1f}%</b> ({point.y}대)<br/>' },
            legend: { align: 'left', verticalAlign: 'top', itemStyle: { fontFamily: 'Consolas, D2Coding, monospace' } },
            plotOptions: { area: { stacking: 'percent', lineWidth: 1, lineColor: css('--sheet'), marker: { enabled: false }, fillOpacity: .85 } },
            series: shareSeries
        });

        const cm = Array.from(groupMap(ROWS, (r) => r.combo).entries()).map(([k, a]) => {
            const q = a.map((r) => r.qty);
            const at = Array.from(groupMap(a, (r) => lbl(r.atyp)).entries()).sort((x, y) => y[1].length - x[1].length).slice(0, 3).map((e) => e[0] + ' ' + e[1].length);
            return { k, n: a.length, avg: mean(q), min: Math.min(...q), max: Math.max(...q), at: at.join(' · ') };
        }).sort((a, b) => b.n - a.n).slice(0, 20);
        const maxN = cm.length ? cm[0].n : 1;
        $id('ptCombo').innerHTML = cm.map((c, i) => '<tr class="gv-click" data-i="' + i + '" tabindex="0"><td class="gv-mono" style="white-space:normal;"><b>' + esc(c.k) + '</b></td><td class="gv-num">' + fmt(c.n, 0) + '</td>' +
            '<td><div style="display:flex;align-items:center;gap:8px;"><div class="gv-bar" style="flex:1;--c:var(--teal);"><span style="width:' + (c.n / maxN * 100).toFixed(1) + '%"></span></div><span style="width:44px;text-align:right;">' + fmt(c.n / ROWS.length * 100, 1) + '%</span></div></td>' +
            '<td class="gv-num"><b>' + fmt(c.avg, 2) + '</b></td><td class="gv-num">' + fmt(c.min, 3) + '</td><td class="gv-num">' + fmt(c.max, 3) + '</td><td style="color:var(--ink-2);">' + esc(c.at) + '</td></tr>').join('');
        const tb = $id('ptCombo');
        tb.onclick = (e) => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const c = cm[+tr.getAttribute('data-i')]; openSel('자재 조합 ' + c.k, ROWS.filter((r) => r.combo === c.k)); };
        tb.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('tr[data-i]')) e.target.click(); };
    }

    /* ═════════════ 6. BOM vs 시뮬 ═════════════ */
    function renderSim() {
        const sims = ROWS.filter(hasSim);
        $id('smEmpty').classList.toggle('gv-hide', sims.length > 0);
        $id('smBody').classList.toggle('gv-hide', sims.length === 0);
        if (!sims.length) return;
        const ok = sims.filter((r) => r.simState === 'ok'), diff = sims.filter((r) => r.simState === 'diff'), err = sims.filter((r) => r.simState === 'err');
        /* PID 기준 시점 요약 */
        const byDate = sims.filter((r) => r.simAsOf), latest = sims.filter((r) => r.simAsOf === ''), unknown = sims.length - byDate.length - latest.length;
        const dates = byDate.map((r) => r.simAsOf).sort();
        $id('smAsOf').innerHTML = '<b>PID 기준 시점</b>' +
            (byDate.length ? '<span class="gv-asof-chip gv-asof-mod">호기 수정일 시점 ' + fmt(byDate.length, 0) + '대</span><span class="gv-asof-range">' + esc(dates[0]) + ' ~ ' + esc(dates[dates.length - 1]) + '</span>' : '') +
            (latest.length ? '<span class="gv-asof-chip">최신 PID ' + fmt(latest.length, 0) + '대</span>' : '') +
            (unknown ? '<span class="gv-asof-chip">기준 정보 없음 ' + fmt(unknown, 0) + '대</span>' : '') +
            '<span class="gv-asof-note">호기 수정일 시점 = 그 날짜까지 등록된 가장 최근 PID 버전(하위 PID 포함)으로 계산 · 수정일이 없으면 최신 · 선택한 호기 목록의 [시뮬 기준일] 열에서 호기별 확인</span>';
        const withD = sims.filter((r) => r.bomDev != null);
        const absD = withD.map((r) => Math.abs(r.bomDev));
        const rate = ok.length + diff.length ? ok.length / (ok.length + diff.length) * 100 : null;
        const kp = [
            ['비교 호기', fmt(sims.length, 0), '대', '필터 범위 ' + fmt(ROWS.length, 0) + '대 중'],
            ['일치율', fmt(rate, 1), '%', '일치 ' + ok.length + ' · 불일치 ' + diff.length],
            ['오류', fmt(err.length, 0), '대', '계산 실패 또는 일부 PICK 오류'],
            ['평균 BOM 변경', signed(mean(withD.map((r) => r.bomDev)), 2), '개', 'BOM − 시뮬 (＋ = BOM 이 많음)'],
            ['평균 절대 변경', fmt(mean(absD), 2), '개', '방향 무시 변경 크기'],
            ['최대 변경', fmt(absD.length ? Math.max(...absD) : null, 3), '개', '절대값 기준']
        ];
        $id('smKpis').innerHTML = kp.map((k) => '<div><p>' + k[0] + '</p><p class="gv-kv">' + k[1] + '<small>' + k[2] + '</small></p><p class="gv-ks">' + esc(k[3]) + '</p></div>').join('');

        renderWeight(sims);
        const dm = groupMap(withD, (r) => round(r.bomDev)), dk = Array.from(dm.keys()).sort((a, b) => a - b);
        draw('smHist', {
            chart: { type: 'column' },
            xAxis: { categories: dk.map((d) => signed(d, 3)), title: { text: 'BOM 변경 (개, BOM − 시뮬)' } },
            yAxis: { title: { text: '호기 (대)' }, allowDecimals: false },
            legend: { enabled: false },
            tooltip: { headerFormat: 'BOM 변경 <b>{point.key}</b><br/>', pointFormat: '{point.y}대' },
            plotOptions: { column: Highcharts.merge({ borderWidth: 0, borderRadius: 3 }, clickSel((p) => 'BOM 변경 ' + p.category, (p) => (r) => r.bomDev != null && round(r.bomDev) === dk[p.index])) },
            series: [{ name: '호기', data: dk.map((d) => ({ y: dm.get(d).length, color: Math.abs(d) < EPS ? css('--green') : d > 0 ? css('--danger') : css('--violet') })) }]
        });

        const ak = topKeys(sims, DIM.atyp, 14);
        const stNames = [['ok', '일치', '--green'], ['diff', '불일치', '--danger'], ['err', '오류', '--amber']];
        draw('smAtyp', {
            chart: { type: 'bar' },
            xAxis: { categories: ak },
            yAxis: { max: 100, title: { text: null }, labels: { format: '{value}%' } },
            legend: { align: 'right', verticalAlign: 'top', reversed: false },
            tooltip: { shared: true, pointFormat: '<span style="color:{series.color}">●</span> {series.name}: <b>{point.y}대</b> ({point.percentage:.0f}%)<br/>' },
            plotOptions: { bar: Highcharts.merge({ stacking: 'percent', borderWidth: 0, pointPadding: .1 },
                clickSel((p) => '기종 ' + p.category + ' · ' + p.series.name, (p) => (r) => DIM.atyp(r) === p.category && r.simState === p.series.userOptions.st)) },
            series: stNames.map(([st, name, c]) => ({ name, st, color: css(c), data: ak.map((a) => sims.filter((r) => DIM.atyp(r) === a && r.simState === st).length) }))
        });

        const mm = groupMap(sims, (r) => r.ym), mk = sortedKeys(mm);
        draw('smMonth', {
            xAxis: { categories: mk },
            yAxis: [{ title: { text: '일치율' }, max: 100, min: 0, labels: { format: '{value}%' } }, { title: { text: '비교 호기' }, opposite: true, allowDecimals: false, gridLineWidth: 0 }],
            tooltip: { shared: true },
            legend: { align: 'left', verticalAlign: 'top' },
            series: [
                { type: 'column', name: '비교 호기', yAxis: 1, data: mk.map((k) => mm.get(k).length), color: alpha(css('--accent'), .22), borderWidth: 0, borderRadius: 3, tooltip: { valueDecimals: 0, valueSuffix: ' 대' } },
                { type: 'line', name: '일치율', data: mk.map((k) => { const a = mm.get(k), o = a.filter((r) => r.simState === 'ok').length, d = a.filter((r) => r.simState === 'diff').length; return o + d ? round(o / (o + d) * 100) : null; }),
                  color: css('--green'), lineWidth: 2.4, marker: { radius: 3.5 }, tooltip: { valueSuffix: '%', valueDecimals: 1 } }
            ]
        });

        /* 자재별 불일치 : BOM 자재 수량 vs 시뮬 자재 수량 */
        const pm = new Map();
        sims.filter((r) => r.simParts).forEach((r) => {
            const bom = new Map(r.parts.map((x) => [x.pn, x.qty])), sim = new Map(r.simParts.map((x) => [x.pn, x.qty]));
            new Set([...bom.keys(), ...sim.keys()]).forEach((pn) => {
                let s = pm.get(pn); if (!s) { s = { pn, cmp: 0, bad: 0, keys: new Set() }; pm.set(pn, s); }
                s.cmp++;
                if (Math.abs((bom.get(pn) || 0) - (sim.get(pn) || 0)) > EPS) { s.bad++; s.keys.add(r.productNo + '|' + r.version); }
            });
        });
        const pt = Array.from(pm.values()).filter((x) => x.bad).sort((a, b) => b.bad - a.bad).slice(0, 12);
        if (!pt.length) { noData('smPart', '자재 단위 불일치가 없습니다'); return; }
        draw('smPart', {
            chart: { type: 'bar' },
            xAxis: { categories: pt.map((x) => x.pn), labels: { style: { fontFamily: 'Consolas, D2Coding, monospace' } } },
            yAxis: { title: { text: '불일치 호기 (대)' }, allowDecimals: false },
            legend: { enabled: false },
            tooltip: { pointFormat: '불일치 <b>{point.y}대</b> / 비교 {point.cmp}대 ({point.rate:.0f}%)' },
            plotOptions: { bar: Highcharts.merge({ borderWidth: 0, borderRadius: 4, dataLabels: { enabled: true, format: '{point.rate:.0f}%', style: { color: css('--ink-2'), textOutline: 'none', fontSize: '11px' } } },
                clickSel((p) => '자재 ' + pt[p.index].pn + ' 불일치', (p) => (r) => pt[p.index].keys.has(r.productNo + '|' + r.version))) },
            series: [{ name: '불일치', color: css('--danger'), data: pt.map((x) => ({ y: x.bad, cmp: x.cmp, rate: x.bad / x.cmp * 100 })) }]
        });
    }

    /* ═════════════ 자재 정보 (이름 · SPEC) ═════════════
       BOM 자재는 분석 화면이 넘긴 SPEC 을 쓰고, 시뮬이 고른 자재 중 모르는 것만 /api/findPartInfoWithList 로 조회 */
    const PINFO = new Map();                 // partNo → { name, spec } (null = 조회 중)
    const pinfoPending = new Set();
    let pinfoTimer = 0;
    function rememberPart(pn, name, spec, size) {
        if (!pn) return;
        const cur = PINFO.get(pn);
        if (!cur || (!cur.spec && spec) || (!cur.name && name) || (!cur.size && size))
            PINFO.set(pn, { name: name || (cur && cur.name) || '', spec: spec || (cur && cur.spec) || '', size: size || (cur && cur.size) || '' });
    }
    const pinfoDone = new Set();             // 조회를 마친 자재 (SPEC 이 없어도 다시 조회하지 않음)
    function requestPartInfo(pns) {
        pns.forEach((pn) => { if (pn && !pinfoDone.has(pn) && partWeight(specOf(pn), sizeOf(pn)).kg == null) pinfoPending.add(pn); });
        if (pinfoPending.size && !pinfoTimer) pinfoTimer = setTimeout(flushPartInfo, 300);
    }
    async function flushPartInfo() {
        pinfoTimer = 0;
        const all = Array.from(pinfoPending); pinfoPending.clear();
        for (let i = 0; i < all.length; i += 300) {
            const chunk = all.slice(i, i + 300);
            try {
                const res = await fetch(PART_API, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                                                    body: new URLSearchParams({ key: 'subae', PartNoList: chunk.join(',') }) });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                (await res.json() || []).forEach((p) => { if (p && p.partNo) rememberPart(p.partNo, p.partName, p.spec, p.partSize); });
                chunk.forEach((pn) => pinfoDone.add(pn));
            } catch (e) {
                console.warn('자재 정보 조회 실패', e);
            }
        }
        dirty.add('sim'); if (TAB === 'sim') renderTab('sim');
        scheduleCmpRender();
        if (SEL) openSel(SEL.title, SEL.rows, true);
    }
    const specOf = (pn) => { const x = PINFO.get(pn); return x ? x.spec : ''; };
    const nameOf = (pn) => { const x = PINFO.get(pn); return x ? x.name : ''; };
    const sizeOf = (pn) => { const x = PINFO.get(pn); return x ? (x.size || '') : ''; };
    /* 자재 칩 : 자재번호 · SPEC · ×수량 (row 를 주면 BOM 에 없는 자재는 붉게) */
    function partChips(list, row) {
        list = (list || []).filter((x) => round(x.qty) !== 0);
        if (!list.length) return '<span style="color:var(--ink-3);">-</span>';
        const bom = new Set((row ? row.parts : []).map((x) => x.pn));
        return list.map((x) => {
            const spec = x.spec || specOf(x.pn), name = x.name || nameOf(x.pn), isNew = !!row && !bom.has(x.pn);
            const size = x.size || sizeOf(x.pn), pw = partWeight(spec, size), kg = pw.kg;
            const tip = x.pn + (name ? ' ' + name : '') + (spec ? '\nSPEC : ' + spec : '\nSPEC 없음') + (size ? '\nSIZE : ' + size : '') +
                '\n단위중량 : ' + (kg == null ? '추출 못함 (SPEC · SIZE 모두)' : fmt(kg, 3) + ' kg (' + pw.src + ' 에서)') +
                '\n수량 : ' + fmt(x.qty, 3) + (kg == null ? '' : '\n중량 : ' + fmt(round(kg * x.qty), 3) + ' kg') + (isNew ? '\nBOM 에 없는 자재' : '');
            return '<span class="gv-spart' + (isNew ? ' gv-spart-new' : '') + '" title="' + esc(tip) + '">' +
                   '<b>' + esc(x.pn) + '</b>' + (spec ? '<i>' + esc(spec) + '</i>' : '') +
                   (kg == null ? '<u class="gv-kg-miss">무게?</u>' : '<u' + (pw.src === 'SIZE' ? ' class="gv-kg-size"' : '') + '>' + fmt(kg, 3) + 'kg' + (pw.src === 'SIZE' ? '<sup>SIZE</sup>' : '') + '</u>') +
                   '<em>×' + fmt(x.qty, 3) + '</em></span>';
        }).join('');
    }
    /* ═════════════ 총중량 (SPEC 무게 × 수량) ═════════════
       SPEC 에서 먼저 찾고 없으면 SIZE 에서 같은 규칙으로 찾는다. 기본 규칙 : kg 가 붙은 숫자만 — '12.5kg' · '12.5 KG' · '12.5㎏' · 'SS440, 10KG' → 10
       사용자 규칙 : 정규식, 첫 번째 괄호 = kg 숫자 (localStorage 'oneBlock.weightRule' — 분석 화면과 공유) */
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
    /* 단위중량 : SPEC 에서 먼저 찾고, 없으면 SIZE(PART_SIZE) 에서 → { kg, src: 'SPEC' | 'SIZE' | '' } */
    function partWeight(spec, size) {
        let kg = parseWeight(spec);
        if (kg != null) return { kg, src: 'SPEC' };
        kg = parseWeight(size);
        return kg != null ? { kg, src: 'SIZE' } : { kg: null, src: '' };
    }
    /* list : [{ pn, qty, spec, size }] → { w, miss } */
    function weighList(list) {
        let w = 0; const miss = [];
        (list || []).filter((x) => round(x.qty) !== 0).forEach((x) => {
            const kg = partWeight(x.spec || specOf(x.pn), x.size || sizeOf(x.pn)).kg;
            if (kg == null) miss.push(x.pn); else w += kg * x.qty;
        });
        return { w: round(w), miss };
    }
    function weightLine(list) {
        const w = weighList(list);
        return '<span class="gv-wt-line">' + fmt(w.w, 2) + ' kg' + (w.miss.length ? ' <i title="' + esc('무게 미확인 자재 (총중량에서 빠짐)\n' + w.miss.join('\n')) + '">+미확인 ' + w.miss.length + '</i>' : '') + '</span>';
    }
    function weightPairHtml(bomList, simList) {
        const b = weighList(bomList), s = simList ? weighList(simList) : null;
        const miss = b.miss.length + (s ? s.miss.length : 0);
        const d = s ? round(b.w - s.w) : null;   // BOM − 시뮬
        return '<span class="gv-wt">' + (s ? fmt(s.w, 2) + ' → <b>' + fmt(b.w, 2) + '</b>' : fmt(b.w, 2)) + '<small> kg</small>' +
               (d != null && Math.abs(d) > EPS ? ' <em class="' + (d > 0 ? 'gv-down' : 'gv-up') + '">' + signed(d, 2) + '</em>' : '') +
               (miss ? ' <i title="무게 미확인 자재가 있어 총중량이 일부만 합산됨">미확인 ' + miss + '</i>' : '') + '</span>';
    }

    function renderWeight(sims) {
        const W = sims.filter((r) => r.simParts && r.simState !== 'err').map((r) => {
            const b = weighList(r.parts), s = weighList(r.simParts);
            return { r, b, s, full: !b.miss.length && !s.miss.length, d: round(b.w - s.w) };   // d = BOM − 시뮬
        });
        const full = W.filter((x) => x.full), part = W.length - full.length;

        /* 추출 현황 : 비교 호기에 나온 자재의 SPEC 무게 추출률 */
        const pns = new Map();
        sims.forEach((r) => r.parts.concat(r.simParts || []).forEach((x) => {
            if (round(x.qty) !== 0 && !pns.has(x.pn)) pns.set(x.pn, { spec: x.spec || specOf(x.pn), size: x.size || sizeOf(x.pn) });
        }));
        const srcs = Array.from(pns.entries()).map(([pn, v]) => [pn, v, partWeight(v.spec, v.size).src]);
        const missing = srcs.filter((e) => !e[2]), bySize = srcs.filter((e) => e[2] === 'SIZE').length;
        const loading = pinfoPending.size || pinfoTimer;
        $id('wtCover').innerHTML = '무게 추출 <b>' + fmt(pns.size - missing.length, 0) + ' / ' + fmt(pns.size, 0) + '</b> 자재' +
            (bySize ? ' (SPEC 에 없어 <b>SIZE</b> 에서 ' + fmt(bySize, 0) + ')' : '') +
            (missing.length ? ' · <span class="gv-down">미확인 ' + missing.length + '</span> (눌러서 SPEC · SIZE 보기)' : ' · 모두 추출') + (loading ? ' · SPEC 조회 중…' : '') +
            (localStorage.getItem(WEIGHT_KEY) ? ' · <b>사용자 규칙</b> 적용' : ' · 기본 규칙');
        const none = '<span style="color:var(--ink-3);">(없음)</span>';
        $id('wtMiss').innerHTML = missing.length ? '<table class="gv-table"><thead><tr><th>자재번호</th><th>자재명</th><th>SPEC</th><th>SIZE</th></tr></thead><tbody>' +
            missing.slice(0, 200).map(([pn, v]) => '<tr><td class="gv-mono">' + esc(pn) + '</td><td>' + esc(nameOf(pn)) + '</td><td>' + (v.spec ? esc(v.spec) : none) + '</td><td>' + (v.size ? esc(v.size) : none) + '</td></tr>').join('') +
            '</tbody></table>' : '';
        $id('wtMissBox').classList.toggle('gv-hide', !missing.length);

        const sb = sum(full.map((x) => x.b.w)), ss = sum(full.map((x) => x.s.w));
        const diffN = full.filter((x) => Math.abs(x.d) > EPS);
        const kp = [
            ['중량 비교 호기', fmt(full.length, 0), '대', part ? '무게 미확인 자재 포함 ' + part + '대 제외' : '무게 모두 확인'],
            ['시뮬 총중량 (기준)', fmt(ss, 1), 'kg', '호기 합계'],
            ['현 BOM 총중량', fmt(sb, 1), 'kg', '호기 합계'],
            ['총중량 변경', signed(round(sb - ss), 1), 'kg', ss ? signed((sb - ss) / ss * 100, 1) + '% (BOM − 시뮬)' : ''],
            ['중량 다른 호기', fmt(diffN.length, 0), '대', full.length ? fmt(diffN.length / full.length * 100, 1) + '%' : ''],
            ['호기당 평균 변경', signed(full.length ? (sb - ss) / full.length : null, 2), 'kg', '절대 평균 ' + fmt(mean(full.map((x) => Math.abs(x.d))), 2) + ' kg']
        ];
        $id('wtKpis').innerHTML = kp.map((k) => '<div><p>' + k[0] + '</p><p class="gv-kv">' + k[1] + '<small>' + k[2] + '</small></p><p class="gv-ks">' + esc(k[3]) + '</p></div>').join('');
        renderWeightParts(W.map((x) => x.r));
        WT_FULL = full;
        renderWeightTop();
        if (!full.length) { noData('wtScatter', '무게를 모두 확인한 호기가 없습니다 — 추출 규칙을 확인하세요'); noData('wtByAtyp', '표시할 데이터가 없습니다'); return; }

        /* 호기별 시뮬 총중량(기준) vs 현 BOM 총중량 */
        const mx = Math.max(...full.map((x) => Math.max(x.b.w, x.s.w))) * 1.05 || 1;
        const pt = (fn) => full.filter(fn).map((x) => ({ x: x.s.w, y: x.b.w, name: x.r.productNo, key: keyOfRow(x.r), d: x.d }));
        draw('wtScatter', {
            chart: { type: 'scatter', zoomType: 'xy' },
            xAxis: { title: { text: '시뮬 총중량 (kg, 기준)' }, min: 0, max: mx, gridLineWidth: 1, gridLineColor: css('--rule-soft') },
            yAxis: { title: { text: '현 BOM 총중량 (kg)' }, min: 0, max: mx },
            legend: { align: 'left', verticalAlign: 'top' },
            tooltip: { headerFormat: '', pointFormat: '<b>{point.name}</b><br/>시뮬 {point.x:.2f} kg → BOM {point.y:.2f} kg<br/>BOM 변경 {point.d:+.2f} kg' },
            plotOptions: { scatter: { cursor: 'pointer', marker: { radius: 4.5, symbol: 'circle' },
                point: { events: { click: function () { const k = this.options.key; openSel('호기 ' + this.options.name, ROWS.filter((r) => keyOfRow(r) === k)); } } } } },
            series: [
                { type: 'line', name: '일치선', data: [[0, 0], [mx, mx]], color: css('--ink-3'), dashStyle: 'Dash', lineWidth: 1, marker: { enabled: false }, enableMouseTracking: false },
                { name: '중량 같음', color: css('--green'), data: pt((x) => Math.abs(x.d) <= EPS) },
                { name: 'BOM 이 무거움', color: css('--danger'), data: pt((x) => x.d > EPS) },
                { name: 'BOM 이 가벼움', color: css('--violet'), data: pt((x) => x.d < -EPS) }
            ]
        });

        /* 기종별 총중량 변경 (BOM − 시뮬) */
        const ga = Array.from(groupMap(full, (x) => lbl(x.r.atyp)).entries()).map(([k, a]) => ({ k, n: a.length, d: round(sum(a.map((x) => x.d))), rows: a.map((x) => x.r) }))
            .filter((x) => Math.abs(x.d) > EPS).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 14);
        if (!ga.length) { noData('wtByAtyp', '기종별 총중량 변경이 없습니다'); return; }
        draw('wtByAtyp', {
            chart: { type: 'bar' },
            xAxis: { categories: ga.map((x) => x.k + ' (' + x.n + ')') },
            yAxis: { title: { text: '총중량 변경 합 (kg, BOM − 시뮬)' }, plotLines: [{ value: 0, color: css('--ink-3'), width: 1, zIndex: 4 }] },
            legend: { enabled: false },
            tooltip: { pointFormat: 'BOM 변경 합 <b>{point.y:+.2f} kg</b>' },
            plotOptions: { bar: { borderWidth: 0, borderRadius: 4, cursor: 'pointer', dataLabels: { enabled: true, format: '{y:+.1f}', style: { color: css('--ink-2'), textOutline: 'none', fontSize: '11px' } },
                point: { events: { click: function () { openSel('기종 ' + ga[this.index].k + ' · 총중량 비교', ga[this.index].rows); } } } } },
            series: [{ name: 'BOM 변경', data: ga.map((x) => ({ y: x.d, color: x.d > 0 ? css('--danger') : css('--violet') })) }]
        });
    }

    /* 중량 차이 큰 호기 TOP 10 (무게를 모두 확인한 호기 기준)
       기준 = 시뮬 · d = BOM − 시뮬 / 정렬 : 절대값 · BOM 이 무거운 순 · BOM 이 가벼운 순 / 원인 = 자재별 (BOM 수량 − 시뮬 수량) × 단위중량 이 가장 큰 자재 */
    let WT_FULL = [], WT_TOP_MODE = 'abs';
    const TOP_N = 10;
    function weightDrivers(r) {
        const m = new Map();
        const add = (x, sign) => {
            if (round(x.qty) === 0) return;
            let s = m.get(x.pn);
            if (!s) { const pw = partWeight(x.spec || specOf(x.pn), x.size || sizeOf(x.pn)); s = { pn: x.pn, kg: pw.kg, src: pw.src, bq: 0, sq: 0 }; m.set(x.pn, s); }
            if (sign > 0) s.sq += x.qty; else s.bq += x.qty;
        };
        r.parts.forEach((x) => add(x, -1));
        (r.simParts || []).forEach((x) => add(x, 1));
        return Array.from(m.values()).map((s) => Object.assign(s, { dq: round(s.bq - s.sq), dw: s.kg == null ? 0 : round((s.bq - s.sq) * s.kg) }))
            .filter((s) => Math.abs(s.dw) > EPS).sort((a, b) => Math.abs(b.dw) - Math.abs(a.dw));
    }
    function renderWeightTop() {
        const pool = WT_FULL.filter((x) => WT_TOP_MODE === 'pos' ? x.d > EPS : WT_TOP_MODE === 'neg' ? x.d < -EPS : Math.abs(x.d) > EPS);
        const top = pool.slice().sort((a, b) => WT_TOP_MODE === 'neg' ? a.d - b.d : WT_TOP_MODE === 'pos' ? b.d - a.d : Math.abs(b.d) - Math.abs(a.d)).slice(0, TOP_N);
        const maxAbs = Math.max(EPS, ...top.map((x) => Math.abs(x.d)));
        $id('wtTopNote').textContent = '중량 변경 있는 호기 ' + fmt(WT_FULL.filter((x) => Math.abs(x.d) > EPS).length, 0) + '대 중' +
            (WT_TOP_MODE === 'pos' ? ' BOM 이 무거운' : WT_TOP_MODE === 'neg' ? ' BOM 이 가벼운' : '') + ' 상위 ' + top.length + '대 · 무게를 모두 확인한 호기 기준';
        $id('wtTop').innerHTML = top.length ? top.map((x, i) => {
            const r = x.r, pct = x.s.w ? x.d / x.s.w * 100 : null, w = Math.abs(x.d) / maxAbs * 50;
            const drv = weightDrivers(r).slice(0, 2);
            return '<li tabindex="0" data-i="' + i + '">' +
                '<span class="gv-top-rank' + (i < 3 ? ' gv-top-rank-hi' : '') + '">' + (i + 1) + '</span>' +
                '<div class="gv-top-id"><b>' + esc(r.productNo) + '</b>' + (r.mod ? '<span class="gv-modtag">수정</span>' : '') +
                    '<span>' + esc(r.atyp || '-') + ' · ' + esc(r.brand || '-') + ' · ' + esc(r.date) + (r.simAsOf ? ' · PID ' + esc(r.simAsOf) : '') + '</span></div>' +
                '<div class="gv-top-bar" aria-hidden="true"><i class="' + (x.d > 0 ? 'gv-top-pos' : 'gv-top-neg') + '" style="width:' + w.toFixed(1) + '%"></i></div>' +
                '<div class="gv-top-w"><span>시뮬 ' + fmt(x.s.w, 2) + ' → BOM <b>' + fmt(x.b.w, 2) + '</b> kg</span>' +
                    '<strong class="' + (x.d > 0 ? 'gv-down' : 'gv-up') + '">' + signed(x.d, 2) + ' kg' + (pct == null ? '' : ' <small>(' + signed(pct, 1) + '%)</small>') + '</strong></div>' +
                '<div class="gv-top-drv">' + (drv.length ? drv.map((d) =>
                    '<span title="' + esc(d.pn + '\n시뮬 ' + fmt(d.sq, 3) + ' → BOM ' + fmt(d.bq, 3) + ' (' + signed(d.dq, 3) + ')\n단위중량 ' + fmt(d.kg, 3) + ' kg (' + d.src + ')\n중량 영향 ' + signed(d.dw, 3) + ' kg') + '">' +
                    '<b>' + esc(d.pn) + '</b> ' + signed(d.dq, 3) + '개 × ' + fmt(d.kg, 2) + 'kg = <em class="' + (d.dw > 0 ? 'gv-down' : 'gv-up') + '">' + signed(d.dw, 2) + '</em></span>').join('')
                    : '<span style="color:var(--ink-3);">-</span>') + '</div></li>';
        }).join('') : '<li class="gv-ok-note" style="display:block;">' + (WT_FULL.length ? '해당하는 호기가 없습니다' : '무게를 모두 확인한 호기가 없습니다 — 추출 규칙을 확인하세요') + '</li>';
        const list = $id('wtTop');
        list.onclick = (e) => { const li = e.target.closest('li[data-i]'); if (!li) return; const r = top[+li.dataset.i].r; openSel((+li.dataset.i + 1) + '위 · 호기 ' + r.productNo, [r]); };
        list.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('li[data-i]')) e.target.click(); };
        $id('wtTopCsv').onclick = () => {
            const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
            const head = ['순위', '호기', '버전', '기종', '브랜드', '수정일', '시뮬 총중량(kg)', 'BOM 총중량(kg)', '중량 변경(kg, BOM-시뮬)', '변경(%)', '주요 원인 자재'];
            const lines = [head.map(cell).join(',')].concat(top.map((x, i) => [i + 1, x.r.productNo, x.r.version, x.r.atyp, x.r.brand, x.r.date, x.s.w, x.b.w, x.d,
                x.s.w ? round(x.d / x.s.w * 100) : '', weightDrivers(x.r).slice(0, 3).map((d) => d.pn + ' ' + signed(d.dq, 3) + '×' + d.kg + 'kg=' + signed(d.dw, 3)).join(' ; ')].map(cell).join(',')));
            const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
            const el = document.createElement('a');
            el.href = URL.createObjectURL(blob);
            el.download = '중량변경_TOP' + TOP_N + '_' + (P.cond.block || '') + '.csv';
            document.body.appendChild(el); el.click(); el.remove();
            setTimeout(() => URL.revokeObjectURL(el.href), 1000);
        };
    }
    bindSeg('wtTopMode', (v) => { WT_TOP_MODE = v; renderWeightTop(); });

    /* 자재별 중량 : 현재 BOM 에 수배된 자재 vs 시뮬이 고른 자재 (단위중량 · 사용 호기 · 수량 · 중량 합) */
    let WT_PARTS = [];
    function renderWeightParts(rows) {
        const m = new Map();
        const get = (pn, x) => { let s = m.get(pn); if (!s) { s = { pn, name: '', spec: '', size: '', bN: 0, bQ: 0, sN: 0, sQ: 0, keys: new Set() }; m.set(pn, s); }
                                 if (!s.name) s.name = x.name || nameOf(pn); if (!s.spec) s.spec = x.spec || specOf(pn); if (!s.size) s.size = x.size || sizeOf(pn); return s; };
        rows.forEach((r) => {
            r.parts.filter((x) => round(x.qty) !== 0).forEach((x) => { const s = get(x.pn, x); s.bN++; s.bQ += x.qty; s.keys.add(keyOfRow(r)); });
            (r.simParts || []).filter((x) => round(x.qty) !== 0).forEach((x) => { const s = get(x.pn, x); s.sN++; s.sQ += x.qty; s.keys.add(keyOfRow(r)); });
        });
        WT_PARTS = Array.from(m.values()).map((s) => {
            const pw = partWeight(s.spec, s.size), kg = pw.kg;
            return Object.assign(s, { kg, src: pw.src, bW: kg == null ? null : round(kg * s.bQ), sW: kg == null ? null : round(kg * s.sQ), dW: kg == null ? null : round(kg * (s.bQ - s.sQ)) });   // BOM − 시뮬
        }).sort((a, b) => Math.abs(b.dW || 0) - Math.abs(a.dW || 0) || (b.bN + b.sN) - (a.bN + a.sN));
        $id('wtPartsNote').textContent = fmt(WT_PARTS.length, 0) + '개 자재 · 중량 변경(BOM − 시뮬) 큰 순';
        const onlyB = (s) => s.bN && !s.sN, onlyS = (s) => s.sN && !s.bN;
        $id('wtParts').innerHTML = WT_PARTS.length ? WT_PARTS.map((s, i) =>
            '<tr class="gv-click" data-i="' + i + '" tabindex="0"><td class="gv-mono"><b>' + esc(s.pn) + '</b>' +
            (onlyB(s) ? ' <span class="gv-st gv-st-err">BOM 에만</span>' : onlyS(s) ? ' <span class="gv-st gv-st-diff">시뮬에만</span>' : '') + '</td>' +
            '<td>' + esc(s.name) + '</td><td>' + (s.spec ? esc(s.spec) : '<span style="color:var(--ink-3);">(SPEC 없음)</span>') + '</td>' +
            '<td>' + (s.size ? esc(s.size) : '<span style="color:var(--ink-3);">-</span>') + '</td>' +
            '<td class="gv-num">' + (s.kg == null ? '<span class="gv-st gv-st-err">추출 못함</span>' : '<b>' + fmt(s.kg, 3) + '</b>' + (s.src === 'SIZE' ? ' <span class="gv-src-size">SIZE</span>' : '')) + '</td>' +
            '<td class="gv-num">' + fmt(s.sN, 0) + '</td><td class="gv-num">' + fmt(round(s.sQ), 3) + '</td><td class="gv-num"><b>' + (s.sW == null ? '-' : fmt(s.sW, 2)) + '</b></td>' +
            '<td class="gv-num">' + fmt(s.bN, 0) + '</td><td class="gv-num">' + fmt(round(s.bQ), 3) + '</td><td class="gv-num"><b>' + (s.bW == null ? '-' : fmt(s.bW, 2)) + '</b></td>' +
            '<td class="gv-num">' + (s.dW == null ? '' : '<b class="' + (s.dW > EPS ? 'gv-down' : s.dW < -EPS ? 'gv-up' : '') + '">' + signed(s.dW, 2) + '</b>') + '</td></tr>').join('')
            : '<tr><td colspan="12" class="gv-ok-note">자재가 없습니다</td></tr>';
        const tb = $id('wtParts');
        tb.onclick = (e) => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const s = WT_PARTS[+tr.dataset.i];
            openSel('자재 ' + s.pn + (s.spec ? ' (' + s.spec + ')' : '') + ' 사용 호기', ROWS.filter((r) => s.keys.has(keyOfRow(r)))); };
        tb.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('tr[data-i]')) e.target.click(); };
    }
    $id('wtPartsCsv').addEventListener('click', () => {
        const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = ['자재번호', '자재명', 'SPEC', 'SIZE', '단위중량(kg)', '중량 출처', '시뮬 사용 호기', '시뮬 수량 합', '시뮬 중량 합(kg)', 'BOM 사용 호기', 'BOM 수량 합', 'BOM 중량 합(kg)', '중량 변경(kg, BOM-시뮬)'];
        const lines = [head.map(cell).join(',')].concat(WT_PARTS.map((s) => [s.pn, s.name, s.spec, s.size, s.kg, s.src, s.sN, round(s.sQ), s.sW, s.bN, round(s.bQ), s.bW, s.dW].map(cell).join(',')));
        const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const el = document.createElement('a');
        el.href = URL.createObjectURL(blob);
        el.download = '자재별중량_' + (P.cond.block || '') + '.csv';
        document.body.appendChild(el); el.click(); el.remove();
        setTimeout(() => URL.revokeObjectURL(el.href), 1000);
    });

    /* 추출 규칙 변경 */
    function applyWeightRule(v) {
        if (v) {
            try { new RegExp(v, 'i'); } catch (e) { alert('정규식이 올바르지 않습니다 : ' + e.message); return; }
            if (!/\((?!\?)/.test(v)) { alert('무게 숫자를 괄호로 묶어 주세요. 예) WT\\s*=\\s*([\\d.]+)'); return; }
            localStorage.setItem(WEIGHT_KEY, v);
        } else {
            localStorage.removeItem(WEIGHT_KEY);
        }
        $id('wtRule').value = v;
        ['sim', 'asof'].forEach((t) => dirty.add(t));
        renderTab(TAB);
        if (SEL) openSel(SEL.title, SEL.rows, true);
    }
    $id('wtApply').addEventListener('click', () => applyWeightRule($id('wtRule').value.trim()));
    $id('wtRule').addEventListener('keydown', (e) => { if (e.key === 'Enter') applyWeightRule($id('wtRule').value.trim()); });
    $id('wtReset').addEventListener('click', () => applyWeightRule(''));

    const partsText = (list) => (list || []).filter((x) => round(x.qty) !== 0).map((x) => { const s = x.spec || specOf(x.pn); return x.pn + (s ? '(' + s + ')' : '') + '×' + x.qty; }).join(' ; ');

    /* ═════════════ PID 시점 비교 (호기 수정일 vs 최신) ═════════════
       같은 호기를 asOfDate=수정일 / 최신 PID 로 각각 /simulateup/calcBlockQty 실행해 수량 · 자재(PICK)를 비교한다.
       분석 화면에서 이미 계산한 시점의 결과는 재사용하고, 이 화면에서 계산한 결과는 [다시 불러오기] 를 해도 유지 */
    const CMP_CACHE = new Map();             // productNo|version → { mod, latest }
    const CMP = { running: false, stop: false, req: 0 };
    const keyOfRow = (r) => r.productNo + '|' + r.version;
    function seedCmp(r) {
        const k = keyOfRow(r);
        const c = CMP_CACHE.get(k) || { mod: null, latest: null };
        if (hasSim(r) && r.simState !== 'err' && r.simParts) {
            const res = { qty: r.simQty, parts: r.simParts.map((x) => ({ pn: x.pn, qty: x.qty })), err: '', ver: null };
            if (r.modDate && r.simAsOf === r.modDate && !c.mod) c.mod = res;
            if (r.simAsOf === '' && !c.latest) c.latest = res;
        }
        CMP_CACHE.set(k, c);
        r.cmp = c;
    }
    function toCmpRes(json) {
        const runs = (json.runs || []).filter((run) => String(run.pickValue == null ? '' : run.pickValue).trim());
        const parts = new Map(), errs = [];
        let qty = 0;
        runs.forEach((run) => {
            if (run.error) { errs.push((run.pick || '') + ' : ' + run.error); return; }
            const m = run.resultMap || {}, key = Object.keys(m).find((k) => k.toUpperCase() === 'QTY');
            const q = key ? (Number(String(m[key]).replace(/,/g, '')) || 0) : 0, pn = String(run.pickValue).trim();
            qty += q; parts.set(pn, (parts.get(pn) || 0) + q);
        });
        const av = json.asOfVersions && json.blockPid && json.asOfVersions[json.blockPid];
        return { qty: round(qty), parts: Array.from(parts.entries()).map(([pn, q]) => ({ pn, qty: round(q) })), err: errs.join('\n'),
                 warn: (json.warnings || []).join('\n'), ver: av && av.version != null ? av.version : (json.runVersion != null ? json.runVersion : null) };
    }
    async function fetchCmp(r, asOf) {
        const qs = new URLSearchParams({ project: r.productNo, pid: P.cond.block });
        if (asOf) qs.set('asOfDate', asOf);
        const res = await fetch(SIM_API + '?' + qs, { headers: { Accept: 'application/json' } });
        let json = null;
        try { json = await res.json(); } catch (e) { /* JSON 아님 */ }
        if (!res.ok || !json || json.error) throw new Error((json && json.error) || ('HTTP ' + res.status));
        return toCmpRes(json);
    }
    /* 비교 대상 : 필터 범위 중 수정일이 있는 호기 (수정일이 없으면 두 시점이 같다) */
    const cmpTargets = () => ROWS.filter((r) => r.modDate);
    const cmpNeed = (r) => (r.cmp.mod ? 0 : 1) + (r.cmp.latest ? 0 : 1);
    const sigOf = (res) => res.parts.filter((x) => round(x.qty) !== 0).map((x) => x.pn + '=' + round(x.qty)).sort().join('|');
    function cmpOf(r) {
        const a = r.cmp && r.cmp.mod, b = r.cmp && r.cmp.latest;
        if (!a || !b) return null;
        if (a.err || b.err) return { kind: 'err', label: '계산 오류', same: false, dq: null };
        const pa = new Set(a.parts.filter((x) => round(x.qty) !== 0).map((x) => x.pn)), pb = new Set(b.parts.filter((x) => round(x.qty) !== 0).map((x) => x.pn));
        const partsChanged = [...pa].some((x) => !pb.has(x)) || [...pb].some((x) => !pa.has(x));
        const same = Math.abs(a.qty - b.qty) < EPS && sigOf(a) === sigOf(b);
        const okA = Math.abs(a.qty - r.qty) < EPS, okB = Math.abs(b.qty - r.qty) < EPS;
        let kind, label;
        if (same) { kind = okA ? 'same-ok' : 'same-ng'; label = okA ? '동일 · BOM 일치' : '동일 · BOM 불일치'; }
        else if (okA && !okB) { kind = 'drift'; label = '수정 후 PID 변경으로 달라짐'; }
        else if (!okA && okB) { kind = 'fixed'; label = '최신 PID 가 BOM 과 일치'; }
        else if (okA && okB) { kind = 'parts'; label = '수량 같고 자재만 바뀜'; }
        else { kind = 'both-ng'; label = '두 시점 모두 BOM 불일치'; }
        return { kind, label, same, partsChanged, dq: round(b.qty - a.qty), okA, okB };
    }
    const KIND_CLS = { 'same-ok': 'gv-st-ok', 'same-ng': 'gv-st-err', drift: 'gv-st-diff', fixed: 'gv-st-ok', parts: 'gv-st-err', 'both-ng': 'gv-st-diff', err: 'gv-st-err' };

    function updateCmpButton() {
        const t = cmpTargets(), need = t.filter((r) => cmpNeed(r) > 0);
        if (!CMP.running) $id('cmpRunLabel').textContent = need.length ? '비교 계산 (' + fmt(need.length, 0) + '대)' : '비교 계산 완료';
        $id('cmpRun').disabled = CMP.running || !need.length;
        $id('cmpScope').textContent = '대상 ' + fmt(t.length, 0) + '대 (필터 범위 중 수정일 있는 호기) · 계산 필요 ' + fmt(need.length, 0) + '대 · 실행 ' + fmt(sum(need.map(cmpNeed)), 0) + '회';
    }
    async function runCmp() {
        if (CMP.running || !P) return;
        const jobs = [];
        cmpTargets().forEach((r) => { if (!r.cmp.mod) jobs.push({ r, mode: 'mod' }); if (!r.cmp.latest) jobs.push({ r, mode: 'latest' }); });
        if (!jobs.length) return;
        const hogi = new Set(jobs.map((j) => keyOfRow(j.r))).size;
        if (hogi > CMP_CONFIRM_OVER && !confirm(fmt(hogi, 0) + '대 호기를 PID 시뮬레이터로 ' + fmt(jobs.length, 0) + '회 계산합니다.\n시간이 꽤 걸릴 수 있습니다. 계속할까요?')) return;
        const req = ++CMP.req;
        CMP.running = true; CMP.stop = false;
        $id('cmpStop').classList.remove('gv-hide');
        $id('cmpRunLabel').textContent = '계산 중…';
        updateCmpButton();
        $id('cmpProgress').classList.remove('gv-hide');
        const started = performance.now();
        let done = 0;
        const prog = (label) => { $id('cmpBar').style.width = Math.round(done / jobs.length * 100) + '%'; $id('cmpProgressText').textContent = label || (fmt(done, 0) + ' / ' + fmt(jobs.length, 0) + '회 계산'); };
        prog();
        const queue = jobs.slice();
        async function worker() {
            while (queue.length && !CMP.stop && req === CMP.req) {
                const { r, mode } = queue.shift();
                try { r.cmp[mode] = await fetchCmp(r, mode === 'mod' ? r.modDate : ''); }
                catch (e) { r.cmp[mode] = { qty: null, parts: [], err: e.message, ver: null }; }
                requestPartInfo(r.cmp[mode].parts.map((x) => x.pn));
                done++; prog(); scheduleCmpRender();
            }
        }
        await Promise.all(Array.from({ length: Math.min(CMP_CONCURRENCY, jobs.length) }, worker));
        if (req !== CMP.req) return;
        CMP.running = false;
        $id('cmpStop').classList.add('gv-hide');
        prog((queue.length ? '중지 · ' : '완료 · ') + fmt(done, 0) + ' / ' + fmt(jobs.length, 0) + '회 · ' + ((performance.now() - started) / 1000).toFixed(1) + '초');
        scheduleCmpRender();
    }
    $id('cmpRun').addEventListener('click', runCmp);
    $id('cmpStop').addEventListener('click', () => { CMP.stop = true; $id('cmpProgressText').textContent = '진행 중인 계산을 마치고 멈춥니다…'; });
    $id('cmpDiffOnly').addEventListener('change', () => renderCmpTable());

    let cmpRaf = 0;
    function scheduleCmpRender() {
        if (cmpRaf) return;
        cmpRaf = requestAnimationFrame(() => { cmpRaf = 0; if (TAB === 'asof') renderAsOf(); else { dirty.add('asof'); updateCmpButton(); } });
    }

    function renderAsOf() {
        updateCmpButton();
        const rows = cmpTargets().filter((r) => cmpOf(r));
        $id('cmpBody').classList.toggle('gv-hide', !rows.length);
        $id('cmpGuide').classList.toggle('gv-hide', !!rows.length);
        if (!rows.length) return;
        const cs = rows.map((r) => ({ r, c: cmpOf(r) }));
        const ok = cs.filter((x) => x.c.kind !== 'err');
        const same = ok.filter((x) => x.c.same).length, changed = ok.length - same, partsCh = ok.filter((x) => x.c.partsChanged).length;
        const rateA = ok.length ? ok.filter((x) => x.c.okA).length / ok.length * 100 : null, rateB = ok.length ? ok.filter((x) => x.c.okB).length / ok.length * 100 : null;
        const kp = [
            ['비교 완료', fmt(cs.length, 0), '대', '두 시점 모두 계산된 호기'],
            ['결과 달라짐', fmt(changed, 0), '대', fmt(ok.length ? changed / ok.length * 100 : 0, 1) + '% · 수량 또는 자재'],
            ['자재(PICK) 바뀜', fmt(partsCh, 0), '대', '고른 자재번호가 달라진 호기'],
            ['BOM 일치율 · 수정일 시점', fmt(rateA, 1), '%', '설계 당시 PID 기준'],
            ['BOM 일치율 · 최신', fmt(rateB, 1), '%', rateA != null && rateB != null ? '수정일 시점 대비 ' + signed(rateB - rateA, 1) + '%p' : ''],
            ['오류', fmt(cs.length - ok.length, 0), '대', '한쪽이라도 계산 실패']
        ];
        $id('cmpKpis').innerHTML = kp.map((k) => '<div><p>' + k[0] + '</p><p class="gv-kv">' + k[1] + '<small>' + k[2] + '</small></p><p class="gv-ks">' + esc(k[3]) + '</p></div>').join('');

        /* 시점별 BOM 일치 */
        const pick = (fn) => ok.filter(fn).map((x) => x.r);
        const groups = [[pick((x) => x.c.okA), pick((x) => !x.c.okA)], [pick((x) => x.c.okB), pick((x) => !x.c.okB)]];
        draw('cmpMatch', {
            chart: { type: 'column' },
            xAxis: { categories: ['BOM 일치', 'BOM 불일치'] },
            yAxis: { title: { text: '호기 (대)' }, allowDecimals: false },
            legend: { align: 'left', verticalAlign: 'top' },
            tooltip: { shared: true, valueDecimals: 0, valueSuffix: ' 대' },
            plotOptions: { column: { borderWidth: 0, borderRadius: 4, cursor: 'pointer', dataLabels: { enabled: true, style: { color: css('--ink'), textOutline: 'none', fontSize: '11px' } },
                point: { events: { click: function () { openSel(this.series.name + ' · ' + this.category, groups[this.series.index][this.index]); } } } } },
            series: [
                { name: '호기 수정일 시점', color: css('--violet'), data: groups[0].map((a) => a.length) },
                { name: '최신 PID', color: css('--accent'), data: groups[1].map((a) => a.length) }
            ]
        });

        /* 시점 전환 매트릭스 (수정일 시점 → 최신) */
        const cell = (a, b) => ok.filter((x) => x.c.okA === a && x.c.okB === b).map((x) => x.r);
        const M = [[cell(true, true), cell(true, false)], [cell(false, true), cell(false, false)]];
        const mx = Math.max(1, ...M.flat().map((a) => a.length));
        const desc = [['계속 일치', '수정 후 PID 변경으로 어긋남'], ['최신 PID 에서 일치하게 됨', '계속 불일치']];
        const tone = [['--green', '--danger'], ['--accent', '--amber']];
        $id('cmpMatrix').innerHTML = '<table class="gv-matrix"><thead><tr><th></th><th>최신 · BOM 일치</th><th>최신 · BOM 불일치</th></tr></thead><tbody>' +
            [0, 1].map((i) => '<tr><th>수정일 시점 · ' + (i ? 'BOM 불일치' : 'BOM 일치') + '</th>' + [0, 1].map((j) =>
                '<td data-i="' + i + '" data-j="' + j + '" tabindex="0" style="--c: var(' + tone[i][j] + '); --p:' + Math.round(8 + M[i][j].length / mx * 30) + '%;"><b>' +
                fmt(M[i][j].length, 0) + '<small>대</small></b><span>' + desc[i][j] + '</span></td>').join('') + '</tr>').join('') +
            '</tbody></table>';
        $id('cmpMatrix').onclick = (e) => { const td = e.target.closest('td[data-i]'); if (!td) return; const i = +td.dataset.i, j = +td.dataset.j; openSel('시점 전환 · ' + desc[i][j], M[i][j]); };
        $id('cmpMatrix').onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('td[data-i]')) e.target.click(); };

        /* 수정월별 : 수정일이 오래될수록 PID 변경 영향이 큰지 */
        const mm = groupMap(ok, (x) => x.r.modDate.slice(0, 7)), mk = sortedKeys(mm);
        draw('cmpMonth', {
            xAxis: { categories: mk },
            yAxis: [{ title: { text: '결과 달라진 비율' }, max: 100, min: 0, labels: { format: '{value}%' } }, { title: { text: '비교 호기' }, opposite: true, allowDecimals: false, gridLineWidth: 0 }],
            tooltip: { shared: true },
            legend: { align: 'left', verticalAlign: 'top' },
            series: [
                { type: 'column', name: '비교 호기', yAxis: 1, data: mk.map((k) => mm.get(k).length), color: alpha(css('--accent'), .22), borderWidth: 0, borderRadius: 3,
                  tooltip: { valueDecimals: 0, valueSuffix: ' 대' }, cursor: 'pointer',
                  point: { events: { click: function () { openSel(this.category + ' 수정 호기 (시점 비교)', mm.get(this.category).map((x) => x.r)); } } } },
                { type: 'line', name: '결과 달라진 비율', data: mk.map((k) => round(mm.get(k).filter((x) => !x.c.same).length / mm.get(k).length * 100)),
                  color: css('--danger'), lineWidth: 2.4, marker: { radius: 3.5 }, tooltip: { valueSuffix: '%', valueDecimals: 1 } }
            ]
        });
        renderCmpTable();
    }
    function verCell(res) { return res && res.ver != null ? ' <span class="gv-ver">v' + esc(res.ver) + '</span>' : ''; }
    function renderCmpTable() {
        const diffOnly = $id('cmpDiffOnly').checked;
        const ORDER = { drift: 0, fixed: 1, parts: 2, 'both-ng': 3, err: 4, 'same-ng': 5, 'same-ok': 6 };
        const rows = cmpTargets().map((r) => ({ r, c: cmpOf(r) })).filter((x) => x.c && (!diffOnly || !x.c.same))
            .sort((a, b) => ORDER[a.c.kind] - ORDER[b.c.kind] || Math.abs(b.c.dq || 0) - Math.abs(a.c.dq || 0) || (a.r.modDate < b.r.modDate ? -1 : 1));
        $id('cmpNote').textContent = fmt(rows.length, 0) + '대' + (rows.length > CMP_TABLE_LIMIT ? ' · 상위 ' + CMP_TABLE_LIMIT + '행 (전체는 CSV)' : '');
        const q = (res, ok) => res.err ? '<span class="gv-st gv-st-err" title="' + esc(res.err) + '">오류</span>' : '<b class="' + (ok ? 'gv-up' : 'gv-down') + '">' + fmt(res.qty, 3) + '</b>' + weightLine(res.parts);
        $id('cmpTbody').innerHTML = rows.length ? rows.slice(0, CMP_TABLE_LIMIT).map(({ r, c }) => {
            const a = r.cmp.mod, b = r.cmp.latest;
            return '<tr><td class="gv-mono"><b>' + esc(r.productNo) + '</b></td><td>' + esc(r.atyp) + '</td><td class="gv-mono">' + esc(r.modDate) + '</td>' +
                '<td class="gv-num"><b>' + fmt(r.qty, 3) + '</b>' + weightLine(r.parts) + '</td><td class="gv-spart-cell">' + partChips(r.parts, null) + '</td>' +
                '<td class="gv-num">' + q(a, c.okA) + verCell(a) + '</td><td class="gv-spart-cell">' + (a.err ? '' : partChips(a.parts, r)) + '</td>' +
                '<td class="gv-num">' + q(b, c.okB) + verCell(b) + '</td><td class="gv-spart-cell">' + (b.err ? '' : partChips(b.parts, r)) + '</td>' +
                '<td class="gv-num">' + (c.dq == null ? '' : signed(c.dq, 3)) + '</td><td><span class="gv-st ' + KIND_CLS[c.kind] + '">' + esc(c.label) + '</span></td></tr>';
        }).join('') : '<tr><td colspan="11" class="gv-ok-note">' + (diffOnly ? '두 시점의 결과가 모두 같습니다' : '비교한 호기가 없습니다') + '</td></tr>';
    }
    $id('cmpCsv').addEventListener('click', () => {
        const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = ['호기', '버전', '기종', '수정일', 'BOM 수량', 'BOM 자재', '수정일 시점 수량', '수정일 시점 자재', '수정일 시점 블럭PID버전', '최신 수량', '최신 자재', '최신 블럭PID버전', '차이(최신-수정일)', 'BOM 총중량(kg)', '수정일 시점 총중량(kg)', '최신 총중량(kg)', '판정', '오류'];
        const lines = [head.map(cell).join(',')].concat(cmpTargets().filter((r) => cmpOf(r)).map((r) => {
            const a = r.cmp.mod, b = r.cmp.latest, c = cmpOf(r);
            return [r.productNo, r.version, r.atyp, r.modDate, r.qty, partsText(r.parts), a.qty, partsText(a.parts), a.ver, b.qty, partsText(b.parts), b.ver, c.dq, weighList(r.parts).w, a.err ? '' : weighList(a.parts).w, b.err ? '' : weighList(b.parts).w, c.label,
                    [a.err, b.err].filter(Boolean).join(' / ')].map(cell).join(',');
        }));
        const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const el = document.createElement('a');
        el.href = URL.createObjectURL(blob);
        el.download = 'PID시점비교_' + (P.cond.block || '') + '.csv';
        document.body.appendChild(el); el.click(); el.remove();
        setTimeout(() => URL.revokeObjectURL(el.href), 1000);
    });

    /* ═════════════ 시작 ═════════════ */
    /* ── 파일 쓰기 (분석 화면 analyzeOneBlock.js 와 같은 코드) ── */
    function saveBlob(blob, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    }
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
    /* ═════════════ 내보내기 (CSV · Excel) : 지금 필터 범위의 분석 결과 전부 ═════════════
       시트 = { name, head?, rows, widths, filter } · rows 원소는 배열 또는 { s: 스타일, v: 배열 } (1 머리글 · 2 제목 · 3 구역 제목) */
    function gvExportSheets() {
        const rows = ROWS.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || (a.productNo < b.productNo ? -1 : 1));
        const num = (v) => (v == null || v === '' || isNaN(v)) ? '' : round(+v);
        const pList = (list) => (list || []).filter((x) => round(x.qty) !== 0).map((x) => x.pn + ' ×' + round(x.qty)).join(', ');
        const st = (r) => hasSim(r) ? ({ ok: '일치', diff: '불일치', err: '오류' })[r.simState] : '';
        const zTag = (z) => z == null || isNaN(z) ? '' : z >= 2 ? '과다' : z <= -2 ? '과소' : '정상';
        const T = (t) => ({ s: 3, v: [t] });
        const sims = rows.filter(hasSim);
        const W = sims.filter((r) => r.simParts && r.simState !== 'err').map((r) => {
            const b = weighList(r.parts), s = weighList(r.simParts);
            return { r, b, s, d: round(b.w - s.w), full: !b.miss.length && !s.miss.length };
        });
        const full = W.filter((x) => x.full);
        const wOf = new Map(W.map((x) => [keyOfRow(x.r), x]));
        const ss = round(sum(full.map((x) => x.s.w))), sb = round(sum(full.map((x) => x.b.w)));
        const cnt = { ok: 0, diff: 0, err: 0 };
        sims.forEach((r) => { cnt[r.simState]++; });
        const judged = cnt.ok + cnt.diff;
        const d = describe(rows.map((r) => r.qty));
        const c = P.cond || {};
        const fl = [['년도', F.year], ['브랜드', F.brand], ['기종', F.atyp], ['기계담당자', F.owner], ['수량 최소', F.min], ['수량 최대', F.max],
                    ['자재 수정', F.mod === 'mod' ? '수정 호기만' : F.mod === 'none' ? '수정 없는 호기' : '']].filter((x) => x[1] !== '' && x[1] != null);
        const cmpRows = cmpTargets().map((r) => ({ r, k: cmpOf(r) }));
        const cmpDone = cmpRows.filter((x) => x.k);
        const kindN = (k) => cmpDone.filter((x) => x.k.kind === k).length;

        /* 1. 요약 */
        const summary = [
            { s: 2, v: ['블럭 수량 시각화 분석 결과'] }, [],
            T('조회 조건'),
            ['블럭번호', c.block || ''], ['기간', (c.from || '') + ' ~ ' + (c.to || '')], ['분석 화면 조건', [c.status, c.brand, c.atyp].filter(Boolean).join(' · ') || '-'],
            ['시뮬 PID 시점', c.simAsOfMode === 'latest' ? '최신 PID' : '호기 수정일 시점'],
            ['데이터 출처', P.src || ''], ['적용 필터', fl.length ? fl.map((x) => x[0] + ' = ' + x[1]).join(' · ') : '없음 (전체)'],
            ['비교 기준', '시뮬 = 기준 · BOM 변경 = 현 BOM − 시뮬 (＋ = BOM 이 많음 / 무거움)'],
            ['무게 추출 규칙', localStorage.getItem(WEIGHT_KEY) ? '사용자 정규식 : ' + localStorage.getItem(WEIGHT_KEY) : '기본 규칙 (SPEC 에서, 없으면 SIZE 에서)'],
            ['내보낸 시각', new Date().toLocaleString('ko-KR')], [],
            T('수량 통계 (BOM)'),
            ['호기 수', rows.length], ['전체 호기 중', ALL.length], ['수정 호기', rows.filter((r) => r.mod).length],
            ['평균', num(d.mean)], ['표준편차', num(d.sd)], ['변동계수(%)', num(d.cv)], ['최소', num(d.min)], ['P10', num(d.p10)], ['P25', num(d.p25)],
            ['중앙값', num(d.med)], ['P75', num(d.p75)], ['P90', num(d.p90)], ['최대', num(d.max)], ['최빈값', d.mode == null ? '' : d.mode + ' (' + d.modeN + '대)'], [],
            T('시뮬 → BOM 비교'),
            ['비교 호기', sims.length], ['일치', cnt.ok], ['불일치', cnt.diff], ['오류', cnt.err], ['일치율(%)', judged ? round(cnt.ok / judged * 100) : ''],
            ['BOM 이 많음 (호기)', sims.filter((r) => r.bomDev > 0).length], ['BOM 이 적음 (호기)', sims.filter((r) => r.bomDev < 0).length],
            ['평균 BOM 변경', num(mean(sims.filter((r) => r.bomDev != null).map((r) => r.bomDev)))], [],
            T('총중량 비교 (무게를 모두 확인한 호기)'),
            ['중량 비교 호기', full.length], ['무게 미확인 자재가 있어 제외', W.length - full.length],
            ['시뮬 총중량(kg)', ss], ['현 BOM 총중량(kg)', sb], ['총중량 변경(kg)', round(sb - ss)], ['총중량 변경(%)', ss ? round((sb - ss) / ss * 100) : ''],
            ['BOM 이 무거운 호기', full.filter((x) => x.d > EPS).length], ['BOM 이 가벼운 호기', full.filter((x) => x.d < -EPS).length], [],
            T('PID 시점 비교 (수정일 시점 vs 최신 PID)'),
            ['대상 (수정일 있는 호기)', cmpRows.length], ['비교 완료', cmpDone.length],
            ['동일 · BOM 일치', kindN('same-ok')], ['동일 · BOM 불일치', kindN('same-ng')], ['수정 후 PID 변경으로 달라짐', kindN('drift')],
            ['최신 PID 가 BOM 과 일치', kindN('fixed')], ['수량 같고 자재만 바뀜', kindN('parts')], ['두 시점 모두 BOM 불일치', kindN('both-ng')], ['계산 오류', kindN('err')], [],
            T('시트 안내'),
            ['호기 목록', '필터 범위 호기 전부 · BOM / 시뮬 / 총중량 / PID 시점 비교'],
            ['그룹별 통계', '기종 · 브랜드 · 기계담당자별 수량 통계와 시뮬 일치'],
            ['월별 추이', 'BOM 수정월별 수량 통계'],
            ['자재 조합', '같은 자재 조합을 쓰는 호기 묶음'],
            ['자재별 상세', '호기 × 자재 : SPEC · SIZE · 단위중량 · 시뮬 / BOM 수량과 중량'],
            ['자재별 합계', '자재 기준 합산 (시뮬 계산한 호기)'],
            ['중량 변경 순위', '총중량 변경 큰 순 전부 · 원인 자재'],
            ['PID 시점 비교', '수정일 시점과 최신 PID 결과 (계산한 호기)']
        ];

        /* 2. 호기 목록 */
        const hoHead = ['호기', '버전', '년도', '월', '브랜드', '기종', 'BOM 수정일', '수정 여부', 'BOM 수량', 'BOM 자재 (×수량)', '기종 내 편차(σ)', '구분', '기계담당자',
            '시뮬 결과', 'PID 기준일', '시뮬 수량', 'BOM 변경(BOM-시뮬)', '시뮬 자재 (×수량)', '시뮬 총중량(kg)', 'BOM 총중량(kg)', '총중량 변경(kg)', '무게 미확인 자재',
            '수정일 시점 수량', '최신 PID 수량', 'PID 시점 판정'];
        const ho = rows.map((r) => {
            const w = wOf.get(keyOfRow(r)), bw = weighList(r.parts), k = cmpOf(r);
            const miss = Array.from(new Set(bw.miss.concat(w ? w.s.miss : [])));
            return [r.productNo, r.version, r.year, r.ym, r.brand, r.atyp, r.date, r.mod ? 'Y' : '', num(r.qty), pList(r.parts), num(r.z), zTag(r.z), r.owner || '',
                st(r), hasSim(r) ? asOfText(r) : '', num(r.simQty), num(r.bomDev), hasSim(r) ? pList(r.simParts) : '',
                w ? w.s.w : '', bw.w, w ? w.d : '', miss.join(', '),
                r.cmp && r.cmp.mod && !r.cmp.mod.err ? r.cmp.mod.qty : '', r.cmp && r.cmp.latest && !r.cmp.latest.err ? r.cmp.latest.qty : '', k ? k.label : ''];
        });

        /* 3. 그룹별 통계 */
        const grHead = ['구분', '값', '호기', '평균 수량', '표준편차', '최소', '중앙값', '최대', '수정 호기', '시뮬 비교', '일치', '불일치', '오류', '일치율(%)', '평균 BOM 변경', '총중량 변경 합(kg)'];
        const gr = [];
        [['기종', DIM.atyp], ['브랜드', DIM.brand], ['기계담당자', DIM.owner]].forEach(([nm, fn]) => {
            Array.from(groupMap(rows, fn).entries()).sort((a, b) => b[1].length - a[1].length).forEach(([k, a]) => {
                const dd = describe(a.map((r) => r.qty)), s = a.filter(hasSim), o = s.filter((r) => r.simState === 'ok').length, x = s.filter((r) => r.simState === 'diff').length;
                const fw = a.map((r) => wOf.get(keyOfRow(r))).filter((v) => v && v.full);
                gr.push([nm, k, a.length, num(dd.mean), num(dd.sd), dd.min, num(dd.med), dd.max, a.filter((r) => r.mod).length, s.length, o, x, s.length - o - x,
                    o + x ? round(o / (o + x) * 100) : '', num(mean(s.filter((r) => r.bomDev != null).map((r) => r.bomDev))), fw.length ? round(sum(fw.map((v) => v.d))) : '']);
            });
        });

        /* 4. 월별 추이 */
        const moHead = ['월', '호기', '평균 수량', '표준편차', '최소', '중앙값', '최대', '수정 호기', '시뮬 비교', '일치율(%)'];
        const mm = groupMap(rows, (r) => r.ym || null);
        const mo = sortedKeys(mm).map((k) => {
            const a = mm.get(k), dd = describe(a.map((r) => r.qty)), s = a.filter(hasSim), o = s.filter((r) => r.simState === 'ok').length, x = s.filter((r) => r.simState === 'diff').length;
            return [k, a.length, num(dd.mean), num(dd.sd), dd.min, num(dd.med), dd.max, a.filter((r) => r.mod).length, s.length, o + x ? round(o / (o + x) * 100) : ''];
        });

        /* 5. 자재 조합 */
        const coHead = ['자재 조합', '호기', '비율(%)', '평균 수량', '최소', '최대', '수정 호기', '호기 (최대 20)'];
        const co = Array.from(groupMap(rows, (r) => r.combo).entries()).sort((a, b) => b[1].length - a[1].length).map(([k, a]) => {
            const qs = a.map((r) => r.qty);
            return [k, a.length, rows.length ? round(a.length / rows.length * 100) : '', num(mean(qs)), Math.min(...qs), Math.max(...qs), a.filter((r) => r.mod).length,
                a.slice(0, 20).map((r) => r.productNo).join(', ')];
        });

        /* 6. 자재별 상세 + 7. 자재별 합계 */
        const dtHead = ['호기', '버전', '기종', 'BOM 수정일', '시뮬 결과', '자재번호', '자재명', 'SPEC', 'SIZE', '단위중량(kg)', '중량 출처', '구분', '수량 수정',
            '시뮬 수량', 'BOM 수량', 'BOM 변경(BOM-시뮬)', '시뮬 중량(kg)', 'BOM 중량(kg)', '중량 변경(kg)'];
        const dt = [], agg = new Map();
        rows.forEach((r) => {
            const sim = hasSim(r) && r.simParts ? new Map(r.simParts.map((x) => [x.pn, x])) : null;
            const bom = new Map(r.parts.map((x) => [x.pn, x]));
            const pns = Array.from(new Set(r.parts.map((x) => x.pn).concat(sim ? Array.from(sim.keys()) : [])));
            pns.forEach((pn) => {
                const b = bom.get(pn), s = sim && sim.get(pn), bq = b ? round(b.qty) : 0, sq = sim ? (s ? round(s.qty) : 0) : null;
                if (bq === 0 && !sq) return;
                const spec = (b && b.spec) || (s && s.spec) || specOf(pn), size = (b && b.size) || (s && s.size) || sizeOf(pn), name = (b && b.name) || (s && s.name) || nameOf(pn);
                const pw = partWeight(spec, size), kg = pw.kg;
                const kind = sq == null ? '시뮬 없음' : bq !== 0 && sq !== 0 ? '공통' : sq !== 0 ? '시뮬에만' : 'BOM 에만';
                dt.push([r.productNo, r.version, r.atyp, r.date, st(r), pn, name, spec, size, kg == null ? '' : kg, pw.src || '추출 못함', kind, b && b.mod ? 'Y' : '',
                    sq == null ? '' : sq, bq, sq == null ? '' : round(bq - sq),
                    kg == null || sq == null ? '' : round(kg * sq), kg == null ? '' : round(kg * bq), kg == null || sq == null ? '' : round(kg * (bq - sq))]);
                let a = agg.get(pn);
                if (!a) { a = { pn, name, spec, size, kg, src: pw.src, use: 0, bN: 0, bQ: 0, n: 0, sN: 0, sQ: 0, sbQ: 0, bad: 0 }; agg.set(pn, a); }
                if (bq !== 0) { a.use++; a.bQ += bq; }
                if (sq == null) return;
                a.n++; a.sbQ += bq;
                if (sq !== 0) { a.sN++; a.sQ += sq; }
                if (Math.abs(bq - sq) > EPS) a.bad++;
            });
        });
        const agHead = ['자재번호', '자재명', 'SPEC', 'SIZE', '단위중량(kg)', '중량 출처', 'BOM 사용 호기 (전체)', 'BOM 수량 합 (전체)', '시뮬 비교 호기', '수량 다른 호기',
            '시뮬 사용 호기', '시뮬 수량 합', 'BOM 수량 합 (시뮬 비교 호기)', '시뮬 중량 합(kg)', 'BOM 중량 합(kg)', '중량 변경(kg)'];
        const ag = Array.from(agg.values()).map((a) => Object.assign(a, { dW: a.kg == null || !a.n ? null : round(a.kg * (a.sbQ - a.sQ)) }))
            .sort((x, y) => Math.abs(y.dW || 0) - Math.abs(x.dW || 0) || y.use - x.use)
            .map((a) => [a.pn, a.name, a.spec, a.size, a.kg == null ? '' : a.kg, a.src || '추출 못함', a.use, round(a.bQ), a.n, a.bad, a.sN, round(a.sQ), round(a.sbQ),
                a.kg == null ? '' : round(a.kg * a.sQ), a.kg == null ? '' : round(a.kg * a.sbQ), a.dW == null ? '' : a.dW]);

        /* 8. 중량 변경 순위 */
        const rkHead = ['순위', '호기', '버전', '기종', '브랜드', 'BOM 수정일', '수정 여부', 'PID 기준일', '시뮬 총중량(kg)', 'BOM 총중량(kg)', '중량 변경(kg)', '변경(%)', '방향',
            '원인 자재 1', '원인 자재 2', '원인 자재 3'];
        const rk = full.filter((x) => Math.abs(x.d) > EPS).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).map((x, i) => {
            const drv = weightDrivers(x.r).slice(0, 3).map((v) => v.pn + ' : 시뮬 ' + round(v.sq) + ' → BOM ' + round(v.bq) + ' (' + signed(v.dq, 3) + ') × ' + v.kg + 'kg = ' + signed(v.dw, 3) + 'kg');
            return [i + 1, x.r.productNo, x.r.version, x.r.atyp, x.r.brand, x.r.date, x.r.mod ? 'Y' : '', asOfText(x.r), x.s.w, x.b.w, x.d, x.s.w ? round(x.d / x.s.w * 100) : '',
                x.d > 0 ? 'BOM 이 무거움' : 'BOM 이 가벼움', drv[0] || '', drv[1] || '', drv[2] || ''];
        });

        /* 9. PID 시점 비교 */
        const cpHead = ['호기', '버전', '기종', 'BOM 수정일', 'BOM 수량', 'BOM 자재 (×수량)', '수정일 시점 PID 버전', '수정일 시점 수량', '수정일 시점 자재 (×수량)',
            '최신 PID 버전', '최신 수량', '최신 자재 (×수량)', '수량 변화(최신-수정일)', '자재 바뀜', '판정', '수정일 시점 BOM 일치', '최신 BOM 일치', '오류 · 경고'];
        const cp = cmpRows.filter((x) => x.r.cmp && (x.r.cmp.mod || x.r.cmp.latest)).map(({ r, k }) => {
            const a = r.cmp.mod, b = r.cmp.latest;
            const msg = [a && a.err ? '수정일 시점 : ' + a.err : '', b && b.err ? '최신 : ' + b.err : '', a && a.warn ? '수정일 시점 경고 : ' + a.warn : '', b && b.warn ? '최신 경고 : ' + b.warn : ''].filter(Boolean).join('\n');
            return [r.productNo, r.version, r.atyp, r.modDate, num(r.qty), pList(r.parts),
                a && a.ver != null ? a.ver : '', a && !a.err ? a.qty : '', a && !a.err ? pList(a.parts) : '',
                b && b.ver != null ? b.ver : '', b && !b.err ? b.qty : '', b && !b.err ? pList(b.parts) : '',
                k && k.dq != null ? k.dq : '', k && k.kind !== 'err' ? (k.partsChanged ? 'Y' : '') : '', k ? k.label : '계산 중 / 미완료',
                k && k.kind !== 'err' ? (k.okA ? 'Y' : 'N') : '', k && k.kind !== 'err' ? (k.okB ? 'Y' : 'N') : '', msg];
        });

        return [
            { name: '요약', rows: summary, widths: [30, 80] },
            { name: '호기 목록', head: hoHead, rows: ho, filter: true, widths: [14, 7, 7, 9, 10, 12, 11, 8, 10, 34, 12, 8, 12, 9, 11, 10, 13, 34, 13, 13, 13, 22, 13, 12, 24] },
            { name: '그룹별 통계', head: grHead, rows: gr, filter: true, widths: [11, 18, 8, 10, 10, 8, 9, 8, 10, 10, 8, 8, 8, 10, 13, 15] },
            { name: '월별 추이', head: moHead, rows: mo, filter: true, widths: [10, 8, 10, 10, 8, 9, 8, 10, 10, 10] },
            { name: '자재 조합', head: coHead, rows: co, filter: true, widths: [44, 8, 9, 10, 8, 8, 10, 70] },
            { name: '자재별 상세', head: dtHead, rows: dt, filter: true, widths: [14, 7, 12, 11, 9, 16, 24, 30, 20, 12, 10, 10, 9, 10, 10, 13, 12, 12, 12] },
            { name: '자재별 합계', head: agHead, rows: ag, filter: true, widths: [16, 24, 30, 20, 12, 10, 14, 14, 12, 12, 12, 12, 18, 14, 14, 12] },
            { name: '중량 변경 순위', head: rkHead, rows: rk, filter: true, widths: [6, 14, 7, 12, 10, 11, 8, 11, 13, 13, 12, 9, 13, 52, 52, 52] },
            { name: 'PID 시점 비교', head: cpHead, rows: cp, filter: true, widths: [14, 7, 12, 11, 9, 30, 12, 12, 30, 10, 10, 30, 14, 9, 24, 14, 12, 50] }
        ];
    }
    function gvExportName(ext) {
        const d = new Date(), p = (n) => String(n).padStart(2, '0');
        return '블럭수량_시각화분석_' + ((P && P.cond && P.cond.block) || '') + '_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '.' + ext;
    }
    function gvExportReady() {
        if (P && ROWS.length) return true;
        alert('내보낼 데이터가 없습니다. 필터를 확인하세요.');
        return false;
    }
    $id('gvCsv').addEventListener('click', () => {
        if (!gvExportReady()) return;
        saveBlob(new Blob([simCsvText(gvExportSheets())], { type: 'text/csv;charset=utf-8' }), gvExportName('csv'));
    });
    $id('gvXlsx').addEventListener('click', async () => {
        if (!gvExportReady()) return;
        if (typeof window.JSZip !== 'function') { alert('Excel 모듈(JSZip)을 불러오지 못했습니다. CSV 로 받아 주세요.'); return; }
        const btn = $id('gvXlsx');
        btn.disabled = true;
        try { saveBlob(await buildXlsx(gvExportSheets(), window.JSZip), gvExportName('xlsx')); }
        catch (e) { console.error('Excel 내보내기 실패', e); alert('Excel 파일을 만들지 못했습니다 : ' + e.message); }
        finally { btn.disabled = false; }
    });

    function start() {
        P = load();
        if (!P) {
            $id('gvNoData').classList.remove('gv-hide');
            $id('gvApp').classList.add('gv-hide');
            return;
        }
        ALL = P.rows;
        const c = P.cond || {};
        $id('gvBlock').textContent = c.block || '-';
        document.title = (c.block || '') + ' 수량 시각화 분석';
        $id('gvSub').textContent = (c.from || '') + ' – ' + (c.to || '') + ' · ' + (c.status ? '릴리즈' : '전체 상태') +
            (c.brand && c.brand !== '-' ? ' · 브랜드 ' + c.brand : '') + (c.atyp && c.atyp !== '-' ? ' · 기종 ' + c.atyp : '') + ' · ' + P.src;
        $id('gvNoData').classList.add('gv-hide');
        $id('gvApp').classList.remove('gv-hide');
        initFilters();
        applyFilter();
        requestPartInfo([].concat(...ALL.map((r) => (r.simParts || []).map((x) => x.pn))));
        $id('wtRule').value = localStorage.getItem(WEIGHT_KEY) || '';
    }

    $id('gvReload').addEventListener('click', () => {
        if (!(window.opener && !window.opener.closed && window.opener.__obGraph)) {
            alert('분석 화면이 열려 있지 않거나 결과가 없습니다. 분석 화면에서 [시각화분석] 을 다시 눌러 주세요.');
            return;
        }
        if (typeof window.opener.__obGraphRefresh === 'function') {
            try { window.opener.__obGraphRefresh(); } catch (e) { /* 무시 */ }
        }
        closeSel();
        start();
    });

    /* 다크모드 (localStorage 'theme' 공유) — 차트 색을 다시 그림 */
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
        if (ALL.length) { TABS.forEach((t) => dirty.add(t)); renderTab(TAB); }
    });

    /* 사이드바 현재 메뉴 활성화 */
    const link = document.querySelector('#sidebar a[href="/dash/analyzeOneBlock"]');
    if (link) {
        document.querySelectorAll('#sidebar .sb-link').forEach((a) => a.classList.remove('active'));
        link.classList.add('active');
    }

    start();
    const hashTab = (location.hash || '').slice(1);
    if (TABS.includes(hashTab) && ALL.length) selectTab(hashTab);
})();
