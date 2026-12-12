// 케이지개발팀 3D 조회 (thymeleaf/vault/moduleViewAsCageTeam.html)
//  - /vault/findCageFolder (ModulerTeam.findFolderListAsCageTeam) 로 도면 목록을 조회해서 DataTables 로 보여준다.
//  - 모듈러 화면(moduleView.js)을 바탕으로 만든 케이지 전용 파일이다. 모듈러 화면에는 영향이 없다.
//  - 모듈러 화면 대비 추가 기능
//      · 종류 필터 (전체 / 조립품 IAM / 부품 IPT / 기타) + 건수
//      · 버전 / 상태 열
//      · 도면번호 조건 · 결과 내 검색어 하이라이트
//      · 최근 연 도면 (localStorage) — 누르면 바로 3D 뷰어
//      · "/" 키로 결과 내 검색 이동
//  - 다크모드 토글은 commonUtil.js 가 처리한다.
(function () {
    'use strict';

    const SEARCH_URL = '/vault/findCageFolder';
    const PATH_PREFIX = '$/Dev Project/케이지개발팀/';
    const VIEWER_URL = 'http://10.225.80.35/vaultview/getView.html?filename=';
    const VIEWER_FEATURES = 'width=1200,height=800,menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes';
    const RECENT_KEY = 'cageViewRecent';
    const RECENT_MAX = 6;
    // 3D 뷰어가 열 수 없는 문서 파일 — 목록에서 제외
    const EXCLUDE_EXT = ['xls', 'xlsx', 'ppt', 'pptx'];

    const folderMap = new Map(); // 상위폴더 -> Set(하위폴더). 조회할 때마다 누적해서 목록이 줄어들지 않게 한다.
    let table = null;
    let xhr = null;
    let excluded = 0;
    let typeFilter = '';         // '' | 'iam' | 'ipt' | 'etc'
    let nameTerms = [];          // 마지막 조회의 도면번호 조건 조각 (* 기준) — 하이라이트용

    function esc(s) {
        if (s === null || s === undefined) return '';
        return String(s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // "상위/하위/..." -> { parent, child }
    function splitPath(path) {
        const idx = path.indexOf('/');
        return idx > -1
            ? { parent: path.substring(0, idx), child: path.substring(idx + 1) }
            : { parent: path, child: '' };
    }

    function announce(msg) {
        $('#mvLive').text(msg);
    }

    function typeOf(ext) {
        return ext === 'iam' || ext === 'ipt' ? ext : 'etc';
    }

    /* ---------- 하이라이트 ---------- */

    // 대소문자 무시, 겹치는 구간은 합쳐서 <mark> 로 감싼다
    function highlight(text, terms) {
        const s = String(text || '');
        const lower = s.toLowerCase();
        const ranges = [];
        terms.forEach(function (t) {
            const q = t.toLowerCase();
            if (!q) return;
            for (let i = lower.indexOf(q); i !== -1; i = lower.indexOf(q, i + q.length)) {
                ranges.push([i, i + q.length]);
            }
        });
        if (!ranges.length) return esc(s);
        ranges.sort(function (a, b) { return a[0] - b[0]; });
        const merged = [];
        ranges.forEach(function (r) {
            const last = merged[merged.length - 1];
            if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
            else merged.push(r.slice());
        });
        let out = '', pos = 0;
        merged.forEach(function (r) {
            out += esc(s.slice(pos, r[0])) + '<mark class="mv-hl">' + esc(s.slice(r[0], r[1])) + '</mark>';
            pos = r[1];
        });
        return out + esc(s.slice(pos));
    }

    // DataTables 는 행 노드를 재사용하므로, 그릴 때마다 현재 페이지의 파일명만 다시 칠한다
    function paintHighlights() {
        const filter = ($('#mvFilter').val() || '').trim();
        const terms = filter ? nameTerms.concat([filter]) : nameTerms;
        $(table.rows({ page: 'current' }).nodes()).find('.mv-name').each(function () {
            this.innerHTML = highlight(this.getAttribute('data-name'), terms);
        });
    }

    /* ---------- 폴더 선택 ---------- */

    function optionsHtml(values) {
        let html = "<option value=''>전체</option>";
        values.forEach(v => { html += '<option value="' + esc(v) + '">' + esc(v) + '</option>'; });
        return html;
    }

    function fillParents() {
        const $sel = $('#folderList');
        const prev = $sel.val() || '';
        const parents = Array.from(folderMap.keys()).sort((a, b) => a.localeCompare(b));
        $sel.html(optionsHtml(parents)).val(folderMap.has(prev) ? prev : '');
    }

    function fillChildren(keep) {
        const parent = $('#folderList').val() || '';
        const $sel = $('#folderChild');
        const children = parent ? Array.from(folderMap.get(parent) || []).sort((a, b) => a.localeCompare(b)) : [];
        $sel.html(optionsHtml(children));
        $sel.val(keep && children.indexOf(keep) > -1 ? keep : '');
        $sel.prop('disabled', !parent || children.length === 0);
        $('#folderChildHint').text(
            !parent ? '상위폴더를 고르면 선택할 수 있습니다.'
                : children.length ? '하위폴더 ' + children.length.toLocaleString() + '개 · 이름 일부를 입력해서 찾으세요'
                : '하위폴더가 없습니다.');
        syncChildCombo();
    }

    /* ---------- 하위폴더 검색 콤보박스 ----------
       실제 값은 숨긴 select(#folderChild)에 두고, 이 콤보는 보여주기·고르기만 한다.
       → 조회(searchFile) · 초기화 · 표의 폴더 클릭 등 기존 흐름은 그대로 동작 */

    const COMBO_MAX = 300;           // 한 번에 그리는 최대 항목 수
    const combo = { items: [], shown: [], active: -1, open: false };

    function syncChildCombo() {
        const $sel = $('#folderChild');
        const off = $sel.prop('disabled');
        const v = $sel.val() || '';
        combo.items = $sel.find('option').map(function () { return this.value; }).get().filter(Boolean);
        $('#folderChildInput').val(v).prop('disabled', off)
            .attr('placeholder', off ? '전체' : '전체 · 입력해서 찾기');
        $('#folderChildToggle').prop('disabled', off);
        $('#folderChildClear').prop('hidden', off || !v);
        $('#folderChildCombo').toggleClass('is-disabled', off);
        closeCombo();
    }

    // 띄어쓰기로 나눈 단어가 모두 들어간 폴더만. 앞부분이 일치하는 폴더를 먼저 보여준다.
    function matchChildren(q) {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        if (!words.length) return combo.items.slice();
        const hit = combo.items.filter(v => {
            const s = v.toLowerCase();
            return words.every(w => s.includes(w));
        });
        const head = words[0];
        return hit.filter(v => v.toLowerCase().startsWith(head))
            .concat(hit.filter(v => !v.toLowerCase().startsWith(head)));
    }

    function renderCombo() {
        const q = ($('#folderChildInput').val() || '').trim();
        const cur = $('#folderChild').val() || '';
        // 이미 고른 값이 그대로 들어있으면 (방금 연 경우) 전체 목록을 보여준다
        const query = q === cur ? '' : q;
        const list = matchChildren(query);
        const words = query.split(/\s+/).filter(Boolean);

        combo.shown = (query ? [] : ['']).concat(list.slice(0, COMBO_MAX));
        if (combo.active >= combo.shown.length) combo.active = combo.shown.length - 1;

        let html = '';
        combo.shown.forEach(function (v, i) {
            const label = v
                ? highlight(v, words).replace(/\/(?![^<]*>)/g, '<span class="sep">/</span>') // 태그 안의 / 는 제외
                : '전체 (하위폴더 선택 안 함)';
            html += '<li role="option" id="fcOpt' + i + '" data-i="' + i + '"'
                + ' class="' + (v ? '' : 'is-all') + (i === combo.active ? ' is-active' : '') + '"'
                + ' aria-selected="' + (v === cur) + '">'
                + '<i class="fas fa-check ck" aria-hidden="true"></i><span>' + label + '</span></li>';
        });
        if (!list.length && query) {
            html += '<li class="is-empty" role="presentation">\'' + esc(query) + '\' 이(가) 들어간 하위폴더가 없습니다</li>';
        }
        $('#folderChildListbox').html(html);

        const more = list.length - COMBO_MAX;
        $('#folderChildFoot').text(
            more > 0 ? '외 ' + more.toLocaleString() + '개 더 있음 · 검색어를 더 입력하세요'
                : query ? list.length.toLocaleString() + '개 일치 · ↑↓ 이동 · Enter 선택 · Esc 닫기'
                : '');
        $('#folderChildInput').attr('aria-activedescendant', combo.active > -1 ? 'fcOpt' + combo.active : null);
    }

    function openCombo() {
        if ($('#folderChildInput').prop('disabled')) return;
        combo.open = true;
        $('#folderChildPop').prop('hidden', false);
        $('#folderChildCombo').addClass('is-open');
        $('#folderChildInput').attr('aria-expanded', 'true');
        renderCombo();
        // 현재 선택된 폴더가 보이도록
        const $sel = $('#folderChildListbox li[aria-selected="true"]');
        if ($sel.length) $sel[0].scrollIntoView({ block: 'nearest' });
    }

    function closeCombo() {
        combo.open = false;
        combo.active = -1;
        $('#folderChildPop').prop('hidden', true);
        $('#folderChildCombo').removeClass('is-open');
        $('#folderChildInput').attr('aria-expanded', 'false').removeAttr('aria-activedescendant');
    }

    function moveActive(step) {
        if (!combo.shown.length) return;
        combo.active = (combo.active + step + combo.shown.length) % combo.shown.length;
        $('#folderChildListbox li.is-active').removeClass('is-active');
        const el = document.getElementById('fcOpt' + combo.active);
        if (el) {
            el.classList.add('is-active');
            el.scrollIntoView({ block: 'nearest' });
        }
        $('#folderChildInput').attr('aria-activedescendant', 'fcOpt' + combo.active);
    }

    function chooseChild(v) {
        const $sel = $('#folderChild');
        const changed = ($sel.val() || '') !== v;
        $sel.val(v);
        $('#folderChildInput').val(v);
        $('#folderChildClear').prop('hidden', !v);
        closeCombo();
        if (changed) {
            announce(v ? '하위폴더 ' + v + ' 선택' : '하위폴더 전체');
            $sel.trigger('change'); // 기존 바인딩(searchFile)으로 조회
        }
    }

    function bindChildCombo() {
        const $in = $('#folderChildInput');

        $in.on('focus click', function () {
            if (!combo.open) { this.select(); openCombo(); }
        }).on('input', function () {
            combo.active = this.value.trim() ? 0 : -1;
            if (!combo.open) openCombo(); else renderCombo();
        }).on('keydown', function (e) {
            switch (e.key) {
                case 'ArrowDown':
                    e.preventDefault();
                    if (!combo.open) openCombo(); else moveActive(1);
                    break;
                case 'ArrowUp':
                    e.preventDefault();
                    if (!combo.open) openCombo(); else moveActive(-1);
                    break;
                case 'Enter':
                    if (!combo.open) return;  // 닫혀 있으면 폼 제출(조회) 그대로
                    e.preventDefault();
                    if (combo.active > -1) chooseChild(combo.shown[combo.active]);
                    else if (this.value.trim() === '') chooseChild('');
                    else if (combo.shown.length) chooseChild(combo.shown[0]);
                    break;
                case 'Escape':
                    if (!combo.open) return;
                    e.preventDefault();
                    closeCombo();
                    this.value = $('#folderChild').val() || '';
                    break;
                case 'Tab':
                    closeCombo();
                    this.value = $('#folderChild').val() || '';
                    break;
            }
        });

        // 목록 클릭 (mousedown 으로 처리해서 입력칸 포커스를 잃지 않게)
        $('#folderChildListbox').on('mousedown', 'li[role="option"]', function (e) {
            e.preventDefault();
            chooseChild(combo.shown[Number(this.getAttribute('data-i'))]);
        }).on('mousemove', 'li[role="option"]', function () {
            const i = Number(this.getAttribute('data-i'));
            if (i === combo.active) return;
            combo.active = i;
            $('#folderChildListbox li.is-active').removeClass('is-active');
            this.classList.add('is-active');
        });

        $('#folderChildToggle').on('mousedown', function (e) {
            e.preventDefault();
            if (combo.open) {
                closeCombo();
                $in.val($('#folderChild').val() || '');
                return;
            }
            $in.trigger('focus');              // 포커스가 없었다면 focus 핸들러가 연다
            if (!combo.open) openCombo();      // 이미 포커스가 있던 경우
        });

        $('#folderChildClear').on('click', function () {
            chooseChild('');
            $in.trigger('focus');
        });

        // 바깥을 누르면 닫고, 고르지 않은 입력은 되돌린다
        $(document).on('mousedown', function (e) {
            if (combo.open && !$(e.target).closest('#folderChildCombo').length) {
                closeCombo();
                $in.val($('#folderChild').val() || '');
            }
        });
    }

    /* ---------- 종류 필터 ---------- */

    // 이 화면의 표에만 적용되는 DataTables 전역 필터
    $.fn.dataTable.ext.search.push(function (settings, searchData, index, rowData) {
        if (settings.nTable.id !== 'modDrawingTable' || !typeFilter) return true;
        return typeOf(rowData.ext) === typeFilter;
    });

    function setTypeFilter(type) {
        typeFilter = type || '';
        $('#mvType button').each(function () {
            this.setAttribute('aria-pressed', String((this.getAttribute('data-type') || '') === typeFilter));
        });
    }

    function updateTypeCounts(rows) {
        const n = { all: rows.length, iam: 0, ipt: 0, etc: 0 };
        rows.forEach(r => { n[typeOf(r.ext)]++; });
        Object.keys(n).forEach(k => { $('#mvType [data-n="' + k + '"]').text(n[k].toLocaleString()); });
        // 0건인 종류는 누를 수 없게 (현재 선택된 것은 풀 수 있도록 유지)
        $('#mvType button').each(function () {
            const t = this.getAttribute('data-type');
            this.disabled = !!t && n[t] === 0 && t !== typeFilter;
        });
    }

    /* ---------- 상태 배지 ---------- */

    function stateClass(state) {
        const s = String(state || '').toLowerCase();
        if (/릴리즈|릴리스|released|승인|완료/.test(s)) return ' mv-state-ok';
        if (/작업|work|progress|검토|review/.test(s)) return ' mv-state-wip';
        return '';
    }

    /* ---------- 표 ---------- */

    function initTable() {
        table = $('#modDrawingTable').DataTable({
            data: [],
            autoWidth: false,
            deferRender: true,
            pageLength: 50,
            order: [[0, 'desc']],
            dom: 't<"mv-foot"ip>',
            columns: [
                {
                    data: 'name',
                    render: function (name, type, row) {
                        if (type !== 'display') return name;
                        const extCls = row.ext === 'iam' || row.ext === 'ipt' ? ' mv-ext-' + row.ext : '';
                        const extTitle = row.ext === 'iam' ? '조립품' : row.ext === 'ipt' ? '부품' : '파일';
                        return '<div class="mv-file">'
                            + '<span class="mv-ext' + extCls + '" title="' + extTitle + '">' + esc(row.ext.toUpperCase() || '-') + '</span>'
                            + '<span class="mv-name" data-name="' + esc(name) + '">' + esc(name) + '</span>'
                            + '<button type="button" class="mv-icon-btn js-copy" data-name="' + esc(name) + '"'
                            + ' aria-label="파일명 복사" title="파일명 복사"><i class="far fa-copy" aria-hidden="true"></i></button>'
                            + '</div>';
                    }
                },
                {
                    data: 'name',
                    orderable: false,
                    searchable: false,
                    render: function (name, type) {
                        if (type !== 'display') return '';
                        return '<button type="button" class="mv-view js-view" data-name="' + esc(name) + '"'
                            + ' title="새 창에서 3D 뷰어 열기"><i class="fas fa-cube" aria-hidden="true"></i>3D 보기</button>';
                    }
                },
                {
                    data: 'ver',
                    className: 'mv-ver',
                    searchable: false,
                    render: function (v, type) {
                        if (type === 'display') return v === null ? '-' : 'v' + v;
                        if (type === 'export') return v === null ? '' : v;
                        return v === null ? -1 : v; // 정렬: 숫자
                    }
                },
                {
                    data: 'state',
                    render: function (v, type) {
                        if (type !== 'display') return v;
                        return v ? '<span class="mv-state' + stateClass(v) + '">' + esc(v) + '</span>' : '';
                    }
                },
                {
                    data: 'path',
                    render: function (path, type) {
                        if (type !== 'display') return path;
                        if (!path) return '';
                        const label = path.split('/').map(esc).join('<i class="fas fa-chevron-right" aria-hidden="true"></i>');
                        return '<button type="button" class="mv-path js-folder" data-path="' + esc(path) + '"'
                            + ' title="이 폴더의 도면만 보기">' + label + '</button>';
                    }
                },
                {
                    data: 'creator',
                    className: 'mv-creator',
                    render: function (v, type) { return type === 'display' ? esc(v) : v; }
                }
            ],
            language: {
                emptyTable: '조건에 맞는 도면이 없습니다. 도면번호의 <b>*</b> 위치나 폴더 선택을 바꿔 보세요.',
                zeroRecords: '결과 내 검색어 · 종류 필터와 일치하는 도면이 없습니다.',
                info: '_START_–_END_ / 총 _TOTAL_건',
                infoEmpty: '0건',
                infoFiltered: '(전체 _MAX_건 중)',
                paginate: { previous: '이전', next: '다음' }
            }
        });

        // Excel 내보내기 (파일명 / 버전 / 상태 / 폴더 / 작업자)
        new $.fn.dataTable.Buttons(table, {
            buttons: [{
                extend: 'excelHtml5',
                filename: 'CAGE_LIST',
                title: null,
                exportOptions: { columns: [0, 2, 3, 4, 5], orthogonal: 'export' }
            }]
        });

        table.on('draw', function () {
            updateCount();
            paintHighlights();
        });
    }

    function updateCount() {
        const info = table.page.info();
        $('#mvCount').text(info.recordsTotal.toLocaleString());
        const parts = [];
        if (info.recordsDisplay !== info.recordsTotal) parts.push('표시 ' + info.recordsDisplay.toLocaleString() + '건');
        if (excluded) parts.push('dwg · 엑셀 · PPT · 특수문자 파일 ' + excluded.toLocaleString() + '건 제외');
        $('#mvCountSub').text(parts.join('  ·  '));
        $('#mvExcel').prop('disabled', info.recordsDisplay === 0);
    }

    /* ---------- 조회 ---------- */

    function setLoading(on) {
        $('#mvResult').toggleClass('is-loading', on).attr('aria-busy', String(on));
        $('#modBtnSearch').prop('disabled', on);
    }

    function searchFile() {
        const fileName = $('#fileName').val().trim();
        const parent = $('#folderList').val() || '';
        const child = $('#folderChild').val() || '';
        const filePath = parent && child ? parent + '/' + child : parent;

        if (xhr) xhr.abort();
        $('#mvResult').removeClass('is-error');
        setLoading(true);

        xhr = $.ajax({
            type: 'post',
            url: SEARCH_URL,
            data: { fileName: fileName, filePath: filePath },
            success: function (data) {
                const rows = [];
                excluded = 0;

                (data || []).forEach(function (item) {
                    const name = item.FILENAME || '';
                    const lowerExt = name.lastIndexOf('.') > -1 ? name.substring(name.lastIndexOf('.') + 1).toLowerCase() : '';
                    // dwg · 엑셀 · PPT 파일, 특수문자가 들어간 파일명은 뷰어가 열리지 않아 제외
                    if (!name || name.toLowerCase().includes('dwg') || EXCLUDE_EXT.indexOf(lowerExt) > -1
                        || /[^a-zA-Z0-9가-힣._\-()\s]/.test(name)) {
                        excluded++;
                        return;
                    }
                    const path = item.FPATH ? item.FPATH.replace(PATH_PREFIX, '') : '';
                    if (path) {
                        const p = splitPath(path);
                        if (!folderMap.has(p.parent)) folderMap.set(p.parent, new Set());
                        if (p.child) folderMap.get(p.parent).add(p.child);
                    }
                    const dot = name.lastIndexOf('.');
                    const ver = parseInt(item.FILEVERSION, 10);
                    rows.push({
                        name: name,
                        ext: dot > -1 ? name.substring(dot + 1).toLowerCase() : '',
                        ver: isNaN(ver) ? null : ver,
                        state: item.FSTATUS || '',
                        path: path,
                        creator: item.CREATOR || ''
                    });
                });

                fillParents();
                fillChildren($('#folderChild').val());

                nameTerms = fileName.split('*').map(t => t.trim()).filter(Boolean);
                updateTypeCounts(rows);

                $('#mvFilter').val('');
                table.search('').clear().rows.add(rows).draw();
                announce('도면 ' + rows.length + '건을 조회했습니다.');
            },
            error: function (jq, status) {
                if (status === 'abort') return;
                $('#mvResult').addClass('is-error');
                announce('도면 목록을 가져오지 못했습니다.');
            },
            complete: function (jq, status) {
                if (status === 'abort') return; // 새 조회가 진행 중
                xhr = null;
                setLoading(false);
            }
        });
    }
    window.searchFile = searchFile;

    /* ---------- 최근 연 도면 ---------- */

    function loadRecent() {
        try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { return []; }
    }
    function saveRecent(list) {
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX))); } catch (e) { /* 저장 불가 무시 */ }
    }
    function pushRecent(name) {
        saveRecent([name].concat(loadRecent().filter(n => n !== name)));
        renderRecent();
    }
    function renderRecent() {
        const list = loadRecent();
        $('#mvRecent').prop('hidden', list.length === 0);
        $('#mvRecentList').html(list.map(n =>
            '<button type="button" class="mv-eg js-recent" data-name="' + esc(n) + '" title="' + esc(n) + ' 3D 뷰어로 열기">'
            + '<i class="fas fa-cube" aria-hidden="true"></i>' + esc(n) + '</button>'
        ).join(''));
    }

    /* ---------- 행 동작 ---------- */

    function openViewer(name) {
        const base = name.replace(/\.[^.]+$/, '');
        const win = window.open(VIEWER_URL + encodeURIComponent(base), 'cageViewer', VIEWER_FEATURES);
        if (!win) {
            alert('팝업이 차단되었습니다. 브라우저에서 이 사이트의 팝업을 허용해 주세요.');
            return;
        }
        pushRecent(name);
    }

    // 사내 http 환경에서는 navigator.clipboard 를 쓸 수 없어 execCommand 로 대체
    function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
        return new Promise(function (resolve, reject) {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            let ok = false;
            try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
            ta.remove();
            ok ? resolve() : reject(new Error('copy failed'));
        });
    }

    /* ---------- 초기화 ---------- */

    $(function () {
        $('#dashboard').removeClass('menu-open');

        initTable();
        bindChildCombo();
        renderRecent();

        $('#modSearchForm').on('submit', function (e) {
            e.preventDefault(); // 도면번호 입력칸에서 Enter = 조회
            searchFile();
        });

        $('#modBtnReset').on('click', function () {
            $('#fileName').val('');
            $('#folderList').val('');
            fillChildren('');
            setTypeFilter('');
            searchFile();
            $('#fileName').trigger('focus');
        });

        // 폴더는 고르면 바로 조회
        $('#folderList').on('change', function () {
            fillChildren('');
            searchFile();
        });
        $('#folderChild').on('change', searchFile);

        // 종류 필터
        $('#mvType').on('click', 'button', function () {
            if (this.disabled) return;
            setTypeFilter(this.getAttribute('data-type'));
            table.draw();
        });

        // 결과 내 검색 / 페이지 크기 / Excel
        let filterTimer = null;
        $('#mvFilter').on('input', function () {
            const v = this.value;
            clearTimeout(filterTimer);
            filterTimer = setTimeout(function () { table.search(v).draw(); }, 150);
        });
        $('#mvLen').on('change', function () { table.page.len(Number(this.value)).draw(); });
        $('#mvExcel').on('click', function () { table.button(0).trigger(); });
        $('#mvRetry').on('click', searchFile);

        // 최근 연 도면
        $('#mvRecentList').on('click', '.js-recent', function () {
            openViewer($(this).attr('data-name'));
        });
        $('#mvRecentClear').on('click', function () {
            saveRecent([]);
            renderRecent();
            announce('최근 연 도면 목록을 지웠습니다.');
        });

        // "/" → 결과 내 검색 (입력 중일 때는 그대로 입력)
        $(document).on('keydown', function (e) {
            if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
            const t = e.target;
            if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
            e.preventDefault();
            $('#mvFilter').trigger('focus').trigger('select');
        });

        // 표 안 버튼 (3D 보기 / 파일명 복사 / 폴더로 좁히기)
        $('#modDrawingTable tbody')
            .on('click', '.js-view', function () {
                openViewer($(this).attr('data-name'));
            })
            .on('click', '.js-copy', function () {
                const $btn = $(this);
                const name = $btn.attr('data-name');
                copyText(name).then(function () {
                    $btn.addClass('is-done').find('i').attr('class', 'fas fa-check');
                    announce(name + ' 파일명을 복사했습니다.');
                    setTimeout(function () { $btn.removeClass('is-done').find('i').attr('class', 'far fa-copy'); }, 1500);
                }).catch(function () {
                    announce('복사하지 못했습니다.');
                    window.prompt('아래 파일명을 복사하세요.', name);
                });
            })
            .on('click', '.js-folder', function () {
                const p = splitPath($(this).attr('data-path'));
                $('#folderList').val(p.parent);
                fillChildren(p.child);
                searchFile();
            });

        searchFile(); // 첫 화면: 전체 목록
    });
})();
