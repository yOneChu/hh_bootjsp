/* =============================================================================
 * appv2.js — 로직 PID Analytics v4 : 화면 로직
 *
 * · v3(searchLogicPIDv3.html) 의 인라인 스크립트를 그대로 옮긴 뒤
 *   "최초 등록 조회" 기능을 얹은 버전입니다.
 * · 데이터 접근은 전부 window.PIDApi (apiv2.js) 를 통해서만 합니다.
 * ===========================================================================*/
(function () {
    'use strict';

    const $id = (s) => document.getElementById(s);
    const api = window.PIDApi;

    /* ── 컬럼 정의: PID, USERNAME(작성자), NO, ADDR, REMARKS + SPEC/CON 1..30 + KEY/VAL 1..20 ──
       variant_d 테이블 컬럼 수와 반드시 일치시킬 것 (PIDCommonUtil.maxSlot 참조) */
    const SPEC_MAX = 30;
    const KEY_MAX  = 20;
    const COLUMNS = ['PID', 'USERNAME', 'NO', 'ADDR', 'REMARKS'];
    const KEY_COL_CNT = COLUMNS.length;                // 앞쪽 기본 컬럼 수 (빈 컬럼 숨기기 제외 · 강조)
    const COL_LABEL = { USERNAME: '작성자' };          // 화면 · CSV · Copy 에 쓸 컬럼명 (없으면 컬럼명 그대로)
    const colLabel = (c) => COL_LABEL[c] || c;
    for (let i = 1; i <= SPEC_MAX; i++) COLUMNS.push('SPEC' + i, 'CON' + i);
    for (let i = 1; i <= KEY_MAX;  i++) COLUMNS.push('KEY' + i, 'VAL' + i);

    /* ── 상태 ── */
    let rawData = [];        // 서버 원본
    let viewData = [];       // 필터/정렬 적용본
    const selRows = new Set(); // 클릭해 표시한 행 (rawData 의 행 객체 그대로 → 정렬·필터·페이지 이동해도 유지)
    let visibleCols = [...COLUMNS];
    let curPage = 1;
    let sortCol = null, sortDir = 1;
    /* 결과 내 상세 필터 상태 (아래 "결과 내 상세 필터" 블록 참조) */
    let rfRules = [];              // [{ id, a:{f,op,v}, b:{f,op,v} }]  b.f === '' 이면 단일 조건
    let rfCompiled = [];           // rfRules 중 값이 있는 것만, 비교용으로 정리한 것
    const rfHiddenPids = new Set(); // 숨긴 PID
    let rfPidCounts = [];          // [[pid, 행수], ...] — 검색 결과 기준

    /* ══════════ 다크모드 ══════════ */
    (function initTheme() {
        const dark = localStorage.getItem('theme') !== 'light'; // 기본 다크모드
        document.documentElement.classList.toggle('dark', dark);
        $id('darkModeToggle').checked = dark;
        $id('themeLabel').textContent = dark ? '🌙 다크모드' : '☀️ 라이트모드';
        if (dark) localStorage.setItem('theme', 'dark');
    })();
    $id('darkModeToggle').addEventListener('change', function () {
        document.documentElement.classList.toggle('dark', this.checked);
        localStorage.setItem('theme', this.checked ? 'dark' : 'light');
        $id('themeLabel').textContent = this.checked ? '🌙 다크모드' : '☀️ 라이트모드';
    });

    document.querySelectorAll('#sidebar .sb-link').forEach(a => a.classList.remove('active'));
    document.querySelector('#sidebar a[href="/pid/logicpid"]')?.classList.add('active');

    /* ══════════ UI 유틸 ══════════ */
    function showLoading(msg) {
        const p = $id('loading').querySelector('p');
        if (p) p.textContent = msg || '데이터를 조회하고 있습니다…';
        $id('loading').classList.add('show');
    }
    function hideLoading() { $id('loading').classList.remove('show'); }

    let toastTimer = null;
    function toast(msg) {
        const t = $id('toast');
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
    }

    function escapeHtml(v) {
        return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    /* ══════════ 검색어 하이라이트 ══════════
       검색 실행 시점의 조건값을 기억해 두고, 그 조건이 걸린 컬럼에만 표시한다.
       (NOT LIKE / NOT EQUAL 조건은 "없는 값"이므로 표시하지 않음, LIKE 의 % 는 구분자로 취급) */
    let hlRules = [];        // [{ test: col => bool, terms: [...] }]

    function buildHlRules(p) {
        const isNot = (op) => String(op || '').trim().startsWith('NOT');
        const terms = (v) => String(v || '').split('%').map(t => t.trim()).filter(Boolean);
        const fieldTest = (f) => f === 'REMARKS'
            ? (c) => c === 'REMARKS'
            : ((re) => (c) => re.test(c))(new RegExp('^' + f + '\\d+$'));

        const rules = [];
        if (terms(p.pid).length) rules.push({ test: fieldTest(p.FIELD), terms: terms(p.pid) });
        if (p.FIELD !== 'REMARKS' && !isNot(p.GUBUN02) && terms(p.PID02).length) {
            rules.push({ test: fieldTest(p.SPEC02), terms: terms(p.PID02) });
        }
        const pg = [p.PID03, p.PID04, p.PID05].flatMap(terms);
        if (!isNot(p.CON05) && pg.length) rules.push({ test: (c) => c === 'PID', terms: pg });
        return rules;
    }

    function hl(v, col) {
        const s = String(v ?? '');
        const lower = s.toLowerCase();
        const ranges = [];
        const add = (list, cls) => list.forEach(t => {
            const lt = t.toLowerCase();
            for (let i = lower.indexOf(lt); i !== -1; i = lower.indexOf(lt, i + lt.length)) {
                ranges.push({ s: i, e: i + lt.length, cls });
            }
        });
        hlRules.forEach(r => { if (r.test(col)) add(r.terms, 'hl-q'); });
        const f = $id('tblFilter').value.trim();
        if (f) add([f], 'hl-f');
        // 상세 필터의 포함/일치 값도 해당 항목 컬럼에 결과 내 검색 색으로 표시 (미포함은 "없는 값"이라 제외)
        rfCompiled.forEach(r => r.terms.forEach(t => {
            if (t.op !== 'not' && t.re.test(col)) add([t.v], 'hl-f');
        }));
        if (ranges.length === 0) return escapeHtml(s);

        // 시작 위치 순 정렬 → 겹치는 구간 병합 (검색 조건 색 우선)
        ranges.sort((a, b) => a.s - b.s || (a.cls === 'hl-q' ? -1 : 1));
        const merged = [];
        for (const r of ranges) {
            const last = merged[merged.length - 1];
            if (last && r.s <= last.e) {
                last.e = Math.max(last.e, r.e);
                if (r.cls === 'hl-q') last.cls = 'hl-q';
            } else {
                merged.push({ ...r });
            }
        }
        let out = '', pos = 0;
        for (const r of merged) {
            out += escapeHtml(s.slice(pos, r.s)) + `<mark class="hl ${r.cls}">${escapeHtml(s.slice(r.s, r.e))}</mark>`;
            pos = r.e;
        }
        return out + escapeHtml(s.slice(pos));
    }

    /* ═══════════════════════════════════════════════════════════════
       검색 조건 빌더 — 선언형 정의
       ─ 조건 슬롯을 늘리려면 CONDITIONS 에 항목을 추가하고, 카드 안에
         <div id="cond-<id>"></div> 호스트를 두고, collectParams() 에
         wire 파라미터 매핑만 연결하면 된다.
       ─ option 의 value 는 서버가 그대로 해석하는 토큰이므로 변경 금지.
         조건02 는 NOT_EQUAL(언더스코어), PID GROUP 은 NOT EQUAL(공백)로
         서버가 서로 다른 토큰을 기대한다. (PIDCommonUtil 참조)
       ═══════════════════════════════════════════════════════════════ */
    const OP = {
        LIKE:      { value: 'LIKE',      label: 'LIKE',      desc: '포함' },
        EQUAL:     { value: 'EQUAL',     label: 'EQUAL',     desc: '일치' },
        NOT_LIKE:  { value: 'NOT LIKE',  label: 'NOT LIKE',  desc: '미포함' },
        NEQ_UNDER: { value: 'NOT_EQUAL', label: 'NOT EQUAL', desc: '불일치' },
        NEQ_SPACE: { value: 'NOT EQUAL', label: 'NOT EQUAL', desc: '불일치' },
    };

    const FIELD_DESC = { SPEC: '사양', CON: '조건', KEY: '키', VAL: '값', REMARKS: '비고' };

    const CONDITIONS = [
        {
            id: 'c1', badge: '조건 01', badgeCls: 'bg-apple-blue', note: '필수',
            fieldId: 'spec-01', opId: 'link-01', valId: 'pidVal',
            fields: ['SPEC', 'CON', 'KEY', 'VAL', 'REMARKS'],
            ops: [OP.LIKE, OP.EQUAL],
            placeholder: '검색할 값 입력 (필수)',
        },
        {
            id: 'c2', badge: '조건 02', badgeCls: 'bg-[#5856D6]', note: '선택',
            fieldId: 'spec-02', opId: 'link-02', valId: 'pidVal02',
            fields: ['SPEC', 'CON', 'KEY', 'VAL'],
            ops: [OP.LIKE, OP.NOT_LIKE, OP.EQUAL, OP.NEQ_UNDER],
            placeholder: '비워두면 조건 02 는 적용되지 않습니다',
        },
    ];

    const PID_GROUP = {
        opId: 'con-05',
        ops: [OP.LIKE, OP.NOT_LIKE, OP.EQUAL, OP.NEQ_SPACE],
        steps: [
            { id: 'pidVal03', label: 'PID-03' },
            { id: 'pidVal04', label: 'PID-04' },
            { id: 'pidVal05', label: 'PID-05' },
        ],
    };

    /* ── 렌더 ── */
    const opOptions = (ops) =>
        ops.map((o, i) => `<option value="${o.value}"${i === 0 ? ' selected' : ''}>${o.label} · ${o.desc}</option>`).join('');
    const fieldOptions = (fields) =>
        fields.map((f, i) => `<option value="${f}"${i === 0 ? ' selected' : ''}>${f} · ${FIELD_DESC[f]}</option>`).join('');

    function renderCondition(c) {
        $id('cond-' + c.id).innerHTML = `
        <div class="cond-card rounded-xl bg-apple-gray6/70 dark:bg-white/[.04] p-4" id="wrap-${c.id}">
            <div class="flex items-center gap-2 mb-3 flex-wrap">
                <span class="inline-flex items-center h-[22px] px-2.5 rounded-md ${c.badgeCls} text-white text-[11px] font-bold tracking-wide">${c.badge}</span>
                <span class="text-[12px] text-apple-gray1">${c.note}</span>
                <span class="text-[12px] font-medium text-amber-600 dark:text-amber-400 hidden" id="off-${c.id}"></span>
                <button type="button" class="btn-mini ml-auto !h-[26px] !text-[11.5px]" data-clear="${c.id}">지우기</button>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] gap-4">
                <div>
                    <label class="field-label" for="${c.fieldId}">대상 필드</label>
                    <select id="${c.fieldId}" class="form-select">${fieldOptions(c.fields)}</select>
                </div>
                <div>
                    <label class="field-label" for="${c.opId}">연산자</label>
                    <select id="${c.opId}" class="form-select">${opOptions(c.ops)}</select>
                </div>
                <div>
                    <label class="field-label" for="${c.valId}">값</label>
                    <input type="search" id="${c.valId}" class="form-input" placeholder="${c.placeholder}" autocomplete="off">
                </div>
            </div>
        </div>`;
    }

    function renderPidGroup() {
        const g = PID_GROUP;
        $id('cond-pidgroup').innerHTML = `
        <div class="cond-card rounded-xl bg-apple-gray6/70 dark:bg-white/[.04] p-4">
            <div class="flex items-center gap-2 mb-3 flex-wrap">
                <span class="inline-flex items-center h-[22px] px-2.5 rounded-md bg-teal-600 text-white text-[11px] font-bold tracking-wide">PID GROUP</span>
                <span class="text-[12px] text-apple-gray1">선택 · PID 자체를 단계로 좁혀 검색</span>
                <button type="button" class="btn-mini ml-auto !h-[26px] !text-[11.5px]" data-clear="pidgroup">지우기</button>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                    <label class="field-label" for="${g.opId}">연산자</label>
                    <select id="${g.opId}" class="form-select">${opOptions(g.ops)}</select>
                </div>
                ${g.steps.map((s, i) => `
                <div>
                    <label class="field-label flex items-center gap-1.5" for="${s.id}">
                        <span class="step-badge" data-step="${i + 1}">${i + 1}</span>${s.label}
                    </label>
                    <input type="search" id="${s.id}" class="form-input"
                           placeholder="${i === 0 ? 'PID 앞부분' : (i + 3) + '단계 · 이전 입력 후 활성화'}"
                           ${i > 0 ? 'readonly' : ''} autocomplete="off">
                </div>`).join('')}
            </div>
            <p class="text-[11.5px] text-apple-gray1 mt-3" id="pgHint"></p>
        </div>`;
    }

    CONDITIONS.forEach(renderCondition);
    renderPidGroup();

    /* ── 상태 동기화 ── */
    function setJoin(v) {
        $id('joinOp').value = v;
        document.querySelectorAll('#joinSeg button').forEach(b => b.classList.toggle('on', b.dataset.val === v));
    }

    // 조건01 이 REMARKS 면 서버가 조건02 를 처리할 수 없다 → 아예 입력을 막고 이유를 보여준다
    function syncConditionState() {
        const isRemarks = $id('spec-01').value === 'REMARKS';
        const wrap = $id('wrap-c2'), off = $id('off-c2');
        wrap.classList.toggle('is-off', isRemarks);
        off.classList.toggle('hidden', !isRemarks);
        if (isRemarks) {
            off.textContent = '조건 01 이 REMARKS 이면 사용할 수 없습니다';
            $id('pidVal02').value = '';
        }
    }

    // PID-03 → 04 → 05 순차 활성화 (앞 단계가 비면 뒤 단계는 잠기고 값도 비운다)
    function syncPidGroup() {
        const els = PID_GROUP.steps.map(s => $id(s.id));
        for (let i = 1; i < els.length; i++) {
            if (els[i - 1].value.trim() === '') {
                els[i].readOnly = true;
                els[i].value = '';
            } else {
                els[i].readOnly = false;
            }
        }
        els.forEach((el, i) => {
            document.querySelector(`.step-badge[data-step="${i + 1}"]`)
                ?.classList.toggle('on', el.value.trim() !== '');
        });

        const op = $id(PID_GROUP.opId).value;
        const conn = op.trim().startsWith('NOT') ? 'AND' : 'OR';
        const filled = els.filter(el => el.value.trim() !== '').length;
        $id('pgHint').textContent = filled === 0
            ? 'PID-03 부터 입력하면 다음 단계가 열립니다. 비워두면 PID GROUP 조건은 적용되지 않습니다.'
            : `현재 연산자(${op}) 기준 → 입력한 ${filled}개 단계를 ${conn} 로 묶어 조회합니다.`;
    }

    /* 단독 / AND 설명 — 선택한 항목·값으로 예시를 만들어 보여준다
       (서버: 단독 = makeConnectQuery 같은 번호 짝 비교 / AND = makeConnectQueryV2 번호 무관) */
    function syncJoinHint() {
        const join = $id('joinOp').value;
        const f1 = $id('spec-01').value, f2 = $id('spec-02').value;
        const v1 = $id('pidVal').value.trim(), v2 = $id('pidVal02').value.trim();
        const isRemarks = f1 === 'REMARKS';
        const cut = (s) => s.length > 14 ? s.slice(0, 13) + '…' : s;
        const e1 = escapeHtml(f1), e2 = escapeHtml(f2);
        const x1 = `"${escapeHtml(cut(v1 || '값1'))}"`, x2 = `"${escapeHtml(cut(v2 || '값2'))}"`;
        const ok = '<span class="jh-ok">조회</span>', no = '<span class="jh-no">제외</span>';
        const pairKey = [f1, f2].sort().join('-');
        const related = pairKey === 'CON-SPEC' || pairKey === 'KEY-VAL';

        let html;
        if (isRemarks) {
            html = `<span class="jh-line">조건 01 이 <b>REMARKS</b> 이면 조건 02 는 적용되지 않습니다.</span>`;
        } else if (join === 'F') {
            if (f1 === f2) {
                html = `<span class="jh-line"><b class="jh-tag">단독</b>같은 칸 하나(${e1}1, ${e1}2 …)가 조건 01·02 를 <b>동시에</b> 만족하는 행만 조회</span>`;
            } else {
                html = `<span class="jh-line"><b class="jh-tag">단독</b><b>같은 번호의 짝</b>(${e1}1↔${e2}1, ${e1}2↔${e2}2 …) 중 `
                     + `<b>한 쌍</b>에서 조건 01·02 가 모두 맞는 행만 조회</span>`
                     + `<span class="jh-ex"><span class="jh-row"><em>예</em>${e1}3 ${x1} + ${e2}3 ${x2} → ${ok}</span>`
                     + `<span class="jh-row"><em></em>${e1}3 ${x1} + ${e2}7 ${x2} → ${no} · 번호가 다름</span></span>`;
                if (!related) html += `<span class="jh-ex jh-dim">※ 보통 SPEC↔CON, KEY↔VAL 처럼 짝이 되는 항목끼리 사용합니다.</span>`;
            }
        } else if (join === 'AND') {
            html = `<span class="jh-line"><b class="jh-tag">AND</b>번호와 <b>상관없이</b>, 한 행 안에 조건 01·02 값이 각각 어느 칸에든 있으면 조회</span>`
                 + (f1 === f2 ? '' : `<span class="jh-ex"><span class="jh-row"><em>예</em>${e1}3 ${x1} + ${e2}3 ${x2} → ${ok}</span>`
                 + `<span class="jh-row"><em></em>${e1}3 ${x1} + ${e2}7 ${x2} → ${ok} · 번호가 달라도 됨</span></span>`);
        } else {
            html = `<span class="jh-line">조건 01 또는 조건 02 중 하나라도 만족</span>`;
        }
        if (!isRemarks && !v2) html += `<span class="jh-ex jh-dim">조건 02 값을 입력해야 적용됩니다 · 비워두면 조건 01 만으로 검색</span>`;
        $id('joinHint').innerHTML = html;
    }

    function refreshPreview() {
        const f1 = $id('spec-01').value, o1 = $id('link-01').value, v1 = $id('pidVal').value.trim();
        const isRemarks = f1 === 'REMARKS';
        const f2 = $id('spec-02').value, o2 = $id('link-02').value;
        const v2 = isRemarks ? '' : $id('pidVal02').value.trim();
        const join = $id('joinOp').value;

        const chip = (f, o, v) =>
            `<span class="q-f">${escapeHtml(f)}</span> <span class="q-o">${escapeHtml(o)}</span> <span class="q-v">"${escapeHtml(v)}"</span>`;

        let html;
        if (!v1) {
            html = '<span class="q-dim">조건 01 의 값을 입력하면 검색식이 여기에 표시됩니다.</span>';
        } else {
            html = chip(f1, o1, v1);
            if (v2) {
                const j = join === 'F' ? '같은 번호에서 함께' : join;
                html += ` <span class="q-j">${j}</span> ` + chip(f2, o2, v2);
            }
            const pgOp = $id(PID_GROUP.opId).value;
            const pgVals = PID_GROUP.steps.map(s => $id(s.id).value.trim()).filter(Boolean);
            if (pgVals.length) {
                const conn = pgOp.trim().startsWith('NOT') ? 'AND' : 'OR';
                const grp = pgVals
                    .map(v => `<span class="q-f">PID</span> <span class="q-o">${escapeHtml(pgOp)}</span> <span class="q-v">"${escapeHtml(v)}"</span>`)
                    .join(` <span class="q-j">${conn}</span> `);
                html = `( ${html} ) <span class="q-j">AND</span> ( ${grp} )`;
            }
            // 조건 02 를 쓰면 요약만으로는 이해하기 어려워 실제 WHERE 절 모양을 함께 보여준다
            if (v2 && join === 'F') html += buildPairSql(f1, o1, v1, f2, o2, v2, pgOp, pgVals);
            else if (v2 && join === 'AND') html += buildAndSql(f1, o1, v1, f2, o2, v2, pgOp, pgVals);
        }
        $id('queryPreview').innerHTML = html;
    }

    /* ── 단독 검색식 → 쿼리 형태 (서버 PIDCommonUtil.makeConnectQuery + PID GROUP 과 같은 규칙) ──
       조건01 : LIKE → LIKE '%v%' / 그 외 → = 'v'
       조건02 : LIKE·NOT LIKE → '%v%' / NOT_EQUAL → != / 그 외 → =
       PID GROUP : LIKE·NOT LIKE → '%v%' / EQUAL → = / NOT EQUAL → != , NOT 계열이면 AND 로 연결 */
    function slotCount(f) { return (f === 'KEY' || f === 'VAL') ? KEY_MAX : SPEC_MAX; }
    function sqlCond(col, op, v) {
        let o = op, val = v;
        if (op === 'LIKE' || op === 'NOT LIKE') val = `%${v}%`;
        else if (op === 'NOT_EQUAL' || op === 'NOT EQUAL') o = '!=';
        else o = '=';
        return `<span class="q-f">${escapeHtml(col)}</span> <span class="q-o">${escapeHtml(o)}</span> <span class="q-s">'${escapeHtml(val)}'</span>`;
    }
    const qLn = (ind, body, cls) => `<div class="q-ln${cls ? ' ' + cls : ''}"><span class="q-ind">${ind}</span><span>${body}</span></div>`;
    const qKw = (s) => `<span class="q-k">${s}</span>`;
    const qCm = (s) => `<span class="q-cm">${s}</span>`;
    /* OR 로 이어지는 블록: 1 · 2 · … · last (가운데는 한 줄로 줄임) */
    function qOrBlock(item, midText, last) {
        let rows = qLn('', item(1), 'q-in');
        if (last >= 2) rows += qLn(qKw('OR'), item(2), 'q-in');
        if (last >= 4) rows += qLn(qKw('OR'), qCm(midText), 'q-in');
        if (last >= 3) rows += qLn(qKw('OR'), item(last), 'q-in');
        return rows;
    }
    function qPidGroup(pgOp, pgVals) {
        if (!pgVals.length) return '';
        const conn = pgOp.trim().startsWith('NOT') ? 'AND' : 'OR';
        const grp = pgVals.map(v => sqlCond('PID', pgOp.trim(), v)).join(` ${qKw(conn)} `);
        return qLn('', `${qKw('AND')} ( ${grp} )`);
    }

    function buildPairSql(f1, o1, v1, f2, o2, v2, pgOp, pgVals) {
        const op1 = o1 === 'LIKE' ? 'LIKE' : 'EQUAL';
        const last = Math.min(slotCount(f1), slotCount(f2));
        const pair = (i) => `( ${sqlCond(f1 + i, op1, v1)} ${qKw('AND')} ${sqlCond(f2 + i, o2, v2)} )`;

        let rows = qLn('', qCm(`-- 같은 번호 짝 ${last}쌍 중 하나라도 두 조건을 모두 만족하는 행 (각 PID 최신 버전 · 한 행 기준)`));
        rows += qLn('', `${qKw('WHERE')} (`);
        rows += qOrBlock(pair, `… ${f1}3↔${f2}3 ~ ${f1}${last - 1}↔${f2}${last - 1} 도 같은 방식`, last);
        rows += qLn('', ')');
        rows += qPidGroup(pgOp, pgVals);
        return `<div class="q-sql">${rows}</div>`;
    }

    /* ── AND 검색식 → 쿼리 형태 (서버 PIDCommonUtil.makeConnectQueryV2 와 같은 규칙) ──
       조건01 칸 전체(OR) AND 조건02 칸 전체(OR) — 번호는 서로 상관없고, 항목별 칸 수를 따로 쓴다 */
    function buildAndSql(f1, o1, v1, f2, o2, v2, pgOp, pgVals) {
        const op1 = o1 === 'LIKE' ? 'LIKE' : 'EQUAL';
        const n1 = slotCount(f1), n2 = slotCount(f2);
        const c1 = (i) => sqlCond(f1 + i, op1, v1);
        const c2 = (i) => sqlCond(f2 + i, o2, v2);

        let rows = qLn('', qCm(`-- 한 행 안에서 조건 01 이 ${f1}1~${n1} 중 어디든 맞고, 조건 02 가 ${f2}1~${n2} 중 어디든 맞으면 조회 (번호 무관 · 각 PID 최신 버전)`));
        rows += qLn('', `${qKw('WHERE')} (  ${qCm('-- 조건 01')}`);
        rows += qOrBlock(c1, `… ${f1}3 ~ ${f1}${n1 - 1} 도 같은 방식`, n1);
        rows += qLn('', ')');
        rows += qLn('', `${qKw('AND')} (  ${qCm('-- 조건 02')}`);
        rows += qOrBlock(c2, `… ${f2}3 ~ ${f2}${n2 - 1} 도 같은 방식`, n2);
        rows += qLn('', ')');
        rows += qPidGroup(pgOp, pgVals);
        return `<div class="q-sql">${rows}</div>`;
    }

    function syncAll() {
        syncConditionState();
        syncPidGroup();
        syncJoinHint();
        refreshPreview();
    }

    /* ── 이벤트 위임 ── */
    $id('condRoot').addEventListener('input', syncAll);
    $id('condRoot').addEventListener('change', syncAll);

    $id('condRoot').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-clear]');
        if (!btn) return;
        const target = btn.dataset.clear;
        if (target === 'pidgroup') {
            $id(PID_GROUP.opId).selectedIndex = 0;
            PID_GROUP.steps.forEach(s => $id(s.id).value = '');
        } else {
            const c = CONDITIONS.find(x => x.id === target);
            if (!c) return;
            $id(c.fieldId).selectedIndex = 0;
            $id(c.opId).selectedIndex = 0;
            $id(c.valId).value = '';
        }
        syncAll();
    });

    $id('joinSeg').addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        setJoin(btn.dataset.val);
        syncAll();
    });

    /* ── 초기화 ── */
    $id('btnReset').addEventListener('click', () => {
        CONDITIONS.forEach(c => {
            $id(c.fieldId).selectedIndex = 0;
            $id(c.opId).selectedIndex = 0;
            $id(c.valId).value = '';
        });
        $id(PID_GROUP.opId).selectedIndex = 0;
        PID_GROUP.steps.forEach(s => $id(s.id).value = '');
        setJoin('F');
        syncAll();
        $id('pidVal').focus();
        toast('검색 조건을 초기화했습니다.');
    });

    /* ── 최근 검색 (localStorage) ── */
    const HIST_KEY = 'pidSearchHistory';
    const HIST_MAX = 8;

    function loadHist() {
        try { return JSON.parse(localStorage.getItem(HIST_KEY)) || []; } catch (e) { return []; }
    }
    function pushHist(p) {
        const key = JSON.stringify(p);
        const list = loadHist().filter(x => JSON.stringify(x) !== key);
        list.unshift(p);
        try { localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, HIST_MAX))); } catch (e) { /* 용량 초과 무시 */ }
    }
    function histLabel(p) {
        let s = `${p.FIELD} ${p.GUBUN} "${p.pid}"`;
        if (p.PID02) s += ` ${p.join === 'F' ? '+' : p.join} ${p.SPEC02} ${p.GUBUN02} "${p.PID02}"`;
        const pg = [p.PID03, p.PID04, p.PID05].filter(Boolean);
        if (pg.length) s += ` · PID ${pg.join('/')}`;
        return s;
    }
    function applyParams(p) {
        $id('spec-01').value = p.FIELD;   $id('link-01').value = p.GUBUN;  $id('pidVal').value = p.pid;
        $id('spec-02').value = p.SPEC02;  $id('link-02').value = p.GUBUN02; $id('pidVal02').value = p.PID02;
        $id('con-05').value = p.CON05;
        // 순차 잠금 때문에 앞 단계부터 채운 뒤 매번 동기화해야 뒷 단계가 열린다
        PID_GROUP.steps.forEach((s, i) => { $id(s.id).readOnly = false; $id(s.id).value = [p.PID03, p.PID04, p.PID05][i] || ''; });
        setJoin(p.join || 'F');
        syncAll();
    }

    $id('btnRecent').addEventListener('click', (e) => {
        e.stopPropagation();
        const pop = $id('recentPop');
        const list = loadHist();
        pop.innerHTML = list.length === 0
            ? '<p class="px-3 py-3 text-[12.5px] text-apple-gray1">저장된 최근 검색이 없습니다.</p>'
            : list.map((p, i) => `<button type="button" class="pop-item" data-hist="${i}">${escapeHtml(histLabel(p))}</button>`).join('');
        pop.classList.toggle('hidden');
    });

    $id('recentPop').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-hist]');
        if (!btn) return;
        const p = loadHist()[parseInt(btn.dataset.hist, 10)];
        if (p) { applyParams(p); toast('최근 검색 조건을 불러왔습니다.'); }
        $id('recentPop').classList.add('hidden');
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('#recentPop') && !e.target.closest('#btnRecent')) {
            $id('recentPop').classList.add('hidden');
        }
    });

    syncAll();

    /* ══════════ 엔터키 검색 ══════════ */
    document.addEventListener('keyup', (e) => {
        if (e.key !== 'Enter') return;
        if (e.target.id === 'tblFilter') return;
        if (e.target.closest && e.target.closest('#rfPanel')) return; // 상세 필터는 입력 즉시 적용 (재조회 X)
        if (e.target.tagName === 'BUTTON') return;          // 버튼은 자체 동작만 수행
        if (!$id('firstRegModal').classList.contains('hidden')) return; // 모달이 열려 있으면 무시
        // 최초 등록 조회 패널의 입력창에서는 그쪽 조회를 실행한다
        if (e.target.id === 'frWord' || e.target.id === 'frPid') { runFirstRegistered(); return; }
        searchPID();
    });

    /* ══════════ 검색 파라미터 수집 ══════════ */
    function collectParams() {
        return {
            pid:     $id('pidVal').value,
            FIELD:   $id('spec-01').value,
            GUBUN:   $id('link-01').value,
            SPEC02:  $id('spec-02').value,
            GUBUN02: $id('link-02').value,
            PID02:   $id('pidVal02').value,
            CON05:   $id('con-05').value,
            PID03:   $id('pidVal03').value,
            PID04:   $id('pidVal04').value,
            PID05:   $id('pidVal05').value,
            join:    $id('joinOp').value
        };
    }

    function validate(p) {
        if (!p.pid || p.pid.trim() === '') {
            toast('PID 값을 입력하세요.');
            $id('pidVal').focus();
            return false;
        }
        if (p.FIELD === 'REMARKS' && p.PID02 !== '') {
            toast('조건1을 REMARKS로 검색 시, 조건2의 PID는 검색할 수 없습니다.');
            return false;
        }
        return true;
    }

    /* ══════════ 결과 초기화 (검색결과 없음/오류 시) ══════════ */
    function clearResult() {
        clearRowSel();
        rawData = [];
        rfReset();
        viewData = [];
        sortCol = null; sortDir = 1;
        $id('contentTable').innerHTML = '';
        $id('headerInfo').innerHTML = '';
        $id('resultStat').textContent = '';
        $id('elapsedStat').textContent = '';
        $id('resultCard').classList.add('hidden');
        $id('emptyState').classList.remove('hidden');
    }

    /* ══════════ 검색 ══════════ */
    async function searchPID() {
        const p = collectParams();
        if (!validate(p)) return;

        showLoading();
        const t0 = performance.now();
        try {
            const data = await api.searchPID(p);
            hideLoading();

            if (data && data[0] && data[0].msg) { toast(data[0].msg); clearResult(); return; }
            if (!data || data.length === 0) { toast('검색결과가 없습니다.'); clearResult(); return; }

            rawData = data;
            hlRules = buildHlRules(p);
            clearRowSel();
            rfReset();
            pushHist(p);
            sortCol = null; sortDir = 1;
            $id('tblFilter').value = '';
            $id('elapsedStat').textContent = ((performance.now() - t0) / 1000).toFixed(2) + '초 소요';

            $id('emptyState').classList.add('hidden');
            $id('resultCard').classList.remove('hidden');
            rebuildView();
            $id('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (err) {
            hideLoading();
            console.error(err);
            toast('조회 중 오류가 발생했습니다.');
        }
    }

    /* ══════════ EXCEL 다운로드 (서버 생성) ══════════ */
    async function searchExcel() {
        const p = collectParams();
        if (!validate(p)) return;

        showLoading('엑셀 파일을 만들고 있습니다…');
        try {
            const { blob, filename } = await api.downloadExcel(p);
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = filename;
            link.click();
            URL.revokeObjectURL(link.href);
            hideLoading();
            toast('엑셀 다운로드가 시작되었습니다.');
        } catch (err) {
            hideLoading();
            console.error(err);
            toast('엑셀 다운로드 중 오류가 발생했습니다.');
        }
    }

    /* ══════════ 뷰 재구성 (필터 → 정렬 → 컬럼 → 렌더) ══════════ */
    function rebuildView() {
        const q = $id('tblFilter').value.trim().toLowerCase();

        viewData = !q ? [...rawData] : rawData.filter(row =>
            COLUMNS.some(c => String(row[c] ?? '').toLowerCase().includes(q))
        );

        // 결과 내 상세 필터 (항목 조건 + PID 숨김)
        rfCompiled = rfCompile();
        const beforeRf = viewData.length;
        if (rfCompiled.length || rfHiddenPids.size) {
            viewData = viewData.filter(row =>
                !rfHiddenPids.has(String(row.PID ?? '')) && rfCompiled.every(r => rfRowMatch(row, r))
            );
        }
        rfUpdateSummary(beforeRf);

        if (sortCol) {
            const col = sortCol, dir = sortDir;
            viewData.sort((a, b) =>
                String(a[col] ?? '').localeCompare(String(b[col] ?? ''), undefined, { numeric: true }) * dir
            );
        }

        computeVisibleCols();
        curPage = 1;
        renderTable();
    }

    function isEmptyVal(v) {
        return v === null || v === undefined || v === '' || v === '-';
    }

    function computeVisibleCols() {
        if (!$id('hideEmptyCols').checked || viewData.length === 0) {
            visibleCols = [...COLUMNS];
            return;
        }
        visibleCols = COLUMNS.filter((c, idx) =>
            idx < KEY_COL_CNT || viewData.some(row => !isEmptyVal(row[c]))
        );
    }

    /* ══════════ 렌더링 ══════════ */
    function renderTable() {
        // header
        const hd = $id('headerInfo');
        hd.innerHTML = visibleCols.map(c => {
            const mark = (sortCol === c) ? `<span class="sort-mark">${sortDir === 1 ? '▲' : '▼'}</span>` : '';
            return `<th data-col="${c}"${c === 'USERNAME' ? ' title="최신 버전을 등록한 작성자"' : ''}>${colLabel(c)}${mark}</th>`;
        }).join('');

        // body (현재 페이지만)
        const pageSize = parseInt($id('pageSize').value, 10);
        const totalPages = Math.max(1, Math.ceil(viewData.length / pageSize));
        if (curPage > totalPages) curPage = totalPages;
        const start = (curPage - 1) * pageSize;
        const pageRows = viewData.slice(start, start + pageSize);

        const html = pageRows.map((row, i) => {
            const cells = visibleCols.map((c, ci) => {
                const v = row[c] ?? '';
                const cls = ci < KEY_COL_CNT ? 'key-col' : (isEmptyVal(v) ? 'dim' : '');
                if (c === 'PID' && v !== '') {
                    return `<td class="${cls}" data-col="${c}"><button type="button" class="pid-copy" data-copy="${escapeHtml(v)}" title="클릭하여 PID 복사" aria-label="PID ${escapeHtml(v)} 복사">${hl(v, c)}${COPY_ICON}</button></td>`;
                }
                return `<td class="${cls}" data-col="${c}">${isEmptyVal(v) ? escapeHtml(v) : hl(v, c)}</td>`;
            }).join('');
            const sel = selRows.has(row);
            return `<tr data-idx="${start + i}"${sel ? ' class="row-sel" aria-selected="true"' : ''}>${cells}</tr>`;
        }).join('');
        $id('contentTable').innerHTML = html;
        syncStickyCols();

        // stats
        $id('resultStat').textContent = viewData.length.toLocaleString() + '건';
        $id('pageInfo').textContent = viewData.length === 0 ? '표시할 데이터가 없습니다'
            : `${(start + 1).toLocaleString()} – ${Math.min(start + pageSize, viewData.length).toLocaleString()} / 총 ${viewData.length.toLocaleString()}건 · 컬럼 ${visibleCols.length}/${COLUMNS.length}개 표시`;

        renderPager(totalPages);
    }

    /* ══════════ 고정 컬럼(PID·작성자·NO) 위치 ══════════
       작성자의 left = PID 컬럼 실제 너비 (NO 의 left 는 searchLogicPIDv4.html 의 확대/축소 스크립트가 측정). 값 길이·폰트에 따라 달라지므로 렌더 후 측정한다. */
    function syncStickyCols() {
        const th = $id('headerInfo').firstElementChild;
        if (th) $id('infoTable').style.setProperty('--pid-w', th.getBoundingClientRect().width + 'px');
    }
    window.addEventListener('resize', syncStickyCols);

    /* ══════════ PID 클릭 → 클립보드 복사 ══════════ */
    const COPY_ICON = '<svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>';

    $id('contentTable').addEventListener('click', async (e) => {
        const btn = e.target.closest('.pid-copy');
        if (!btn) return;
        const pid = btn.dataset.copy;
        await copyText(pid);
        document.querySelectorAll('.pid-copy.copied').forEach(b => b.classList.remove('copied'));
        btn.classList.add('copied');
        clearTimeout(btn._copiedTimer);
        btn._copiedTimer = setTimeout(() => btn.classList.remove('copied'), 1200);
        toast(`PID "${pid}" 를 복사했습니다.`);
    });

    /* ══════════ 행 클릭 → 연분홍 표시 (다시 클릭하면 해제) ══════════
       · 여러 행을 동시에 표시할 수 있다 (비교용)
       · PID 복사 버튼 클릭, 글자 드래그 선택 중에는 표시를 바꾸지 않는다
       · Esc 또는 상단 "N행 표시됨" 칩 → 전체 해제, 새로 검색하면 초기화 */
    function updateSelInfo() {
        $id('selCount').textContent = selRows.size.toLocaleString();
        $id('selInfo').classList.toggle('hidden', selRows.size === 0);
    }
    function clearRowSel() {
        selRows.clear();
        document.querySelectorAll('#contentTable tr.row-sel').forEach(tr => {
            tr.classList.remove('row-sel');
            tr.removeAttribute('aria-selected');
        });
        updateSelInfo();
    }

    $id('contentTable').addEventListener('click', (e) => {
        if (e.target.closest('.pid-copy')) return;                 // PID 복사는 그쪽 동작만
        if (String(window.getSelection() || '').length > 0) return; // 드래그로 글자 선택 중
        const tr = e.target.closest('tr[data-idx]');
        if (!tr) return;
        const row = viewData[parseInt(tr.dataset.idx, 10)];
        if (!row) return;

        const on = !selRows.has(row);
        if (on) selRows.add(row); else selRows.delete(row);
        tr.classList.toggle('row-sel', on);
        if (on) tr.setAttribute('aria-selected', 'true'); else tr.removeAttribute('aria-selected');
        updateSelInfo();
    });

    $id('selInfo').addEventListener('click', () => {
        clearRowSel();
        toast('표시한 행을 모두 해제했습니다.');
    });

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || selRows.size === 0) return;
        if (!$id('firstRegModal').classList.contains('hidden')) return; // 모달 닫기가 먼저
        if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; // 입력창 Esc(검색어 지우기)는 건드리지 않음
        clearRowSel();
    });

    function renderPager(totalPages) {
        const pager = $id('pager');
        const mk = (label, page, opts = {}) => {
            const dis = opts.disabled ? 'opacity-30 pointer-events-none' : '';
            const on = opts.active
                ? 'bg-apple-blue text-white shadow-btn'
                : 'bg-apple-gray6 dark:bg-white/[.06] hover:bg-apple-gray5 dark:hover:bg-white/[.12]';
            return `<button type="button" class="min-w-[32px] h-[32px] px-2 rounded-[9px] text-[12.5px] font-semibold transition ${on} ${dis}" data-page="${page}">${label}</button>`;
        };

        let pages = [];
        const win = 2;
        for (let p = 1; p <= totalPages; p++) {
            if (p === 1 || p === totalPages || Math.abs(p - curPage) <= win) pages.push(p);
        }
        let html = mk('‹', curPage - 1, { disabled: curPage === 1 });
        let prev = 0;
        for (const p of pages) {
            if (p - prev > 1) html += `<span class="text-apple-gray1 px-1">…</span>`;
            html += mk(p, p, { active: p === curPage });
            prev = p;
        }
        html += mk('›', curPage + 1, { disabled: curPage === totalPages });
        pager.innerHTML = html;
    }

    $id('pager').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-page]');
        if (!btn) return;
        curPage = parseInt(btn.dataset.page, 10);
        renderTable();
    });

    /* 헤더 클릭 정렬 */
    $id('headerInfo').addEventListener('click', (e) => {
        const th = e.target.closest('th[data-col]');
        if (!th) return;
        const col = th.dataset.col;
        if (sortCol === col) { sortDir *= -1; } else { sortCol = col; sortDir = 1; }
        rebuildView();
    });

    /* 결과 내 필터 / 페이지크기 / 빈컬럼 토글 */
    let filterTimer = null;
    $id('tblFilter').addEventListener('input', () => {
        clearTimeout(filterTimer);
        filterTimer = setTimeout(rebuildView, 200);
    });
    $id('pageSize').addEventListener('change', () => { curPage = 1; renderTable(); });
    $id('hideEmptyCols').addEventListener('change', () => { computeVisibleCols(); renderTable(); });

    /* ══════════ Row hover 툴팁: KEY→VAL 요약 ══════════ */
    const tipEl = $id('rowTip');
    $id('contentTable').addEventListener('mouseover', (e) => {
        const tr = e.target.closest('tr[data-idx]');
        if (!tr) return;
        const row = viewData[parseInt(tr.dataset.idx, 10)];
        if (!row) return;

        let lines = [];
        for (let k = 1; k <= KEY_MAX; k++) {
            const key = row['KEY' + k], val = row['VAL' + k];
            if (key && key !== '-' && val && val !== '-') {
                lines.push(`<div><span class="tip-k">KEY${k}</span> ${escapeHtml(key)} <span class="opacity-50">→</span> ${escapeHtml(val)}</div>`);
            }
        }
        if (lines.length === 0) { tipEl.classList.remove('show'); return; }
        tipEl.innerHTML = `<div class="font-bold mb-1 text-[12.5px]">${escapeHtml(row.PID ?? '')} · KEY/VAL 요약</div>` + lines.join('');
        tipEl.classList.add('show');
    });
    $id('contentTable').addEventListener('mousemove', (e) => {
        if (!tipEl.classList.contains('show')) return;
        const pad = 16;
        let x = e.clientX + pad, y = e.clientY + pad;
        const r = tipEl.getBoundingClientRect();
        if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - pad;
        if (y + r.height > window.innerHeight - 8) y = e.clientY - r.height - pad;
        tipEl.style.left = x + 'px';
        tipEl.style.top = y + 'px';
    });
    $id('contentTable').addEventListener('mouseleave', () => tipEl.classList.remove('show'));

    /* ══════════ 내보내기 (필터 적용본 전체, 전체 컬럼) ══════════ */
    function buildRows(delim) {
        const esc = (v) => {
            let s = String(v ?? '');
            if (delim === ',' && /[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
            return s;
        };
        const lines = [COLUMNS.map(colLabel).join(delim)];
        for (const row of viewData) {
            lines.push(COLUMNS.map(c => esc(row[c])).join(delim));
        }
        return lines.join('\r\n');
    }

    function exportCSV() {
        if (viewData.length === 0) { toast('내보낼 데이터가 없습니다.'); return; }
        // UTF-8 BOM: 엑셀에서 한글 깨짐 방지
        const blob = new Blob(['﻿' + buildRows(',')], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'csv_Result.csv';
        link.click();
        URL.revokeObjectURL(link.href);
        toast('CSV 파일이 다운로드되었습니다.');
    }

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (err) {
            // http 환경 등 clipboard API 미지원 시 폴백
            const ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            return true;
        }
    }

    async function copyToClipboard() {
        if (viewData.length === 0) { toast('복사할 데이터가 없습니다.'); return; }
        await copyText(buildRows('\t'));
        toast(viewData.length.toLocaleString() + '건이 클립보드에 복사되었습니다. 엑셀에 붙여넣기 하세요.');
    }

    /* ══════════════════════════════════════════════════════════════
     * ★ 최초 등록 조회 (화면 하단 접이식 패널)
     *   검색 조건은 문구(필수) + PID(필수) 뿐이다.
     *   → 그 문구가 처음 등록된 PID · 버전 · 행(NO) · 날짜 · 로직수정자를 팝업 표시
     *
     *   조회 대상 컬럼은 버튼에 따라 갈린다.
     *     · [조회]             → VAL1~VAL20            (/pid/findFirstPID)
     *     · [전체컬럼대상조회] → SPEC/CON/KEY/VAL 전체 (/pid/findFirstPIDAsALLColumn)
     * ════════════════════════════════════════════════════════════ */
    const FR_MODAL_MAX_ROWS = 200;   // 모달 이력 테이블에 그릴 최대 행
    let frLast = null;               // 마지막 조회 결과 (복사 기능용)

    /* 조회 대상 컬럼 라벨 — 모달 부제 / 요약에 그대로 노출된다 */
    const FR_SCOPE_VAL = 'VAL1~VAL20';
    const FR_SCOPE_ALL = 'SPEC1~30 · CON1~30 · KEY1~20 · VAL1~20';

    const modal = $id('firstRegModal');
    const frPanel = $id('frPanel');

    function openModal() {
        modal.classList.remove('hidden');
        requestAnimationFrame(() => modal.classList.add('show'));
    }
    function closeModal() {
        modal.classList.remove('show');
        setTimeout(() => modal.classList.add('hidden'), 180);
    }

    $id('frClose').addEventListener('click', closeModal);
    $id('frCloseBottom').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
    });

    $id('btnFrClear').addEventListener('click', () => {
        $id('frWord').value = '';
        $id('frPid').value = '';
        $id('frWord').focus();
    });

    function frSkeleton() {
        $id('frBody').innerHTML = `
            <div class="fr-grid">
                <div class="fr-skel"></div><div class="fr-skel"></div>
                <div class="fr-skel"></div><div class="fr-skel"></div>
            </div>
            <div class="fr-skel mt-4" style="height:120px"></div>`;
        $id('frFootNote').textContent = '조회 중…';
    }

    function frEmpty(word, msg) {
        $id('frBody').innerHTML = `
            <div class="py-10 flex flex-col items-center justify-center gap-3 text-center">
                <div class="w-14 h-14 rounded-full bg-apple-gray6 dark:bg-white/[.06] flex items-center justify-center">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#AEAEB2" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>
                </div>
                <p class="text-[14.5px] font-semibold">${escapeHtml(msg || '해당 문구의 등록 이력을 찾지 못했습니다')}</p>
                <p class="text-[12.5px] text-apple-gray1">"${escapeHtml(word)}" — 문구를 더 짧게 하거나 PID 명칭이 정확한지 확인해 보세요.</p>
            </div>`;
        $id('frFootNote').textContent = '';
    }

    const dash = (v) => (v && String(v).trim() !== '') ? escapeHtml(v) : '<span class="text-apple-gray1">—</span>';

    /* 서버가 기준일(20250101) 이전을 먼저 보고 없을 때만 이후를 조회하므로,
       결과가 어느 구간에서 나온 것인지 배지로 알려준다. */
    function frBucketBadge(regDate) {
        const base = Date.UTC(2025, 0, 1);
        const key = api._util.dateKey(regDate);
        if (!key) return `<span class="fr-badge server">최초 등록</span>`;
        /*return key < base
            ? `<span class="fr-badge server">2025-01-01 이전 등록</span>`
            : `<span class="fr-badge approx">2025-01-01 이후 등록</span>`;*/
        return '';
    }

    function renderFirstReg(word, pid, result, scopeLabel) {
        const first = result.first;
        const rows = result.rows || [];

        // 같은 버전에서 여러 줄이 걸리면 행(NO) 을 "12 외 2개" 로 요약해 보여준다
        const noLabel = rows.length > 1
            ? `${escapeHtml(rows[0].no || first.no)} <span class="text-[12px] font-semibold text-apple-gray1">외 ${rows.length - 1}개</span>`
            : dash(first.no);

        const tiles = `
            <div class="fr-grid">
                <div class="fr-tile accent"><div class="k">PID</div><div class="v">${dash(first.pid)}</div></div>
                <div class="fr-tile"><div class="k">버전</div><div class="v">${dash(first.version)}</div></div>
                <div class="fr-tile"><div class="k">행 (NO)</div><div class="v">${noLabel}</div></div>
                <div class="fr-tile"><div class="k">등록일</div><div class="v tight">${dash(first.regDate)}</div></div>
                <div class="fr-tile"><div class="k">로직수정자</div><div class="v">${dash(first.username)}</div></div>
            </div>`;

        const metaRow = (k, v) =>
            `<div class="flex gap-3 py-[7px] border-b border-black/[.05] dark:border-white/[.07] last:border-0">
                 <span class="w-[80px] shrink-0 text-apple-gray1 font-semibold">${k}</span>
                 <span class="flex-1 min-w-0 break-all">${v}</span>
             </div>`;

        const meta = `
            <div class="mt-4 rounded-[14px] border border-black/[.06] dark:border-white/[.08] px-4 py-1 text-[12.5px]">
                ${metaRow('검색 문구', `<b>${escapeHtml(word)}</b>`)}
                ${metaRow('검색 대상', escapeHtml(scopeLabel || FR_SCOPE_VAL))}
                ${metaRow('PID 조건', pid ? escapeHtml(pid) : '<span class="text-apple-gray1">전체 PID</span>')}
                ${metaRow('PID 명', dash(first.name))}
                ${metaRow('REMARKS', dash(first.remarks))}
            </div>`;

        // 대표 1건 외에 같은 버전에서 걸린 행이 더 있을 때만 표를 붙인다
        const listRows = rows.slice(0, FR_MODAL_MAX_ROWS).map((r, i) => `
            <tr class="${i === 0 ? 'is-first' : ''}">
                <td class="font-semibold">${i === 0 ? '★ ' : ''}${dash(r.no)}</td>
                <td>${dash(r.pid)}</td>
                <td>${dash(r.version)}</td>
                <td>${dash(r.regDate)}</td>
                <td class="whitespace-nowrap">${dash(r.username)}</td>
                <td class="max-w-[280px] truncate" title="${escapeHtml(r.remarks)}">${dash(r.remarks)}</td>
            </tr>`).join('');

        const detail = rows.length <= 1 ? '' : `
            <div class="mt-5">
                <div class="flex items-center gap-2 mb-2">
                    <h4 class="text-[13px] font-bold">같은 버전에서 걸린 행</h4>
                    <span class="text-[11.5px] text-apple-gray1">${rows.length.toLocaleString()}건 · 행(NO) 오름차순${rows.length > FR_MODAL_MAX_ROWS ? ` (상위 ${FR_MODAL_MAX_ROWS}건 표시)` : ''}</span>
                </div>
                <div class="fr-tbl-wrap">
                    <table class="fr-tbl">
                        <thead><tr><th>행 (NO)</th><th>PID</th><th>버전</th><th>등록일</th><th>로직수정자</th><th>REMARKS</th></tr></thead>
                        <tbody>${listRows}</tbody>
                    </table>
                </div>
            </div>`;

        $id('frBody').innerHTML = `
            <div class="flex items-center gap-2 mb-3 flex-wrap">
                ${frBucketBadge(first.regDate)}
                <span class="text-[12px] text-apple-gray1">이 문구가 가장 먼저 등록된 버전입니다.</span>
            </div>
            ${tiles}${meta}${detail}`;

        $id('frFootNote').textContent = rows.length > 1
            ? `최초 등록 버전에서 ${rows.length.toLocaleString()}개 행이 확인되었습니다.`
            : '최초 등록 1건';
    }

    /**
     * @param preset    {word, pid} — 결과 표 더블클릭 등으로 넘어온 조건 (없으면 입력값 사용)
     * @param allColumn true 면 SPEC/CON/KEY/VAL 전체 컬럼 대상으로 조회한다
     */
    async function runFirstRegistered(preset, allColumn) {
        // 결과 표 더블클릭 등으로 값을 넘겨받으면 접힌 패널을 펴고 조건을 채운다
        if (preset && preset.word !== undefined) {
            frPanel.open = true;
            $id('frWord').value = preset.word;
            $id('frPid').value = preset.pid || '';
        }
        const word = $id('frWord').value.trim();
        const pid  = $id('frPid').value.trim();

        // 검색 문구와 PID 둘 다 필수
        if (!word) {
            frPanel.open = true;
            toast('최초 등록을 확인할 문구를 입력하세요.');
            $id('frWord').focus();
            return;
        }
        if (!pid) {
            frPanel.open = true;
            toast('조회할 PID를 입력하세요.');
            $id('frPid').focus();
            return;
        }

        const scopeLabel = allColumn ? FR_SCOPE_ALL : FR_SCOPE_VAL;

        $id('frModalSub').textContent = `"${word}" · PID ${pid} · 대상 ${scopeLabel}`;
        frSkeleton();
        openModal();

        try {
            const result = await api.findFirstRegistered({ word, pid, allColumn: !!allColumn });
            frLast = { word, pid, result, scopeLabel };

            if (result.msg) { frEmpty(word, result.msg); return; }
            if (!result.first) { frEmpty(word); return; }

            renderFirstReg(word, pid, result, scopeLabel);
        } catch (err) {
            console.error(err);
            frEmpty(word, '조회 중 오류가 발생했습니다 (' + (err && err.message ? err.message : '알 수 없는 오류') + ')');
            toast('최초 등록 조회 중 오류가 발생했습니다.');
        }
    }

    /* 모달 결과 복사 (엑셀 붙여넣기용 TSV) */
    $id('frCopy').addEventListener('click', async () => {
        if (!frLast || !frLast.result || !frLast.result.rows.length) { toast('복사할 결과가 없습니다.'); return; }
        const lines = ['PID\t버전\t행(NO)\t등록일\t로직수정자\tPID명\tREMARKS'];
        frLast.result.rows.forEach(r => {
            lines.push([r.pid, r.version, r.no, r.regDate, r.username, r.name, r.remarks].map(v => String(v ?? '')).join('\t'));
        });
        await copyText(lines.join('\r\n'));
        toast(frLast.result.rows.length.toLocaleString() + '건이 클립보드에 복사되었습니다.');
    });

    /* [비활성화 2026-09-07] 결과 테이블 셀 더블클릭 → 최초 등록 조회 기능. 재사용 시 아래 주석 해제 */
//     /* 결과 테이블 셀 더블클릭 → 그 값 + 그 행의 PID 로 최초 등록 조회 (PID 도 필수라 함께 채운다) */
//     $id('contentTable').addEventListener('dblclick', (e) => {
//         const td = e.target.closest('td[data-col]');
//         if (!td) return;
//         const text = td.textContent.trim();
//         if (!text || text === '-') return;
//         if (td.dataset.col === 'PID') return;           // PID 컬럼은 문구가 아니다
// 
//         const tr = td.closest('tr[data-idx]');
//         const row = tr ? viewData[parseInt(tr.dataset.idx, 10)] : null;
//         runFirstRegistered({ word: text, pid: row ? String(row.PID ?? '').trim() : '' });
//     });

    /* ══════════════════════════════════════════════════════════════
     * ★ 결과 내 상세 필터 — 서버 재조회 없이 받아 둔 결과(rawData)만 거른다
     *   1) 항목 조건 : [항목][포함/일치/미포함][값]  (+ 선택: 같은 번호의 두 번째 항목)
     *        · 하나만 : 그 항목 1..N 칸 중 하나라도 만족 (미포함은 "모든 칸에 없음")
     *        · 두 항목: 같은 번호 i 에서 둘 다 만족하는 i 가 있으면 통과 (예: SPEC3 ↔ CON3)
     *        · 조건이 여러 개면 모두 만족(AND)
     *   2) PID 표시 : 체크 해제한 PID 의 행은 숨긴다
     *   새로 검색하면 초기화된다. CSV / Copy 도 필터가 적용된 결과 기준.
     * ════════════════════════════════════════════════════════════ */
    const RF_FIELDS = ['SPEC', 'CON', 'KEY', 'VAL'];
    const RF_OPS = [
        { v: 'has', l: '포함' },
        { v: 'eq',  l: '일치' },
        { v: 'not', l: '미포함' },
    ];
    const rfMax = (f) => (f === 'SPEC' || f === 'CON') ? SPEC_MAX : KEY_MAX;
    let rfSeq = 0;
    let rfTimer = null;
    const rfSchedule = () => { clearTimeout(rfTimer); rfTimer = setTimeout(rebuildView, 200); };

    function rfNewRule() {
        return { id: ++rfSeq, a: { f: 'SPEC', op: 'has', v: '' }, b: { f: '', op: 'has', v: '' } };
    }

    /* 값이 있는 조건만 골라 소문자·정규식으로 정리 */
    function rfCompile() {
        const out = [];
        for (const r of rfRules) {
            const terms = [r.a, r.b]
                .filter(t => t.f && t.v.trim() !== '')
                .map(t => ({ f: t.f, op: t.op, v: t.v.trim(), q: t.v.trim().toLowerCase(), re: new RegExp('^' + t.f + '\\d+$') }));
            if (terms.length) out.push({ terms });
        }
        return out;
    }

    const rfCell = (row, c) => { const s = String(row[c] ?? ''); return s === '-' ? '' : s.toLowerCase(); };
    const rfHit = (cell, t) => t.op === 'eq' ? cell === t.q
                             : t.op === 'not' ? !cell.includes(t.q)
                             : cell.includes(t.q);

    function rfRowMatch(row, r) {
        if (r.terms.length === 1) {
            const t = r.terms[0], n = rfMax(t.f);
            if (t.op === 'not') {
                for (let i = 1; i <= n; i++) if (rfCell(row, t.f + i).includes(t.q)) return false;
                return true;
            }
            for (let i = 1; i <= n; i++) if (rfHit(rfCell(row, t.f + i), t)) return true;
            return false;
        }
        const [a, b] = r.terms, n = Math.min(rfMax(a.f), rfMax(b.f));
        for (let i = 1; i <= n; i++) {
            if (rfHit(rfCell(row, a.f + i), a) && rfHit(rfCell(row, b.f + i), b)) return true;
        }
        return false;
    }

    /* ── 항목 조건 렌더 ── */
    function rfRuleHtml(r) {
        const fieldOpts = (sel, withNone) =>
            (withNone ? `<option value=""${sel === '' ? ' selected' : ''}>— 없음 —</option>` : '') +
            RF_FIELDS.map(f => `<option value="${f}"${f === sel ? ' selected' : ''}>${f}</option>`).join('');
        const opOpts = (sel) => RF_OPS.map(o => `<option value="${o.v}"${o.v === sel ? ' selected' : ''}>${o.l}</option>`).join('');
        const offB = r.b.f === '' ? ' disabled' : '';
        const on = (r.a.v.trim() || (r.b.f && r.b.v.trim())) ? ' on' : '';
        return `
            <div class="rf-rule${on}" data-rid="${r.id}">
                <select class="form-select" data-k="a.f" aria-label="항목">${fieldOpts(r.a.f, false)}</select>
                <select class="form-select rf-op" data-k="a.op" aria-label="비교 방식">${opOpts(r.a.op)}</select>
                <input type="search" class="form-input" data-k="a.v" value="${escapeHtml(r.a.v)}" placeholder="값" aria-label="값" autocomplete="off">
                <span class="rf-pair" title="두 번째 항목을 고르면 같은 번호끼리 비교합니다">같은 번호 ↔</span>
                <select class="form-select" data-k="b.f" aria-label="같은 번호로 비교할 두 번째 항목">${fieldOpts(r.b.f, true)}</select>
                <select class="form-select rf-op" data-k="b.op" aria-label="두 번째 비교 방식"${offB}>${opOpts(r.b.op)}</select>
                <input type="search" class="form-input" data-k="b.v" value="${escapeHtml(r.b.v)}" placeholder="두 번째 값" aria-label="두 번째 값" autocomplete="off"${offB}>
                <button type="button" class="rf-del" data-del="${r.id}" title="이 조건 삭제" aria-label="이 조건 삭제">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
                </button>
            </div>`;
    }
    function rfRenderRules() {
        $id('rfRules').innerHTML = rfRules.map(rfRuleHtml).join('');
    }

    // 입력 중 포커스가 튀지 않도록 다시 그리지 않고 모델만 고친다
    function rfOnRuleInput(e) {
        const el = e.target.closest('[data-k]');
        if (!el) return;
        const box = el.closest('.rf-rule');
        const r = rfRules.find(x => x.id === +box.dataset.rid);
        if (!r) return;
        const [side, key] = el.dataset.k.split('.');
        r[side][key] = el.value;

        if (el.dataset.k === 'b.f') {   // 두 번째 항목 "없음" ↔ 선택 시 입력 잠금 전환
            box.querySelectorAll('[data-k="b.op"], [data-k="b.v"]').forEach(x => { x.disabled = el.value === ''; });
        }
        box.classList.toggle('on', !!(r.a.v.trim() || (r.b.f && r.b.v.trim())));
        rfSchedule();
    }
    $id('rfRules').addEventListener('input', rfOnRuleInput);
    $id('rfRules').addEventListener('change', rfOnRuleInput);
    $id('rfRules').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-del]');
        if (!btn) return;
        rfRules = rfRules.filter(x => x.id !== +btn.dataset.del);
        if (rfRules.length === 0) rfRules.push(rfNewRule()); // 빈 줄 하나는 남겨 둔다
        rfRenderRules();
        rebuildView();
    });
    $id('rfAddRule').addEventListener('click', () => {
        rfRules.push(rfNewRule());
        rfRenderRules();
        $id('rfRules').lastElementChild?.querySelector('[data-k="a.v"]')?.focus();
    });

    /* ── PID 표시 목록 ── */
    function rfPidMatches() {
        const q = $id('rfPidSearch').value.trim().toLowerCase();
        return q ? rfPidCounts.filter(([pid]) => pid.toLowerCase().includes(q)) : rfPidCounts;
    }
    function rfRenderPidList() {
        const list = rfPidMatches();
        $id('rfPidList').innerHTML = list.length === 0
            ? `<p class="px-2 py-2 text-[12.5px] text-apple-gray1">${rfPidCounts.length ? '찾는 PID 가 없습니다.' : '검색 결과가 없습니다.'}</p>`
            : list.map(([pid, n]) => {
                const off = rfHiddenPids.has(pid);
                return `<label class="rf-pid${off ? ' off' : ''}">
                            <input type="checkbox" data-pid="${escapeHtml(pid)}"${off ? '' : ' checked'}>
                            <span class="t">${escapeHtml(pid || '(빈 PID)')}</span>
                            <span class="n">${n.toLocaleString()}행</span>
                        </label>`;
            }).join('');
        rfUpdatePidStat();
    }
    function rfUpdatePidStat() {
        $id('rfPidStat').textContent = rfPidCounts.length
            ? `총 ${rfPidCounts.length.toLocaleString()}개` + (rfHiddenPids.size ? ` · ${rfHiddenPids.size.toLocaleString()}개 숨김` : '')
            : '';
    }
    $id('rfPidList').addEventListener('change', (e) => {
        const cb = e.target.closest('input[data-pid]');
        if (!cb) return;
        const pid = cb.dataset.pid;
        if (cb.checked) rfHiddenPids.delete(pid); else rfHiddenPids.add(pid);
        cb.closest('.rf-pid').classList.toggle('off', !cb.checked);
        rfUpdatePidStat();
        rebuildView();
    });
    $id('rfPidSearch').addEventListener('input', rfRenderPidList);
    $id('rfPidAll').addEventListener('click', () => {
        rfHiddenPids.clear();
        rfRenderPidList(); rebuildView();
    });
    $id('rfPidOnly').addEventListener('click', () => {
        const keep = new Set(rfPidMatches().map(([pid]) => pid));
        rfHiddenPids.clear();
        rfPidCounts.forEach(([pid]) => { if (!keep.has(pid)) rfHiddenPids.add(pid); });
        rfRenderPidList(); rebuildView();
    });
    $id('rfPidHide').addEventListener('click', () => {
        rfPidMatches().forEach(([pid]) => rfHiddenPids.add(pid));
        rfRenderPidList(); rebuildView();
    });

    /* ── 요약 / 배지 / 전체 해제 ── */
    function rfUpdateSummary(beforeCount) {
        const nRule = rfCompiled.length, nPid = rfHiddenPids.size;
        const active = nRule > 0 || nPid > 0;
        $id('rfBadge').textContent = String(nRule + (nPid ? 1 : 0));
        $id('rfBadge').classList.toggle('hidden', !active);
        $id('rfClearAll').classList.toggle('hidden', !active);
        if (!active) {
            $id('rfSummary').textContent = 'SPEC · CON · KEY · VAL 조합이나 PID 로 결과를 바로 거를 수 있습니다.';
            return;
        }
        const parts = [];
        if (nRule) parts.push(`항목 조건 ${nRule}개`);
        if (nPid) parts.push(`PID ${nPid.toLocaleString()}개 숨김`);
        $id('rfSummary').textContent = `${parts.join(' · ')} → ${beforeCount.toLocaleString()}건 중 ${viewData.length.toLocaleString()}건 표시`;
    }

    function rfReset() {
        rfRules = [rfNewRule()];
        rfCompiled = [];
        rfHiddenPids.clear();
        const counts = new Map();
        rawData.forEach(row => { const p = String(row.PID ?? ''); counts.set(p, (counts.get(p) || 0) + 1); });
        rfPidCounts = [...counts.entries()].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true }));
        $id('rfPidSearch').value = '';
        rfRenderRules();
        rfRenderPidList();
        rfUpdateSummary(rawData.length);
    }

    $id('rfClearAll').addEventListener('click', () => {
        rfReset();
        rebuildView();
        toast('상세 필터를 모두 해제했습니다.');
    });

    $id('rfToggle').addEventListener('click', () => {
        const open = $id('rfBody').classList.contains('hidden');
        $id('rfBody').classList.toggle('hidden', !open);
        $id('rfToggle').setAttribute('aria-expanded', String(open));
        if (open) $id('rfRules').querySelector('[data-k="a.v"]')?.focus();
    });

    rfReset();

    /* ══════════ 버튼 바인딩 ══════════ */
    $id('btnSearch').addEventListener('click', searchPID);
    $id('btnExcel').addEventListener('click', searchExcel);
    $id('btnCSV').addEventListener('click', exportCSV);
    $id('btnCopy').addEventListener('click', copyToClipboard);
    $id('btnFirstReg').addEventListener('click', () => runFirstRegistered(null, false));
    $id('btnFirstRegAll').addEventListener('click', () => runFirstRegistered(null, true));

})();
