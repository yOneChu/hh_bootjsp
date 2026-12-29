/* 설계리스트 조회 화면 (templates/thymeleaf/design/designListView.html) */

var URL_SEARCH = "/design/list/search";
var URL_EXCEL = "/design/list/excel";
var URL_GRAPH = "/design/list/graph";
var MIN_DATE = "2026-01-01";             // DesignService.MIN_DATE
var PAGE_SIZE = 100;
var GUBUN = { "10": "EL", "11": "ES", "12": "MW" };
var HELP = {
    period: "2026-01-01 이후 설계완료일 기준이며 한 번에 최대 1년까지 조회합니다. ES는 제외합니다. 1년 조회는 30초 넘게 걸릴 수 있습니다.",
    project: "설계가 끝나지 않은 호기도 함께 보여줍니다. 2025년까지 설계완료된 호기와 ES는 제외합니다."
};

/** 설계현황(완료일로 판단)과 호기상태(DB 값)에 붙이는 배지 */
var BADGES = {
    "완료": { cls: "done", icon: "✅" },
    "정산": { cls: "done", icon: "✅" },
    "진행": { cls: "run",  icon: "🔄" },
    "대기": { cls: "wait", icon: "⏳" },
    "취소": { cls: "stop", icon: "🚫" }
};

/** type : person = 담당자(외주 표시), date = 날짜, done = 완료일(없으면 '미완료', 설계완료된 호기는 '기록 없음'), badge = 진행·완료 배지 */
var COLUMNS = [
    { key: "HOGI",        text: "호기번호" },
    { key: "STAGE",       text: "설계현황", type: "badge" },
    { key: "SITE_NM",     text: "현장명", cls: "site" },
    { key: "DONG",        text: "동정보", cls: "sub" },
    { key: "GUBUN",       text: "구분" },
    { key: "MODEL",       text: "기종" },
    { key: "SPEC",        text: "사양", cls: "sub" },
    { key: "STATUS",      text: "호기상태", type: "badge" },
    { key: "MECH_NM",     text: "기계 담당", type: "person" },
    { key: "MECH_DONE",   text: "기계설계완료일", type: "done" },
    { key: "ELEC_NM",     text: "전기 담당", type: "person" },
    { key: "ELEC_DONE",   text: "전기설계완료일", type: "done" },
    { key: "DESIGN_DONE", text: "설계완료일", type: "done", cls: "done" },
    { key: "DUE_DT",      text: "납기일(영업)", type: "date", cls: "sub" },
    { key: "SHIP_DT",     text: "출하요청일", type: "date", cls: "sub" }
];

var $ = function (id) { return document.getElementById(id); };
var allRows = [], viewRows = [];
var lastParams = null;                   // 화면에 보이는 결과의 조회 조건
var page = 0, sortKey = "", sortDir = 1;
var searchSeq = 0;                       // 마지막 조회만 화면에 반영

/* =========================================================
   조회
   ========================================================= */

function mode() { return document.querySelector("input[name=mode]:checked").value; }

function applyMode(m) {
    document.querySelector("input[name=mode][value=" + m + "]").checked = true;
    $("periodFields").hidden = m !== "period";
    $("projectFields").hidden = m !== "project";
    showError("");
}

/** 잘못된 입력이면 안내를 띄우고 null */
function readParams() {
    if (mode() === "project") {
        var no = $("no").value.trim().toUpperCase();
        $("no").value = no;
        if (!/^[A-Z0-9]{6,20}$/.test(no)) return showError("현장번호 6자리 또는 호기번호를 입력하세요. 예) 207380, 207380L01", "no");
        return { no: no };
    }
    var from = $("from").value, to = $("to").value;
    if (!from) return showError("시작일을 입력하세요.", "from");
    if (!to) return showError("종료일을 입력하세요.", "to");
    if (from < MIN_DATE) return showError("시작일은 " + MIN_DATE + " 이후로 입력하세요.", "from");
    if (to < from) return showError("종료일은 시작일보다 빠를 수 없습니다.", "to");
    return { from: from, to: to };       // 최대 기간은 서버가 검사한다
}

function showError(msg, field) {
    ["no", "from", "to"].forEach(function (id) { $(id).setAttribute("aria-invalid", String(id === field)); });
    $("help").textContent = msg || HELP[ mode() ];
    $("help").classList.toggle("error", !!msg);
    if (field) $(field).focus();
    return null;
}

function search() {
    showError("");
    var params = readParams();
    if (!params) return;
    var query = "?" + new URLSearchParams(params);
    var seq = ++searchSeq;
    setBusy(true);
    showState("<b>설계리스트를 조회하고 있습니다</b><p>" + esc(params.no || params.from + " ~ " + params.to) + "</p>");

    fetch(URL_SEARCH + query, { headers: { "Accept": "application/json" } })
        .then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (json) {
                if (!res.ok || !json.rows) throw new Error(json.error || json.message || "서버 응답이 올바르지 않습니다. (HTTP " + res.status + ")");
                return json;
            });
        })
        .then(function (json) {
            if (seq !== searchSeq) return;
            history.replaceState(null, "", location.pathname + query);
            renderResult(json, params);
        })
        .catch(function (e) {
            if (seq !== searchSeq) return;
            showState("<b>설계리스트를 조회하지 못했습니다</b><p>" + esc(e.message || String(e)) + "</p>", true);
        })
        .then(function () { if (seq === searchSeq) setBusy(false); });
}

function setBusy(on) {
    $("searchBtn").disabled = on;
    $("searchSpin").hidden = !on;
    $("searchBtnText").textContent = on ? "조회 중" : "조회";
}

function showState(html, isError) {
    $("resultBox").hidden = true;
    $("stateBox").hidden = false;
    $("stateBox").innerHTML = "<div class='dl-state" + (isError ? " error" : "") + "'>" + html + "</div>";
}

/* =========================================================
   결과 표시
   ========================================================= */

function renderResult(json, params) {
    var excluded = json.excluded ? "2025년까지 설계완료된 " + json.excluded + "개 호기는 제외했습니다." : "";
    if (!json.rows.length) {
        showState("<b>조회 결과가 없습니다</b><p>" + (excluded || (params.no ? "번호를 다시 확인해 주세요." : "기간을 바꿔 다시 조회해 주세요.")) + "</p>");
        return;
    }
    allRows = json.rows;
    lastParams = params;
    sortKey = "";                        // 서버 정렬 : 기간별 = 최근 설계완료일, 현장별 = 호기번호
    $("word").value = "";
    $("note").textContent = excluded;
    var counts = {};
    allRows.forEach(function (r) { counts[r.GUBUN] = (counts[r.GUBUN] || 0) + 1; });
    $("gubun").innerHTML = "<option value=''>구분 전체</option>" + Object.keys(GUBUN).filter(function (g) { return counts[g]; })
        .map(function (g) { return "<option value='" + g + "'>" + GUBUN[g] + " (" + num(counts[g]) + ")</option>"; }).join("");
    $("stateBox").hidden = true;
    $("resultBox").hidden = false;
    applyFilter();
}

function applyFilter() {
    var g = $("gubun").value, w = $("word").value.trim().toLowerCase();
    viewRows = allRows.filter(function (r) {
        if (g && r.GUBUN !== g) return false;
        return !w || [r.HOGI, r.SITE_NM, r.MODEL, r.SPEC, r.MECH_NM, r.ELEC_NM, r.MECH_OUT || r.ELEC_OUT ? "외주" : ""].some(function (v) { return v.toLowerCase().indexOf(w) >= 0; });
    });
    if (sortKey) {
        viewRows.sort(function (a, b) {
            var x = a[sortKey], y = b[sortKey];
            if (x === y) return 0;
            if (!x || !y) return x ? -1 : 1;   // 빈 값은 항상 뒤로
            return (x < y ? -1 : 1) * sortDir;
        });
    }
    $("count").textContent = viewRows.length === allRows.length ? num(allRows.length) + "개 호기"
        : num(allRows.length) + "개 중 " + num(viewRows.length) + "개 호기";
    $("excelBtn").disabled = $("graphBtn").disabled = !viewRows.length;
    renderStages();
    $("excelError").textContent = "";
    page = 0;
    renderHead();
    renderPage();
}

/** 건수 옆 요약 : 설계현황별 호기 수 */
function renderStages() {
    $("stages").innerHTML = ["완료", "진행", "대기"].map(function (s) {
        var n = viewRows.filter(function (r) { return r.STAGE === s; }).length;
        return n ? badge(s, "설계" + s + " " + num(n)) : "";
    }).join("");
}

/** 새 탭에서 시각화 분석. 결과는 window.opener 로 넘기고, 새로 고침에 대비해 조건은 주소에 담는다 */
function openGraph() {
    var q = new URLSearchParams(lastParams);
    if ($("gubun").value) q.set("gubun", $("gubun").value);
    if ($("word").value.trim()) q.set("word", $("word").value.trim());
    window.__designGraph = { query: "?" + q, rows: viewRows };
    var w = window.open(URL_GRAPH + "?" + q, "designListGraph");
    if (w) w.focus();
    else $("excelError").textContent = "팝업이 차단되어 분석 화면을 열지 못했습니다. 브라우저에서 팝업을 허용해 주세요.";
}

/** 지금 보이는 결과(모든 쪽)를 엑셀로 받는다 */
function downloadExcel() {
    var btn = $("excelBtn");
    btn.disabled = true;
    btn.textContent = "만드는 중";
    $("excelError").textContent = "";

    fetch(URL_EXCEL, { method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json, */*" }, body: JSON.stringify(viewRows) })
        .then(function (res) {
            var type = res.headers.get("Content-Type") || "";
            if (res.ok && type.indexOf("spreadsheetml") >= 0) {
                var name = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get("Content-Disposition") || "");
                return res.blob().then(function (blob) { saveBlob(blob, name ? decodeURIComponent(name[1]) : "설계리스트.xlsx"); });
            }
            return res.json().catch(function () { return {}; }).then(function (json) {
                throw new Error(json.error || json.message || "엑셀 파일을 받지 못했습니다. (HTTP " + res.status + ")");
            });
        })
        .catch(function (e) { $("excelError").textContent = e.message || String(e); })
        .then(function () {
            btn.disabled = !viewRows.length;
            btn.textContent = "엑셀 다운로드";
        });
}

function saveBlob(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
}

function renderHead() {
    $("headRow").innerHTML = COLUMNS.map(function (c) {
        var on = c.key === sortKey;
        return "<th scope='col'" + (on ? " aria-sort='" + (sortDir > 0 ? "ascending" : "descending") + "'" : "") + "><button type='button' data-sort='" + c.key + "'>"
             + c.text + "<i aria-hidden='true'>" + (on ? (sortDir > 0 ? "▲" : "▼") : "") + "</i></button></th>";
    }).join("");
}

function renderPage() {
    var pages = Math.max(1, Math.ceil(viewRows.length / PAGE_SIZE));
    var start = page * PAGE_SIZE;
    $("body").innerHTML = viewRows.length
        ? viewRows.slice(start, start + PAGE_SIZE).map(function (r) {
              return "<tr>" + COLUMNS.map(function (c) { return cell(c, r[c.key], r); }).join("") + "</tr>";
          }).join("")
        : "<tr><td colspan='" + COLUMNS.length + "'>찾는 호기가 없습니다. 검색어나 구분을 바꿔 보세요.</td></tr>";
    $("scroll").scrollTop = 0;
    $("pager").hidden = pages === 1;
    $("pageText").textContent = (page + 1) + " / " + pages + " 쪽";
    $("prevBtn").disabled = page === 0;
    $("nextBtn").disabled = page >= pages - 1;
}

function cell(c, v, r) {
    var html = c.type === "badge" ? (v ? badge(v) : "-")
             : c.type === "done" ? (v ? "<span class='dl-ok'>" + fmtDate(v) + "</span>"
                                   : r.DESIGN_DONE ? "<span class='dl-badge none' title='설계는 완료됐지만 이 공정의 완료 기록이 DB에 없습니다'>기록 없음</span>"
                                   : "<span class='dl-badge wait'><i aria-hidden='true'>⏳</i>미완료</span>")
             : c.type === "person" ? esc(v || "-") + (r[c.key.replace("_NM", "_OUT")] ? " <em class='dl-out'>외주</em>" : "")
             : c.type ? fmtDate(v)
             : esc((c.key === "GUBUN" ? GUBUN[v] : v) || "-");
    return "<td" + (c.cls ? " class='" + c.cls + "'" : "") + (c.cls === "site" ? " title='" + esc(v) + "'" : "") + ">" + html + "</td>";
}

/* =========================================================
   유틸
   ========================================================= */

function badge(v, text) {
    var b = BADGES[v];
    return "<span class='dl-badge " + (b ? b.cls : "") + "'>" + (b ? "<i aria-hidden='true'>" + b.icon + "</i>" : "") + esc(text || v) + "</span>";
}
function num(n) { return n.toLocaleString("ko-KR"); }
function fmtDate(d) { return /^\d{8}$/.test(d) ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) : esc(d || "-"); }
function iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
}
function setRange(kind) {
    var now = new Date(), y = now.getFullYear(), m = now.getMonth();
    var from = kind === "year" ? new Date(y, 0, 1) : new Date(y, kind === "last" ? m - 1 : m, 1);
    $("from").value = iso(from);
    $("to").value = iso(kind === "last" ? new Date(y, m, 0) : now);
    showError("");
}

/* ── 시작 ── */
$("searchForm").addEventListener("submit", function (e) { e.preventDefault(); search(); });
document.querySelectorAll("input[name=mode]").forEach(function (r) {
    r.addEventListener("change", function () { applyMode(this.value); });
});
document.querySelectorAll("[data-range]").forEach(function (b) {
    b.addEventListener("click", function () { setRange(b.dataset.range); });
});
$("gubun").addEventListener("change", applyFilter);
$("word").addEventListener("input", applyFilter);
$("graphBtn").addEventListener("click", openGraph);
$("excelBtn").addEventListener("click", downloadExcel);
$("headRow").addEventListener("click", function (e) {
    var b = e.target.closest("[data-sort]");
    if (!b) return;
    var key = b.dataset.sort;
    sortDir = key === sortKey ? -sortDir : 1;
    sortKey = key;
    applyFilter();
    $("headRow").querySelector("[data-sort=" + key + "]").focus();   // 머리글을 다시 그려도 포커스 유지
});
$("prevBtn").addEventListener("click", function () { page--; renderPage(); });
$("nextBtn").addEventListener("click", function () { page++; renderPage(); });

setRange("this");
var initial = new URLSearchParams(location.search);
if (initial.get("no")) {
    applyMode("project");
    $("no").value = initial.get("no");
    search();
} else if (initial.get("from") && initial.get("to")) {
    $("from").value = initial.get("from");
    $("to").value = initial.get("to");
    search();
}

/* ── 다크모드 (localStorage 키 'theme' 공유) ── */
function applyTheme(dark) {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
    $('darkModeToggle').checked = dark;
    $('themeLabel').textContent = dark ? '🌙 다크모드' : '☀️ 라이트모드';
}
applyTheme(localStorage.getItem('theme') !== 'light');
$('darkModeToggle').addEventListener('change', function () { applyTheme(this.checked); });

/* ── 사이드바 현재 메뉴 활성화 ── */
document.querySelectorAll('#sidebar .sb-link').forEach(function (a) { a.classList.remove('active'); });
var navLink = document.querySelector('#sidebar a[href="/design/list"]');
if (navLink) navLink.classList.add('active');
