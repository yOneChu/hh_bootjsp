/**
 * 통합 사양 시뮬레이터 화면 스크립트
 * 화면 : templates/thymeleaf/jongsuk/jongsukSim.html  (GET /jongsuk/sim)
 * 수정 후에는 화면의 script 태그 ?v= 값을 올려 브라우저 캐시를 갱신한다.
 */
'use strict';
(function () {
    const $ = (id) => document.getElementById(id);

    // ═══════════════════════════════ 테마 · 사이드바
    (function initTheme() {
        const dark = localStorage.getItem('theme') !== 'light';
        document.documentElement.classList.toggle('dark', dark);
        $('darkModeToggle').checked = dark;
        $('themeLabel').textContent = dark ? '다크모드' : '라이트모드';
    })();
    $('darkModeToggle').addEventListener('change', function () {
        document.documentElement.classList.toggle('dark', this.checked);
        localStorage.setItem('theme', this.checked ? 'dark' : 'light');
        $('themeLabel').textContent = this.checked ? '다크모드' : '라이트모드';
    });
    document.querySelectorAll('#sidebar .sb-link').forEach(a => a.classList.remove('active'));
    const sbLink = document.querySelector('#sidebar a[href="/jongsuk/sim"]');
    if (sbLink) sbLink.classList.add('active');

    // ═══════════════════════════════ 상수
    const ALL_OPTS = ['C', 'M', 'F', '1', '2', '3'];
    /** 기타 품목(ALL_OPTS 외) 선택을 임시로 막는다. 다시 쓰려면 false 로 바꾼다 */
    const ETC_OPTS_LOCKED = true;
    /** BOM 계산 범위 '전체 블럭' 선택을 임시로 막는다. 다시 쓰려면 false 로 바꾼다 */
    const ALL_MODE_LOCKED = true;
    /** '블럭 품목 선택' 에서 고를 수 있는 최대 품목 수 */
    const MAX_OPTS = 3;
    const DRAFT_KEY = 'jongsukSimDraft';
    const DICT_LIMIT = 150;
    const BOM_PAGE = 300;
    const MORE_MSG = '입력오류메시지가 추가로 있으니 필히 <입력오류 확인> 버튼을 클릭하여 전체 내용을 확인할 것!!!';
    const zerr = (code) => ({ code: code, parts: [code + '_1', code + '_2', code + '_3'] });
    const ZERR_GROUPS = [
        { key: 'mec', label: '기계', items: ['EL_ZERR_M1', 'EL_ZERR_M2', 'EL_ZERR_M3', 'EL_ZERR_M4', 'EL_ZERR_M5', 'EL_ZERR_M6'].map(zerr) },
        { key: 'elec', label: '전기', items: ['EL_ZERR_E1', 'EL_ZERR_E2', 'EL_ZERR_E3', 'EL_ZERR_E4', 'EL_ZERR_E5', 'EL_ZERR_E6'].map(zerr) },
        { key: 'common', label: '공통 · 자동입력', items: ['EL_ZERR_C', 'EL_ZERR_A'].map(zerr) },
        { key: 'floor', label: '층별 취합', items: [{ code: 'EL_ZERR1', parts: ['EL_ZERR1', 'EL_ZERR3'] }, { code: 'EL_ZERR2', parts: ['EL_ZERR2'] }] }
    ];
    const CHANGE_TYPES = {
        ADD:     { label: '추가', cls: 'pill-blue' },
        DELETE:  { label: '삭제', cls: 'pill-red' },
        REPLACE: { label: '자재 변경', cls: 'pill-violet' },
        UPDATE:  { label: '수량·주석 변경', cls: 'pill-amber' },
        SAME:    { label: '같음', cls: 'pill-gray' }
    };
    const STAGES = [
        { key: 'load', title: '공사정보(WIP) 조회' },
        { key: 'override', title: '지정한 영업사양 적용', optional: 'ov' },
        { key: 'iter', title: '종속사양 산출 (층별사양 + AUTO 로직)' },
        { key: 'bom', title: 'BOM 계산 (블럭 PID 전개)', optional: 'bom', alias: ['bomPrep'] },
        { key: 'done', title: '결과 정리' }
    ];

    // ═══════════════════════════════ 상태
    const state = {
        dict: [], dictByCode: new Map(), dictReady: false,
        spec: null,             // { hogi, iOuid, version, description, values }
        rows: [],               // [{ code, value, err }]
        blocks: [], blockByNo: new Map(), blocksReady: false,
        bomMode: ALL_MODE_LOCKED ? 'OPT' : 'ALL', opts: new Set(), picked: [], blockOpt: '',
        job: null, poll: null, tick: null,
        result: null, tab: null, bomFilter: 'CHANGED', bomQ: '', bomShown: BOM_PAGE, chgQ: '',
        zerr: [], zerrOnlyChanged: false
    };

    // ═══════════════════════════════ 유틸
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtN = (n) => Number(n || 0).toLocaleString('ko-KR');
    const fmtSec = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    const fmtDur = (ms) => { const s = Math.round((ms || 0) / 1000); return s < 60 ? s + '초' : Math.floor(s / 60) + '분 ' + (s % 60) + '초'; };
    const fmtQty = (q) => q == null ? '' : String(q);
    const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3000); };
    const upper = (s) => String(s == null ? '' : s).trim().toUpperCase();

    function hl(text, toks) {
        const s = String(text == null ? '' : text);
        if (!toks.length || !s) return esc(s);
        const lc = s.toLowerCase();
        const marks = [];
        toks.forEach(t => { let from = 0, i; while ((i = lc.indexOf(t, from)) !== -1) { marks.push([i, i + t.length]); from = i + t.length; } });
        if (!marks.length) return esc(s);
        marks.sort((a, b) => a[0] - b[0]);
        let out = '', pos = 0;
        marks.forEach(m => { const st = Math.max(m[0], pos); if (st >= m[1]) return; out += esc(s.slice(pos, st)) + '<mark class="hl">' + esc(s.slice(st, m[1])) + '</mark>'; pos = m[1]; });
        return out + esc(s.slice(pos));
    }

    async function getJson(url, opts) {
        const res = await fetch(url, Object.assign({ headers: { Accept: 'application/json' } }, opts || {}));
        let body = null;
        try { body = await res.json(); } catch (ignore) { body = null; }
        if (!res.ok) {
            const err = new Error((body && body.error) || ('서버 오류 (HTTP ' + res.status + ')'));
            err.status = res.status; err.body = body;
            throw err;
        }
        return body;
    }

    /** 특성의 현재값 (공사정보 키는 컬럼명이라 대문자로도 찾는다) */
    function currentValue(code) {
        if (!state.spec) return null;
        const v = state.spec.values;
        if (Object.prototype.hasOwnProperty.call(v, code)) return v[code];
        const u = upper(code);
        return Object.prototype.hasOwnProperty.call(v, u) ? v[u] : null;
    }
    /** 코드 특성의 값 DES → NAME */
    function valueName(item, des) {
        if (!item || !item.cnt || des == null || des === '') return '';
        const p = item.byDes.get(des);
        return p ? p[0] : '';
    }

    // ═══════════════════════════════ 초안 저장 (새로고침해도 입력 유지)
    function saveDraft() {
        try {
            localStorage.setItem(DRAFT_KEY, JSON.stringify({
                hogi: $('hogi').value.trim(), rows: state.rows.map(r => ({ code: r.code, value: r.value })),
                bomMode: state.bomMode, opts: Array.from(state.opts), picked: state.picked,
                iterations: $('iterations').value, stopWhenStable: $('stopWhenStable').checked
            }));
        } catch (ignore) { /* 저장 공간 없음 */ }
    }
    function loadDraft() {
        try {
            const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
            if (!d) return;
            if (d.hogi) $('hogi').value = d.hogi;
            state.rows = (d.rows || []).filter(r => r && r.code).map(r => ({ code: r.code, value: r.value == null ? '' : String(r.value), err: '' }));
            if (['NONE', 'ALL', 'OPT', 'BLOCK'].includes(d.bomMode) && !(ALL_MODE_LOCKED && d.bomMode === 'ALL')) state.bomMode = d.bomMode;
            if (Array.isArray(d.opts) && d.opts.length) state.opts = new Set(d.opts.filter(k => !ETC_OPTS_LOCKED || ALL_OPTS.includes(k)));
            // 최대 개수 제한 전에 저장된 초안(기본값 = 전체 품목)은 버리고 다시 고르게 한다
            if (state.opts.size > MAX_OPTS) state.opts = new Set();
            if (Array.isArray(d.picked)) state.picked = d.picked.filter(Boolean);
            if (['1', '2', '3', '4'].includes(String(d.iterations))) $('iterations').value = String(d.iterations);
            if (typeof d.stopWhenStable === 'boolean') $('stopWhenStable').checked = d.stopWhenStable;
        } catch (ignore) { /* 깨진 초안은 무시 */ }
    }

    // ═══════════════════════════════ 1. 호기 · 현재 사양
    function setHogiError(msg) {
        $('hogi').setAttribute('aria-invalid', msg ? 'true' : 'false');
        $('hogiError').textContent = msg;
        $('hogiError').classList.toggle('is-off', !msg);
    }
    function validHogi(h) { return /^[0-9A-Z_\-]{3,30}$/.test(h); }

    async function loadSpec() {
        const hogi = upper($('hogi').value);
        $('hogi').value = hogi;
        if (!hogi) { setHogiError('호기번호를 입력하세요.'); $('hogi').focus(); return; }
        if (!validHogi(hogi)) { setHogiError('호기번호는 영문 대문자, 숫자만 입력할 수 있습니다. (예: 206663L01)'); $('hogi').focus(); return; }
        if ((state.spec && state.spec.hogi === hogi) || state.specLoading === hogi) return;
        state.specLoading = hogi;
        setHogiError('');
        const btn = $('loadSpecBtn');
        btn.disabled = true; btn.textContent = '불러오는 중…';
        try {
            state.spec = await getJson('/jongsuk/api/spec?hogi=' + encodeURIComponent(hogi));
            $('hogiInfo').innerHTML = '<span class="pill pill-green">불러옴</span> <b>' + esc(state.spec.hogi) + '</b> · '
                + esc([state.spec.description, state.spec.version ? '버전 ' + state.spec.version : '', state.spec.iOuid].filter(Boolean).join(' · '));
            renderRows(); renderDict(); saveDraft();
        } catch (e) {
            state.spec = null;
            setHogiError(e.message);
            $('hogiInfo').textContent = '호기를 불러오면 특성마다 현재값이 함께 보입니다.';
            renderRows(); renderDict();
        } finally {
            state.specLoading = null;
            btn.disabled = false; btn.textContent = '불러오기';
            updateRunSummary();
        }
    }
    $('loadSpecBtn').addEventListener('click', loadSpec);
    $('hogi').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); loadSpec(); } });
    $('hogi').addEventListener('input', function () {
        if (this.getAttribute('aria-invalid') === 'true') setHogiError('');
        if (state.spec && state.spec.hogi !== upper(this.value)) {
            state.spec = null;
            $('hogiInfo').textContent = '호기가 바뀌었습니다. 불러오기를 누르면 현재값이 보입니다.';
            renderRows(); renderDict();
        }
        updateRunSummary(); saveDraft();
    });
    $('hogi').addEventListener('change', () => { if (validHogi(upper($('hogi').value))) loadSpec(); });

    // ═══════════════════════════════ 2. 특성 찾기 (특성코드 목록 : /mlb/codeListData, 육상만)
    async function loadDict() {
        try {
            const data = await getJson('/mlb/codeListData');
            state.dict = (Array.isArray(data) ? data : []).filter(r => r.d !== 'S' && r.c).map(r => {
                const v = Array.isArray(r.v) ? r.v : [];   // [NAME, DES]
                const it = { c: r.c, n: r.n || '', g: r.g || '', v: v, cnt: v.length, byDes: new Map(v.map(p => [p[1], p])) };
                it.lcHead = (it.c + '\u0001' + it.n + '\u0001' + it.g).toLowerCase();
                it.lcVals = v.map(p => (p[0] + '\u0001' + p[1]).toLowerCase()).join('\u0002');
                return it;
            });
            state.dictByCode = new Map(state.dict.map(it => [upper(it.c), it]));
            state.dictReady = true;
            $('dictQ').disabled = false;
        } catch (e) {
            $('dictCount').textContent = '불러오지 못했습니다';
            $('dictList').innerHTML = '<div class="empty-note">특성 목록을 불러오지 못했습니다 (' + esc(e.message) + ').<br>일괄 입력으로 직접 넣을 수 있습니다.<br><button type="button" class="link-btn mt-2" id="dictRetry">다시 불러오기</button></div>';
            const r = $('dictRetry'); if (r) r.addEventListener('click', loadDict);
            return;
        }
        renderDict(); renderRows();
    }

    let dictMatches = [], dictKb = -1;
    function renderDict() {
        if (!state.dictReady) return;
        const toks = $('dictQ').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const added = new Set(state.rows.map(r => upper(r.code)));
        const out = [];
        for (const it of state.dict) {
            if (toks.length) {
                let ok = true, rank = 3;
                for (const t of toks) {
                    if (it.lcHead.indexOf(t) !== -1) continue;
                    if (it.lcVals.indexOf(t) !== -1) { rank = 4; continue; }
                    ok = false; break;
                }
                if (!ok) continue;
                const lc = it.c.toLowerCase(), t0 = toks[0];
                if (rank === 3) rank = lc === t0 ? 0 : lc.startsWith(t0) ? 1 : lc.indexOf(t0) !== -1 ? 2 : 3;
                out.push({ it, rank });
            } else out.push({ it, rank: 5 });
        }
        out.sort((a, b) => a.rank - b.rank || (a.it.c < b.it.c ? -1 : a.it.c > b.it.c ? 1 : 0));
        dictMatches = out.slice(0, DICT_LIMIT).map(x => x.it);
        dictKb = Math.min(dictKb, dictMatches.length - 1);
        $('dictCount').textContent = toks.length ? fmtN(out.length) + '개 찾음' : '육상 특성 ' + fmtN(state.dict.length) + '개';
        if (!dictMatches.length) {
            $('dictList').innerHTML = '<div class="empty-note">맞는 특성이 없습니다.<br>검색어를 줄이거나 일괄 입력으로 직접 넣으세요.</div>';
            return;
        }
        let html = dictMatches.map((it, i) => {
            const isAdded = added.has(upper(it.c));
            const cur = currentValue(it.c);
            const curTxt = cur == null ? '' : (cur === '' ? '현재 : (비어 있음)' : '현재 : ' + cur + (valueName(it, cur) ? ' · ' + valueName(it, cur) : ''));
            return '<button type="button" class="dict-row' + (i === dictKb ? ' kb' : '') + '" role="option" data-code="' + esc(it.c) + '" aria-selected="false"' + (isAdded ? ' aria-disabled="true"' : '') + '>'
                + '<div class="flex-1 min-w-0"><div class="flex items-baseline gap-2 min-w-0"><span class="c mono">' + hl(it.c, toks) + '</span>'
                + '<span class="n">' + (it.n ? hl(it.n, toks) : '') + '</span></div>'
                + (curTxt ? '<div class="cur">' + esc(curTxt) + '</div>' : '') + '</div>'
                + '<span class="add">' + (isAdded ? '추가됨' : (it.cnt ? '값 ' + it.cnt + '개 · 추가' : '추가')) + '</span></button>';
        }).join('');
        if (out.length > DICT_LIMIT) html += '<div class="empty-note" style="padding:14px">' + fmtN(out.length - DICT_LIMIT) + '개 더 있습니다. 검색어를 더 넣어 좁히세요.</div>';
        $('dictList').innerHTML = html;
    }
    let dictTimer = null;
    $('dictQ').addEventListener('input', () => { clearTimeout(dictTimer); dictTimer = setTimeout(() => { dictKb = -1; renderDict(); }, 120); });
    $('dictQ').addEventListener('keydown', e => {
        if (!dictMatches.length) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            dictKb = e.key === 'ArrowDown' ? Math.min(dictMatches.length - 1, dictKb + 1) : Math.max(0, dictKb - 1);
            renderDict();
            const el = $('dictList').querySelector('.dict-row.kb'); if (el) el.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
            e.preventDefault();
            addRow((dictMatches[dictKb >= 0 ? dictKb : 0]).c, null, true);
        } else if (e.key === 'Escape') { $('dictQ').value = ''; dictKb = -1; renderDict(); }
    });
    $('dictList').addEventListener('click', e => {
        const b = e.target.closest('.dict-row');
        if (!b) return;
        if (b.getAttribute('aria-disabled') === 'true') { focusRow(b.dataset.code); return; }
        addRow(b.dataset.code, null, true);
    });

    // ═══════════════════════════════ 지정 목록
    function addRow(code, value, focus) {
        const c = String(code || '').trim();
        if (!c) return false;
        const exist = state.rows.find(r => upper(r.code) === upper(c));
        if (exist) {
            if (value != null) { exist.value = value; exist.err = ''; }
            renderRows(); renderDict(); saveDraft();
            if (focus) focusRow(exist.code);
            return false;
        }
        const it = state.dictByCode.get(upper(c));
        let v = value;
        if (v == null) { const cur = currentValue(c); v = cur == null ? '' : cur; }   // 처음엔 현재값으로 채운다
        state.rows.push({ code: it ? it.c : c, value: String(v), err: '' });
        renderRows(); renderDict(); saveDraft(); updateRunSummary();
        if (focus) focusRow(it ? it.c : c);
        return true;
    }
    function focusRow(code) {
        const el = $('ovBody').querySelector('[data-input="' + CSS.escape(code) + '"]');
        if (el) { el.focus(); if (el.select) el.select(); el.closest('tr').scrollIntoView({ block: 'nearest' }); }
    }

    /** 행 검사 : 코드 특성은 목록 값만 (빈 값은 허용), 특성 목록에 없는 코드는 경고만 (서버에서 다시 검사) */
    function rowCheck(r) {
        const it = state.dictByCode.get(upper(r.code));
        if (r.err) return { level: 'err', msg: r.err };
        if (!state.dictReady) return null;
        if (!it) return { level: 'warn', msg: '특성 목록에 없는 코드입니다. 실행할 때 서버에서 확인합니다.' };
        if (it.cnt && r.value !== '' && !it.byDes.has(r.value)) return { level: 'err', msg: '목록에 없는 값입니다.' };
        return null;
    }

    function renderRows() {
        $('ovCount').textContent = state.rows.length + '건';
        $('clearOvBtn').disabled = !state.rows.length;
        if (!state.rows.length) {
            $('ovBody').innerHTML = '<tr><td colspan="4"><div class="empty-note">지정한 영업사양이 없습니다.<br>왼쪽 목록에서 특성을 누르면 여기에 추가됩니다.</div></td></tr>';
            return;
        }
        $('ovBody').innerHTML = state.rows.map((r, i) => {
            const it = state.dictByCode.get(upper(r.code));
            const cur = currentValue(r.code);
            const chk = rowCheck(r);
            const same = cur != null && cur === r.value;
            const curHtml = cur == null ? '<span class="muted">' + (state.spec ? '(공사정보에 없음)' : '-') + '</span>'
                : (cur === '' ? '<span class="muted">(비어 있음)</span>' : '<span class="mono">' + esc(cur) + '</span>' + (valueName(it, cur) ? '<div class="ov-hint">' + esc(valueName(it, cur)) + '</div>' : ''));
            const inputId = 'ov_' + i;
            let ctl;
            if (it && it.cnt) {
                const known = r.value === '' || it.byDes.has(r.value);
                ctl = '<select id="' + inputId + '" class="form-select form-input sm" data-input="' + esc(r.code) + '" data-i="' + i + '" aria-label="' + esc(r.code) + ' 지정값"'
                    + (chk && chk.level === 'err' ? ' aria-invalid="true"' : '') + '>'
                    + '<option value=""' + (r.value === '' ? ' selected' : '') + '>(빈 값)</option>'
                    + (known ? '' : '<option value="' + esc(r.value) + '" selected>' + esc(r.value) + ' — 목록에 없음</option>')
                    + it.v.map(p => '<option value="' + esc(p[1]) + '"' + (p[1] === r.value ? ' selected' : '') + '>' + esc(p[1]) + ' · ' + esc(p[0]) + '</option>').join('')
                    + '</select>';
            } else {
                ctl = '<input id="' + inputId + '" type="text" class="form-input sm mono" data-input="' + esc(r.code) + '" data-i="' + i + '" value="' + esc(r.value) + '" aria-label="' + esc(r.code) + ' 지정값" autocomplete="off" spellcheck="false"'
                    + (chk && chk.level === 'err' ? ' aria-invalid="true"' : '') + '>';
            }
            const hint = chk ? '<div class="' + (chk.level === 'err' ? 'field-error' : 'ov-hint') + '">' + esc(chk.msg) + '</div>'
                : (same ? '<div class="ov-hint">현재값과 같습니다</div>' : (r.value !== '' && cur != null ? '<div class="ov-hint" style="color:#0062C4">변경 : ' + esc(cur === '' ? '(빈 값)' : cur) + ' → ' + esc(r.value) + '</div>' : ''));
            return '<tr' + (chk && chk.level === 'err' ? ' class="has-err"' : '') + '>'
                + '<td><div class="ov-code mono">' + esc(r.code) + '</div><div class="ov-name">' + esc(it ? it.n : '') + '</div></td>'
                + '<td class="ov-cur">' + curHtml + '</td>'
                + '<td>' + ctl + hint + '</td>'
                + '<td><button type="button" class="icon-btn del" data-del="' + i + '" aria-label="' + esc(r.code) + ' 빼기" title="빼기">'
                + '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></td></tr>';
        }).join('');
    }
    $('ovBody').addEventListener('change', e => {
        const el = e.target.closest('[data-i]');
        if (!el) return;
        const r = state.rows[+el.dataset.i];
        if (!r) return;
        r.value = el.value.trim(); r.err = '';
        renderRows(); saveDraft(); updateRunSummary();
        focusRow(r.code);
    });
    $('ovBody').addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.matches('input[data-i]')) { e.preventDefault(); e.target.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    $('ovBody').addEventListener('click', e => {
        const b = e.target.closest('[data-del]');
        if (!b) return;
        const r = state.rows.splice(+b.dataset.del, 1)[0];
        renderRows(); renderDict(); saveDraft(); updateRunSummary();
        if (r) toast(r.code + ' 를 뺐습니다.');
    });
    $('clearOvBtn').addEventListener('click', () => {
        if (!state.rows.length || !confirm('지정한 영업사양 ' + state.rows.length + '건을 모두 지울까요?')) return;
        state.rows = [];
        renderRows(); renderDict(); saveDraft(); updateRunSummary();
    });

    // 일괄 입력
    $('bulkBtn').addEventListener('click', () => {
        const lines = $('bulkText').value.split(/\r?\n/);
        let added = 0, updated = 0;
        const bad = [];
        lines.forEach((ln, i) => {
            const s = ln.trim();
            if (!s) return;
            const m = s.match(/^([A-Za-z0-9_$]+)\s*(?:\t|=|,|:|\s)\s*(.*)$/) || s.match(/^([A-Za-z0-9_$]+)$/);
            if (!m) { bad.push(i + 1); return; }
            const code = m[1];
            let val = (m[2] == null ? '' : m[2]).trim();
            if (val.length >= 2 && /^["'].*["']$/.test(val)) val = val.slice(1, -1);
            if (addRow(code, val, false)) added++; else updated++;
        });
        $('bulkMsg').textContent = '추가 ' + added + '건, 값 바꿈 ' + updated + '건' + (bad.length ? ' · 읽지 못한 줄 : ' + bad.join(', ') : '');
        if (!bad.length && (added || updated)) $('bulkText').value = '';
    });

    // ═══════════════════════════════ 3. BOM 범위
    const MODE_HELP = {
        NONE: '종속사양 산출까지만 합니다. 가장 빠릅니다.',
        ALL: 'PLM BOM 계산(C·M·F·1·2·3)과 같은 범위의 모든 블럭을 계산합니다. 블럭이 많아 오래 걸릴 수 있습니다.',
        OPT: '고른 품목의 블럭만 계산합니다. 품목은 최대 ' + MAX_OPTS + '개까지 고를 수 있습니다.',
        BLOCK: '입력하거나 고른 블럭만 계산합니다. 확인하고 싶은 블럭이 정해져 있을 때 가장 빠릅니다.'
    };
    if (ALL_MODE_LOCKED) {
        const allBtn = document.querySelector('#bomModeSeg button[data-mode="ALL"]');
        allBtn.disabled = true; allBtn.title = '지금은 선택할 수 없습니다.';
    }
    function setMode(mode) {
        if (ALL_MODE_LOCKED && mode === 'ALL') return;
        state.bomMode = mode;
        document.querySelectorAll('#bomModeSeg button').forEach(b => {
            const on = b.dataset.mode === mode;
            b.setAttribute('aria-checked', String(on)); b.setAttribute('aria-pressed', String(on)); b.tabIndex = on ? 0 : -1;
        });
        $('bomModeHelp').textContent = MODE_HELP[mode];
        $('optBox').classList.toggle('is-off', mode !== 'OPT');
        $('blockBox').classList.toggle('is-off', mode !== 'BLOCK');
        if ((mode === 'OPT' || mode === 'BLOCK' || mode === 'ALL') && !state.blocksReady) loadBlocks();
        updateRunSummary(); saveDraft();
    }
    $('bomModeSeg').addEventListener('click', e => { const b = e.target.closest('button[data-mode]'); if (b) setMode(b.dataset.mode); });
    $('bomModeSeg').addEventListener('keydown', e => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        const btns = Array.from(document.querySelectorAll('#bomModeSeg button:not(:disabled)'));
        const i = btns.findIndex(b => b.dataset.mode === state.bomMode);
        const n = btns[(i + (e.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length];
        setMode(n.dataset.mode); n.focus(); e.preventDefault();
    });

    async function loadBlocks() {
        if (state.blocksLoading) return;
        state.blocksLoading = true;
        $('blockList').innerHTML = '<div class="empty-note">블럭 목록을 불러오는 중…</div>';
        try {
            state.blocks = await getJson('/jongsuk/api/blocks');
            state.blockByNo = new Map(state.blocks.map(b => [upper(b.no), b]));
            state.blocksReady = true;
            $('blockQ').disabled = false;
        } catch (e) {
            $('blockList').innerHTML = '<div class="empty-note">블럭 목록을 불러오지 못했습니다 (' + esc(e.message) + ').<br>블럭번호를 직접 입력할 수 있습니다.</div>';
        } finally {
            state.blocksLoading = false;
        }
        renderOpts(); renderBlockFilter(); renderBlockList(); renderTags(); updateRunSummary();
    }
    function optCounts() {
        const c = {};
        state.blocks.forEach(b => { if (b.opt) c[b.opt] = (c[b.opt] || 0) + 1; });
        return c;
    }
    /** 품목 칩 : PLM BOM 계산 품목(C·M·F·1·2·3)은 바로 보이고, 그 외는 "기타 품목" 아래에 접어 둔다 */
    function renderOpts() {
        const c = optCounts();
        const chip = (k) => '<button type="button" class="chip" data-opt="' + esc(k) + '" aria-pressed="' + state.opts.has(k) + '">'
            + esc(k) + (c[k] != null ? '<span class="n">' + fmtN(c[k]) + '</span>' : '') + '</button>';
        const etc = Object.keys(c).filter(k => !ALL_OPTS.includes(k)).sort();
        $('optChips').innerHTML = ALL_OPTS.map(chip).join('');
        $('optChipsEtc').innerHTML = etc.map(chip).join('');
        if (ETC_OPTS_LOCKED) $('optEtcHelp').textContent = 'PLM 엘리베이터 BOM 계산(C·M·F·1·2·3)에 쓰지 않는 품목입니다. 지금은 선택할 수 없습니다.';
        $('optEtcBox').classList.toggle('is-off', !etc.length);
        // 기타 품목을 고른 상태면 (저장된 입력 등) 펼쳐서 보이게 한다
        if (etc.some(k => state.opts.has(k))) $('optEtcBox').open = true;
        syncOptLimit(); renderEtcSummary();
    }
    /** 최대 개수를 고르면 나머지 칩을 잠그고, 하나를 빼면 다시 푼다 */
    function syncOptLimit() {
        const full = state.opts.size >= MAX_OPTS;
        $('optBox').querySelectorAll('[data-opt]').forEach(b => {
            const k = b.dataset.opt;
            b.disabled = (ETC_OPTS_LOCKED && !ALL_OPTS.includes(k)) || (full && !state.opts.has(k));
        });
    }
    function renderEtcSummary() {
        const picked = Array.from(state.opts).filter(k => !ALL_OPTS.includes(k));
        const n = $('optChipsEtc').querySelectorAll('[data-opt]').length;
        $('optEtcSummary').textContent = '(' + n + '개' + (picked.length ? ' · 선택 ' + picked.join('·') : '') + ')';
    }
    $('optBox').addEventListener('click', e => {
        const b = e.target.closest('[data-opt]');
        if (!b) return;
        const k = b.dataset.opt;
        if (state.opts.has(k)) state.opts.delete(k); else if (state.opts.size < MAX_OPTS) state.opts.add(k); else return;
        b.setAttribute('aria-pressed', String(state.opts.has(k)));
        $('optError').classList.add('is-off');
        syncOptLimit(); renderEtcSummary(); updateRunSummary(); saveDraft();
    });

    /** 블럭 찾기(필터 버튼·목록)에서 숨기는 품목. 블럭번호를 직접 입력하면 지정할 수 있다 */
    const FIND_HIDDEN_OPTS = new Set(['A', 'B', 'E', 'I', 'J', 'L', 'P', 'S', 'X']);
    function renderBlockFilter() {
        const c = optCounts();
        const keys = Object.keys(c).filter(k => !FIND_HIDDEN_OPTS.has(k)).sort((a, b) => (ALL_OPTS.indexOf(a) + 1 || 99) - (ALL_OPTS.indexOf(b) + 1 || 99) || (a < b ? -1 : 1));
        $('blockOptFilter').innerHTML = '<button type="button" data-o="" aria-pressed="' + (state.blockOpt === '') + '">전체</button>'
            + keys.map(k => '<button type="button" data-o="' + esc(k) + '" aria-pressed="' + (state.blockOpt === k) + '">' + esc(k) + '</button>').join('');
    }
    $('blockOptFilter').addEventListener('click', e => {
        const b = e.target.closest('[data-o]');
        if (!b) return;
        state.blockOpt = b.dataset.o;
        renderBlockFilter(); renderBlockList();
    });
    function renderBlockList() {
        if (!state.blocksReady) return;
        const toks = $('blockQ').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const picked = new Set(state.picked);
        const list = state.blocks.filter(b => !FIND_HIDDEN_OPTS.has(b.opt) && (!state.blockOpt || b.opt === state.blockOpt)
            && toks.every(t => (b.no + ' ' + b.name).toLowerCase().indexOf(t) !== -1));
        const shown = list.slice(0, 200);
        $('blockList').innerHTML = shown.length ? shown.map(b => '<button type="button" class="blk-row" data-no="' + esc(b.no) + '" aria-pressed="' + picked.has(b.no) + '">'
            + '<span class="no mono">' + hl(b.no, toks) + '</span><span class="nm">' + hl(b.name, toks) + '</span>'
            + (b.opt ? '<span class="pill pill-gray">' + esc(b.opt) + '</span>' : '')
            + '<span class="text-[12px] font-bold" style="width:44px;text-align:right;color:' + (picked.has(b.no) ? '#34C759' : '#0071E3') + '">' + (picked.has(b.no) ? '선택됨' : '추가') + '</span></button>').join('')
            + (list.length > 200 ? '<div class="empty-note" style="padding:12px">' + fmtN(list.length - 200) + '개 더 있습니다. 검색어로 좁히세요.</div>' : '')
            : '<div class="empty-note">맞는 블럭이 없습니다.</div>';
    }
    let blockTimer = null;
    $('blockQ').addEventListener('input', () => { clearTimeout(blockTimer); blockTimer = setTimeout(renderBlockList, 120); });
    $('blockList').addEventListener('click', e => {
        const b = e.target.closest('[data-no]');
        if (!b) return;
        const no = b.dataset.no;
        const i = state.picked.indexOf(no);
        if (i >= 0) state.picked.splice(i, 1); else state.picked.push(no);
        renderBlockList(); renderTags(); updateRunSummary(); saveDraft();
    });
    function addBlocksFromInput() {
        const parts = $('blockInput').value.split(/[\s,;]+/).map(upper).filter(Boolean);
        const bad = parts.filter(p => !/^[0-9A-Z_\-]{1,30}$/.test(p));
        if (bad.length) { setBlockError('형식이 올바르지 않습니다 : ' + bad.join(', ')); return; }
        let n = 0;
        parts.forEach(p => { if (!state.picked.includes(p)) { state.picked.push(p); n++; } });
        $('blockInput').value = '';
        setBlockError('');
        renderBlockList(); renderTags(); updateRunSummary(); saveDraft();
        if (n) toast('블럭 ' + n + '개를 추가했습니다.');
    }
    function setBlockError(msg) {
        $('blockInput').setAttribute('aria-invalid', msg ? 'true' : 'false');
        $('blockError').textContent = msg; $('blockError').classList.toggle('is-off', !msg);
    }
    $('blockAddBtn').addEventListener('click', addBlocksFromInput);
    $('blockInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addBlocksFromInput(); } });
    $('blockInput').addEventListener('paste', () => setTimeout(() => { if (/[\s,;]/.test($('blockInput').value.trim())) addBlocksFromInput(); }, 0));
    function renderTags() {
        $('blockCount').textContent = state.picked.length + '개';
        $('blockClearBtn').disabled = !state.picked.length;
        $('blockTags').innerHTML = state.picked.length ? state.picked.map(no => {
            const known = !state.blocksReady || state.blockByNo.has(upper(no));
            return '<span class="tag' + (known ? '' : ' bad') + '" title="' + esc(known ? ((state.blockByNo.get(upper(no)) || {}).name || no) : '블럭 정보에 없는 블럭') + '">'
                + '<span class="mono">' + esc(no) + '</span>' + (known ? '' : ' (없음)')
                + '<button type="button" data-untag="' + esc(no) + '" aria-label="' + esc(no) + ' 빼기"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>';
        }).join('') : '<span class="text-[12.5px] muted">아직 지정한 블럭이 없습니다.</span>';
    }
    $('blockTags').addEventListener('click', e => {
        const b = e.target.closest('[data-untag]');
        if (!b) return;
        state.picked = state.picked.filter(x => x !== b.dataset.untag);
        renderBlockList(); renderTags(); updateRunSummary(); saveDraft();
    });
    $('blockClearBtn').addEventListener('click', () => { state.picked = []; renderBlockList(); renderTags(); updateRunSummary(); saveDraft(); });

    function bomBlockCount() {
        if (state.bomMode === 'NONE') return 0;
        if (state.bomMode === 'BLOCK') return state.picked.length;
        if (!state.blocksReady) return null;
        const opts = state.bomMode === 'ALL' ? new Set(ALL_OPTS) : state.opts;
        return state.blocks.filter(b => opts.has(b.opt)).length;
    }
    function updateRunSummary() {
        const hogi = upper($('hogi').value);
        const n = bomBlockCount();
        const bomTxt = state.bomMode === 'NONE' ? 'BOM 계산 안 함'
            : 'BOM ' + (state.bomMode === 'ALL' ? '전체 블럭' : state.bomMode === 'OPT' ? '품목 ' + (Array.from(state.opts).join('·') || '미선택') : '지정 블럭') + (n == null ? '' : ' ' + fmtN(n) + '개');
        $('runSummary').innerHTML = '<b>' + esc(hogi || '호기 미입력') + '</b> · 영업사양 지정 <b>' + state.rows.length + '건</b> · 종속사양 ' + esc($('iterations').value) + '회 · ' + esc(bomTxt)
            + (state.job ? ' <span class="pill pill-blue">실행 중</span>' : '');
    }
    $('iterations').addEventListener('change', () => { updateRunSummary(); saveDraft(); });
    $('stopWhenStable').addEventListener('change', saveDraft);

    // ═══════════════════════════════ 실행
    $('simForm').addEventListener('submit', e => { e.preventDefault(); start(); });

    function validateAll() {
        const hogi = upper($('hogi').value);
        $('hogi').value = hogi;
        if (!hogi) { setHogiError('호기번호를 입력하세요.'); $('hogi').focus(); return false; }
        if (!validHogi(hogi)) { setHogiError('호기번호 형식이 올바르지 않습니다.'); $('hogi').focus(); return false; }
        const bad = state.rows.find(r => { const c = rowCheck(r); return c && c.level === 'err'; });
        if (bad) { toast('지정값을 확인하세요 : ' + bad.code); focusRow(bad.code); return false; }
        if (state.bomMode === 'OPT' && !state.opts.size) {
            $('optError').textContent = '품목을 하나 이상 고르세요.'; $('optError').classList.remove('is-off');
            $('optChips').querySelector('button') && $('optChips').querySelector('button').focus();
            return false;
        }
        if (state.bomMode === 'BLOCK' && !state.picked.length) { setBlockError('블럭을 하나 이상 지정하세요.'); $('blockInput').focus(); return false; }
        return true;
    }

    async function start() {
        if (state.job) { toast('이미 실행 중입니다.'); return; }
        if (!validateAll()) return;
        state.rows.forEach(r => { r.err = ''; });
        const overrides = {};
        state.rows.forEach(r => { overrides[r.code] = r.value; });
        const body = {
            hogi: upper($('hogi').value), overrides: overrides,
            iterations: Number($('iterations').value), stopWhenStable: $('stopWhenStable').checked,
            bomMode: state.bomMode,
            opts: state.bomMode === 'OPT' ? Array.from(state.opts) : [],
            blocks: state.bomMode === 'BLOCK' ? state.picked.slice() : []
        };
        $('runBtn').disabled = true;
        try {
            const job = await getJson('/jongsuk/api/sim', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
            attach(job.jobId, job);
        } catch (e) {
            if (e.status === 409 && e.body && e.body.jobId) {
                toast(e.message + ' 진행 중인 작업을 이어서 봅니다.');
                attach(e.body.jobId, null);
            } else {
                $('runBtn').disabled = false;
                showError(e.message, null);
            }
        }
    }

    function attach(jobId, first) {
        state.job = { id: jobId, t0: Date.now(), serverOffset: 0 };
        history.replaceState(null, '', '?job=' + encodeURIComponent(jobId));
        $('runBtn').disabled = true;
        showState('loading');
        $('loadingHogi').textContent = (first && first.hogi) || '';
        updateRunSummary();
        if (first) renderProgress(first);
        clearInterval(state.tick);
        state.tick = setInterval(() => {
            if (!state.job) return;
            $('elapsed').textContent = fmtSec(Date.now() - state.job.t0);
        }, 1000);
        poll();
    }

    async function poll() {
        if (!state.job) return;
        const id = state.job.id;
        try {
            const st = await getJson('/jongsuk/api/sim/' + encodeURIComponent(id));
            if (!state.job || state.job.id !== id) return;
            renderProgress(st);
            if (st.status === 'DONE') { finish(); state.result = st.result; state.resultMeta = st; renderResult(); return; }
            if (st.status === 'ERROR') { finish(); showError(st.error, st.fieldErrors); return; }
        } catch (e) {
            if (e.status === 404) { finish(); showError(e.message, null); history.replaceState(null, '', location.pathname); return; }
            // 일시적 네트워크 오류는 계속 시도
        }
        state.poll = setTimeout(poll, 1500);
    }

    function finish() {
        clearTimeout(state.poll); clearInterval(state.tick);
        state.job = null;
        $('runBtn').disabled = false;
        updateRunSummary();
    }
    $('detachBtn').addEventListener('click', () => {
        finish();
        showState(state.result ? 'result' : 'none');
        toast('화면 대기를 멈췄습니다. 서버 작업은 계속되며, 주소의 ?job= 으로 다시 열 수 있습니다.');
    });

    function showState(name) {
        $('stateLoading').classList.toggle('is-off', name !== 'loading');
        $('stateError').classList.toggle('is-off', name !== 'error');
        $('resultArea').classList.toggle('is-off', name !== 'result');
    }

    function renderProgress(st) {
        $('loadingHogi').textContent = st.hogi || '';
        $('loadingMsg').textContent = st.message || '';
        if (st.startedAt || st.createdAt) {
            // 서버 시각 기준 경과 (다시 연 경우에도 정확하게)
            const base = st.startedAt || st.createdAt;
            state.job && (state.job.t0 = Date.now() - Math.max(0, (st.now || Date.now()) - base));
        }
        const log = st.log || [];
        const seen = {}; const lastMsg = {};
        log.forEach(l => { const k = stageKey(l.stage); seen[k] = true; lastMsg[k] = l.message; });
        const curKey = stageKey(st.stage);
        const order = STAGES.map(s => s.key);
        const curIdx = order.indexOf(curKey);
        $('stageList').innerHTML = STAGES.map((s, i) => {
            const skip = (s.optional === 'ov' && !st.overrideCount) || (s.optional === 'bom' && st.bomMode === 'NONE');
            let cls = '';
            if (skip) cls = 'skip';
            else if (st.status === 'DONE' || (curIdx > i && curKey !== 'queue')) cls = 'done';
            else if (i === curIdx) cls = 'now';
            const msg = skip ? (s.optional === 'ov' ? '지정한 값 없음' : '계산 안 함') : (lastMsg[s.key] && cls === 'now' ? lastMsg[s.key] : '');
            return '<li class="' + cls + '"><span class="stage-dot" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg></span>'
                + '<div><div class="st-title">' + esc(s.title) + (cls === 'done' ? '<span class="sr-only"> 완료</span>' : cls === 'now' ? '<span class="sr-only"> 진행 중</span>' : '') + '</div>'
                + (msg ? '<div class="st-msg">' + esc(msg) + '</div>' : '') + '</div></li>';
        }).join('') + (curKey === 'queue' ? '<li><div class="st-msg">다른 시뮬레이션이 끝나기를 기다리는 중입니다.</div></li>' : '');
    }
    function stageKey(stage) {
        if (stage === 'bomPrep') return 'bom';
        return stage;
    }

    function showError(msg, fieldErrors) {
        $('errorMsg').textContent = msg || '알 수 없는 오류';
        const list = $('errorList');
        list.innerHTML = '';
        if (fieldErrors && Object.keys(fieldErrors).length) {
            Object.keys(fieldErrors).forEach(code => {
                const r = state.rows.find(x => upper(x.code) === upper(code));
                if (r) r.err = fieldErrors[code];
                list.insertAdjacentHTML('beforeend', '<li class="flex gap-2"><span class="pill pill-red mono">' + esc(code) + '</span><span style="overflow-wrap:anywhere">' + esc(fieldErrors[code]) + '</span></li>');
            });
            renderRows();
            $('errorFixBtn').classList.remove('is-off');
        } else {
            $('errorFixBtn').classList.toggle('is-off', true);
        }
        showState('error');
        $('stateError').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    $('errorFixBtn').addEventListener('click', () => {
        const r = state.rows.find(x => x.err);
        if (r) focusRow(r.code);
    });

    // ═══════════════════════════════ 결과
    function joinParts(map, parts) {
        const vals = parts.map(k => String(map[k] == null ? '' : map[k]));
        if (vals.length > 1 && vals.slice(1).some(v => v.trim())) {
            const i = vals[0].indexOf(MORE_MSG);
            if (i >= 0) vals[0] = vals[0].substring(0, i).replace(/\s+$/, '');
        }
        return vals.filter(v => v.trim()).join('\n').trim();
    }
    const toLines = (t) => t ? t.split('\n').map(s => s.trim()).filter(Boolean) : [];

    function renderResult() {
        const j = state.result.jongsuk, bom = state.result.bom;
        if (bom) {
            // 블럭별로 묶어 보이도록 블럭번호(첫 글자 뒤) → 블럭번호 순으로 정렬 (같은 블럭 안의 순서는 유지)
            const bk = (r) => String(r.blockNo || '');
            bom.rows = bom.rows.map((r, i) => ({ r, i })).sort((a, b) => {
                const x = bk(a.r), y = bk(b.r);
                return x.substring(1).localeCompare(y.substring(1)) || x.localeCompare(y) || a.i - b.i;
            }).map(o => o.r);
        }
        $('resHogi').textContent = j.hogi;
        $('resDesc').textContent = [j.description, j.iOuid, j.version ? '버전 ' + j.version : ''].filter(Boolean).join(' · ');

        const autoChanged = j.overrides.filter(o => o.status === 'CHANGED_BY_AUTO').length;
        const ovFields = new Set(j.overrides.map(o => o.field));
        const depChanges = j.changes.filter(c => !ovFields.has(c.field));
        state.zerr = buildZerr(j);
        const zerrItems = [].concat.apply([], state.zerr.map(g => g.items));
        const zerrFilled = zerrItems.filter(x => !x.cleared).length;
        const zerrCleared = zerrItems.length - zerrFilled;
        const zerrChanged = zerrItems.filter(x => x.changed).length - zerrCleared;
        const bomChanged = bom ? bom.rows.filter(r => r.changeType !== 'SAME').length : 0;
        const kpis = [
            { icon: 'bom', tile: 'tile-blue', go: bom ? 'bom' : '', label: 'BOM 변경', value: bom ? fmtN(bomChanged) : '-', unit: bom ? '건' : '', sub: bom ? '비교한 자재 ' + fmtN(bom.rows.length) + '건 중' : 'BOM 계산 안 함' },
            { icon: 'chg', tile: 'tile-violet', go: 'chg', label: '바뀐 종속사양', value: fmtN(depChanges.length), unit: '건', sub: 'PLM 현재값 대비' },
            { icon: 'zerr', tile: 'tile-amber', go: 'zerr', label: '입력오류 · 미품목', value: fmtN(zerrFilled), unit: '항목', sub: [zerrChanged ? '내용 바뀜 ' + zerrChanged : '', zerrCleared ? '모두 없어짐 ' + zerrCleared : ''].filter(Boolean).join(' · ') || '현재와 같음' },
            { icon: 'ov', tile: 'tile-green', go: 'ov', label: '지정한 영업사양', value: fmtN(j.overrides.length), unit: '건', sub: !j.overrides.length ? '현재 사양 그대로' : autoChanged ? 'AUTO 가 ' + autoChanged + '건 바꿈' : '모두 그대로 반영' },
            { icon: 'block', tile: 'tile-gray', label: 'BOM 블럭', value: bom ? fmtN(bom.blocks.length) : '-', unit: bom ? '개' : '', sub: bom ? ({ ALL: '전체 블럭', OPT: '품목 ' + bom.opts.join('·'), BLOCK: '지정 블럭' })[bom.mode] : 'BOM 계산 안 함' },
            { icon: 'time', tile: 'tile-gray', label: '소요 시간', value: fmtDur((state.resultMeta.finishedAt || 0) - (state.resultMeta.startedAt || state.resultMeta.createdAt || 0)),
              sub: '종속사양 ' + fmtDur(j.elapsedMs) + (bom ? ' · BOM ' + fmtDur(bom.elapsedMs) : '') }
        ];
        $('kpiRow').innerHTML = kpis.map(kpiCard).join('');
        renderSummary(bom, bomChanged, depChanges.length);

        const tabs = [];
        if (bom) tabs.push({ key: 'bom', label: 'BOM 변경', cnt: bomChanged });
        tabs.push({ key: 'ov', label: '지정한 영업사양', cnt: j.overrides.length });
        tabs.push({ key: 'chg', label: '바뀐 종속사양', cnt: depChanges.length });
        tabs.push({ key: 'zerr', label: '입력오류 · 미품목', cnt: zerrFilled });
        tabs.push({ key: 'floor', label: '층별사양', cnt: j.floors.length });
        const diagCnt = j.pidErrors.length + j.warnings.length + (bom ? bom.warnings.length : 0);
        tabs.push({ key: 'diag', label: '실행 정보', cnt: diagCnt });
        state.tabs = tabs;
        state.tab = tabs[0].key;
        state.bomFilter = 'CHANGED'; state.bomQ = ''; state.bomShown = BOM_PAGE; state.chgQ = ''; state.zerrOnlyChanged = false;
        renderTabs();
        showState('result');
        toast(j.hogi + ' 시뮬레이션 완료');
        $('resTitle').focus({ preventScroll: true });
        $('resultArea').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    }

    // ── 결과 요약 (머리말 · 변경 구성 막대 · KPI)
    const KPI_ICONS = {
        bom: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
        chg: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
        zerr: '<path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4M12 17h.01"/>',
        ov: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
        block: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
        time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
    };
    function kpiCard(k) {
        const inner = '<span class="kpi-top"><span class="tile ' + k.tile + '" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + KPI_ICONS[k.icon] + '</svg></span><span class="kpi-label">' + esc(k.label) + '</span></span>'
            + '<span class="kpi-value">' + esc(k.value) + (k.unit ? '<small>' + esc(k.unit) + '</small>' : '') + '</span><span class="kpi-sub">' + esc(k.sub) + '</span>';
        return k.go ? '<button type="button" class="kpi" data-go="' + k.go + '">' + inner + '</button>' : '<div class="kpi">' + inner + '</div>';
    }
    function renderSummary(bom, bomChanged, depCount) {
        $('resHeadline').innerHTML = bom
            ? (bomChanged ? 'BOM 자재 <b>' + fmtN(bomChanged) + '건</b>이 현재 PLM과 달라집니다' : 'BOM 은 현재 PLM과 같습니다')
            : (depCount ? '종속사양 <b>' + fmtN(depCount) + '건</b>이 현재 PLM과 달라집니다' : '종속사양은 현재 PLM과 같습니다');
        $('resMix').classList.toggle('is-off', !bomChanged);
        if (!bomChanged) return;
        const parts = ['ADD', 'DELETE', 'REPLACE', 'UPDATE'].map(k => ({ k: k, n: bom.summary[k] || 0, label: CHANGE_TYPES[k].label }));
        $('resMix').innerHTML = '<div class="mix-bar" aria-hidden="true">' + parts.filter(p => p.n).map(p => '<span class="mix-' + p.k + '" style="flex-grow:' + p.n + '"></span>').join('') + '</div>'
            + '<div class="mix-legend">' + parts.map(p => '<button type="button" data-go="bom" data-f="' + p.k + '"' + (p.n ? '' : ' disabled') + '><span class="mix-dot mix-' + p.k + '" aria-hidden="true"></span>' + esc(p.label) + ' <b>' + fmtN(p.n) + '</b></button>').join('') + '</div>';
    }
    /** 요약의 카드·범례를 누르면 해당 탭으로 이동 */
    $('resultArea').addEventListener('click', e => {
        const b = e.target.closest('[data-go]');
        if (!b) return;
        state.tab = b.dataset.go;
        if (state.tab === 'bom') { state.bomFilter = b.dataset.f || 'CHANGED'; state.bomQ = ''; state.bomShown = BOM_PAGE; }
        renderTabs();
        $('tab_' + state.tab).focus({ preventScroll: true });
        $('resTabs').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });

    function renderTabs() {
        $('resTabs').innerHTML = state.tabs.map(t => '<button type="button" role="tab" id="tab_' + t.key + '" data-tab="' + t.key + '" aria-selected="' + (state.tab === t.key) + '" aria-controls="tabPanel" tabindex="' + (state.tab === t.key ? 0 : -1) + '">'
            + esc(t.label) + '<span class="cnt">' + fmtN(t.cnt) + '</span></button>').join('');
        $('tabPanel').setAttribute('aria-labelledby', 'tab_' + state.tab);
        const r = { bom: renderBomTab, ov: renderOvTab, chg: renderChgTab, zerr: renderZerrTab, floor: renderFloorTab, diag: renderDiagTab }[state.tab];
        r();
    }
    $('resTabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { state.tab = b.dataset.tab; renderTabs(); } });
    $('resTabs').addEventListener('keydown', e => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        const i = state.tabs.findIndex(t => t.key === state.tab);
        state.tab = state.tabs[(i + (e.key === 'ArrowRight' ? 1 : state.tabs.length - 1)) % state.tabs.length].key;
        renderTabs(); $('tab_' + state.tab).focus(); e.preventDefault();
    });

    // ── BOM 변경
    function bomRows() {
        const bom = state.result.bom;
        const q = state.bomQ.trim().toLowerCase();
        return bom.rows.filter(r => {
            if (state.bomFilter === 'CHANGED' && r.changeType === 'SAME') return false;
            if (state.bomFilter !== 'CHANGED' && state.bomFilter !== 'ALL' && r.changeType !== state.bomFilter) return false;
            if (!q) return true;
            return [r.blockNo, r.bomPartNo, r.simPartNo, r.bomSpec, r.simSpec, r.bomCmt, r.simCmt].some(v => v && String(v).toLowerCase().indexOf(q) !== -1);
        });
    }
    /** 자재 한 건 : 자재번호 아래에 수량 / 주석 / 사양을 한 줄씩. other 를 주면 달라진 수량·주석을 노란 배경으로 표시 */
    function partCell(p, other, struck) {
        if (!p.no) return '<span class="part-none">자재 없음</span>';
        const num = (q) => q == null || q === '' ? null : Number(q);
        const cmt = String(p.cmt || '').trim(), oldCmt = other ? String(other.cmt || '').trim() : cmt;
        const qty = other && num(p.qty) !== num(other.qty) ? markNew(fmtQty(p.qty) || '없음') : esc(fmtQty(p.qty) || '-');
        const line = (label, html, cls) => '<div class="pinfo-row"><dt>' + label + '</dt><dd class="' + (cls || '') + '">' + html + '</dd></div>';
        return '<div class="part mono' + (struck ? ' v-before' : '') + '">' + esc(p.no) + (p.edited ? '<span class="pill pill-gray part-edited">수정</span>' : '') + '</div>'
            + '<dl class="pinfo">' + line('수량', qty, 'pinfo-qty')
            + (cmt ? line('주석', diffText(oldCmt, cmt).html, 'pinfo-cmt') : oldCmt ? line('주석', markNew('없어짐'), 'pinfo-cmt') : '')
            + (p.spec ? line('사양', esc(p.spec), 'pinfo-spec') : '') + '</dl>';
    }
    /** PID 로 계산된 하위부품 표 (펼침 행). 현재 PLM 과 비교하지 않는다 */
    function childRow(r, idx) {
        const hasColor = r.simChildren.some(c => c.color);
        return '<tr class="child-row" id="bomChild_' + idx + '"><td colspan="4"><div class="child-box"><table class="child-tbl"><thead><tr><th>하위부품</th><th>자재명</th><th class="num">수량</th><th>주석</th>' + (hasColor ? '<th>도장</th>' : '') + '<th>사양</th><th>G/L</th></tr></thead><tbody>'
            + r.simChildren.map(c => '<tr><td class="nowrap mono part">' + esc(c.partNo) + '</td><td>' + esc(c.partName) + '</td><td class="num">' + esc(c.qty || '-') + '</td><td class="val">' + esc(c.cmt) + '</td>'
                + (hasColor ? '<td class="val">' + esc(c.color) + '</td>' : '') + '<td class="val">' + esc(c.spec) + '</td><td class="nowrap mono">' + esc(c.glCode) + '</td></tr>').join('')
            + '</tbody></table></div></td></tr>';
    }
    function renderBomTab() {
        const bom = state.result.bom;
        const s = bom.summary;
        const changed = bom.rows.length - s.SAME;
        const filters = [
            ['CHANGED', '바뀐 것', changed],
            ['ADD', '추가', s.ADD],
            ['DELETE', '삭제', s.DELETE],
            ['REPLACE', '자재 변경', s.REPLACE],
            ['UPDATE', '수량·주석 변경', s.UPDATE],
            ['SAME', '같음', s.SAME],
            ['ALL', '전체', bom.rows.length]
        ];
        let h = '<div class="flex flex-wrap items-center gap-3 mb-3">'
            + '<div class="seg" role="group" aria-label="변경 구분" id="bomFilter">' + filters.map(f => '<button type="button" data-f="' + f[0] + '" aria-pressed="' + (state.bomFilter === f[0]) + '">' + esc(f[1]) + '<span class="cnt">' + fmtN(f[2]) + '</span></button>').join('') + '</div>'
            + '<label for="bomQ" class="sr-only">BOM 검색</label><input id="bomQ" type="search" class="form-input sm" style="width:240px" placeholder="블럭, 자재번호, 사양, 주석" value="' + esc(state.bomQ) + '">'
            + '<button type="button" id="bomCsv" class="btn-ghost sm ml-auto">CSV 받기</button>'
            + '<button type="button" id="bomExcel" class="btn-ghost sm">Excel 받기</button></div>'
            + '<p class="text-[12.5px] muted mb-3">현재 PLM BOM(1레벨 오더대상)과 시뮬레이션 결과를 블럭별로 비교합니다. <mark class="chg">노란 배경</mark> 은 수량·주석이 달라진 부분이고, <span class="pill pill-gray" style="height:18px">수정</span> 은 사람이 직접 고친 현재 BOM 항목입니다.<br><b>하위부품</b> 은 시뮬레이션 자재 아래에서 수량·주석·도장이 PID 로 계산된 부품만 보여 주며, 현재 PLM 과 비교하지 않고 변경 건수에도 넣지 않습니다. 수량 <b>-</b> 는 PID 로 계산된 수량이 없다는 뜻입니다.</p>';
        if (bom.warnings.length) h += bom.warnings.map(w => '<p class="text-[13px] mb-2"><span class="pill pill-amber">주의</span> ' + esc(w) + '</p>').join('');
        const rows = bomRows();
        if (!rows.length) {
            h += '<div class="empty-note">' + (bom.rows.length ? (state.bomFilter === 'CHANGED' && !state.bomQ ? '현재 BOM 과 달라지는 자재가 없습니다.' : '조건에 맞는 자재가 없습니다.') : '계산된 자재가 없습니다.') + '</div>';
            $('tabPanel').innerHTML = h;
            bindBom();
            return;
        }
        const shown = rows.slice(0, state.bomShown);
        const perBlock = new Map();
        rows.forEach(r => perBlock.set(r.blockNo, (perBlock.get(r.blockNo) || 0) + 1));
        let prev = null, body = '';
        shown.forEach((r, idx) => {
            if (r.blockNo !== prev) {
                const blk = state.blockByNo.get(upper(r.blockNo));
                body += '<tr class="grp"><td colspan="4"><span class="mono">' + esc(r.blockNo) + '</span>' + (blk && blk.name ? ' <span class="muted font-normal">' + esc(blk.name) + '</span>' : '') + '<span class="pill pill-gray grp-cnt">' + fmtN(perBlock.get(r.blockNo)) + '건</span></td></tr>';
                prev = r.blockNo;
            }
            const t = CHANGE_TYPES[r.changeType] || { label: r.changeType, cls: 'pill-gray' };
            const bomPart = { no: r.bomPartNo, qty: r.bomQty, cmt: r.bomCmt, spec: r.bomSpec, edited: r.bomUCheck };
            const simPart = { no: r.simPartNo, qty: r.simQty, cmt: r.simCmt, spec: r.simSpec };
            body += '<tr class="bom-row"><td class="nowrap"><span class="pill ' + t.cls + '">' + esc(t.label) + '</span></td>'
                + '<td>' + partCell(bomPart, null, r.changeType === 'DELETE' || r.changeType === 'REPLACE') + '</td>'
                + '<td class="sim-col">' + partCell(simPart, r.bomPartNo ? bomPart : null, false)
                + (r.simChildren.length ? '<button type="button" class="link-btn child-btn" data-child="' + idx + '" aria-expanded="' + !!r.childOpen + '"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>하위부품 ' + fmtN(r.simChildren.length) + '개</button>' : '') + '</td>'
                + '<td class="nowrap mono text-[12px]">' + esc(r.simGlcode || r.bomGlcode || '') + '</td></tr>'
                + (r.childOpen ? childRow(r, idx) : '');
        });
        h += '<div class="dtbl-wrap"><table class="dtbl bom-tbl"><colgroup><col style="width:128px"><col><col><col style="width:88px"></colgroup><thead><tr><th>구분</th><th>현재 PLM BOM</th><th class="sim-col">시뮬레이션</th><th>G/L</th></tr></thead><tbody>' + body + '</tbody></table></div>';
        if (rows.length > shown.length) h += '<div class="text-center mt-3"><button type="button" class="btn-ghost" id="bomMore">' + fmtN(Math.min(BOM_PAGE, rows.length - shown.length)) + '건 더 보기 (' + fmtN(shown.length) + ' / ' + fmtN(rows.length) + ')</button></div>';
        $('tabPanel').innerHTML = h;
        bindBom();
        // 하위부품 펼치기 : 스크롤 위치가 유지되도록 그 행만 넣고 뺀다
        $('tabPanel').querySelector('.bom-tbl').addEventListener('click', e => {
            const b = e.target.closest('[data-child]');
            if (!b) return;
            const idx = Number(b.dataset.child), r = shown[idx];
            r.childOpen = !r.childOpen;
            b.setAttribute('aria-expanded', String(r.childOpen));
            if (r.childOpen) b.closest('tr').insertAdjacentHTML('afterend', childRow(r, idx));
            else $('bomChild_' + idx).remove();
        });
    }
    function bindBom() {
        const f = $('bomFilter');
        if (f) f.addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { state.bomFilter = b.dataset.f; state.bomShown = BOM_PAGE; renderBomTab(); } });
        const q = $('bomQ');
        if (q) q.addEventListener('input', () => { clearTimeout(q._t); q._t = setTimeout(() => { state.bomQ = q.value; state.bomShown = BOM_PAGE; renderBomTab(); const n = $('bomQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); });
        const m = $('bomMore');
        if (m) m.addEventListener('click', () => { state.bomShown += BOM_PAGE; renderBomTab(); });
        const c = $('bomCsv');
        if (c) c.addEventListener('click', bomCsv);
        const x = $('bomExcel');
        if (x) x.addEventListener('click', () => bomExcel(x));
    }
    /** 서버에 남아 있는 작업 결과로 엑셀을 만든다 (CSV 와 같이 현재 필터 · 검색 결과만) */
    async function bomExcel(btn) {
        const hogi = state.result.jongsuk.hogi;
        btn.disabled = true;
        btn.textContent = '만드는 중…';
        try {
            const res = await fetch('/jongsuk/api/sim/' + encodeURIComponent(state.resultMeta.jobId) + '/excel?' + new URLSearchParams({ filter: state.bomFilter, q: state.bomQ }));
            if (!res.ok) {
                const body = await res.json().catch(() => null);
                throw new Error((body && body.error) || ('서버 오류 (HTTP ' + res.status + ')'));
            }
            saveBlob(await res.blob(), hogi, 'xlsx');
        } catch (e) {
            toast(e.message);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Excel 받기';
        }
    }
    function saveBlob(blob, hogi, ext) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'SPEC_SIM_' + hogi + '_' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '.' + ext;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    function bomCsv() {
        const j = state.result.jongsuk;
        const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const head = ['호기', '블럭', '구분', '현재 자재', '현재 수량', '현재 주석', '현재 사양', '수정 여부', '시뮬 자재', '시뮬 수량', '시뮬 주석', '시뮬 사양', 'G/L',
            '상위 자재', '하위 자재', '하위 자재명', '하위 수량', '하위 주석', '하위 도장', '하위 사양', '하위 G/L'];
        const lines = [head.map(q).join(',')];
        // 하위부품은 시뮬 자재 바로 아래에 한 행씩. 자재 수량 합계가 중복되지 않도록 자재 열은 비우고 뒤쪽 하위 열에만 적는다
        bomRows().forEach(r => {
            lines.push([j.hogi, r.blockNo, (CHANGE_TYPES[r.changeType] || {}).label || r.changeType, r.bomPartNo, r.bomQty, r.bomCmt, r.bomSpec, r.bomUCheck ? 'Y' : '',
                r.simPartNo, r.simQty, r.simCmt, r.simSpec, r.simGlcode || r.bomGlcode, '', '', '', '', '', '', '', ''].map(q).join(','));
            r.simChildren.forEach(c => lines.push([j.hogi, r.blockNo, '하위부품', '', '', '', '', '', '', '', '', '', '',
                r.simPartNo, c.partNo, c.partName, c.qty, c.cmt, c.color, c.spec, c.glCode].map(q).join(',')));
        });
        lines.push('');
        lines.push(q('지정한 영업사양'));
        j.overrides.forEach(o => lines.push([o.field, o.title, o.before, o.value, o.after].map(q).join(',')));
        const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
        saveBlob(blob, j.hogi, 'csv');
    }

    // ── 지정한 영업사양
    function renderOvTab() {
        const j = state.result.jongsuk;
        if (!j.overrides.length) { $('tabPanel').innerHTML = '<div class="empty-note">지정한 영업사양 없이 현재 사양 그대로 계산했습니다.</div>'; return; }
        $('tabPanel').innerHTML = '<p class="text-[12.5px] muted mb-3">지정한 특성이 AUTO 로직의 결과 필드면 산출 중에 값이 바뀔 수 있습니다. PLM 도 같게 동작합니다.</p>'
            + '<div class="dtbl-wrap"><table class="dtbl"><thead><tr><th class="sticky-col">특성코드</th><th>사양명</th><th>PLM 현재값</th><th>지정값</th><th>산출 후</th><th>결과</th></tr></thead><tbody>'
            + j.overrides.map(o => '<tr><td class="sticky-col nowrap mono">' + esc(o.field) + '</td><td class="nowrap">' + esc(o.title || '') + '</td>'
                + '<td class="val">' + (o.before ? '<span class="v-before">' + esc(o.before) + '</span>' : '<span class="muted">(비어 있음)</span>') + '</td>'
                + '<td class="val"><span class="v-after">' + (o.value ? esc(o.value) : '(빈 값)') + '</span>' + (o.valueName ? '<div class="part-sub">' + esc(o.valueName) + '</div>' : '') + '</td>'
                + '<td class="val">' + (o.after ? esc(o.after) : '<span class="muted">(비어 있음)</span>') + '</td>'
                + '<td class="nowrap">' + (o.status === 'APPLIED' ? '<span class="pill pill-green">그대로 반영</span>' : '<span class="pill pill-amber">AUTO 가 바꿈</span>') + '</td></tr>').join('')
            + '</tbody></table></div>';
    }

    // ── 바뀐 종속사양
    function renderChgTab() {
        const j = state.result.jongsuk;
        const ovFields = new Set(j.overrides.map(o => o.field));
        const all = j.changes.filter(c => !ovFields.has(c.field));
        let h = '<div class="flex flex-wrap items-center gap-3 mb-3"><p class="text-[12.5px] muted flex-1">PLM 현재값 → 산출 후 값. 지정한 영업사양은 "지정한 영업사양" 탭에 있습니다.</p>'
            + '<label for="chgQ" class="sr-only">바뀐 종속사양 검색</label><input id="chgQ" type="search" class="form-input sm" style="width:240px" placeholder="특성코드 / 사양명" value="' + esc(state.chgQ) + '"></div>';
        const q = state.chgQ.trim().toLowerCase();
        const rows = all.filter(c => !q || c.field.toLowerCase().indexOf(q) !== -1 || String(c.title || '').toLowerCase().indexOf(q) !== -1);
        h += rows.length ? '<div class="dtbl-wrap"><table class="dtbl"><thead><tr><th class="sticky-col">특성코드</th><th>사양명</th><th>PLM 현재값</th><th>산출 후</th></tr></thead><tbody>'
            + rows.map(c => '<tr><td class="sticky-col nowrap mono">' + esc(c.field) + '</td><td class="nowrap">' + esc(c.title || '') + '</td>'
                + '<td class="val">' + (c.before ? '<span class="v-before">' + esc(c.before) + '</span>' : '<span class="muted">(비어 있음)</span>') + '</td>'
                + '<td class="val">' + (c.after ? '<span class="v-after">' + esc(c.after) + '</span>' : '<span class="muted">(비어 있음)</span>') + '</td></tr>').join('')
            + '</tbody></table></div>'
            : '<div class="empty-note">' + (all.length ? '"' + esc(q) + '" 에 맞는 사양이 없습니다.' : '바뀐 종속사양이 없습니다.') + '</div>';
        $('tabPanel').innerHTML = h;
        const el = $('chgQ');
        el.addEventListener('input', () => { clearTimeout(el._t); el._t = setTimeout(() => { state.chgQ = el.value; renderChgTab(); const n = $('chgQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); });
    }

    // ── 내용 비교 (노란 배경 표시)
    /** 최장 공통 부분열로 a, b 에서 서로 같은 위치 쌍을 찾는다 */
    function lcsPairs(a, b) {
        const n = a.length, m = b.length;
        const w = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
        for (let i = n - 1; i >= 0; i--) for (let k = m - 1; k >= 0; k--)
            w[i][k] = a[i] === b[k] ? w[i + 1][k + 1] + 1 : Math.max(w[i + 1][k], w[i][k + 1]);
        const out = [];
        for (let i = 0, k = 0; i < n && k < m;) {
            if (a[i] === b[k]) out.push([i++, k++]);
            else if (w[i + 1][k] >= w[i][k + 1]) i++; else k++;
        }
        return out;
    }
    const diffTokens = (s) => String(s).match(/\d+(?:\.\d+)?|[A-Za-z_]+|[가-힣]+|\s+|[^]/g) || [];
    /** 두 문장을 낱말 단위로 비교 : { html: 바뀐 낱말만 노란 배경, ratio: 닮은 정도 0~1 } */
    function diffText(before, after) {
        const a = diffTokens(before), b = diffTokens(after);
        const pairs = lcsPairs(a, b);
        const len = (l) => l.reduce((s, t) => s + t.trim().length, 0);
        const total = len(a) + len(b);
        const same = new Set(pairs.map(p => p[1]));
        let html = '', run = '';
        const flush = () => { if (run) html += run.trim() ? markNew(run) : esc(run); run = ''; };
        b.forEach((t, i) => {
            // 바뀐 낱말 사이의 공백은 한 덩어리로 이어서 칠한다
            if (!same.has(i) || (run && !t.trim() && i + 1 < b.length && !same.has(i + 1))) run += t;
            else { flush(); html += esc(t); }
        });
        flush();
        return { html: html, ratio: total ? 2 * len(pairs.map(p => b[p[1]])) / total : 1 };
    }
    const markNew = (s) => '<mark class="chg">' + esc(s) + '</mark>';
    /** 앞줄이 늘거나 줄어 줄번호만 밀린 것은 바뀐 것으로 보지 않는다 */
    const LINE_NO = /^\d+\s*[.)](?!\d)\s*/;
    const lineKey = (s) => s.replace(LINE_NO, '').replace(/\s+/g, ' ');
    /** 줄 단위 비교 : lines = 산출 후 줄(type same|mod|add), removed = 없어진 줄 */
    function diffLines(before, after) {
        const ka = before.map(lineKey), kb = after.map(lineKey);
        const lines = [], removed = [];
        let i0 = 0, k0 = 0;
        lcsPairs(ka, kb).concat([[before.length, after.length]]).forEach(p => {
            const olds = before.slice(i0, p[0]);
            after.slice(k0, p[1]).forEach(text => {
                // 같은 자리에서 가장 비슷한 이전 줄과 짝지어 바뀐 낱말만 표시하고, 없으면 새 줄로 본다
                let best = -1, hit = null;
                olds.forEach((o, i) => { if (o == null) return; const d = diffText(lineKey(o), text.replace(LINE_NO, '')); if (d.ratio >= .5 && (!hit || d.ratio > hit.ratio)) { hit = d; best = i; } });
                if (hit) { lines.push({ type: 'mod', html: esc((text.match(LINE_NO) || [''])[0]) + hit.html, old: olds[best] }); olds[best] = null; }
                else lines.push({ type: 'add', html: markNew(text) });
            });
            olds.forEach(o => { if (o != null) removed.push(o); });
            if (p[1] < after.length) lines.push({ type: 'same', html: esc(after[p[1]]) });
            i0 = p[0] + 1; k0 = p[1] + 1;
        });
        return { lines: lines, removed: removed };
    }

    // ── 입력오류
    /** 입력오류 항목별 비교 결과. 산출 전·후 어느 한쪽이라도 내용이 있는 항목만 */
    function buildZerr(j) {
        return ZERR_GROUPS.map(g => ({
            label: g.label,
            items: g.items.map(it => {
                const before = toLines(joinParts(j.before, it.parts)), after = toLines(joinParts(j.after, it.parts));
                const d = diffLines(before, after);
                return {
                    code: it.code, title: j.fieldTitles[it.parts[0]] || j.fieldTitles[it.code] || it.code,
                    lines: d.lines, removed: d.removed, cleared: !after.length,
                    changed: d.removed.length > 0 || d.lines.some(l => l.type !== 'same')
                };
            }).filter(x => x.lines.length || x.removed.length)
        }));
    }
    function zerrCard(x) {
        const count = (t) => x.lines.filter(l => l.type === t).length;
        const pills = x.cleared ? '<span class="pill pill-green">모두 없어짐</span>'
            : (count('add') ? '<span class="pill pill-blue">새 줄 ' + count('add') + '</span>' : '')
                + (count('mod') ? '<span class="pill pill-violet">수정 ' + count('mod') + '</span>' : '')
                + '<span class="pill pill-gray">' + x.lines.length + '줄</span>';
        return '<article class="zerr-card ' + (x.cleared ? 'is-cleared' : 'has-msg') + '"><div class="zerr-head"><div class="flex-1 min-w-0"><h5 class="zerr-title">' + esc(x.title) + '</h5><div class="zerr-code mono">' + esc(x.code) + '</div></div>'
            + '<div class="zerr-pills">' + pills + '</div></div>'
            + (x.lines.length ? '<ol class="zerr-lines" tabindex="0" aria-label="' + esc(x.title) + ' 내용">' + x.lines.map((l, i) => '<li><span class="ln">' + (i + 1) + '</span><div class="min-w-0"><span class="sr-only">' + ({ add: '새 줄: ', mod: '수정된 줄: ' }[l.type] || '') + '</span>' + l.html
                + (l.old ? '<div class="zerr-old">이전: ' + esc(l.old) + '</div>' : '') + '</div></li>').join('') + '</ol>' : '')
            + (x.removed.length ? '<details class="disclose zerr-removed"' + (x.cleared ? ' open' : '') + '><summary><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>없어진 내용 ' + x.removed.length + '줄</summary><ul>'
                + x.removed.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul></details>' : '')
            + '</article>';
    }
    function renderZerrTab() {
        const all = [].concat.apply([], state.zerr.map(g => g.items));
        const changed = all.filter(x => x.changed).length;
        let h = '<div class="flex flex-wrap items-center gap-3 mb-4"><div class="seg" role="group" aria-label="입력오류 보기" id="zerrFilter">'
            + [[false, '전체', all.length], [true, '바뀐 항목', changed]].map(f => '<button type="button" data-c="' + (f[0] ? 1 : '') + '" aria-pressed="' + (state.zerrOnlyChanged === f[0]) + '">' + f[1] + '<span class="cnt">' + f[2] + '</span></button>').join('') + '</div>'
            + '<p class="text-[12.5px] muted"><mark class="chg">노란 배경</mark> 은 현재 PLM 내용과 달라진 부분입니다.</p></div>';
        let any = false;
        state.zerr.forEach(g => {
            const items = g.items.filter(x => !state.zerrOnlyChanged || x.changed);
            if (!items.length) return;
            any = true;
            h += '<h4 class="text-[15px] font-bold mb-2 mt-2">' + esc(g.label) + ' <span class="pill pill-gray">' + items.length + '</span></h4><div class="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3 mb-5 items-start">'
                + items.map(zerrCard).join('') + '</div>';
        });
        if (!any) h += '<div class="empty-note">' + (all.length ? '현재 PLM 내용과 달라진 항목이 없습니다.' : '입력오류 · 미품목 메시지가 없습니다.') + '</div>';
        $('tabPanel').innerHTML = h;
        $('zerrFilter').addEventListener('click', e => {
            const b = e.target.closest('[data-c]');
            if (!b) return;
            state.zerrOnlyChanged = !!b.dataset.c;
            renderZerrTab();
            $('zerrFilter').querySelector('[aria-pressed="true"]').focus();
        });
    }

    // ── 층별사양
    function renderFloorTab() {
        const j = state.result.jongsuk;
        const floors = j.floors;
        if (!floors.length) { $('tabPanel').innerHTML = '<div class="empty-note">층표기(EL_AFFT/EL_ARFT)가 없어 층별사양을 만들지 않았습니다.</div>'; return; }
        const FIRST = ['md$index', 'FLOOR_NAME', 'EL_AFFT', 'EL_ARFT', 'EL_EFT', 'EL_EFPO', 'EL_EFLOORH', 'EL_EFLOORQ'];
        const HIDE = ['md$number', 'md$description'];
        const LABEL = { 'md$index': '순번', FLOOR_NAME: '층', EL_AFFT: '층표기 FRONT', EL_ARFT: '층표기 REAR' };
        const keys = new Set(); floors.forEach(f => Object.keys(f).forEach(k => keys.add(k)));
        const filled = (k) => floors.some(f => String(f[k] == null ? '' : f[k]).trim() !== '');
        const cols = FIRST.filter(k => keys.has(k)).concat(Array.from(keys).filter(k => !FIRST.includes(k) && !HIDE.includes(k) && filled(k)).sort());
        const sorted = floors.slice().sort((a, b) => Number(a['md$index'] || 0) - Number(b['md$index'] || 0));
        $('tabPanel').innerHTML = '<p class="text-[12.5px] muted mb-3">전체 층 ' + esc(j.totalFloors.join(', ')) + ' · 값이 있는 열만 보입니다. BOM 계산은 이 층별사양으로 했습니다.</p>'
            + '<div class="dtbl-wrap"><table class="dtbl"><thead><tr>' + cols.map((k, i) => '<th' + (i === 0 ? ' class="sticky-col"' : '') + '>' + esc(LABEL[k] || j.floorFieldTitles[k] || k)
                + (LABEL[k] || j.floorFieldTitles[k] ? '<span class="code mono">' + esc(k) + '</span>' : '') + '</th>').join('') + '</tr></thead><tbody>'
            + sorted.map(f => '<tr>' + cols.map((k, i) => '<td class="' + (i === 0 ? 'sticky-col num' : 'nowrap') + '">' + esc(f[k] == null ? '' : f[k]) + '</td>').join('') + '</tr>').join('')
            + '</tbody></table></div>';
    }

    // ── 실행 정보
    function renderDiagTab() {
        const j = state.result.jongsuk, bom = state.result.bom;
        let h = '<div class="space-y-5">';
        h += '<div><p class="text-[13.5px] font-semibold mb-2">종속사양 산출 회차</p><div class="dtbl-wrap" style="max-height:none"><table class="dtbl"><thead><tr><th>회차</th><th>바뀐 필드</th><th>층</th><th>PID 오류</th><th>소요</th></tr></thead><tbody>'
            + j.iterations.map(it => '<tr><td class="num">' + it.no + '</td><td class="val">' + (it.changedCount ? '<b>' + it.changedCount + '건</b> · ' + esc(it.changedFields.join(', ')) : '<span class="muted">변경 없음 (안정)</span>') + '</td>'
                + '<td class="num">' + it.floorCount + '</td><td class="num">' + it.pidErrorCount + '</td><td class="num nowrap">' + fmtDur(it.elapsedMs) + '</td></tr>').join('')
            + '</tbody></table></div></div>';
        const warns = j.warnings.concat(bom ? bom.warnings : []);
        if (warns.length) h += '<div><p class="text-[13.5px] font-semibold mb-2">참고</p><ul class="space-y-1">' + warns.map(w => '<li class="text-[13px] flex gap-2"><span class="pill pill-amber">주의</span><span style="overflow-wrap:anywhere">' + esc(w) + '</span></li>').join('') + '</ul></div>';
        h += '<div><p class="text-[13.5px] font-semibold mb-2">AUTO PID 오류 (마지막 회차)</p>' + (j.pidErrors.length
            ? '<div class="dtbl-wrap" style="max-height:360px"><table class="dtbl"><thead><tr><th>대상</th><th>PID</th><th>오류</th></tr></thead><tbody>'
                + j.pidErrors.map(e => '<tr><td class="nowrap">' + esc(e.target) + '</td><td class="nowrap mono">' + esc(e.pid) + '</td><td class="val">' + esc(e.message) + '</td></tr>').join('') + '</tbody></table></div>'
            : '<p class="text-[13px]"><span class="pill pill-green">정상</span> AUTO PID 실행 오류가 없습니다.</p>') + '</div>';
        if (j.notApplied.length) h += '<div><p class="text-[13.5px] font-semibold mb-2">반영되지 않은 AUTO 결과 <span class="muted font-normal">(PLM 도 반영하지 않는 값)</span></p><div class="dtbl-wrap" style="max-height:300px"><table class="dtbl"><thead><tr><th>대상</th><th>특성코드</th><th>값</th><th>사유</th></tr></thead><tbody>'
            + j.notApplied.map(n => '<tr><td class="nowrap">' + esc(n.target) + '</td><td class="nowrap mono">' + esc(n.field) + '</td><td class="val">' + esc(n.value) + '</td><td>' + esc(n.reason) + '</td></tr>').join('') + '</tbody></table></div></div>';
        if (bom) h += '<div><p class="text-[13.5px] font-semibold mb-2">BOM 계산 블럭 <span class="pill pill-gray">' + bom.blocks.length + '개</span></p><p class="text-[12.5px] mono muted" style="overflow-wrap:anywhere;line-height:1.7">' + esc(bom.blocks.join(', ')) + '</p></div>';
        h += '</div>';
        $('tabPanel').innerHTML = h;
    }

    // ═══════════════════════════════ 시작
    loadDraft();
    setMode(state.bomMode);
    renderRows(); renderTags(); updateRunSummary();
    loadDict();
    if (validHogi(upper($('hogi').value))) loadSpec();
    const qJob = new URLSearchParams(location.search).get('job');
    if (qJob) attach(qJob, null);
    else $('hogi').focus();
})();
