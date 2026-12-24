// 로직 특성값 View (logicView.html)
//  - PID 로직을 Handsontable 로 보여 준다 (조회 /subae/findPIDLineView)
//  - 결과 표 글꼴 선택 : 툴바의 글꼴 목록. 선택한 글꼴은 브라우저에 기억
//  - 결과 표 확대/축소 : 버튼, 결과 표 위에서 Ctrl+휠. 배율은 브라우저에 기억

let sampleData;
let hot;            // Handsontable 인스턴스
let lastPid = '';   // 마지막으로 조회한 PID

const $id = (id) => document.getElementById(id);

const COL_HEADERS = [
    'ADDR', 'SPEC1', 'CON1', 'SPEC2', 'CON2', 'SPEC3', 'CON3', 'SPEC4', 'CON4', 'SPEC5', 'CON5',
    'SPEC6', 'CON6', 'SPEC7', 'CON7', 'SPEC8', 'CON8', 'SPEC9', 'CON9', 'SPEC10', 'CON10', 'SPEC11', 'CON11',
    'SPEC12', 'CON12', 'SPEC13', 'CON13', 'SPEC14', 'CON14', 'SPEC15', 'CON15', 'SPEC16', 'CON16', 'SPEC17', 'CON17', 'SPEC18', 'CON18', 'SPEC19', 'CON19', 'SPEC20', 'CON20',
    'KEY1', 'VAL1', 'KEY2', 'VAL2', 'KEY3', 'VAL3', 'KEY4', 'VAL4', 'KEY5', 'VAL5',
    'KEY6', 'VAL6', 'KEY7', 'VAL7', 'KEY8', 'VAL8', 'KEY9', 'VAL9', 'KEY10', 'VAL10', 'KEY11', 'VAL11',
    'KEY12', 'VAL12', 'KEY13', 'VAL13', 'KEY14', 'VAL14', 'KEY15', 'VAL15', 'KEY16', 'VAL16', 'KEY17', 'VAL17', 'KEY18', 'VAL18', 'KEY19', 'VAL19', 'KEY20', 'VAL20',
    'GOTO', 'REMARKS'
];

// 기존 화면과 같은 열에만 색 표시 (KEY1~10 분홍, SPEC1~13 회색)
const KEY_COLOR_COLS = ['KEY1', 'KEY2', 'KEY3', 'KEY4', 'KEY5', 'KEY6', 'KEY7', 'KEY8', 'KEY9', 'KEY10'];
const SPEC_COLOR_COLS = ['SPEC1', 'SPEC2', 'SPEC3', 'SPEC4', 'SPEC5', 'SPEC6', 'SPEC7', 'SPEC8', 'SPEC9', 'SPEC10', 'SPEC11', 'SPEC12', 'SPEC13'];


// ---------- 결과 표 확대/축소 ----------
// 표 전체를 CSS zoom 하면 Handsontable 의 스크롤 · 선택 좌표가 어긋나므로
// 글자 크기(CSS 변수 --grid-zoom)와 행 높이 · 헤더 크기(설정값)를 함께 바꾼다
const ZOOM = { min: 0.6, max: 2, step: 0.1, key: 'logicView.gridZoom' };
const BASE = { rowHeight: 23, headerHeight: 26, rowHeaderWidth: 50 };
let gridZoom = 1;

function zoomedSizes() {
    return {
        rowHeights: Math.round(BASE.rowHeight * gridZoom),
        columnHeaderHeight: Math.round(BASE.headerHeight * gridZoom),
        rowHeaderWidth: Math.round(BASE.rowHeaderWidth * gridZoom)
    };
}

// ---------- 열 너비 ----------
// Handsontable 의 autoColumnSize 는 화면을 다시 그릴 때마다 전체 행의 셀을 모두 훑어서 행이 많으면 느려진다.
// 그래서 끄고, 조회 · 배율 · 글꼴이 바뀔 때만 열마다 가장 넓은 값 몇 개를 실제로 그려 너비를 재 둔다
let colWidths = [];        // 물리 열 번호별 너비 (px)

// 열마다 가장 넓을 것 같은 값 3개 (글자별 폭의 합으로 비교)
function widestValues(rows, font) {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = font;
    const charWidth = new Map();
    const textWidth = (s) => {
        let w = 0;
        for (const ch of s) {
            let c = charWidth.get(ch);
            if (c === undefined) { c = ctx.measureText(ch).width; charWidth.set(ch, c); }
            w += c;
        }
        return w;
    };
    return COL_HEADERS.map((h, c) => {
        const seen = new Set();
        const top = [];
        const isVal = /^VAL\d+$/.test(h);
        for (const r of rows) {
            const v = r && r[c];
            if (v == null || v === '') continue;
            const text = String(v);
            const call = isVal && isCallKey(r[c - 1]);          // CALL 링크는 굵은 글씨라 더 넓음
            const key = (call ? '1' : '0') + text;
            if (seen.has(key)) continue;
            seen.add(key);
            const w = textWidth(text) * (call ? 1.1 : 1);
            if (top.length === 3 && w <= top[2].w) continue;
            top.push({ text, call, w });
            top.sort((a, b) => b.w - a.w);
            if (top.length > 3) top.pop();
        }
        return top;
    });
}

function measureColWidths(rows) {
    const container = $id('handsontable-container');
    const gridFont = getComputedStyle(document.documentElement).getPropertyValue('--grid-font');
    const values = widestValues(rows, '13px ' + gridFont);

    // 실제 표와 같은 스타일의 보이지 않는 표에 제목과 값을 넣어 한 번에 잰다
    const probe = document.createElement('div');
    probe.className = 'handsontable';
    probe.style.cssText = 'position:absolute;visibility:hidden;width:0;height:0;overflow:hidden';
    const table = document.createElement('table');
    table.className = 'htCore';
    table.style.cssText = 'table-layout:auto;width:max-content';
    const headRow = table.createTHead().insertRow();
    COL_HEADERS.forEach(h => {
        const th = document.createElement('th');
        th.innerHTML = '<div class="relative"><button class="changeType"></button><span class="colHeader">' + h + '</span></div>';
        headRow.appendChild(th);
    });
    const body = table.createTBody();
    for (let i = 0; i < 3; i++) {
        const tr = body.insertRow();
        values.forEach(top => {
            const td = tr.insertCell();
            const t = top[i];
            if (!t) return;
            const el = document.createElement(t.call ? 'a' : 'span');
            if (t.call) el.className = 'call-link';
            el.textContent = t.text;
            td.appendChild(el);
        });
    }
    probe.appendChild(table);
    container.appendChild(probe);
    colWidths = Array.from(headRow.cells, th => Math.max(50, Math.ceil(th.getBoundingClientRect().width) + 1));
    probe.remove();
}

// 글자 크기 · 글꼴이 바뀌면 열 너비를 다시 잰다 (사용자가 직접 바꾼 열 너비는 유지)
function remeasureGrid() {
    if (!hot) return;
    measureColWidths(hot.getSourceData());
    hot.updateSettings(zoomedSizes());
}

function setZoom(z, save = true) {
    gridZoom = Math.round(Math.min(ZOOM.max, Math.max(ZOOM.min, z)) * 10) / 10;
    document.documentElement.style.setProperty('--grid-zoom', gridZoom);
    // 줄 높이는 정수 px 로 : 소수점이면 고정 열(행 번호 · ADDR)과 본문의 행 높이가 달라져 아래로 갈수록 어긋남
    document.documentElement.style.setProperty('--grid-line', (zoomedSizes().rowHeights - 2) + 'px');
    $id('zoomLevel').textContent = Math.round(gridZoom * 100) + '%';
    $id('btnZoomOut').disabled = gridZoom <= ZOOM.min;
    $id('btnZoomIn').disabled = gridZoom >= ZOOM.max;

    remeasureGrid();

    if (!save) return;
    try { localStorage.setItem(ZOOM.key, String(gridZoom)); } catch (e) { /* 무시 */ }
}

$id('btnZoomOut').addEventListener('click', () => setZoom(gridZoom - ZOOM.step));
$id('btnZoomIn').addEventListener('click', () => setZoom(gridZoom + ZOOM.step));
$id('zoomLevel').addEventListener('click', () => setZoom(1));
// Ctrl + 휠 : 결과 표 위에서는 브라우저 전체 확대 대신 표만 확대/축소
$id('workspace').addEventListener('wheel', (e) => {
    if (!e.ctrlKey || !hot) return;
    e.preventDefault();
    e.stopPropagation();
    setZoom(gridZoom + (e.deltaY < 0 ? ZOOM.step : -ZOOM.step));
}, { passive: false, capture: true });

try { setZoom(Number(localStorage.getItem(ZOOM.key)) || 1, false); } catch (e) { setZoom(1, false); }


// ---------- 결과 표 글꼴 ----------
// 사내망에서도 쓰도록 PC 에 설치된 글꼴만 사용. 설치되지 않은 글꼴은 목록에서 선택할 수 없게 표시
const FONT_KEY = 'logicView.gridFont';
const GRID_FONTS = [
    { id: 'default',  group: '고정폭 (자릿수 맞춤)', label: '기본 (Consolas)', css: '' },
    { id: 'd2coding', group: '고정폭 (자릿수 맞춤)', label: 'D2Coding',        css: 'D2Coding' },
    { id: 'cascadia', group: '고정폭 (자릿수 맞춤)', label: 'Cascadia Mono',   css: 'Cascadia Mono' },
    { id: 'courier',  group: '고정폭 (자릿수 맞춤)', label: 'Courier New',     css: 'Courier New' },
    { id: 'gulimche', group: '고정폭 (자릿수 맞춤)', label: '굴림체',          css: 'GulimChe' },
    { id: 'dotumche', group: '고정폭 (자릿수 맞춤)', label: '돋움체',          css: 'DotumChe' },
    { id: 'malgun',   group: '일반',                 label: '맑은 고딕',       css: 'Malgun Gothic' },
    { id: 'gulim',    group: '일반',                 label: '굴림',            css: 'Gulim' },
    { id: 'dotum',    group: '일반',                 label: '돋움',            css: 'Dotum' },
    { id: 'segoe',    group: '일반',                 label: 'Segoe UI',        css: 'Segoe UI' }
];

// 설치 여부 : 대체 글꼴만 썼을 때와 글자 폭이 하나라도 다르면 설치된 것
function isFontInstalled(name) {
    const ctx = document.createElement('canvas').getContext('2d');
    const width = (font) => { ctx.font = '72px ' + font; return ctx.measureText('mmmMWli10한글특성').width; };
    return ['monospace', 'sans-serif', 'serif'].some(g => width('"' + name + '", ' + g) !== width(g));
}

function setGridFont(id, save = true) {
    const sel = $id('fontSelect');
    const opt = Array.from(sel.options).find(o => o.value === id && !o.disabled);
    const font = GRID_FONTS.find(f => f.id === (opt ? id : 'default'));
    sel.value = font.id;

    const root = document.documentElement.style;
    if (font.css) root.setProperty('--grid-font', '"' + font.css + '", var(--mono)');
    else root.removeProperty('--grid-font');
    remeasureGrid();

    if (!save) return;
    try { localStorage.setItem(FONT_KEY, font.id); } catch (e) { /* 무시 */ }
}

(function initFontSelect() {
    const sel = $id('fontSelect');
    const groups = {};
    GRID_FONTS.forEach(f => {
        if (!groups[f.group]) {
            groups[f.group] = document.createElement('optgroup');
            groups[f.group].label = f.group;
            sel.appendChild(groups[f.group]);
        }
        const o = document.createElement('option');
        o.value = f.id;
        o.disabled = !!f.css && !isFontInstalled(f.css);
        o.textContent = f.label + (o.disabled ? ' (미설치)' : '');
        if (f.css) o.style.fontFamily = '"' + f.css + '"';
        groups[f.group].appendChild(o);
    });
    sel.addEventListener('change', () => setGridFont(sel.value));
    // 목록에 커서가 있는 동안 표가 방향키 등을 가져가지 않도록
    sel.addEventListener('focus', () => { if (hot) hot.unlisten(); });

    let saved = 'default';
    try { saved = localStorage.getItem(FONT_KEY) || 'default'; } catch (e) { /* 무시 */ }
    setGridFont(saved, false);
})();


// ---------- 화면 상태 (빈 화면 / 결과 없음 / 오류 / 조회 중) ----------
function showEmpty(kind, title, desc) {
    const box = $id('emptyState');
    box.classList.toggle('error', kind === 'error');
    $id('emptyTitle').textContent = title;
    $id('emptyDesc').textContent = desc || '';
    $id('btnRetry').hidden = kind !== 'error';
    box.hidden = false;
}

function hideEmpty() {
    $id('emptyState').hidden = true;
}

function showLoading() {
    $id('loadingOverlay').hidden = false;
    $id('btnSearch').disabled = true;
    $id('statusText').textContent = '조회 중';
}

function hideLoading() {
    $id('loadingOverlay').hidden = true;
    $id('btnSearch').disabled = false;
}

function setSearchMsg(msg) {
    $id('searchMsg').textContent = msg || '';
}

function destroyTable() {
    if (hot) {
        hot.destroy();
        hot = null;
    }
    $id('btnCsv').disabled = true;
    $id('rowCount').textContent = '0';
    $id('colCount').textContent = '0';
    $id('selectedCell').textContent = '-';
    resetGoto();
}

function updateSummary() {
    const box = $id('summaryText');
    if (!hot) {
        box.textContent = '조회한 PID 가 없습니다.';
        return;
    }
    const rows = hot.countRows();
    const hidden = hot.getPlugin('hiddenColumns').getHiddenColumns().length;
    const shown = hot.countCols() - hidden;
    box.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = lastPid;
    box.append(b, ' · 행 ');
    const r = document.createElement('span'); r.className = 'num'; r.textContent = rows;
    const c = document.createElement('span'); c.className = 'num'; c.textContent = shown;
    box.append(r, ' · 표시 열 ', c);
    if (hidden > 0) box.append(' (빈 열 ' + hidden + '개 숨김)');
}


// ---------- 조회 ----------
function searchPID() {
    const input = $id('searchInput');
    const pid = input.value.trim().toUpperCase();

    if (!pid) {
        setSearchMsg('PID 를 입력하세요.');
        input.focus();
        return;
    }
    setSearchMsg('');

    showLoading();
    $.ajax({
        type: "post",
        crossDomain: true,
        url: "/subae/findPIDLineView",
        data: { pid: pid },
        success: function (rr) {
            hideLoading();
            if (rr != null && rr.length > 0) {
                lastPid = pid;
                hideEmpty();
                initHandsontable(rr);
                hideEmptyColumns();       // 공백 인 열 제외
                $id('statusText').textContent = '조회 완료';
            } else {
                lastPid = '';
                destroyTable();
                updateSummary();
                showEmpty('none', '검색결과가 없습니다', '「' + pid + '」 로직을 찾지 못했습니다. PID 철자를 확인해 주세요.');
                $id('statusText').textContent = '결과 없음';
                input.select();
            }
        },
        error: function (xhr) {
            hideLoading();
            lastPid = '';
            destroyTable();
            updateSummary();
            showEmpty('error', '조회 중 오류가 발생했습니다',
                '잠시 후 다시 검색해 주세요. 계속되면 김영환M 에게 문의해 주세요. (HTTP ' + (xhr && xhr.status ? xhr.status : '-') + ')');
            $id('statusText').textContent = '오류';
        }
    });
}

$id('searchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    searchPID();
});
$id('btnRetry').addEventListener('click', searchPID);

// PID 입력 : 영어 소문자는 입력하는 즉시 대문자로 (커서 위치 유지, 한글 조합 중에는 건드리지 않음)
$id('searchInput').addEventListener('input', function (e) {
    setSearchMsg('');
    if (e.isComposing) return;
    const upper = this.value.toUpperCase();
    if (upper === this.value) return;
    const start = this.selectionStart, end = this.selectionEnd;
    this.value = upper;
    this.setSelectionRange(start, end);
});


// ---------- 빈 열 숨기기 ----------
function hideEmptyColumns() {
    if (!hot) return;

    const hiddenCols = [];
    if ($id('chkHideEmpty').checked) {
        // 화면에 있는(필터로 숨기지 않은) 행만 원본에서 바로 읽는다 (hot.getData() 는 행이 많으면 느림)
        const source = hot.getSourceData();
        const data = Array.from({ length: hot.countRows() }, (_, r) => source[hot.toPhysicalRow(r)]);
        const colCount = hot.countCols();
        for (let col = 0; col < colCount; col++) {
            const physCol = hot.toPhysicalColumn(col);
            let hasValue = false;
            for (let row = 0; row < data.length; row++) {
                const cellValue = data[row][physCol];
                if (cellValue !== null && cellValue !== undefined && cellValue.toString().trim() !== '') {
                    hasValue = true;
                    break;
                }
            }
            if (!hasValue) hiddenCols.push(col);
        }
    }

    hot.updateSettings({
        hiddenColumns: {
            columns: hiddenCols,
            indicators: true // 숨겨진 위치에 표시 여부
        }
    });
    updateStatusBar();
}

$id('chkHideEmpty').addEventListener('change', hideEmptyColumns);


// ---------- Handsontable ----------
function initHandsontable(rr) {
    const container = $id('handsontable-container');

    // 다시 조회하면 이전 표를 정리하고 새로 만든다 (이전에는 표가 겹겹이 쌓였음)
    destroyTable();

    sampleData = rr;
    measureColWidths(sampleData);
    hot = new Handsontable(container, Object.assign({
        data: sampleData,
        rowHeaders: true,
        colHeaders: COL_HEADERS,
        width: '100%',
        height: '100%',          // 작업 영역 높이를 모두 사용
        licenseKey: 'non-commercial-and-evaluation',

        // 기본 설정
        stretchH: 'all',
        autoColumnSize: false,   // 행이 많을 때 느려지는 원인. measureColWidths 로 대신함
        colWidths: function (col) {
            return colWidths[hot ? hot.toPhysicalColumn(col) : col];
        },
        // 열 경계를 더블클릭하면 내용에 맞는 너비로
        beforeColumnResize: function (newSize, col, isDoubleClick) {
            return isDoubleClick ? colWidths[this.toPhysicalColumn(col)] : newSize;
        },
        wordWrap: false,         // 모든 행을 한 줄 높이로 통일 (줄바꿈된 행 때문에 라인이 어긋나지 않게)
        currentRowClassName: 'row-current',   // 선택한 셀의 행 전체 강조 (고정 열 · 행 번호 포함)
        outsideClickDeselects: false,         // 툴바를 눌러도 선택한 행 강조 유지
        fixedColumnsStart: 1,    // ADDR 열은 가로 스크롤해도 고정
        manualRowResize: true,
        manualColumnResize: true,
        manualRowMove: true,
        manualColumnMove: true,
        hiddenColumns: {
            columns: [],
            indicators: true
        },

        // 셀 편집 가능 (화면에서만 바뀌고 서버에는 저장하지 않음)
        contextMenu: {
            items: {
                'row_above': { name: '위에 행 삽입' },
                'row_below': { name: '아래에 행 삽입' },
                'remove_row': { name: '행 삭제' },
                'separator1': Handsontable.plugins.ContextMenu.SEPARATOR,
                'undo': { name: '실행 취소' },
                'redo': { name: '다시 실행' },
                'separator2': Handsontable.plugins.ContextMenu.SEPARATOR,
                'copy': { name: '복사' },
                'cut': { name: '잘라내기' }
            }
        },

        dropdownMenu: ['filter_by_condition', 'filter_by_value', 'filter_action_bar'],
        filters: true,

        columns: COL_HEADERS.map(() => ({ type: 'text' })),

        // 셀 색상 (SPEC 회색 / KEY 분홍)
        cells: function (row, col) {
            const props = {};
            const h = this.instance.getColHeader(col);
            const cls = [];
            if (KEY_COLOR_COLS.includes(h)) cls.push('pink-col');
            else if (SPEC_COLOR_COLS.includes(h)) cls.push('gery-col');
            if (row === flashRow) cls.push('goto-hit');      // 라인 이동으로 도착한 행 (row 는 물리 행 번호)
            props.className = cls.join(' ');     // 빈 값도 넣어야 이전 강조(goto-hit)가 지워짐
            // KEY 가 CALL 이면 옆 VAL 값(호출하는 PID)을 링크로 표시 (row, col 은 물리 번호)
            // CALL 이 아니면 'text' 로 되돌려야 편집으로 CALL 을 지웠을 때 링크가 남지 않음
            props.renderer = isCallValCell(this.instance, row, col) ? callLinkRenderer : 'text';
            return props;
        },

        afterGetColHeader: function (col, TH) {
            if (col < 0) return;
            const h = this.getColHeader(col);
            TH.classList.toggle('pink-col-header', KEY_COLOR_COLS.includes(h));
            TH.classList.toggle('gery-col-header', SPEC_COLOR_COLS.includes(h));
        },

        afterSelectionEnd: function (row, col) {
            updateCellReference(row, col);
            updateFollowButton();
        },

        // 행 Hover 시 KEY/VAL · GOTO 요약 툴팁 표시
        afterOnCellMouseOver: function (event, coords) {
            showRowTooltip(event, coords);
        },
        afterOnCellMouseOut: function () {
            hideRowTooltip();
        },
        afterScrollVertically: hideRowTooltip,
        afterScrollHorizontally: hideRowTooltip,

        afterChange: function (changes) {
            if (changes) onDataEdited();
        },
        afterCreateRow: onDataEdited,
        afterRemoveRow: onDataEdited
    }, zoomedSizes()));

    $id('btnCsv').disabled = false;
    enableGoto();
    updateStatusBar();
}

// 셀 값이나 행이 바뀐 뒤 : 열 너비(값이 길어졌을 수 있음) · ADDR 목록 · 상태 표시를 맞춘다
function onDataEdited() {
    if (!hot) return;
    const before = colWidths.join();
    measureColWidths(hot.getSourceData());
    if (colWidths.join() !== before) hot.render();
    updateStatusBar();
    $id('statusText').textContent = '수정됨 (저장되지 않음)';
    refreshAddrList();
    updateFollowButton();
}

// ---------- CALL 링크 : KEY 가 CALL 인 칸의 VAL(PID)을 누르면 같은 화면을 팝업으로 열어 그 로직을 조회 ----------
function isCallKey(k) {
    return k != null && String(k).trim().toUpperCase() === 'CALL';
}

function isCallValCell(inst, row, col) {
    if (!/^VAL\d+$/.test(COL_HEADERS[col] || '')) return false;
    const k = inst.getSourceDataAtCell(row, col - 1);            // COL_HEADERS 에서 KEYn 은 VALn 바로 앞
    if (!isCallKey(k)) return false;
    const v = inst.getSourceDataAtCell(row, col);
    return v != null && String(v).trim() !== '';
}

function callLinkRenderer(instance, td, row, col, prop, value, cellProperties) {
    Handsontable.renderers.TextRenderer.apply(this, arguments);
    const pid = String(value).trim().toUpperCase();
    td.textContent = '';
    const a = document.createElement('a');
    a.className = 'call-link';
    a.href = '/subae/logicView?pid=' + encodeURIComponent(pid);
    a.dataset.pid = pid;
    a.textContent = String(value);
    a.title = pid + ' 로직을 새 창에서 조회';
    td.appendChild(a);
}

function openCallPopup(pid) {
    const w = window.open('/subae/logicView?pid=' + encodeURIComponent(pid),
        'logicCall_' + pid.replace(/\W/g, '_'),
        'width=1500,height=900,top=60,left=60,resizable=yes,scrollbars=yes');
    if (w) w.focus();
    else $id('statusText').textContent = '팝업이 차단되었습니다. 브라우저에서 팝업을 허용해 주세요.';
}

$id('handsontable-container').addEventListener('click', (e) => {
    const a = e.target.closest('a.call-link');
    if (!a) return;
    e.preventDefault();
    openCallPopup(a.dataset.pid);
});

// 셀 참조 표시 (예: 12행 · SPEC3)
function updateCellReference(row, col) {
    if (!hot || row < 0) return;
    const h = col >= 0 ? hot.getColHeader(col) : '';
    $id('selectedCell').textContent = (row + 1) + '행' + (h ? ' · ' + h : '');
}

function updateStatusBar() {
    if (!hot) return;
    const hidden = hot.getPlugin('hiddenColumns').getHiddenColumns().length;
    $id('rowCount').textContent = hot.countRows();
    $id('colCount').textContent = (hot.countCols() - hidden) + ' / ' + hot.countCols();
    updateSummary();
}


// ---------- 행 KEY/VAL · GOTO 요약 툴팁 ----------
function getTooltipEl() {
    let tip = $id('hot-row-tooltip');
    if (!tip) {
        tip = document.createElement('div');
        tip.id = 'hot-row-tooltip';
        tip.setAttribute('role', 'tooltip');
        document.body.appendChild(tip);
    }
    return tip;
}

function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function showRowTooltip(event, coords) {
    try {
        if (!hot || coords.row == null || coords.row < 0) return;
        const tip = getTooltipEl();

        // KEY/VAL 컬럼 인덱스를 계산 (한 번 캐시)
        if (!hot.__keyValPairs) {
            const pairs = {};
            for (let c = 0; c < hot.countCols(); c++) {
                const h = hot.getColHeader(c);
                if (typeof h !== 'string') continue;
                const mKey = h.match(/^KEY(\d+)$/i);
                const mVal = h.match(/^VAL(\d+)$/i);
                if (mKey) {
                    (pairs[mKey[1]] = pairs[mKey[1]] || {}).key = c;
                } else if (mVal) {
                    (pairs[mVal[1]] = pairs[mVal[1]] || {}).val = c;
                }
            }
            hot.__keyValPairs = Object.keys(pairs)
                .sort((a, b) => Number(a) - Number(b))
                .map(k => pairs[k])
                .filter(p => typeof p.key === 'number' && typeof p.val === 'number');
        }

        // 현재 행의 KEY/VAL 값 수집
        const rowIndex = coords.row;
        const lines = [];
        for (const p of hot.__keyValPairs) {
            const k = hot.getDataAtCell(rowIndex, p.key);
            const v = hot.getDataAtCell(rowIndex, p.val);
            const ks = (k == null ? '' : String(k).trim());
            const vs = (v == null ? '' : String(v).trim());
            if (ks || vs) lines.push('<div><b>' + escapeHtml(ks) + '</b> = <span>' + escapeHtml(vs) + '</span></div>');
        }

        // GOTO 값 (열을 옮겨도 따라가도록 물리 열 번호를 화면 열 번호로 변환)
        const g = hot.getDataAtCell(rowIndex, hot.toVisualColumn(GOTO_COL));
        const gs = (g == null ? '' : String(g).trim());
        const titles = [];
        if (lines.length) titles.push('KEY / VAL');
        if (gs) {
            titles.push('GOTO');
            lines.push('<div class="tt-goto">GOTO → <b>' + escapeHtml(gs) + '</b></div>');
        }

        if (lines.length === 0) {
            tip.style.display = 'none';
            return;
        }

        tip.innerHTML = '<div class="tt-title">' + (rowIndex + 1) + '행 ' + titles.join(' · ') + '</div>' + lines.join('');
        tip.style.display = 'block';

        // 마우스 위치 기준, 화면 밖으로 나가지 않게
        const offset = 14;
        const vw = document.documentElement.clientWidth;
        const vh = document.documentElement.clientHeight;
        let x = event.clientX + offset;
        let y = event.clientY + offset;
        const rect = tip.getBoundingClientRect();
        if (x + rect.width > vw - 8) x = Math.max(8, event.clientX - rect.width - offset);
        if (y + rect.height > vh - 8) y = Math.max(8, vh - rect.height - 8);
        tip.style.left = x + 'px';
        tip.style.top = y + 'px';
    } catch (e) {
        console.warn('Row tooltip error:', e);
    }
}

function hideRowTooltip() {
    const tip = $id('hot-row-tooltip');
    if (tip) tip.style.display = 'none';
}


// ---------- 라인 이동 ----------
//  - ADDR : ADDR 값이 같은 행으로 이동 (같은 ADDR 이 여러 개면 다시 누를 때마다 다음 행)
//  - 행   : 왼쪽 행 번호(화면에 보이는 순서)로 이동
//  - GOTO 따라가기 : 선택한 행의 GOTO 값과 같은 ADDR 로 이동
//  - 이전 위치 : 이동하기 전에 선택했던 행으로 돌아감
const ADDR_COL = COL_HEADERS.indexOf('ADDR');   // 물리 열 번호 (열을 옮겨도 그대로)
const GOTO_COL = COL_HEADERS.indexOf('GOTO');
let gotoMode = 'addr';
let backStack = [];        // 이동 전 위치 (물리 행 번호)
let flashRow = -1;         // 잠깐 강조할 물리 행 번호
let flashTimer = null;

function normAddr(v) {
    const s = (v == null ? '' : String(v)).trim().toUpperCase();
    // 숫자 ADDR 은 앞자리 0 무시 (010 = 10)
    return /^\d+$/.test(s) ? String(Number(s)) : s;
}

function setGotoMsg(msg, warn) {
    const el = $id('gotoMsg');
    el.textContent = msg || '';
    el.classList.toggle('warn', !!warn);
}

function setGotoMode(mode) {
    gotoMode = mode;
    document.querySelectorAll('#gotoForm .seg button').forEach(b => {
        const on = b.dataset.mode === mode;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    const input = $id('gotoInput');
    input.placeholder = mode === 'addr' ? 'ADDR 입력' : '행 번호 입력';
    input.setAttribute('list', mode === 'addr' ? 'addrList' : '');
    input.inputMode = mode === 'row' ? 'numeric' : 'text';
    setGotoMsg('');
}

function enableGoto() {
    $id('gotoInput').disabled = false;
    $id('btnGoto').disabled = false;
    refreshAddrList();
    updateFollowButton();
}

function resetGoto() {
    backStack = [];
    flashRow = -1;
    clearTimeout(flashTimer);
    $id('gotoInput').disabled = true;
    $id('btnGoto').disabled = true;
    $id('btnBack').disabled = true;
    $id('btnFollow').disabled = true;
    $id('followLabel').textContent = 'GOTO 따라가기';
    $id('addrList').innerHTML = '';
    setGotoMsg('');
}

// ADDR 자동완성 목록 (중복 제거, 표 순서대로)
function refreshAddrList() {
    const list = $id('addrList');
    list.innerHTML = '';
    if (!hot) return;
    const seen = new Set();
    const frag = document.createDocumentFragment();
    hot.getSourceData().forEach(r => {
        const a = (r && r[ADDR_COL] != null) ? String(r[ADDR_COL]).trim() : '';
        if (!a || seen.has(a)) return;
        seen.add(a);
        const o = document.createElement('option');
        o.value = a;
        frag.appendChild(o);
    });
    list.appendChild(frag);
}

// 현재 선택된 행 (물리 행 번호, 없으면 -1)
function selectedPhysicalRow() {
    if (!hot) return -1;
    const sel = hot.getSelectedLast();
    if (!sel || sel[0] < 0) return -1;
    const p = hot.toPhysicalRow(sel[0]);
    return p == null ? -1 : p;
}

// ADDR 값이 같은 물리 행 목록
function findAddrRows(addr) {
    const key = normAddr(addr);
    const rows = [];
    hot.getSourceData().forEach((r, i) => {
        if (r && normAddr(r[ADDR_COL]) === key) rows.push(i);
    });
    return rows;
}

// 물리 행으로 이동 : ADDR 셀 선택 + 위쪽에 몇 줄 여유를 두고 스크롤 + 잠깐 강조
function moveToPhysicalRow(physRow, keepInputFocus) {
    const vr = hot.toVisualRow(physRow);
    if (vr == null || vr < 0) return false;          // 필터 등으로 화면에 없는 행

    const from = selectedPhysicalRow();
    if (from >= 0 && from !== physRow) {
        backStack.push(from);
        if (backStack.length > 50) backStack.shift();
    }
    $id('btnBack').disabled = backStack.length === 0;

    hot.selectCell(vr, 0, vr, 0, false);      // ADDR 셀만 선택 (행은 연하게 강조됨)
    hot.scrollViewportTo(Math.max(0, vr - 3), 0);

    flashRow = physRow;
    clearTimeout(flashTimer);
    hot.render();
    flashTimer = setTimeout(() => { flashRow = -1; if (hot) hot.render(); }, 1600);

    updateCellReference(vr, 0);
    updateFollowButton();
    if (keepInputFocus) setTimeout(() => $id('gotoInput').focus(), 0);
    return true;
}

// ADDR 로 이동. 같은 ADDR 이 여러 개면 현재 선택 다음 행부터 순환
function gotoAddr(addr, keepInputFocus) {
    const label = String(addr).trim();
    const rows = findAddrRows(label);
    if (rows.length === 0) {
        setGotoMsg('ADDR「' + label + '」이(가) 없습니다.', true);
        return false;
    }
    const visible = rows.filter(p => { const v = hot.toVisualRow(p); return v != null && v >= 0; });
    if (visible.length === 0) {
        setGotoMsg('ADDR「' + label + '」행이 필터로 숨겨져 있습니다.', true);
        return false;
    }
    // 화면 순서대로 정렬 후, 현재 선택 행 다음 것을 고른다
    visible.sort((a, b) => hot.toVisualRow(a) - hot.toVisualRow(b));
    const cur = selectedPhysicalRow();
    const curVisual = cur >= 0 ? hot.toVisualRow(cur) : -1;
    let target = visible.find(p => hot.toVisualRow(p) > curVisual);
    if (target == null) target = visible[0];              // 끝까지 갔으면 처음으로

    moveToPhysicalRow(target, keepInputFocus);
    const n = visible.indexOf(target) + 1;
    setGotoMsg('ADDR ' + label + ' → ' + (hot.toVisualRow(target) + 1) + '행' + (visible.length > 1 ? ' (' + n + '/' + visible.length + ', 다시 누르면 다음)' : ''));
    return true;
}

// 행 번호(화면 순서, 1부터)로 이동
function gotoRowNumber(text, keepInputFocus) {
    const n = Number(String(text).trim());
    const total = hot.countRows();
    if (!Number.isInteger(n) || n < 1 || n > total) {
        setGotoMsg('1 ~ ' + total + ' 사이의 행 번호를 입력하세요.', true);
        return false;
    }
    moveToPhysicalRow(hot.toPhysicalRow(n - 1), keepInputFocus);
    setGotoMsg(n + '행으로 이동');
    return true;
}

function doGoto() {
    if (!hot) return;
    const input = $id('gotoInput');
    const v = input.value.trim();
    if (!v) {
        setGotoMsg(gotoMode === 'addr' ? 'ADDR 을 입력하세요.' : '행 번호를 입력하세요.', true);
        input.focus();
        return;
    }
    if (gotoMode === 'addr') gotoAddr(v, true);
    else gotoRowNumber(v, true);
}

// 선택한 행의 GOTO 값
function selectedGoto() {
    const p = selectedPhysicalRow();
    if (p < 0) return '';
    const r = hot.getSourceDataAtRow(p);
    const g = r && r[GOTO_COL] != null ? String(r[GOTO_COL]).trim() : '';
    return g === '-' ? '' : g;
}

function updateFollowButton() {
    const btn = $id('btnFollow');
    const label = $id('followLabel');
    const g = hot ? selectedGoto() : '';
    btn.disabled = !g;
    if (g) {
        label.innerHTML = '';
        const b = document.createElement('b');
        b.textContent = g;
        label.append('GOTO → ', b);
    } else {
        label.textContent = 'GOTO 따라가기';
    }
}

function followGoto() {
    if (!hot) return;
    const g = selectedGoto();
    if (!g) {
        setGotoMsg('선택한 행에 GOTO 가 없습니다.', true);
        return;
    }
    gotoAddr(g, false);
}

function goBack() {
    if (!hot) return;
    while (backStack.length) {
        const p = backStack.pop();
        const vr = hot.toVisualRow(p);
        if (vr == null || vr < 0 || p >= hot.countSourceRows()) continue;
        hot.selectCell(vr, 0, vr, 0, false);      // ADDR 셀만 선택 (행은 연하게 강조됨)
        hot.scrollViewportTo(Math.max(0, vr - 3), 0);
        flashRow = p;
        clearTimeout(flashTimer);
        hot.render();
        flashTimer = setTimeout(() => { flashRow = -1; if (hot) hot.render(); }, 1600);
        updateCellReference(vr, 0);
        updateFollowButton();
        setGotoMsg((vr + 1) + '행으로 돌아옴');
        break;
    }
    $id('btnBack').disabled = backStack.length === 0;
}

$id('gotoForm').addEventListener('submit', (e) => { e.preventDefault(); doGoto(); });
document.querySelectorAll('#gotoForm .seg button').forEach(b =>
    b.addEventListener('click', () => { setGotoMode(b.dataset.mode); $id('gotoInput').focus(); }));
$id('gotoInput').addEventListener('input', () => setGotoMsg(''));
// 표 바깥(헤더 · 툴바 · 상태줄)을 누르면 표가 키 입력을 받지 않게 한다
// (선택은 유지되므로, 그대로 두면 Delete 등으로 선택한 셀이 모르게 지워짐)
document.querySelectorAll('header, .toolbar, .status-bar').forEach(el =>
    el.addEventListener('mousedown', () => { if (hot) hot.unlisten(); }));
// 입력칸에 커서가 있는 동안 표가 키 입력(Enter, 방향키 등)을 가져가지 않도록
['gotoInput', 'searchInput'].forEach(id =>
    $id(id).addEventListener('focus', () => { if (hot) hot.unlisten(); }));
$id('btnFollow').addEventListener('click', followGoto);
$id('btnBack').addEventListener('click', goBack);

// 단축키 : Ctrl+G 라인 이동 칸, Alt+G GOTO 따라가기, Alt+B 이전 위치
// (한글 자판에서도 동작하도록 e.code 사용, 표가 키를 먼저 가져가지 않도록 capture 단계에서 처리)
window.addEventListener('keydown', (e) => {
    if (!hot || e.code !== 'KeyG' && e.code !== 'KeyB') return;
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyG') {
        e.preventDefault(); e.stopPropagation();
        const input = $id('gotoInput');
        input.focus();
        input.select();
    } else if (e.altKey && !e.ctrlKey && e.code === 'KeyG') {
        e.preventDefault(); e.stopPropagation();
        followGoto();
    } else if (e.altKey && !e.ctrlKey && e.code === 'KeyB') {
        e.preventDefault(); e.stopPropagation();
        goBack();
    }
}, true);


// ---------- CSV 저장 ----------
function exportToCSV() {
    if (!hot) return;
    hot.getPlugin('exportFile').downloadFile('csv', {
        bom: true,                // 엑셀에서 한글이 깨지지 않도록
        columnDelimiter: ',',
        columnHeaders: true,
        exportHiddenColumns: false,
        exportHiddenRows: false,
        fileExtension: 'csv',
        filename: (lastPid || 'logic') + '_[YYYY]-[MM]-[DD]',
        mimeType: 'text/csv',
        rowDelimiter: '\r\n',
        rowHeaders: false
    });
}
$id('btnCsv').addEventListener('click', exportToCSV);


// ---------- PID 관계 분석 (새 창) ----------
function insertChart() {
    // PID 관계 분석 화면 (logicViewRelation.html) : 이 PID 를 호출하는 PID / 이 PID 가 호출하는 PID
    // 예전 화면(/subae/logicViewMaptify)은 logicViewV2 가 계속 쓰므로 그대로 둔다
    const pid = $id('searchInput').value.trim().toUpperCase();
    const url = '/subae/logicRelation' + (pid ? '?pid=' + encodeURIComponent(pid) : '');
    window.open(url, 'logicRelationPopup', 'width=1500,height=900,top=40,left=40,resizable=yes,scrollbars=yes');
}
$id('btnRelation').addEventListener('click', insertChart);


// ---------- 시작 ----------
// 주소에 ?pid=XXX 가 있으면 바로 조회, 아니면 입력칸에 커서
(function () {
    const pid = new URLSearchParams(location.search).get('pid');
    if (pid) {
        $id('searchInput').value = pid.trim().toUpperCase();
        searchPID();
    } else {
        $id('searchInput').focus();
    }
})();
