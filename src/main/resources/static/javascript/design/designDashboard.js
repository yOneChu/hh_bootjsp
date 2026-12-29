/* 설계 현황 대시보드 (templates/thymeleaf/design/designDashboard.html) */

var URL_DATA = "/design/dashboard/data";
var URL_EXCEL = "/design/dashboard/excel";
var FIRST_YEAR = 2026;                   // DesignService.MIN_DATE 의 연도
var FONT = "'Pretendard Variable', Pretendard, 'Malgun Gothic', sans-serif";
var BLANK = "미지정";
var MODEL_N = 8;                         // 기종 막대 수
var PAGE_N = 50;                         // 호기 목록 한 쪽의 행 수
var DAY_VIEW_MAX = 92;                   // 고른 기간이 이 일수(한 분기) 이하면 일별 표에 한 번에 보여 준다
var DAY = 864e5;

var TEAMS = {
    mech: { name: "기계", nm: "MECH_NM", done: "MECH_DONE", auto: "MECH_AUTO", other: "전기", otherDone: "ELEC_DONE", color: "--c7" },
    elec: { name: "전기", nm: "ELEC_NM", done: "ELEC_DONE", auto: "ELEC_AUTO", other: "기계", otherDone: "MECH_DONE", color: "--c4" }
};
/** 설계 구분. 자동과 외주는 서버가 판단한다 (MECH_AUTO, MECH_OUT 등) */
var AUTO = "자동";
var GROUPS = { "직영": "--c1", "외주": "--c2", "자동": "--c3", "미지정": "--c-mid" };
var outNames = new Set();                 // 외주 설계자 이름
function groupOf(name) { return !name || name === BLANK ? BLANK : name === AUTO_PERSON ? AUTO : outNames.has(name) ? "외주" : "직영"; }
var AUTO_PERSON = "자동설계";              // 자동설계로 끝난 설계는 담당자 실적으로 세지 않고 이 이름으로 모은다

/** 걸러 볼 수 있는 항목 */
var DIMS = {
    team:   { label: "분야",   get: function (r) { return r._team; } },
    group:  { label: "구분",   get: function (r) { return r._group; } },
    person: { label: "설계자", get: function (r) { return r._person; } },
    model:  { label: "기종",   get: function (r) { return r.MODEL || BLANK; } },
    rmni:   { label: "NI/RM",  get: function (r) { return r.unit.RMNI || BLANK; }, show: rmniName },
    period: { label: "기간",   get: function (r) { return gran === "month" ? r._month : gran === "week" ? r._week : r._day; }, show: function (k) { return bucketTitle(k, gran); } }
};

function rmniName(k) { return { NI: "NI (신규)", RM: "RM (교체)" }[k] || k; }

var $ = function (id) { return document.getElementById(id); };
var params = new URLSearchParams(location.search);
/** all : 기계와 전기 설계를 각각 1건으로, gate : 기계와 전기를 모두 마친 호기를 늦은 완료일에 1대로 (Gate 3) */
var team = TEAMS[params.get("team")] || params.get("team") === "gate" ? params.get("team") : "all";
var range = null;                        // 고른 기간 { key, from, to } (YYYYMMDD). null 이면 한 해 전체
var year = 0, all = [], rows = [], filters = {}, gran = "month", heatGran = "week";
var heatMonth = "", folded = {}, trendBy = "group", plmKnown = true;   // heatMonth : 일별 표가 보여 주는 달, folded : 접어 둔 구분
var today = dayNo(ymd(new Date())), first = 0, last = 0;      // first ~ last : 화면이 다루는 날짜 범위 (일 번호)
var mixDim = "model", people = { sort: "n", dir: -1, q: "" }, list = { mode: "wait", q: "", page: 0 };
var charts = {}, loadSeq = 0, trendWidth = 0;                 // trendWidth : 추이를 마지막으로 그린 폭

/* =========================================================
   데이터 불러오기
   ========================================================= */

function load(refresh) {
    var seq = ++loadSeq;
    $("refreshBtn").disabled = true;
    $("loadedAt").textContent = "";
    showState("<span class='dg-spin' aria-hidden='true'></span><b>" + year + "년 설계 현황을 불러오고 있습니다</b><p>DB에서 새로 읽을 때는 30초쯤 걸릴 수 있습니다.</p>");
    fetch(URL_DATA + "?year=" + year + (refresh ? "&refresh=true" : ""), { headers: { "Accept": "application/json" } })
        .then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (json) {
                if (!res.ok || !json.rows) throw new Error(json.error || json.message || "서버 응답이 올바르지 않습니다. (HTTP " + res.status + ")");
                return json;
            });
        })
        .then(function (json) {
            if (seq !== loadSeq) return;
            all = json.rows;
            plmKnown = json.plmKnown !== false;
            outNames = new Set();
            all.forEach(function (u) { if (u.MECH_OUT) outNames.add(u.MECH_NM); if (u.ELEC_OUT) outNames.add(u.ELEC_NM); });
            $("loadedAt").textContent = String(json.loadedAt).replace("T", " ").slice(0, 16) + " 기준";
            setTeam();
        })
        .catch(function (e) {
            if (seq !== loadSeq) return;
            showState("<b>설계 현황을 불러오지 못했습니다</b><p>" + esc(e.message || String(e)) + "</p><button type='button' class='dg-btn' id='retryBtn'>다시 시도</button>");
            $("retryBtn").addEventListener("click", function () { load(); });
        })
        .then(function () { if (seq === loadSeq) $("refreshBtn").disabled = false; });
}

/** 고른 분야와 기간으로 행을 다시 만든다. 설계 한 건이 한 행이라, 기계와 전기를 함께 보면 한 호기가 두 행이 된다 */
function setTeam() {
    var from = range ? range.from : year + "0101", to = range ? range.to : year + "1231", month = {}, week = {};
    rows = [];
    first = dayNo(from);
    Object.keys(TEAMS).forEach(function (k) {
        if (TEAMS[team] && team !== k) return;
        var t = TEAMS[k];
        all.forEach(function (u) {
            var d = team === "gate" ? gateDay(u) : u[t.done];
            if (d < from || d > to) return;
            var person = u[t.auto] ? AUTO_PERSON : u[t.nm] || BLANK;
            rows.push({ unit: u, HOGI: u.HOGI, MODEL: u.MODEL, _team: t.name, _day: d, _person: person, _group: groupOf(person),
                        _month: month[d] || (month[d] = bucketKey(d, "month")), _week: week[d] || (week[d] = bucketKey(d, "week")) });
        });
    });
    last = rows.reduce(function (a, r) { return Math.max(a, dayNo(r._day)); }, Math.max(first, Math.min(today, dayNo(to))));
    heatMonth = fromDayNo(last).slice(0, 6);
    list.page = 0;
    if (team !== "all") delete filters.team;
    // 지금 범위에 없는 값으로 걸러 두었으면 푼다 (예: 기계 설계자를 고른 채 전기로 바꿈)
    Object.keys(filters).forEach(function (k) { if (!rows.some(function (r) { return DIMS[k].get(r) === filters[k]; })) delete filters[k]; });

    document.title = teamName() + "설계 현황 대시보드";
    history.replaceState(null, "", "?year=" + year + "&team=" + team + (range ? "&from=" + range.from + "&to=" + range.to : ""));
    renderRange();
    if (!rows.length) { showState("<b>" + rangeName() + "에 " + teamName() + "설계를 마친 호기가 없습니다</b><p>다른 기간이나 연도를 골라 보세요.</p>"); return; }
    $("stateBox").hidden = true;
    $("dgBody").hidden = false;
    $("trendBy").hidden = team !== "all";
    fillSelect("fGroup", "group");
    fillSelect("fPerson", "person");
    fillSelect("fModel", "model");
    fillSelect("fRmni", "rmni");
    render();
    $("heatBox").scrollLeft = $("heatBox").scrollWidth;       // 최근 주부터 보이게
}
/** Gate 3 완료일 : 기계와 전기 중 늦은 날. 하나라도 안 끝났으면 "" */
function gateDay(u) { return !u.MECH_DONE || !u.ELEC_DONE ? "" : u.MECH_DONE > u.ELEC_DONE ? u.MECH_DONE : u.ELEC_DONE; }

/* ── 기간 고르기 ── */
var PRESETS = [ [ "all", "전체" ], [ "h1", "상반기" ], [ "h2", "하반기" ], [ "q1", "1분기" ], [ "q2", "2분기" ], [ "q3", "3분기" ], [ "q4", "4분기" ] ];
for (var mm = 1; mm <= 12; mm++) PRESETS.push([ "m" + mm, mm + "월" ]);

function presetRange(key) {
    if (key === "all") return null;
    var n = Number(key.slice(1)), len = { h: 6, q: 3, m: 1 }[key[0]], start = (n - 1) * len;
    return { key: key, from: fromDayNo(Date.UTC(year, start, 1) / DAY), to: fromDayNo(Date.UTC(year, start + len, 0) / DAY) };
}
/** 직접 고른 날짜가 버튼 기간과 같으면 그 버튼을 고른 것으로 본다 */
function makeRange(from, to) {
    if (from === year + "0101" && to === year + "1231") return null;
    var same = PRESETS.map(function (p) { return presetRange(p[0]); }).find(function (r) { return r && r.from === from && r.to === to; });
    return same || { key: "", from: from, to: to };
}
function rangeName() {
    if (!range) return year + "년";
    var p = PRESETS.find(function (x) { return x[0] === range.key; });
    return p ? year + "년 " + p[1] : fmtDate(range.from) + " ~ " + fmtDate(range.to);
}
function renderRange() {
    var key = range ? range.key : "all";
    function btn(p) {
        var r = presetRange(p[0]);
        return "<button type='button' data-range='" + p[0] + "' aria-pressed='" + (key === p[0]) + "'" + (r && dayNo(r.from) > today ? " disabled" : "") + ">" + p[1] + "</button>";
    }
    $("ranges").innerHTML = PRESETS.slice(0, 7).map(btn).join("");
    $("months").innerHTML = PRESETS.slice(7).map(btn).join("");
    [ [ "from", range ? range.from : year + "0101" ], [ "to", range ? range.to : year + "1231" ] ].forEach(function (x) {
        $(x[0]).min = year + "-01-01"; $(x[0]).max = year + "-12-31";
        $(x[0]).value = fmtDate(x[1]);
    });
    $("custom").classList.toggle("on", !!range && !range.key);
}

function teamName() { return team === "all" ? "기계·전기 " : team === "gate" ? "Gate 3 " : TEAMS[team].name; }
/** 기계와 전기를 함께 보면 한 호기를 두 번 세므로 '대' 가 아니라 '건' */
function unit() { return team === "all" ? "건" : "대"; }
/** 설계자 실적의 단위. Gate 3 에서도 한 호기의 기계와 전기를 각 담당자의 1건으로 센다 */
function workUnit() { return TEAMS[team] ? "대" : "건"; }
/** 행 하나의 무게. Gate 3 은 한 호기가 기계와 전기 두 행이라 반씩 센다 (설계자 한 명만 보면 1대) */
function weight() { return team === "gate" && !filters.person ? .5 : 1; }
function size(v) { return v.length * weight(); }

function fillSelect(id, dim) {
    var list = count(rows, dim);
    if (dim === "group") list = Object.keys(GROUPS).map(function (g) { return list.find(function (x) { return x.k === g; }); }).filter(Boolean);
    $(id).innerHTML = "<option value=''>전체</option>" + list.map(function (x) { return "<option value='" + esc(x.k) + "'>" + esc(groupLabel(dim, x.k)) + " (" + num(x.n) + ")</option>"; }).join("");
}
function groupLabel(dim, k) { return dim === "group" && k !== BLANK ? k + "설계" : dim === "rmni" ? rmniName(k) : k; }

function showState(html) {
    $("dgBody").hidden = true;
    $("excelBtn").disabled = true;
    $("excelError").textContent = "";
    $("filterBar").hidden = true;
    $("stateBox").hidden = false;
    $("stateBox").innerHTML = "<div class='dg-state'>" + html + "</div>";
}

/* =========================================================
   집계
   ========================================================= */

/** 걸러 보기 적용 (except : 이 항목에 걸린 필터는 빼고) */
function filtered(except) {
    var keys = Object.keys(filters).filter(function (k) { return k !== except; });
    return keys.length ? rows.filter(function (r) { return keys.every(function (k) { return DIMS[k].get(r) === filters[k]; }); }) : rows;
}

/** 값별 개수 [{ k, n }], 많은 순. 미지정은 맨 뒤 */
function count(list, dim) {
    var m = new Map(), get = DIMS[dim].get, w = dim === "person" ? 1 : weight();
    list.forEach(function (r) { var k = get(r); m.set(k, (m.get(k) || 0) + 1); });
    return Array.from(m, function (e) { return { k: e[0], n: e[1] * w }; }).sort(function (a, b) {
        return (a.k === BLANK) - (b.k === BLANK) || b.n - a.n || (a.k < b.k ? -1 : 1);
    });
}

/** YYYYMMDD -> 구간 키. 주는 월요일 날짜 */
function bucketKey(d, g) {
    if (g === "month") return d.slice(0, 6);
    if (g === "day") return d;
    var n = dayNo(d);
    return fromDayNo(n - (new Date(n * DAY).getUTCDay() + 6) % 7);
}
function bucketList(g) {
    var out = [];
    for (var n = first; n <= last; n++) {
        var k = bucketKey(fromDayNo(n), g);
        if (out[out.length - 1] !== k) out.push(k);
    }
    return out;
}
/** 구간의 마지막 날 (일 번호) */
function bucketEnd(k, g) { return g === "month" ? Date.UTC(+k.slice(0, 4), +k.slice(4), 0) / DAY : dayNo(k) + (g === "week" ? 6 : 0); }
function md(n) { var d = fromDayNo(n); return Number(d.slice(4, 6)) + "/" + Number(d.slice(6)); }
function bucketTitle(k, g) {
    if (g === "day") return Number(k.slice(4, 6)) + "월 " + Number(k.slice(6)) + "일 " + WEEK[weekday(k)] + "요일";
    return g === "month" ? k.slice(0, 4) + "년 " + Number(k.slice(4)) + "월" : md(dayNo(k)) + " ~ " + md(dayNo(k) + 6) + " 주";
}
var WEEK = "일월화수목금토";
function weekday(d) { return new Date(dayNo(d) * DAY).getUTCDay(); }
/** 주가 속한 달 (해를 넘겨 시작하는 첫 주는 1월로) */
function monthOfWeek(k) { return fromDayNo(Math.max(dayNo(k), first)).slice(0, 6); }

/* =========================================================
   그리기
   ========================================================= */

function render() {
    var v = filtered();
    $("excelBtn").disabled = !v.length || making;
    renderFilterBar(v);
    renderTotal(v);
    renderKpis(v);
    renderTrend();
    renderRank("rkMix", mixDim, mixDim === "model" ? MODEL_N : Infinity);
    renderPeople();
    renderHeat(v);
    renderList(v);
    var filled = units(rows).filter(function (u) { return u.MECH_SRC || u.ELEC_SRC; }).length;
    $("note").textContent = (team === "all" ? "기계설계완료일이나 전기설계완료일이 이 기간인 설계를 셉니다. 한 호기의 기계와 전기는 각각 1건입니다. "
            : team === "gate" ? "기계와 전기를 모두 마친 호기를 늦은 완료일에 1대로 셉니다. 구분별 대수는 기계와 전기를 0.5대씩 나눈 값이고, 설계자별 실적은 각각 1건입니다. "
            : TEAMS[team].name + "설계완료일이 이 기간인 호기를 셉니다. ")
        + "자동설계는 PLM에서 자동설계가 BOM을 확정한 설계이며, 기계와 전기 중 먼저 끝난 쪽은 담당자 실적으로 셉니다. ES, 취소 호기, 가설계 현장은 제외합니다."
        + (filled ? " 공통DB에 완료일이 없는 " + num(filled) + "대는 PLM 배포일이나 설계완료일로 채웠고, 목록에 'PLM 기준', '설계완료일 기준'으로 표시합니다." : "");
    $("plmWarn").hidden = plmKnown;
}

function toggle(dim, k) {
    if (filters[dim] === k) delete filters[dim];
    else filters[dim] = k;
    render();
}

function renderFilterBar(v) {
    var keys = Object.keys(filters);
    $("filterBar").hidden = !keys.length;
    function n(x) { return num(team === "gate" ? units(x).length : x.length) + unit(); }
    $("filterCount").innerHTML = n(rows) + " 중 <b>" + n(v) + "</b>";
    $("fGroup").value = filters.group || "";
    $("fPerson").value = filters.person || "";
    $("fModel").value = filters.model || "";
    $("fRmni").value = filters.rmni || "";
    $("filterChips").innerHTML = keys.map(function (k) {
        var t = DIMS[k].label + " " + (DIMS[k].show ? DIMS[k].show(filters[k]) : groupLabel(k, filters[k]));
        return "<button type='button' class='dg-chip' data-dim='" + k + "' data-k='" + esc(filters[k]) + "' aria-label='" + esc(t) + " 해제'>" + esc(t) + "<span aria-hidden='true'>✕</span></button>";
    }).join("");
}

/* ── 설계 대수와 직영·외주·자동 비율 ── */
function renderTotal(v) {
    $("totalT").textContent = rangeName() + " " + (team === "gate" ? "Gate 3 완료 (기계·전기 모두 완료)" : teamName() + "설계 " + (team === "all" ? "건수" : "대수"));
    $("total").innerHTML = num(size(v)) + "<small>" + unit() + "</small>";
    $("teams").hidden = team !== "all";
    if (team === "all") {
        var by = {};
        count(filtered("team"), "team").forEach(function (x) { by[x.k] = x.n; });
        $("teams").innerHTML = Object.keys(TEAMS).map(function (k) {
            var t = TEAMS[k];
            return "<button type='button' class='dd-teambtn' data-dim='team' data-k='" + t.name + "' aria-pressed='" + (filters.team === t.name) + "'><i class='dd-dot' style='background:var(" + t.color + ")' aria-hidden='true'></i>"
                + t.name + " <b>" + num(by[t.name] || 0) + "</b></button>";
        }).join("") + "<span>호기 " + num(units(v).length) + "대</span>";
    }
    var base = filtered("group"), n = {};
    count(base, "group").forEach(function (x) { n[x.k] = x.n; });
    var names = Object.keys(GROUPS).filter(function (g) { return n[g]; });
    $("split").innerHTML = names.map(function (g) {
        return "<i style='flex:" + n[g] + " 1 0;background:var(" + (filters.group && filters.group !== g ? "--c-off" : GROUPS[g]) + ")'></i>";
    }).join("");
    $("groups").innerHTML = names.map(function (g) {
        return "<button type='button' class='dd-group' data-dim='group' data-k='" + g + "' aria-pressed='" + (filters.group === g) + "'><i class='dot' style='background:var(" + GROUPS[g] + ")' aria-hidden='true'></i>"
            + "<span class='nm'>" + groupLabel("group", g) + "</span><span class='vl'>" + num(n[g]) + "<small>" + pct(n[g], size(base)) + "%</small></span></button>";
    }).join("");
}

/* ── 지표 ── */
function renderKpis(v) {
    var base = filtered("period"), out = [], isNow = !range && year === new Date().getFullYear();
    function between(a, b) { return size(base.filter(function (r) { var d = dayNo(r._day); return d >= a && d <= b; })); }

    if (isNow) {
        // 이번 달 1일부터 오늘까지를 지난달 같은 날짜까지와 비교한다 (1월은 지난달이 작년이라 비교하지 않는다)
        var now = new Date(), m = now.getMonth(), dd = now.getDate(), s = Date.UTC(year, m, 1) / DAY, cur = between(s, today);
        var ps = Date.UTC(year, m - 1, 1) / DAY, prev = m ? between(ps, Math.min(ps + dd - 1, s - 1)) : null, diff = cur - prev;
        out.push(kpi("이번 달", num(cur), unit(), prev == null ? (m + 1) + "월 1일부터 오늘까지"
            : "지난달 같은 기간 " + num(prev) + unit() + "보다 <b>" + (diff ? num(Math.abs(diff)) + unit() + " " + (diff > 0 ? "많음 ▲" : "적음 ▼") : "변화 없음") + "</b>"));
    } else {
        var by = {}, top = "", field = gran === "month" ? "_month" : "_week";      // 가장 많은 날은 따로 보여 준다
        base.forEach(function (r) { by[r[field]] = (by[r[field]] || 0) + 1; });
        Object.keys(by).sort().forEach(function (k) { if (!top || by[k] > by[top]) top = k; });
        out.push(kpi("가장 많은 " + (gran === "month" ? "달" : "주"), top ? num(by[top] * weight()) : "-", unit(), top ? bucketTitle(top, gran === "month" ? "month" : "week") : ""));
    }
    // 끝난 주만 센다
    var end = Math.min(today, last), sunday = end - (new Date(end * DAY).getUTCDay() || 7) + (new Date(end * DAY).getUTCDay() ? 0 : 7);
    var weeks = (sunday - first + 1) / 7, avg = weeks >= 1 ? between(first, sunday) / weeks : null;
    if (isNow) {
        var recent = weeks >= 4 ? between(sunday - 27, sunday) / 4 : null;
        out.push(kpi("최근 4주 평균", recent == null ? "-" : num(Math.round(recent)), unit() + "/주", avg == null ? "" : "연간 평균은 주 " + num(Math.round(avg)) + unit()));
    } else out.push(kpi("주 평균", avg == null ? "-" : num(Math.round(avg)), unit() + "/주", avg == null ? "" : "고른 기간에서 끝난 주만 계산"));

    var perDay = {}, peak = "";
    base.forEach(function (r) { perDay[r._day] = (perDay[r._day] || 0) + 1; });
    Object.keys(perDay).sort().forEach(function (d) { if (!peak || perDay[d] > perDay[peak]) peak = d; });
    var active = Object.keys(perDay).length, calendar = end - first + 1;
    out.push(kpi("실적일 하루 평균", active ? num1(size(base) / active) : "-", unit(), active ? "실적이 있는 " + num(active) + "일 기준, 달력 " + num(calendar) + "일로는 " + num1(size(base) / calendar) + unit() : ""));
    out.push(kpi("가장 많이 마친 날", peak ? num(perDay[peak] * weight()) : "-", unit(), peak ? bucketTitle(peak, "day") : ""));

    var people = count(v, "person").filter(function (x) { return x.k !== BLANK && x.k !== AUTO_PERSON; });
    var own = people.filter(function (x) { return groupOf(x.k) === "직영"; });
    out.push(kpi("설계자", num(people.length), "명", "직영 " + num(own.length) + "명, 외주 " + num(people.length - own.length) + "명"));

    var wait = waiting(v), half = wait.filter(function (u) { return !u.MECH_DONE || !u.ELEC_DONE && !u.MECH_ONLY; }).length;
    out.push(kpi("설계완료일 없음", num(wait.length), "대", wait.length ? (team === "gate" ? "기계와 전기는 모두 완료" : (team === "all" ? "한쪽만 완료 " : TEAMS[team].other + "설계 미완료 ") + num(half) + "대, 모두 완료 " + num(wait.length - half) + "대") : "모두 설계완료"));
    $("kpis").innerHTML = out.join("");
}
/** 설계 행에 나온 호기 (중복 없이) */
function units(v) { return Array.from(new Set(v.map(function (r) { return r.unit; }))); }
/** 설계는 마쳤는데 설계완료일이 없는 호기. _wait : 고른 분야의 설계를 마친 뒤 지난 날 */
function waiting(v) {
    return units(v).filter(function (u) { return !u.DESIGN_DONE; }).map(function (u) {
        u._wait = today - dayNo(!TEAMS[team] ? (u.MECH_DONE > u.ELEC_DONE ? u.MECH_DONE : u.ELEC_DONE) : u[TEAMS[team].done]);
        return u;
    });
}
function kpi(title, value, unit, sub) {
    return "<div class='dd-kpi'><dt>" + title + "</dt><dd>" + value + (value === "-" ? "" : "<small>" + unit + "</small>") + "</dd><dd class='sub'>" + sub + "</dd></div>";
}

/* ── 기간별 추이 ── */
function renderTrend() {
    var v = filtered("period"), keys = bucketList(gran), at = {}, picked = filters.period, w = weight(), day = gran === "day";
    keys.forEach(function (k, i) { at[k] = i; });
    var byTeam = team === "all" && trendBy === "team", colors = GROUPS, field = "_group";
    if (byTeam) { colors = {}; field = "_team"; Object.keys(TEAMS).forEach(function (k) { colors[TEAMS[k].name] = TEAMS[k].color; }); }
    var names = Object.keys(colors).filter(function (g) { return v.some(function (r) { return r[field] === g; }); });
    var data = names.map(function () { return keys.map(function () { return 0; }); });
    v.forEach(function (r) { data[names.indexOf(r[field])][at[DIMS.period.get(r)]] += w; });
    // 평균은 끝난 구간만 (진행 중인 달·주를 넣으면 낮아진다)
    var closed = keys.filter(function (k) { return bucketEnd(k, gran) < today; }).length;
    var sum = 0;
    data.forEach(function (d) { for (var i = 0; i < closed; i++) sum += d[i]; });
    var avg = closed && !day ? sum / closed : null, per = { month: "월", week: "주", day: "일" }[gran];
    // 일별은 주말마다 0 으로 떨어지므로 평균 대신 7일 이동평균선을 겹친다
    var moving = !day ? null : keys.map(function (k, i) {
        if (i < 6) return null;
        var t = 0;
        data.forEach(function (d) { for (var j = i - 6; j <= i; j++) t += d[j]; });
        return t / 7;
    });
    $("trendT").textContent = "기간별 설계 " + (team === "all" ? "건수" : "대수");
    $("trendSub").textContent = day ? "선은 7일 이동평균" : avg == null ? "" : "점선은 " + per + " 평균 " + num(Math.round(avg)) + unit();

    trendWidth = $("trendChart").clientWidth;
    var y = yAxis();
    y.stackLabels = { enabled: gran === "month", crop: false, overflow: "allow", style: { color: tok("--ink"), fontSize: window.innerWidth < 768 ? "10px" : "12.5px", fontWeight: "700", textOutline: (window.innerWidth < 768 ? "2px " : "4px ") + tok("--sheet") },
                      formatter: function () { return this.total ? num(this.total) : ""; } };
    if (avg != null) y.plotLines = [ { value: avg, color: tok("--ink-3"), width: 1.5, dashStyle: "Dash", zIndex: 4 } ];
    draw("trendChart", "기간별 " + teamName() + "설계 막대그래프, " + per + "별", {
        chart: { type: "column" },
        legend: { enabled: names.length > 1, reversed: true, align: "left", verticalAlign: "top", itemStyle: { color: tok("--ink-2"), fontSize: "12.5px", fontWeight: "600" }, itemHoverStyle: { color: tok("--ink") }, symbolRadius: 3 },
        xAxis: axis({ categories: keys.map(function (k) { return gran === "month" ? Number(k.slice(4)) + "월" : md(dayNo(k)); }) }, day && keys.length > 62 ? 0 : Math.ceil(keys.length / (trendWidth / (gran === "month" ? 34 : 46)))),
        yAxis: y,
        tooltip: tip(function () {
            var bars = this.points.filter(function (p) { return p.series.type === "column"; }), i = this.points[0].point.index, total = 0;
            bars.forEach(function (p) { total += p.y; });
            return "<b>" + bucketTitle(keys[i], gran) + "</b><br>" + bars.filter(function (p) { return !day || p.y; }).reverse().map(function (p) {
                return "<span style='color:" + p.series.color + "'>■</span> " + p.series.name + " <b>" + num(p.y) + unit() + "</b><br>";
            }).join("") + "합계 <b>" + num(total) + unit() + "</b>" + (moving && moving[i] != null ? "<br>7일 평균 <b>" + num1(moving[i]) + unit() + "</b>" : "");
        }, true),
        plotOptions: { column: { stacking: "normal", maxPointWidth: 52, groupPadding: gran === "month" ? .1 : .04, pointPadding: day ? 0 : .04, borderRadius: day ? 0 : 4, borderWidth: day && keys.length > 62 ? 0 : 1, borderColor: tok("--sheet"),
            cursor: "pointer", point: { events: { click: function () { toggle("period", keys[this.index]); } } } } },
        series: names.map(function (g, s) {
            var color = tok(colors[g]);
            return { name: g, color: color, data: data[s].map(function (n, i) { return { y: n, color: picked && picked !== keys[i] ? tok("--c-off") : color }; }) };
        }).reverse().concat(moving ? [ { type: "line", name: "7일 이동평균", data: moving, color: tok("--ink"), lineWidth: 2, marker: { enabled: false }, enableMouseTracking: true, zIndex: 5, states: { hover: { lineWidthPlus: 0 } } } ] : [])
    });
}

/* ── Highcharts 공통 ── */
function tok(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

/** step : 라벨을 몇 칸마다 하나씩 보일지 (좁은 화면에서 겹치지 않게) */
function axis(o, step) {
    var narrow = window.innerWidth < 768;
    o.lineColor = tok("--rule"); o.tickLength = 0; o.tickInterval = 1;
    if (step === 0) {                      // 긴 일별 축 : 매달 1일에만 'n월'
        o.tickPositions = o.categories.map(function (c, i) { return /\/1$/.test(c) ? i : -1; }).filter(function (i) { return i >= 0; });
        o.categories = o.categories.map(function (c) { return /\/1$/.test(c) ? c.slice(0, -2) + "월" : c; });
        step = 1;
    }
    o.labels = { autoRotation: false, step: step || 1, style: { color: tok("--ink-2"), fontSize: narrow && !step ? "10px" : "12px", textOverflow: "none" } };
    o.crosshair = { color: tok("--hover") };
    return o;
}
function yAxis() {
    return { title: { text: null }, allowDecimals: false, min: 0, softMax: 4, gridLineColor: tok("--rule-soft"),
             labels: { style: { color: tok("--ink-3"), fontSize: "12px" }, formatter: function () { return num(this.value); } } };
}
function tip(formatter, shared) {
    return { shared: !!shared, useHTML: true, outside: false, backgroundColor: tok("--sheet"), borderColor: tok("--rule"), borderRadius: 8, shadow: { opacity: .12 },
             style: { color: tok("--ink"), fontSize: "13px", lineHeight: "20px" }, formatter: formatter };
}

function draw(id, label, o) {
    if (charts[id]) charts[id].destroy();
    o.chart.backgroundColor = "transparent";
    o.chart.style = { fontFamily: FONT };
    o.chart.animation = false;
    if (id === zoomed) o.chart.height = $(id).clientHeight - 12;
    o.title = { text: null }; o.credits = { enabled: false }; o.accessibility = { enabled: false };
    o.plotOptions.series = { animation: false, states: { inactive: { opacity: 1 }, hover: { brightness: .06 } },
        dataLabels: { enabled: !!o._labels, crop: false, overflow: "allow", style: { color: tok("--ink"), fontSize: "12.5px", fontWeight: "700", textOutline: "none" },
                      formatter: function () { return this.y ? num(this.y) : ""; } } };
    delete o._labels;
    $(id).setAttribute("role", "img");
    $(id).setAttribute("aria-label", label);
    charts[id] = Highcharts.chart(id, o);
}

/* ── 순위 막대 ── */
function renderRank(id, dim, limit) {
    var base = filtered(dim), list = count(base, dim), top = list.slice(0, limit), picked = filters[dim];
    if (picked && !top.some(function (x) { return x.k === picked; })) {
        var p = list.find(function (x) { return x.k === picked; });
        if (p) top[top.length - 1] = p;
    }
    var max = top.reduce(function (a, x) { return Math.max(a, x.n); }, 1), rest = list.length - top.length;
    var html = top.map(function (x) {
        return "<button type='button' class='dg-bar' data-dim='" + dim + "' data-k='" + esc(x.k) + "' aria-pressed='" + (picked === x.k) + "'>"
             + "<span class='nm'>" + esc(groupLabel(dim, x.k)) + "</span>" + value(x.n, size(base))
             + "<span class='tr' aria-hidden='true'><i style='width:" + (x.n / max * 100).toFixed(1) + "%'></i></span></button>";
    }).join("");
    if (rest > 0) {
        html += "<button type='button' class='dg-bar' disabled><span class='nm'>기타 " + num(rest) + "종</span>"
             + value(size(base) - top.reduce(function (a, x) { return a + x.n; }, 0), size(base)) + "</button>";
    }
    var keep = $(id).scrollTop;
    $(id).classList.toggle("picked", !!picked);
    $(id).innerHTML = html || "<p class='dg-none'>해당하는 호기가 없습니다.</p>";
    $(id).scrollTop = keep;
}
function value(n, total) { return "<span class='vl'>" + num(n) + "<small>" + pct(n, total) + "%</small></span>"; }

/* ── 설계자별 실적 표 ── */
var PEOPLE_COLS = [ [ "k", "설계자", "" ], [ "n", "실적", "" ], [ "n", "비율", "" ], [ "avg", "하루", "실적이 있는 날의 하루 평균" ], [ "last", "마지막", "마지막으로 설계를 마친 날" ] ];

function renderPeople() {
    var base = filtered("person"), m = new Map(), picked = filters.person, q = people.q.trim().toUpperCase();
    base.forEach(function (r) {
        var p = m.get(r._person) || { k: r._person, n: 0, days: new Set(), last: "" };
        p.n++;
        p.days.add(r._day);
        if (r._day > p.last) p.last = r._day;
        m.set(r._person, p);
    });
    var rowsP = Array.from(m.values()), max = 1, key = people.sort;
    rowsP.forEach(function (p) { p.avg = p.n / p.days.size; if (p.k !== BLANK && p.k !== AUTO_PERSON) max = Math.max(max, p.n); });
    rowsP = rowsP.filter(function (p) { return p.k.toUpperCase().indexOf(q) >= 0; }).sort(function (a, b) {
        return (a.k === BLANK) - (b.k === BLANK) || people.dir * (key === "k" ? a.k.localeCompare(b.k, "ko") : a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) || b.n - a.n;
    });
    var box = $("rkPerson"), y = box.scrollTop;
    box.innerHTML = "<table class='dg-table dd-people'><thead><tr>" + PEOPLE_COLS.map(function (c, i) {
        var on = c[0] === key && c[1] !== "비율";
        return "<th scope='col'" + (i ? " class='r'" : "") + (on ? " aria-sort='" + (people.dir > 0 ? "ascending" : "descending") + "'" : "") + ">" + (c[1] === "비율" ? c[1]
            : "<button type='button' data-sort='" + c[0] + "'" + (c[2] ? " title='" + c[2] + "'" : "") + ">" + c[1] + (on ? people.dir > 0 ? " ▲" : " ▼" : "") + "</button>") + "</th>";
    }).join("") + "</tr></thead><tbody>" + (rowsP.map(function (p) {
        var g = groupOf(p.k);
        return "<tr" + (picked === p.k ? " class='on'" : "") + "><td><button type='button' class='dd-name' data-dim='person' data-k='" + esc(p.k) + "' aria-pressed='" + (picked === p.k) + "'><i class='dd-dot' style='background:var(" + GROUPS[g] + ")' aria-hidden='true'></i>"
            + esc(p.k) + (g === "외주" ? "<em>외주</em>" : "") + "</button></td><td class='r'><b>" + num(p.n) + "</b><span class='tr' aria-hidden='true'><i style='width:" + Math.min(100, p.n / max * 100).toFixed(1) + "%;background:var(" + GROUPS[g] + ")'></i></span></td><td class='r'>"
            + pct(p.n, base.length) + "%</td><td class='r'>" + num1(p.avg) + "</td><td class='r'>" + md(dayNo(p.last)) + "</td></tr>";
    }).join("") || "<tr><td colspan='5' class='dg-none'>찾는 설계자가 없습니다.</td></tr>") + "</tbody></table>";
    box.scrollTop = y;
    $("personSub").textContent = num(rowsP.filter(function (p) { return p.k !== BLANK && p.k !== AUTO_PERSON; }).length) + "명, 단위 " + workUnit();
}

/* ── 설계자 × 일(주, 월) ── */

/** 고른 기간이 짧으면 일별 표에 기간 전체를 보여 준다 */
function wholeDays() { return !!filters.period || !!range && dayNo(range.to) - dayNo(range.from) < DAY_VIEW_MAX; }

/** 표의 열. 일별은 한 달씩 보여 주고, 기간이 짧거나 막대를 골랐으면 그 기간을 다 보여 준다 */
function heatCols(g) {
    var p = filters.period, from = first, to = last, out = [];
    if (p) {
        from = Math.max(first, dayNo(gran === "month" ? p + "01" : p));
        to = Math.min(bucketEnd(p, gran), dayNo(range ? range.to : year + "1231"));
    } else if (g === "day" && !wholeDays()) {
        from = Math.max(first, dayNo(heatMonth + "01"));
        to = Math.min(bucketEnd(heatMonth, "month"), dayNo(range ? range.to : year + "1231"));
    }
    for (var n = from; n <= to; n++) {
        var k = bucketKey(fromDayNo(n), g);
        if (out[out.length - 1] !== k) out.push(k);
    }
    return out;
}

/** 설계자별 표의 집계. m : "설계자|열", "#구분|열" 별 건수 (화면과 엑셀이 함께 쓴다) */
function heatData(v) {
    var g = heatGran, cols = heatCols(g), m = {}, colSum = {}, max = 1, day = g === "day", on = {};
    if (day) {
        cols.forEach(function (c) { on[c] = 1; });
        v = v.filter(function (r) { return on[r._day]; });
    } else if (filters.period) {
        v.forEach(function (r) { on[bucketKey(r._day, g)] = 1; });
        cols = cols.filter(function (c) { return on[c]; });
    }
    v.forEach(function (r) {
        var c = day ? r._day : g === "week" ? r._week : r._month, k = r._person + "|" + c, s = "#" + r._group + "|" + c;
        m[k] = (m[k] || 0) + 1;
        m[s] = (m[s] || 0) + 1;
        if (r._group !== AUTO && r._group !== BLANK) max = Math.max(max, m[k]);
        colSum[c] = (colSum[c] || 0) + 1;
    });
    return { v: v, cols: cols, m: m, colSum: colSum, max: max, people: count(v, "person") };
}

function renderHeat(list) {
    var h = heatData(list), v = h.v, cols = h.cols, m = h.m, colSum = h.colSum, max = h.max, people = h.people, g = heatGran, day = g === "day";
    $("dayNav").hidden = !day || wholeDays();
    $("dayLabel").textContent = heatMonth.slice(0, 4) + "년 " + Number(heatMonth.slice(4)) + "월";
    $("dayPrev").disabled = heatMonth <= fromDayNo(first).slice(0, 6);
    $("dayNext").disabled = heatMonth >= fromDayNo(last).slice(0, 6);
    $("heatSub").textContent = { day: "일별", week: "주별(월~일)", month: "월별" }[g] + " " + (TEAMS[team] ? "대수" : "건수") + ", 진할수록 많음";
    if (!people.length) { $("heatBox").innerHTML = "<p class='dg-none'>" + (day ? "이 기간에 마친 설계가 없습니다." : "해당하는 호기가 없습니다.") + "</p>"; return; }

    // 달이 바뀌는 첫 칸(일별은 월요일)에 세로선
    var edge = {}, months = [];
    cols.forEach(function (c, i) {
        if (day) { edge[c] = i > 0 && weekday(c) === 1; return; }
        var mon = g === "week" ? monthOfWeek(c) : c, l = months[months.length - 1];
        if (l && l.k === mon) l.n++;
        else { months.push({ k: mon, n: 1 }); edge[c] = g === "week"; }
    });
    var dark = document.documentElement.classList.contains("dark"), rgb = tok("--heat");
    function cls(c) {
        var s = (edge[c] ? "edge " : "") + (day && weekday(c) % 6 === 0 ? "off " : "") + (day && dayNo(c) === today ? "now" : "");
        return s ? " class='" + s.trim() + "'" : "";
    }
    function monBtn(k) { return "<button type='button' class='dd-mon' data-month='" + k + "' title='" + Number(k.slice(4)) + "월을 일별로 보기'>" + Number(k.slice(4)) + "월</button>"; }

    var head = day
        ? "<tr><th scope='col'>설계자</th>" + cols.map(function (c) { return "<th scope='col'" + cls(c) + " title='" + bucketTitle(c, g) + "'>" + (wholeDays() && (c === cols[0] || c.slice(6) === "01") ? md(dayNo(c)) : Number(c.slice(6))) + "<small>" + WEEK[weekday(c)] + "</small></th>"; }).join("") + "<th scope='col'>합계</th></tr>"
        : g === "week"
        ? "<tr><th></th>" + months.map(function (x) { return "<th scope='colgroup' class='mon edge' colspan='" + x.n + "'>" + monBtn(x.k) + "</th>"; }).join("") + "<th></th></tr>"
          + "<tr><th scope='col'>설계자</th>" + cols.map(function (c) { return "<th scope='col'" + cls(c) + " title='" + bucketTitle(c, g) + "'>" + md(dayNo(c)) + "</th>"; }).join("") + "<th scope='col'>합계</th></tr>"
        : "<tr><th scope='col'>설계자</th>" + cols.map(function (c) { return "<th scope='col' class='mon'>" + monBtn(c) + "</th>"; }).join("") + "<th scope='col'>합계</th></tr>";

    var body = Object.keys(GROUPS).map(function (grp) {
        var list = people.filter(function (p) { return groupOf(p.k) === grp; }), leaf = grp === AUTO || grp === BLANK;
        if (!list.length) return "";
        var sum = list.reduce(function (a, p) { return a + p.n; }, 0), dot = "<i class='dd-dot' style='background:var(" + GROUPS[grp] + ")' aria-hidden='true'></i>";
        return "<tr class='grp'><th scope='row'>" + (leaf ? "<span class='dd-fold'>" + dot + grp + "</span>"
                : "<button type='button' class='dd-fold' data-fold='" + grp + "' aria-expanded='" + !folded[grp] + "'>" + dot + grp + " <small>" + list.length + "명</small>" + CHEVRON + "</button>") + "</th>"
            + cols.map(function (c) { return "<td" + cls(c) + ">" + (m["#" + grp + "|" + c] ? num(m["#" + grp + "|" + c]) : "<s>·</s>") + "</td>"; }).join("") + "<td class='total'>" + num(sum) + "</td></tr>"
            + (leaf || folded[grp] ? "" : list.map(function (p) {
                return "<tr><th scope='row'><button type='button' class='dd-name' data-dim='person' data-k='" + esc(p.k) + "'>" + esc(p.k) + "</button></th>" + cols.map(function (c) {
                    var n = m[p.k + "|" + c] || 0, a = n ? .1 + .9 * n / max : 0;
                    return "<td" + cls(c) + (n ? " title='" + esc(p.k) + ", " + bucketTitle(c, g) + ": " + n + workUnit() + "'" : "") + "><span style='" + (n ? "background:rgba(" + rgb + "," + a.toFixed(2) + ");" : "")
                        + "color:var(" + (!n ? "--ink-3" : !dark && a > .95 ? "--sheet" : "--ink") + ")'>" + (n || "·") + "</span></td>";
                }).join("") + "<td class='total'>" + num(p.n) + "</td></tr>";
            }).join(""));
    }).join("");

    var box = $("heatBox"), x = box.scrollLeft, y = box.scrollTop;
    box.innerHTML = "<table class='dd-heat" + (day ? " day" : "") + "'><thead>" + head + "</thead><tbody>" + body + "</tbody><tfoot><tr><th scope='row'>합계</th>"
        + cols.map(function (c) { return "<td" + cls(c) + ">" + num(colSum[c] || 0) + "</td>"; }).join("") + "<td class='total'>" + num(v.length) + "</td></tr></tfoot></table>";
    box.scrollLeft = x; box.scrollTop = y;
}
var CHEVRON = "<svg width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='m6 9 6 6 6-6'/></svg>";

function setHeat(g, month) {
    heatGran = g;
    if (month) heatMonth = month;
    document.querySelector("input[name=heat][value=" + g + "]").checked = true;
    renderHeat(filtered());
    var box = $("heatBox"), now = g === "day" && box.querySelector("thead .now");
    box.scrollLeft = now ? now.offsetLeft - box.clientWidth / 2 : g === "day" ? 0 : box.scrollWidth;     // 최근(일별은 오늘)이 보이게
}
function moveMonth(n) {
    var d = new Date(Date.UTC(+heatMonth.slice(0, 4), +heatMonth.slice(4) - 1 + n, 1));
    setHeat("day", d.toISOString().slice(0, 7).replace("-", ""));
}

/* ── 호기 목록 : 설계완료일 없음 / 전체 ── */
function byWait(a, b) { return b._wait - a._wait || (a.HOGI < b.HOGI ? -1 : 1); }
function latest(u) { return u.MECH_DONE > u.ELEC_DONE ? u.MECH_DONE : u.ELEC_DONE; }

function renderList(v) {
    var wait = waiting(v), whole = units(v), isWait = list.mode === "wait", q = list.q.trim().toUpperCase();
    $("listWaitN").textContent = num(wait.length);
    $("listAllN").textContent = num(whole.length);
    var out = isWait ? wait.sort(byWait) : whole.sort(function (a, b) { return latest(a) < latest(b) ? 1 : latest(a) > latest(b) ? -1 : a.HOGI < b.HOGI ? -1 : 1; });
    if (q) out = out.filter(function (u) { return [ u.HOGI, u.SITE_NM, u.MODEL, u.MECH_NM, u.ELEC_NM ].join(" ").toUpperCase().indexOf(q) >= 0; });
    var pages = Math.max(1, Math.ceil(out.length / PAGE_N));
    list.page = Math.min(list.page, pages - 1);
    var from = list.page * PAGE_N, cut = out.slice(from, from + PAGE_N);
    $("listSub").textContent = isWait ? "설계는 마쳤지만 설계완료 기록이 없는 호기, 오래된 순" : "이 조건에서 설계를 마친 호기, 최근 순";
    $("pageInfo").textContent = out.length ? num(from + 1) + "~" + num(from + cut.length) + " / " + num(out.length) + "대" : "";
    $("pagePrev").disabled = !list.page;
    $("pageNext").disabled = list.page >= pages - 1;

    function who(u, t) {
        return esc(u[t.nm] || "-") + (u[t.auto] ? " <span class='dd-tag auto'>자동</span>" : u[t.nm] && outNames.has(u[t.nm]) ? " <span class='dd-tag'>외주</span>" : "");
    }
    function done(u, k) {
        if (k === "ELEC" && u.MECH_ONLY) return "<span class='dd-none'>해당 없음</span>";
        return !u[k + "_DONE"] ? "<span class='dd-yet'>미완료</span>" : fmtDate(u[k + "_DONE"]) + (u[k + "_SRC"] ? " <span class='dd-tag' title='공통DB에 완료일이 없어 " + (u[k + "_SRC"] === "PLM" ? "PLM에서 설계를 마친 날로" : "설계완료일로") + " 채웠습니다'>" + u[k + "_SRC"] + " 기준</span>" : "");
    }
    $("listBox").innerHTML = !cut.length ? "<p class='dg-none'>" + (q ? "찾는 호기가 없습니다." : "설계완료일이 없는 호기가 없습니다.") + "</p>"
        : "<table class='dg-table'><thead><tr>" + [ "호기번호", "현장명", "기종", "NI/RM", "기계 담당", "기계설계완료일", "전기 담당", "전기설계완료일", isWait ? "출하요청일" : "설계완료일" ].map(function (t) { return "<th scope='col'>" + t + "</th>"; }).join("")
        + (isWait ? "<th scope='col' class='r'>지난 날</th>" : "") + "</tr></thead><tbody>"
        + cut.map(function (u) {
            return "<tr><td><a href='/design/list?no=" + encodeURIComponent(u.HOGI) + "'>" + esc(u.HOGI) + "</a></td><td class='site' title='" + esc(u.SITE_NM) + "'>" + esc(u.SITE_NM || "-") + "</td><td>" + esc(u.MODEL || "-") + "</td><td>" + esc(u.RMNI) + "</td><td>"
                + who(u, TEAMS.mech) + "</td><td>" + done(u, "MECH") + "</td><td>" + who(u, TEAMS.elec) + "</td><td>" + done(u, "ELEC") + "</td><td>" + (isWait ? fmtDate(u.SHIP_DT) : u.DESIGN_DONE ? fmtDate(u.DESIGN_DONE) : "<span class='dd-yet'>없음</span>") + "</td>"
                + (isWait ? "<td class='r'><span class='dd-wait'>" + num(Math.max(0, u._wait)) + "일</span></td>" : "") + "</tr>";
        }).join("") + "</tbody></table>";
}

/* =========================================================
   엑셀 : 지금 보이는 조건 그대로 시트를 만들어 보내면 서버가 xlsx 로 돌려준다
   ========================================================= */
var making = false;

function col(title, width, type) { return { title: title, width: width, type: type || "text" }; }

function excelSheets() {
    var v = filtered(), n = size(v), w = weight(), per = { day: "일", week: "주", month: "월" }, wait = waiting(v), out = [];
    function names(field, order) { return order.filter(function (g) { return v.some(function (r) { return r[field] === g; }); }); }
    function shares(kind, dim) { return count(v, dim).map(function (x) { return [ kind, groupLabel(dim, x.k), x.n, x.n / n ]; }); }

    // 요약
    var info = [ [ "조회 조건", "연도", year + "년", null ], [ "조회 조건", "분야", { all: "기계+전기", gate: "Gate 3 (기계·전기 모두 완료)" }[team] || TEAMS[team].name + "설계", null ], [ "조회 조건", "기간", rangeName(), null ] ]
        .concat(Object.keys(filters).map(function (k) { return [ "조회 조건", DIMS[k].label, DIMS[k].show ? DIMS[k].show(filters[k]) : groupLabel(k, filters[k]), null ]; }))
        .concat([ [ "조회 조건", "데이터 시각", $("loadedAt").textContent, null ] ]);
    if (!plmKnown) info.push([ "조회 조건", "주의", $("plmWarn").textContent, null ]);
    out.push({ name: "요약", freeze: 0, total: false, heat: false, columns: [ col("분류", 14), col("항목", 20), col("값", 26), col("비율", 10, "percent") ],
        rows: info.concat([ [ "합계", "설계 " + (team === "all" ? "건수" : "대수"), n, 1 ], [ "합계", "호기 수", units(v).length, null ], [ "합계", "설계완료일 없는 호기", wait.length, null ] ],
            team === "all" ? shares("분야", "team") : [], shares("설계 구분", "group"), shares("NI/RM", "rmni"), shares("기종", "model")) });

    // 기간별 (추이의 월·주 단위)
    var keys = bucketList(gran), groups = names("_group", Object.keys(GROUPS)), teams = team === "all" ? names("_team", [ "기계", "전기" ]) : [], cell = {};
    v.forEach(function (r) {
        var k = DIMS.period.get(r);
        [ r._group, r._team, "" ].forEach(function (f) { cell[k + "|" + f] = (cell[k + "|" + f] || 0) + w; cell["|" + f] = (cell["|" + f] || 0) + w; });
    });
    if (filters.period) keys = [ filters.period ];
    function line(title, k) { return [ title ].concat(teams.concat(groups, "").map(function (f) { return cell[k + "|" + f] || 0; })); }
    out.push({ name: "기간별(" + per[gran] + ")", freeze: 1, total: true, heat: false,
        columns: [ col("기간", 20) ].concat(teams.map(function (t) { return col(t + "설계", 12, "number"); }), groups.map(function (g) { return col(groupLabel("group", g), 12, "number"); }), col("합계", 12, "number")),
        rows: keys.map(function (k) { return line(bucketTitle(k, gran), k); }).concat([ line("합계", "") ]) });

    // 설계자별 (표의 일·주·월 단위, 일별은 화면에 보이는 달)
    var h = heatData(v), order = Object.keys(GROUPS);
    h.people.sort(function (a, b) { return order.indexOf(groupOf(a.k)) - order.indexOf(groupOf(b.k)) || b.n - a.n; });
    out.push({ name: "설계자별(" + per[heatGran] + ")", freeze: 2, total: true, heat: true,
        columns: [ col("구분", 11), col("설계자", 13) ].concat(h.cols.map(function (c) {
            return heatGran === "month" ? col(Number(c.slice(4)) + "월", 9, "number") : heatGran === "week" ? col(bucketTitle(c, "week").replace(" 주", ""), 14, "number")
                : col(md(dayNo(c)) + "(" + WEEK[weekday(c)] + ")", 9, "number");
        }), col("합계", 11, "number")),
        rows: h.people.map(function (p) {
            return [ groupLabel("group", groupOf(p.k)), p.k ].concat(h.cols.map(function (c) { return h.m[p.k + "|" + c] || null; }), p.n);
        }).concat([ [ "합계", "" ].concat(h.cols.map(function (c) { return h.colSum[c] || 0; }), h.v.length) ]) });

    // 설계완료일 없음 (화면과 달리 전부)
    function who(u, t) { return (u[t.nm] || "") + (u[t.auto] ? " (자동)" : outNames.has(u[t.nm]) ? " (외주)" : ""); }
    out.push({ name: "설계완료일 없음", freeze: 1, total: false, heat: false,
        columns: [ col("호기번호", 14), col("현장명", 36), col("기종", 10), col("기계 담당", 15), col("기계설계완료일", 17, "date"), col("전기 담당", 15), col("전기설계완료일", 17, "date"), col("출하요청일", 14, "date"), col("지난 날", 10, "number") ],
        rows: wait.sort(byWait).map(function (u) {
            return [ u.HOGI, u.SITE_NM, u.MODEL, who(u, TEAMS.mech), u.MECH_DONE || "미완료", who(u, TEAMS.elec), u.ELEC_DONE || (u.MECH_ONLY ? "해당 없음" : "미완료"), u.SHIP_DT, Math.max(0, u._wait) ];
        }) });

    // 상세 : 설계 한 건이 한 행
    out.push({ name: "상세", freeze: 1, total: false, heat: false,
        columns: [ col("호기번호", 14), col("현장명", 36), col("기종", 10), col("NI/RM", 8), col("호기상태", 11), col("분야", 8), col("설계 구분", 12), col("담당자", 12), col("기계·전기 완료일", 18, "date"), col("완료일 출처", 17), col("설계완료일", 14, "date"), col("출하요청일", 14, "date") ],
        rows: v.slice().sort(function (a, b) { return a._day < b._day ? -1 : a._day > b._day ? 1 : a.HOGI < b.HOGI ? -1 : 1; }).map(function (r) {
            var u = r.unit, p = r._team === "기계" ? "MECH" : "ELEC";
            return [ u.HOGI, u.SITE_NM, u.MODEL, u.RMNI, u.STATUS, r._team, groupLabel("group", r._group), u[p + "_NM"], u[p + "_DONE"], u[p + "_SRC"] ? u[p + "_SRC"] + " 기준" : "공통DB", u.DESIGN_DONE, u.SHIP_DT ];
        }) });
    return out;
}

function downloadExcel() {
    var btn = $("excelBtn"), label = $("excelLabel");
    making = btn.disabled = true;
    label.textContent = "만드는 중";
    $("excelError").textContent = "";
    fetch(URL_EXCEL, { method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json, */*" }, body: JSON.stringify(excelSheets()) })
        .then(function (res) {
            if (res.ok && (res.headers.get("Content-Type") || "").indexOf("spreadsheetml") >= 0) {
                var name = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get("Content-Disposition") || "");
                return res.blob().then(function (blob) { saveBlob(blob, name ? decodeURIComponent(name[1]) : "설계현황.xlsx"); });
            }
            return res.json().catch(function () { return {}; }).then(function (json) {
                throw new Error(json.error || json.message || "엑셀 파일을 받지 못했습니다. (HTTP " + res.status + ")");
            });
        })
        .catch(function (e) { $("excelError").textContent = e.message || String(e); })
        .then(function () {
            making = false;
            btn.disabled = $("dgBody").hidden || !filtered().length;
            label.textContent = "엑셀 다운로드";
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

/* =========================================================
   크게 보기 : 카드를 dialog 로 옮겼다가 닫으면 제자리로 돌려놓는다
   ========================================================= */
var zoomed = "", zoomHome = null, zoomPos = [ 0, 0 ];        // zoomPos : 크게 본 상자의 스크롤 위치 (닫힌 뒤에는 읽을 수 없어 따로 기억)

function openZoom(btn) {
    var card = btn.closest(".dg-card"), dlg = $("zoom"), box = $(btn.dataset.zoom), x = box.scrollLeft, y = box.scrollTop;
    zoomHome = [ [ $("filterBar"), document.createComment("") ], [ card, document.createComment("") ] ];
    zoomHome.forEach(function (h) { h[0].before(h[1]); dlg.appendChild(h[0]); });
    zoomed = btn.dataset.zoom;
    dlg.setAttribute("aria-labelledby", card.getAttribute("aria-labelledby"));
    setZoomBtn(btn, true);
    document.documentElement.style.overflow = "hidden";
    dlg.showModal();
    btn.focus();
    box.scrollLeft = x; box.scrollTop = y;                    // 옮기면 스크롤이 처음으로 돌아간다
    zoomPos = [ x, y ];
    box.onscroll = function () { zoomPos = [ box.scrollLeft, box.scrollTop ]; };
    if (zoomed === "trendChart") renderTrend();
}
function closeZoom() {
    var btn = $("zoom").querySelector("[data-zoom]"), id = zoomed, box = $(id);
    box.onscroll = null;
    zoomHome.forEach(function (h) { h[1].replaceWith(h[0]); });
    box.scrollLeft = zoomPos[0]; box.scrollTop = zoomPos[1];
    zoomed = "";
    zoomHome = null;
    document.documentElement.style.overflow = "";
    setZoomBtn(btn, false);
    if (id === "trendChart") renderTrend();
    btn.focus();
}
function setZoomBtn(btn, open) {
    var t = open ? "닫기" : "크게 보기";
    btn.title = open ? "닫기 (Esc)" : t;
    btn.setAttribute("aria-label", btn.closest(".dg-card").querySelector("h3").textContent + " " + t);
    btn.innerHTML = "<svg width='15' height='15' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='"
        + (open ? "M18 6 6 18M6 6l12 12" : "M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7") + "'/></svg>";
}

/* =========================================================
   유틸
   ========================================================= */

function num(n) { return n.toLocaleString("ko-KR"); }
function num1(n) { return n.toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
function pct(a, b) {
    if (!b) return "0";
    var p = a / b * 100;
    return p === 0 || p === 100 ? String(p) : Math.min(99.9, Math.max(.1, p)).toFixed(1);
}
function dayNo(d) { return /^\d{8}$/.test(d || "") ? Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6)) / 864e5 : null; }
function fromDayNo(n) { return new Date(n * 864e5).toISOString().slice(0, 10).replace(/-/g, ""); }
function ymd(d) { return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); }
function fmtDate(d) { return /^\d{8}$/.test(d) ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) : esc(d || "-"); }
function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
}

/* ── 시작 ── */
document.querySelector("main").addEventListener("click", function (e) {
    var z = e.target.closest("[data-zoom]"), mon = e.target.closest("[data-month]"), fold = e.target.closest("[data-fold]");
    if (z) { if (zoomed) $("zoom").close(); else openZoom(z); return; }
    if (mon) { setHeat("day", mon.dataset.month); $("heatBox").focus({ preventScroll: true }); return; }
    if (fold) {
        var name = fold.dataset.fold;
        folded[name] = !folded[name];
        renderHeat(filtered());
        document.querySelector("[data-fold='" + name + "']").focus({ preventScroll: true });
        return;
    }
    var r = e.target.closest("[data-range]"), so = e.target.closest("[data-sort]");
    if (r) {
        range = presetRange(r.dataset.range);
        if (all.length) setTeam(); else renderRange();
        document.querySelector("[data-range='" + r.dataset.range + "']").focus({ preventScroll: true });
        return;
    }
    if (so) {
        var key = so.dataset.sort;
        people.dir = people.sort === key ? -people.dir : key === "k" ? 1 : -1;
        people.sort = key;
        renderPeople();
        document.querySelector("[data-sort='" + key + "']").focus({ preventScroll: true });
        return;
    }
    var b = e.target.closest("[data-dim]");
    if (!b) return;
    var dim = b.dataset.dim, k = b.dataset.k, box = b.closest("[id]");
    toggle(dim, k);
    // 다시 그려도 포커스 유지
    if (box) Array.prototype.forEach.call(box.querySelectorAll("[data-k]"), function (x) { if (x.dataset.k === k) x.focus({ preventScroll: true }); });
});
document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !zoomed && Object.keys(filters).length && !e.target.matches("select, input[type=search], input[type=date]")) { filters = {}; render(); }
});
$("clearBtn").addEventListener("click", function () { filters = {}; render(); });
$("excelBtn").addEventListener("click", downloadExcel);
$("refreshBtn").addEventListener("click", function () { load(true); });
document.querySelectorAll("input[name=team]").forEach(function (r) {
    r.checked = r.value === team;
    r.addEventListener("change", function () { team = this.value; if (all.length) setTeam(); });
});
document.querySelectorAll("input[name=gran]").forEach(function (r) {
    r.addEventListener("change", function () { gran = this.value; delete filters.period; render(); });
});
document.querySelectorAll("input[name=heat]").forEach(function (r) {
    r.addEventListener("change", function () { setHeat(this.value); });
});
document.querySelectorAll("input[name=by]").forEach(function (r) {
    r.addEventListener("change", function () { trendBy = this.value; renderTrend(); });
});
[ [ "from", "to" ], [ "to", "from" ] ].forEach(function (x) {
    $(x[0]).addEventListener("change", function () {
        if (!this.value || !this.validity.valid) return;                                                    // 입력 중이거나 다른 해
        if ($("from").value > $("to").value) $(x[1]).value = this.value;                                   // 거꾸로면 하루로
        range = makeRange($("from").value.replace(/-/g, ""), $("to").value.replace(/-/g, ""));
        if (all.length) setTeam(); else renderRange();
    });
});
document.querySelectorAll("input[name=mix]").forEach(function (r) {
    r.addEventListener("change", function () { mixDim = this.value; renderRank("rkMix", mixDim, mixDim === "model" ? MODEL_N : Infinity); });
});
document.querySelectorAll("input[name=list]").forEach(function (r) {
    r.addEventListener("change", function () { list.mode = this.value; list.page = 0; renderList(filtered()); $("listBox").scrollTop = 0; });
});
$("personQ").addEventListener("input", function () { people.q = this.value; renderPeople(); });
var listTimer = 0;
$("listQ").addEventListener("input", function () {
    var q = this.value;
    clearTimeout(listTimer);
    listTimer = setTimeout(function () { list.q = q; list.page = 0; renderList(filtered()); }, 150);
});
[ [ "pagePrev", -1 ], [ "pageNext", 1 ] ].forEach(function (x) {
    $(x[0]).addEventListener("click", function () { list.page += x[1]; renderList(filtered()); $("listBox").scrollTop = 0; });
});
[ [ "fGroup", "group" ], [ "fPerson", "person" ], [ "fModel", "model" ], [ "fRmni", "rmni" ] ].forEach(function (x) {
    $(x[0]).addEventListener("change", function () {
        if (this.value) filters[x[1]] = this.value; else delete filters[x[1]];
        render();
    });
});
$("dayPrev").addEventListener("click", function () { moveMonth(-1); });
$("dayNext").addEventListener("click", function () { moveMonth(1); });
document.querySelectorAll("[data-zoom]").forEach(function (b) { setZoomBtn(b, false); });
$("zoom").addEventListener("close", closeZoom);
$("zoom").addEventListener("click", function (e) { if (e.target === this) this.close(); });     // 바깥(배경)을 누르면 닫기

var thisYear = Math.max(FIRST_YEAR, new Date().getFullYear());
for (var y = thisYear; y >= FIRST_YEAR; y--) $("year").add(new Option(y + "년", y));
year = Math.min(thisYear, Math.max(FIRST_YEAR, parseInt(params.get("year"), 10) || thisYear));
$("year").value = year;
$("year").addEventListener("change", function () { year = Number(this.value); range = null; renderRange(); load(); });
if (/^\d{8}$/.test(params.get("from") || "") && /^\d{8}$/.test(params.get("to") || "") && params.get("from") <= params.get("to")
    && params.get("from").slice(0, 4) === String(year) && params.get("to").slice(0, 4) === String(year)) range = makeRange(params.get("from"), params.get("to"));
renderRange();

// 창 크기나 사이드바가 바뀌면 그래프를 새 폭에 맞춰 다시 그린다
if (window.ResizeObserver) {
    var resizeTimer = 0;
    var resizeWatch = new ResizeObserver(function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () { if (charts.trendChart && !$("dgBody").hidden && trendWidth !== $("trendChart").clientWidth) renderTrend(); }, 120);
    });
    resizeWatch.observe($("dgBody"));
    resizeWatch.observe($("trendChart"));
}

/* ── 다크모드 (localStorage 키 'theme' 공유) : 바뀌면 그래프 색도 다시 ── */
function applyTheme(dark) {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
    $('darkModeToggle').checked = dark;
    $('themeLabel').textContent = dark ? '🌙 다크모드' : '☀️ 라이트모드';
    if (!$('dgBody').hidden) render();
}
applyTheme(localStorage.getItem('theme') !== 'light');
$('darkModeToggle').addEventListener('change', function () { applyTheme(this.checked); });

/* ── 사이드바 : 현재 메뉴 표시 ── */
document.querySelectorAll('#sidebar .sb-link').forEach(function (a) { a.classList.remove('active'); });
var navLink = document.querySelector('#sidebar a[href="/design/dashboard"]');
if (navLink) navLink.classList.add('active');

load();
