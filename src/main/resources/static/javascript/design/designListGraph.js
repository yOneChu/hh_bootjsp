/* 설계리스트 시각화 분석 화면 (templates/thymeleaf/design/designListGraph.html) */

var URL_SEARCH = "/design/list/search";
var GUBUN = { "10": "EL", "11": "ES", "12": "MW" };
var BADGES = {
    "완료": { cls: "done", icon: "✅" },
    "정산": { cls: "done", icon: "✅" },
    "진행": { cls: "run",  icon: "🔄" },
    "대기": { cls: "wait", icon: "⏳" },
    "취소": { cls: "stop", icon: "🚫" }
};
var GRAN_NAME = { day: "일", week: "주", month: "월" };
var WEEKDAY = "일월화수목금토";
var RANK_N = 8;                          // 순위 막대 수
var HEAT_N = 15;                         // 담당자 분포 행 수
var RISK_DAYS = 15;                      // 출하 여유가 이보다 짧으면 확인 대상
var RISK_N = 50;                         // 확인 대상 표의 최대 행 수
var CROSS_ROWS = 15, CROSS_COLS = 12;    // 교차 분석 표의 최대 행·열 수 (나머지는 기타)
var BLANK = "미지정";
var FONT = "'Pretendard Variable', Pretendard, 'Malgun Gothic', sans-serif";   // 이미지로 저장할 때 그래프 글자는 맑은 고딕으로 나온다
var OTHER = "기타";

/** 완료일 차이(기계 - 전기, 일) 구간. 색 : 전기 = 주황, 기계 = 파랑 */
var GAP_BINS = [
    { k: "전기 31일 이상", min: -Infinity, max: -31, color: "--c2" },
    { k: "전기 8~30일",    min: -30, max: -8, color: "--c2" },
    { k: "전기 1~7일",     min: -7,  max: -1, color: "--c2" },
    { k: "같은 날",        min: 0,   max: 0,  color: "--c-mid" },
    { k: "기계 1~7일",     min: 1,   max: 7,  color: "--c1" },
    { k: "기계 8~30일",    min: 8,   max: 30, color: "--c1" },
    { k: "기계 31일 이상", min: 31,  max: Infinity, color: "--c1" }
];
/** 설계완료 -> 출하요청 여유(일) 구간 */
var SHIP_BINS = [
    { k: "출하일 지남", min: -Infinity, max: -1, color: "--c-crit" },
    { k: "0~14일",  min: 0,  max: 14, color: "--c-warn" },
    { k: "15~29일", min: 15, max: 29, color: "--c1" },
    { k: "30~44일", min: 30, max: 44, color: "--c1" },
    { k: "45~59일", min: 45, max: 59, color: "--c1" },
    { k: "60~89일", min: 60, max: 89, color: "--c1" },
    { k: "90일 이상", min: 90, max: Infinity, color: "--c1" }
];

/** 걸러 볼 수 있는 항목 */
var DIMS = {
    period: { label: "설계완료", get: function (r) { return r.DESIGN_DONE ? bucketKey(r.DESIGN_DONE, gran) : ""; }, show: function (k) { return bucketTitle(k, gran); } },
    gubun:  { label: "구분",     get: function (r) { return GUBUN[r.GUBUN] || r.GUBUN || BLANK; } },
    model:  { label: "기종",     get: function (r) { return r.MODEL || BLANK; } },
    site:   { label: "현장",     get: function (r) { return r.PRJ_NO; }, show: function (k) { return siteNames[k] || k; } },
    mech:   { label: "기계 담당", get: function (r) { return r.MECH_NM || BLANK; } },
    elec:   { label: "전기 담당", get: function (r) { return r.ELEC_NM || BLANK; } },
    stage:  { label: "설계현황", get: function (r) { return r.STAGE; } },
    status: { label: "호기상태", get: function (r) { return r.STATUS || BLANK; } },
    gap:    { label: "늦게 끝난 쪽", get: function (r) { return binOf(GAP_BINS, r._gap); } },
    ship:   { label: "출하 여유", get: function (r) { return binOf(SHIP_BINS, r._ship); } },
    due:    { label: "납기일",   get: function (r) { return r._late ? "이후 완료" : ""; } }
};

var $ = function (id) { return document.getElementById(id); };
var params = new URLSearchParams(location.search);
var rows = [], filters = {}, siteNames = {}, stackKeys = {};
var outNames = new Set();                // 외주 설계자 이름
var gran = "month", stackBy = "", heatBy = "mech";
var cross = { row: "mech", col: "model", mode: "n" };
var charts = {};

/* =========================================================
   데이터 불러오기
   ========================================================= */

function load() {
    renderContext();
    if (!params.get("no") && !(params.get("from") && params.get("to"))) {
        showState("<b>분석할 조회 결과가 없습니다</b><p>설계리스트에서 조회한 뒤 '시각화 분석' 버튼을 눌러 주세요.</p><a class='dg-btn' href='/design/list'>설계리스트로 가기</a>");
        return;
    }
    var handed = null;
    try {
        var p = window.opener && window.opener.__designGraph;
        // 다른 창의 객체라 그 창이 닫혀도 쓸 수 있게 복사한다
        if (p && p.query === location.search) handed = JSON.parse(JSON.stringify(p.rows));
    } catch (e) { handed = null; }
    if (handed) setRows(handed);
    else fetchRows();
}

function fetchRows() {
    showState("<span class='dg-spin' aria-hidden='true'></span><b>설계리스트를 조회하고 있습니다</b><p>기간이 길면 30초 넘게 걸릴 수 있습니다.</p>");
    var q = new URLSearchParams();
    ["no", "from", "to"].forEach(function (k) { if (params.get(k)) q.set(k, params.get(k)); });
    fetch(URL_SEARCH + "?" + q, { headers: { "Accept": "application/json" } })
        .then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (json) {
                if (!res.ok || !json.rows) throw new Error(json.error || json.message || "서버 응답이 올바르지 않습니다. (HTTP " + res.status + ")");
                return json.rows;
            });
        })
        .then(function (list) { setRows(list.filter(matchList)); })
        .catch(function (e) {
            showState("<b>설계리스트를 조회하지 못했습니다</b><p>" + esc(e.message || String(e)) + "</p><button type='button' class='dg-btn' id='retryBtn'>다시 조회</button>");
            $("retryBtn").addEventListener("click", fetchRows);
        });
}

/** 설계리스트 화면에서 걸어 둔 구분·찾기 (designListView.js applyFilter 와 같은 규칙) */
function matchList(r) {
    var g = params.get("gubun"), w = (params.get("word") || "").trim().toLowerCase();
    if (g && r.GUBUN !== g) return false;
    return !w || [r.HOGI, r.SITE_NM, r.MODEL, r.SPEC, r.MECH_NM, r.ELEC_NM, r.MECH_OUT || r.ELEC_OUT ? "외주" : ""].some(function (v) { return v.toLowerCase().indexOf(w) >= 0; });
}

function setRows(list) {
    rows = list;
    if (!rows.length) {
        showState("<b>조건에 맞는 호기가 없습니다</b><p>설계리스트에서 조건을 바꿔 다시 조회해 주세요.</p>");
        return;
    }
    var today = dayNo(ymd(new Date()));
    rows.forEach(function (r) {
        var done = dayNo(r.DESIGN_DONE), m = dayNo(r.MECH_DONE), e = dayNo(r.ELEC_DONE), ship = dayNo(r.SHIP_DT), due = dayNo(r.DUE_DT);
        r._gap = m != null && e != null ? m - e : null;
        r._ship = done != null && ship != null ? ship - done : null;
        // 아직 안 끝난 호기는 오늘을 기준으로 남은 날을 센다
        r._left = ship == null ? null : ship - (done != null ? done : today);
        r._late = done != null && due != null && done > due;
        siteNames[r.PRJ_NO] = r.SITE_NM || r.PRJ_NO;
        if (r.MECH_OUT) outNames.add(r.MECH_NM);
        if (r.ELEC_OUT) outNames.add(r.ELEC_NM);
    });
    // 나눠 보기 색은 값마다 고정 (걸러 봐도 색이 바뀌지 않게 전체 결과 기준으로 한 번만 정한다)
    ["model", "gubun"].forEach(function (d) { stackKeys[d] = count(rows, d).map(function (x) { return x.k; }); });

    var span = periodSpan();
    gran = !span || span.e - span.s > 120 ? "month" : span.e - span.s > 31 ? "week" : "day";
    document.querySelector("input[name=gran][value=" + gran + "]").checked = true;

    renderContext();
    $("stateBox").hidden = true;
    $("dgBody").hidden = false;
    $("saveAllBtn").hidden = false;
    render();
}

function showState(html) {
    $("dgBody").hidden = true;
    $("filterBar").hidden = true;
    $("stateBox").hidden = false;
    $("stateBox").innerHTML = "<div class='dg-state'>" + html + "</div>";
}

var contextText = function () { return ""; };   // 조회 조건 설명 (저장 이미지의 머리말)

function renderContext() {
    var no = params.get("no"), title = "설계리스트 분석", sub = [];
    if (no) {
        title = (rows.length ? (rows[0].SITE_NM || "현장") + " " : "현장 ") + no;
        sub.push("현장·호기 조회");
    } else if (params.get("from")) {
        title = params.get("from") + " ~ " + params.get("to");
        sub.push("설계완료일 기준");
    }
    if (params.get("gubun")) sub.push("구분 " + (GUBUN[params.get("gubun")] || params.get("gubun")));
    if (params.get("word")) sub.push("'" + params.get("word") + "' 찾기 결과");
    contextText = function () { return sub.join(" · "); };
    $("ctxTitle").textContent = title;
    $("ctxSub").innerHTML = esc(sub.join(" · ")) + (rows.length ? "<span class='dg-tip'> · 막대를 누르면 그 값으로 전체 화면을 걸러 봅니다</span>" : "");

    var back = new URLSearchParams();
    ["no", "from", "to"].forEach(function (k) { if (params.get(k)) back.set(k, params.get(k)); });
    $("backLink").href = "/design/list" + (String(back) ? "?" + back : "");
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
    var m = new Map(), get = DIMS[dim].get;
    list.forEach(function (r) { var k = get(r); if (k) m.set(k, (m.get(k) || 0) + 1); });
    return Array.from(m, function (e) { return { k: e[0], n: e[1] }; }).sort(function (a, b) {
        return (a.k === BLANK) - (b.k === BLANK) || b.n - a.n || (a.k < b.k ? -1 : 1);
    });
}

function binOf(bins, v) {
    if (v == null) return "";
    return bins.find(function (b) { return v >= b.min && v <= b.max; }).k;
}

function median(list) {
    if (!list.length) return null;
    var a = list.slice().sort(function (x, y) { return x - y; }), i = a.length >> 1;
    return a.length % 2 ? a[i] : Math.round((a[i - 1] + a[i]) / 2);
}

/** 추이의 가로축 범위 (일 번호). 기간 조회는 조회 기간, 현장 조회는 설계완료일의 처음과 끝 */
function periodSpan() {
    if (params.get("from") && params.get("to")) return { s: dayNo(params.get("from").replace(/-/g, "")), e: dayNo(params.get("to").replace(/-/g, "")) };
    var days = rows.map(function (r) { return dayNo(r.DESIGN_DONE); }).filter(function (d) { return d != null; });
    return days.length ? { s: days.reduce(min2), e: days.reduce(max2) } : null;
}
function min2(a, b) { return a < b ? a : b; }
function max2(a, b) { return a > b ? a : b; }

/** YYYYMMDD -> 구간 키. 주는 월요일 날짜 */
function bucketKey(d, g) {
    if (g === "month") return d.slice(0, 6);
    if (g === "day") return d;
    var n = dayNo(d);
    return fromDayNo(n - (new Date(n * 864e5).getUTCDay() + 6) % 7);
}
function bucketList(g) {
    var span = periodSpan(), out = [];
    if (!span) return out;
    for (var n = span.s; n <= span.e; n++) {
        var k = bucketKey(fromDayNo(n), g);
        if (out[out.length - 1] !== k) out.push(k);
    }
    return out;
}
function bucketLabel(k, g) {
    return g === "month" ? k.slice(2, 4) + "." + k.slice(4) : Number(k.slice(4, 6)) + "/" + Number(k.slice(6));
}
function bucketTitle(k, g) {
    if (g === "month") return k.slice(0, 4) + "년 " + Number(k.slice(4)) + "월";
    var t = fmtDate(k) + " (" + WEEKDAY[new Date(dayNo(k) * 864e5).getUTCDay()] + ")";
    return g === "week" ? t + "부터 1주" : t;
}

/* =========================================================
   그리기
   ========================================================= */

function render() {
    var v = filtered();
    renderFilterBar(v);
    renderKpis(v);
    renderTrend();
    renderInsights(v);
    renderBins("gapChart", "gap", GAP_BINS);
    renderBins("shipChart", "ship", SHIP_BINS);
    renderRank("rkModel", "model");
    renderRank("rkSite", "site");
    renderRank("rkMech", "mech");
    renderRank("rkElec", "elec");
    renderHeat();
    renderCross(v);
    renderRisk(v);
}

function toggle(dim, k) {
    if (filters[dim] === k) delete filters[dim];
    else filters[dim] = k;
    render();
}

function renderFilterBar(v) {
    var keys = Object.keys(filters);
    $("filterBar").hidden = !keys.length;
    $("filterCount").innerHTML = num(rows.length) + "개 중 <b>" + num(v.length) + "개</b>";
    $("filterChips").innerHTML = keys.map(function (k) {
        var t = DIMS[k].label + " " + (DIMS[k].show ? DIMS[k].show(filters[k]) : filters[k]);
        return "<button type='button' class='dg-chip' data-dim='" + k + "' data-k='" + esc(filters[k]) + "' aria-label='" + esc(t) + " 해제'>" + esc(t) + "<span aria-hidden='true'>✕</span></button>";
    }).join("");
}

function renderKpis(v) {
    var n = v.length, done = v.filter(function (r) { return r.STAGE === "완료"; }).length;
    var sites = new Set(v.map(function (r) { return r.PRJ_NO; })).size;
    var gaps = v.filter(function (r) { return r._gap != null; }).map(function (r) { return Math.abs(r._gap); });
    var ships = v.filter(function (r) { return r._ship != null; }).map(function (r) { return r._ship; });
    var short = v.filter(isRisk).length;
    var withDue = v.filter(function (r) { return r.DESIGN_DONE && r.DUE_DT; }).length;
    var late = v.filter(function (r) { return r._late; }).length;
    var types = count(v, "gubun").map(function (x) { return x.k + " " + num(x.n); }).join(", ");
    $("kpis").innerHTML =
          kpi("호기", num(n), "개", types)
        + kpi("현장", num(sites), "곳", sites ? "현장당 평균 " + (n / sites).toFixed(1) + "개 호기" : "")
        + kpi("설계완료", n ? pct(done, n) : "-", n ? "%" : "", !n ? "해당 호기 없음" : done === n ? "모두 완료" : num(n - done) + "개 호기 미완료", done === n && n ? "good" : "")
        + kpi("기계·전기 완료일 차이", show(median(gaps)), "일", "중앙값, 먼저 끝난 쪽 기준")
        + kpi("출하까지 여유", show(median(ships)), "일", "중앙값, " + RISK_DAYS + "일 미만 " + num(short) + "개")
        + kpi("납기일 이후 완료", num(late), "개", withDue ? "납기일 있는 완료 호기의 " + pct(late, withDue) + "%" : "납기일 없음", late ? "bad" : "");
}
function kpi(label, value, unit, sub, cls) {
    return "<div class='dg-kpi'><dt>" + label + "</dt><dd class='" + (cls || "") + "'>" + value + "<small>" + unit + "</small></dd><dd class='sub'>" + sub + "</dd></div>";
}
function show(x) { return x == null ? "-" : num(x); }

/* ── 추이 ── */
function renderTrend() {
    var list = filtered("period").filter(function (r) { return r.DESIGN_DONE; });
    var keys = bucketList(gran), at = {};
    keys.forEach(function (k, i) { at[k] = i; });

    var names = stackBy ? stackKeys[stackBy].slice(0, 7) : ["설계완료"];
    if (stackBy && stackKeys[stackBy].length > 7) names = names.slice(0, 6).concat(OTHER);
    var data = names.map(function () { return keys.map(function () { return 0; }); });
    list.forEach(function (r) {
        var i = at[bucketKey(r.DESIGN_DONE, gran)];
        if (i == null) return;
        var s = stackBy ? names.indexOf(DIMS[stackBy].get(r)) : 0;
        data[s < 0 ? names.length - 1 : s][i]++;
    });
    var picked = filters.period;
    var undone = filtered("period").length - list.length;
    $("trendSub").textContent = GRAN_NAME[gran] + "별 호기 수" + (undone ? ", 미완료 " + num(undone) + "개 제외" : "");

    draw("trendChart", "설계완료 추이 막대그래프, " + GRAN_NAME[gran] + "별", {
        chart: { type: "column" },
        legend: { enabled: !!stackBy, reversed: true, align: "left", verticalAlign: "top", itemStyle: { color: tok("--ink-2"), fontSize: "12.5px", fontWeight: "600" }, itemHoverStyle: { color: tok("--ink") }, symbolRadius: 3 },
        xAxis: axis({ categories: keys.map(function (k) { return bucketLabel(k, gran); }) }, Math.ceil(keys.length / ($("trendChart").clientWidth / 46))),
        yAxis: yAxis(),
        tooltip: tip(function () {
            var i = this.points[0].point.index, total = 0;
            this.points.forEach(function (p) { total += p.y; });
            return "<b>" + bucketTitle(keys[i], gran) + "</b><br>" + (stackBy ? this.points.filter(function (p) { return p.y; }).map(function (p) {
                return "<span style='color:" + p.color + "'>■</span> " + esc(p.series.name) + " <b>" + num(p.y) + "</b><br>";
            }).join("") : "") + "호기 <b>" + num(total) + "개</b>";
        }, true),
        plotOptions: { column: { stacking: stackBy ? "normal" : undefined, maxPointWidth: 44, groupPadding: .08, pointPadding: .04, borderRadius: 4, borderWidth: stackBy ? 1 : 0, borderColor: tok("--sheet"),
            cursor: "pointer", point: { events: { click: function () { toggle("period", keys[this.index]); } } } } },
        series: names.map(function (name, s) {
            var color = name === OTHER ? tok("--c-mid") : tok("--c" + (s + 1));
            return { name: name, color: color, data: data[s].map(function (y, i) {
                return { y: y, color: picked && picked !== keys[i] ? tok("--c-off") : color };
            }) };
        }).reverse(),
        _labels: !stackBy && keys.length <= 16
    });
}

/* ── 구간 분포 ── */
function renderBins(id, dim, bins) {
    var c = {}, total = 0;
    count(filtered(dim), dim).forEach(function (x) { c[x.k] = x.n; total += x.n; });
    var picked = filters[dim];
    $(dim + "Sub").textContent = dim === "gap" ? "막대 아래는 늦게 끝난 쪽과 차이" : "빨강은 출하요청일 이후 완료, 노랑은 " + RISK_DAYS + "일 미만";

    draw(id, dim === "gap" ? "기계와 전기 완료일 차이 분포" : "출하 여유 분포", {
        chart: { type: "column" }, legend: { enabled: false },
        xAxis: axis({ categories: bins.map(function (b) { return b.k; }) }),
        yAxis: yAxis(),
        tooltip: tip(function () { return "<b>" + bins[this.point.index].k + "</b><br>호기 <b>" + num(this.y) + "개</b> (" + pct(this.y, total) + "%)"; }),
        plotOptions: { column: { maxPointWidth: 64, groupPadding: .06, pointPadding: .04, borderRadius: 4, borderWidth: 0, cursor: "pointer",
            point: { events: { click: function () { toggle(dim, bins[this.index].k); } } } } },
        series: [ { name: "호기", data: bins.map(function (b) { return { y: c[b.k] || 0, color: tok(picked && picked !== b.k ? "--c-off" : b.color) }; }) } ],
        _labels: true
    });
}

/* ── Highcharts 공통 ── */
function tok(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

/** step : 라벨을 몇 칸마다 하나씩 보일지 (좁은 화면에서 겹치지 않게) */
function axis(o, step) {
    var narrow = window.innerWidth < 768;
    o.lineColor = tok("--rule"); o.tickLength = 0; o.tickInterval = 1;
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
    o.title = { text: null }; o.credits = { enabled: false }; o.accessibility = { enabled: false };
    o.plotOptions.series = { animation: false, states: { inactive: { opacity: 1 }, hover: { brightness: .06 } },
        dataLabels: { enabled: !!o._labels, crop: false, overflow: "allow", style: { color: tok("--ink"), fontSize: "12.5px", fontWeight: "700", textOutline: "none" },
                      formatter: function () { return this.y ? num(this.y) : ""; } } };
    delete o._labels;
    $(id).setAttribute("role", "img");
    $(id).setAttribute("aria-label", label);
    charts[id] = Highcharts.chart(id, o);
}

/* ── 한눈에 보기 ── */
function renderInsights(v) {
    var out = [], done = v.filter(function (r) { return r.DESIGN_DONE; });
    var undone = v.length - done.length;
    if (undone) out.push("설계가 끝나지 않은 호기가 <b>" + num(undone) + "개</b> 있습니다.");

    var per = count(done, "period"), slots = bucketList(gran).length;
    if (per.length > 1) {
        out.push("<b>" + bucketTitle(per[0].k, gran) + "</b>에 가장 많은 <b>" + num(per[0].n) + "개</b>가 완료됐습니다. " + GRAN_NAME[gran] + " 평균 " + (done.length / slots < 10 ? (done.length / slots).toFixed(1) : num(Math.round(done.length / slots))) + "개의 "
            + (per[0].n / (done.length / slots)).toFixed(1) + "배입니다. " + pick("period", per[0].k));
    }
    var both = v.filter(function (r) { return r._gap != null; });
    if (both.length) {
        var m = both.filter(function (r) { return r._gap > 0; }), e = both.filter(function (r) { return r._gap < 0; });
        var mechLate = m.length >= e.length, side = mechLate ? m : e;
        if (side.length) out.push("<b>" + (mechLate ? "기계" : "전기") + "설계</b>가 나중에 끝난 호기가 <b>" + pct(side.length, both.length) + "%</b>입니다. 이 호기들은 "
            + (mechLate ? "전기" : "기계") + "보다 보통 " + num(median(side.map(function (r) { return Math.abs(r._gap); }))) + "일 늦었습니다.");
    }
    var model = count(v, "model");
    if (model.length > 1) out.push("기종은 <b>" + esc(model[0].k) + "</b>가 " + pct(model[0].n, v.length) + "%로 가장 많습니다. " + pick("model", model[0].k));
    var passed = v.filter(function (r) { return r._ship != null && r._ship < 0; }).length;
    if (passed) out.push("출하요청일이 지난 뒤 설계가 끝난 호기가 <b>" + num(passed) + "개</b> 있습니다. " + pick("ship", SHIP_BINS[0].k));
    var late = v.filter(function (r) { return r._late; }).length;
    if (late) out.push("납기일(영업) 이후에 설계가 끝난 호기는 <b>" + num(late) + "개</b>입니다. " + pick("due", "이후 완료"));
    $("insList").innerHTML = out.length ? out.map(function (t) { return "<li>" + t + "</li>"; }).join("") : "<li>요약할 내용이 없습니다.</li>";
}
function pick(dim, k) {
    return "<button type='button' class='dg-link' data-dim='" + dim + "' data-k='" + esc(k) + "'>" + (filters[dim] === k ? "해제" : "이 호기만 보기") + "</button>";
}

/* ── 순위 막대 ── */
function renderRank(id, dim) {
    var base = filtered(dim), list = count(base, dim), top = list.slice(0, RANK_N), picked = filters[dim];
    if (picked && !top.some(function (x) { return x.k === picked; })) {
        var p = list.find(function (x) { return x.k === picked; });
        if (p) top[top.length - 1] = p;
    }
    var max = top.reduce(function (a, x) { return Math.max(a, x.n); }, 1);
    var rest = list.length - top.length;
    var html = top.map(function (x) {
        var name = DIMS[dim].show ? DIMS[dim].show(x.k) : x.k;
        return "<button type='button' class='dg-bar' data-dim='" + dim + "' data-k='" + esc(x.k) + "' aria-pressed='" + (picked === x.k) + "' title='" + esc(name) + "'>" + bar(name, x.n, base.length, max, dim === "mech" || dim === "elec" ? outTag(x.k) : "");
    }).join("");
    if (rest > 0) {
        var n = base.length - top.reduce(function (a, x) { return a + x.n; }, 0);
        html += "<button type='button' class='dg-bar' disabled>" + bar(OTHER + " " + num(rest) + (dim === "site" ? "곳" : dim === "model" ? "종" : "명"), n, base.length, 0);
    }
    $(id).className = "dg-rank" + (picked ? " picked" : "");
    $(id).innerHTML = html || "<p class='dg-none'>해당하는 호기가 없습니다.</p>";
}
/** max 가 0 이면 막대 없이 숫자만 (기타는 합계라 다른 막대와 길이를 비교하지 않는다) */
function bar(name, n, total, max, tag) {
    return "<span class='nm'>" + esc(name) + (tag || "") + "</span><span class='vl'>" + num(n) + "<small>" + pct(n, total) + "%</small></span>"
         + (max ? "<span class='tr' aria-hidden='true'><i style='width:" + (n / max * 100).toFixed(1) + "%'></i></span>" : "") + "</button>";
}

/* ── 담당자 × 기간 ── */
function renderHeat() {
    var span = periodSpan();
    var g = !span || span.e - span.s > 120 ? "month" : span.e - span.s > 13 ? "week" : "day";
    var v = filtered().filter(function (r) { return r.DESIGN_DONE; });
    var cols = bucketList(g), people = count(v, heatBy), top = people.slice(0, HEAT_N), get = DIMS[heatBy].get;
    $("heatSub").textContent = (heatBy === "mech" ? "기계" : "전기") + "설계 담당, 설계완료일 " + GRAN_NAME[g] + "별 호기 수, 진할수록 많음" + (people.length > HEAT_N ? " (많은 순 " + HEAT_N + "명)" : "");
    if (!top.length) { $("heatBox").innerHTML = "<p class='dg-none'>설계가 완료된 호기가 없습니다.</p>"; return; }

    var m = {}, max = 1;
    v.forEach(function (r) {
        var k = get(r) + "|" + bucketKey(r.DESIGN_DONE, g);
        m[k] = (m[k] || 0) + 1;
    });
    top.forEach(function (p) { cols.forEach(function (c) { max = Math.max(max, m[p.k + "|" + c] || 0); }); });
    var dark = document.documentElement.classList.contains("dark"), rgb = tok("--heat");
    $("heatBox").innerHTML = "<table class='dg-heat'><thead><tr><th scope='col'>담당자</th>"
        + cols.map(function (c) { return "<th scope='col'>" + bucketLabel(c, g) + "</th>"; }).join("") + "<th scope='col'>합계</th></tr></thead><tbody>"
        + top.map(function (p) {
            return "<tr><th scope='row'>" + esc(p.k) + outTag(p.k) + "</th>" + cols.map(function (c) {
                var n = m[p.k + "|" + c] || 0, a = n ? .1 + .9 * n / max : 0;
                var ink = !n ? "--ink-3" : !dark && a > .95 ? "--sheet" : "--ink";
                return "<td title='" + esc(p.k) + ", " + bucketTitle(c, g) + ": " + n + "개'><span style='background:rgba(" + rgb + "," + a.toFixed(2) + ");color:var(" + ink + ")'>" + (n || "·") + "</span></td>";
            }).join("") + "<td class='total'>" + num(p.n) + "</td></tr>";
        }).join("") + "</tbody></table>";
}

/* ── 교차 분석 ── */
var CROSS_DIMS = ["model", "gubun", "site", "mech", "elec", "period", "stage", "status", "gap", "ship"];

function crossLabel(d) { return d === "period" ? "설계완료 " + { day: "일자", week: "주", month: "월" }[gran] : DIMS[d].label; }
function crossName(d, k) { return !DIMS[d].show ? k : d === "period" ? bucketLabel(k, gran) : DIMS[d].show(k); }

/** 행이나 열에 놓을 값 목록 [{ k, n }]. 기간·구간은 순서대로, 나머지는 많은 순. 넘치면 기타, 값이 없는 호기는 '없음' 으로 묶는다 */
function crossKeys(v, d, limit) {
    var list = count(v, d), none = v.length - list.reduce(function (a, x) { return a + x.n; }, 0), head = null;
    var bins = d === "gap" ? GAP_BINS : d === "ship" ? SHIP_BINS : null;
    if (bins) list = bins.map(function (b) { return list.find(function (x) { return x.k === b.k; }); }).filter(Boolean);
    if (d === "period") list.sort(function (a, b) { return a.k < b.k ? -1 : 1; });
    if (list.length > limit) {
        var recent = d === "period";                    // 기간은 최근 것을 남기고 앞을 묶는다
        var cut = recent ? list.slice(0, list.length - limit) : list.slice(limit);
        list = recent ? list.slice(-limit) : list.slice(0, limit);
        head = { other: true, name: recent ? "이전" : OTHER + " " + num(cut.length), n: cut.reduce(function (a, x) { return a + x.n; }, 0) };
        if (recent) list.unshift(head); else list.push(head);
    }
    if (none) list.push({ none: true, name: "없음", n: none });
    return list;
}

function renderCross(v) {
    var R = cross.row, C = cross.col, mode = cross.mode;
    [ ["crossRow", R], ["crossCol", C] ].forEach(function (x) {
        $(x[0]).innerHTML = CROSS_DIMS.map(function (d) { return "<option value='" + d + "'" + (d === x[1] ? " selected" : "") + ">" + crossLabel(d) + "</option>"; }).join("");
    });
    $("crossSub").innerHTML = crossLabel(R) + " × " + crossLabel(C) + ", " + { n: "호기 수", row: "행 합계 대비 %", col: "열 합계 대비 %" }[mode] + "<span class='dg-tip'>. 칸을 누르면 그 조합만 봅니다</span>";
    if (!v.length) { $("crossBox").innerHTML = "<p class='dg-none'>해당하는 호기가 없습니다.</p>"; return; }

    var rl = crossKeys(v, R, CROSS_ROWS), cl = crossKeys(v, C, CROSS_COLS);
    function indexer(list, d) {
        var at = {}, other = -1, none = -1;
        list.forEach(function (x, i) { if (x.other) other = i; else if (x.none) none = i; else at[x.k] = i; });
        return function (r) { var k = DIMS[d].get(r); return !k ? none : k in at ? at[k] : other; };
    }
    var ri = indexer(rl, R), ci = indexer(cl, C);
    var m = rl.map(function () { return cl.map(function () { return 0; }); });
    v.forEach(function (r) { m[ri(r)][ci(r)]++; });

    function rate(i, j) { return mode === "row" ? m[i][j] / rl[i].n : mode === "col" ? m[i][j] / cl[j].n : m[i][j]; }
    var max = 0;
    rl.forEach(function (_, i) { cl.forEach(function (_, j) { max = Math.max(max, rate(i, j)); }); });
    var dark = document.documentElement.classList.contains("dark"), rgb = tok("--heat");
    function name(d, x) { return x.name || crossName(d, x.k); }
    function full(d, x) { return x.name || (DIMS[d].show ? DIMS[d].show(x.k) : x.k); }
    function head(d, x, scope) { return "<th scope='" + scope + "' title='" + esc(full(d, x)) + "'><span class='cut'>" + esc(name(d, x)) + (d === "mech" || d === "elec" ? outTag(x.k) : "") + "</span></th>"; }

    $("crossBox").innerHTML = "<table class='dg-heat'><thead><tr><th scope='col'><span class='cut'>" + crossLabel(R) + "</span></th>"
        + cl.map(function (y) { return head(C, y, "col"); }).join("") + "<th scope='col'>합계</th></tr></thead><tbody>"
        + rl.map(function (x, i) {
            return "<tr>" + head(R, x, "row") + cl.map(function (y, j) {
                var n = m[i][j], a = n ? .1 + .9 * rate(i, j) / max : 0;
                var css = "style='background:rgba(" + rgb + "," + a.toFixed(2) + ");color:var(" + (!n ? "--ink-3" : !dark && a > .95 ? "--sheet" : "--ink") + ")'";
                var text = !n ? "·" : mode === "n" ? num(n) : pct(n, mode === "row" ? x.n : y.n) + "%";
                var t = " title='" + esc(full(R, x) + ", " + full(C, y)) + ": " + num(n) + "개'";
                return "<td>" + (n && x.k && y.k ? "<button type='button' data-r='" + esc(x.k) + "' data-c='" + esc(y.k) + "' " + css + t + ">" + text + "</button>" : "<span " + css + t + ">" + text + "</span>") + "</td>";
            }).join("") + "<td class='total'>" + num(x.n) + "</td></tr>";
        }).join("") + "</tbody><tfoot><tr><th scope='row'>합계</th>" + cl.map(function (y) { return "<td>" + num(y.n) + "</td>"; }).join("") + "<td>" + num(v.length) + "</td></tr></tfoot></table>";
}

/** 칸을 누르면 행·열 값을 함께 건다. 이미 그 조합이면 푼다 */
function toggleCross(r, c) {
    if (filters[cross.row] === r && filters[cross.col] === c) { delete filters[cross.row]; delete filters[cross.col]; }
    else { filters[cross.row] = r; filters[cross.col] = c; }
    render();
}

/** 행과 열에 같은 항목을 고르면 서로 바꾼다 */
function setCross(side, d) {
    var other = side === "row" ? "col" : "row";
    if (cross[other] === d) cross[other] = cross[side];
    cross[side] = d;
    renderCross(filtered());
}

/* ── 출하 여유가 짧은 호기 ── */
function isRisk(r) { return r._left != null && r._left < RISK_DAYS; }

function renderRisk(v) {
    var list = v.filter(isRisk).sort(function (a, b) { return a._left - b._left || (a.HOGI < b.HOGI ? -1 : 1); });
    $("riskSub").textContent = "설계완료일(미완료는 오늘)부터 출하요청일까지 " + RISK_DAYS + "일 미만 " + num(list.length) + "개" + (list.length > RISK_N ? ", 짧은 순 " + RISK_N + "개 표시" : "");
    if (!list.length) { $("riskBox").innerHTML = "<p class='dg-none'>✅ 여유가 " + RISK_DAYS + "일 미만인 호기가 없습니다.</p>"; return; }
    $("riskBox").innerHTML = "<div class='dg-scroll' tabindex='0' role='region' aria-labelledby='riskT'><table class='dg-table'><thead><tr>"
        + ["호기번호", "설계현황", "호기상태", "현장명", "기종", "기계 담당", "전기 담당", "설계완료일", "출하요청일"].map(function (t) { return "<th scope='col'>" + t + "</th>"; }).join("")
        + "<th scope='col' class='r'>여유</th></tr></thead><tbody>"
        + list.slice(0, RISK_N).map(function (r) {
            return "<tr><td><a href='/design/list?no=" + encodeURIComponent(r.HOGI) + "' target='_blank' rel='noopener'>" + esc(r.HOGI) + "</a></td><td>" + badge(r.STAGE) + "</td><td>" + badge(r.STATUS) + "</td>"
                 + "<td class='site' title='" + esc(r.SITE_NM) + "'>" + esc(r.SITE_NM) + "</td><td>" + esc(r.MODEL || "-") + "</td><td>" + esc(r.MECH_NM || "-") + outTag(r.MECH_NM) + "</td><td>" + esc(r.ELEC_NM || "-") + outTag(r.ELEC_NM) + "</td>"
                 + "<td>" + fmtDate(r.DESIGN_DONE) + "</td><td>" + fmtDate(r.SHIP_DT) + "</td>"
                 + "<td class='r'><span class='dl-badge " + (r._left < 0 ? "stop" : "wait") + "'>" + (r._left < 0 ? num(-r._left) + "일 지남" : r._left + "일") + "</span></td></tr>";
        }).join("") + "</tbody></table></div>";
}

/* =========================================================
   이미지 저장 (PNG)
     Highcharts 의 PNG 내보내기는 외부 서버를 쓰므로 사내망에서 안 된다. 화면에 그려진 요소의
     위치·색·글자를 읽어 canvas 에 옮겨 그린다. 스크롤로 가려진 행도 모두 펼쳐서 담는다.
   ========================================================= */

var IMG_SKIP = ".dg-tools, .dg-link, #clearBtn, footer, [hidden]";   // 이미지에 넣지 않는 버튼류
var IMG_MAX = 16000;                                                  // 브라우저 canvas 한 변의 한계보다 조금 작게

/** 요소를 펼친 상태로 읽어 그리기 목록을 만든다 (읽는 동안만 화면을 바꾸고 바로 되돌린다) */
function capture(root) {
    var scrolls = Array.prototype.map.call(document.querySelectorAll(".dg-scroll"), function (e) { return { e: e, x: e.scrollLeft, y: e.scrollTop }; });
    var pageY = window.scrollY, oldStyle = root.getAttribute("style");
    document.documentElement.classList.add("dg-capture");
    try {
        var need = root.getBoundingClientRect().width;
        root.querySelectorAll(".dg-scroll > table").forEach(function (t) {
            need = Math.max(need, t.getBoundingClientRect().right - root.getBoundingClientRect().left + 42);
        });
        root.style.width = Math.ceil(need) + "px";
        var o = root.getBoundingClientRect(), out = [], bottom = 0;
        read(root, o, out);
        out.forEach(function (d) { bottom = Math.max(bottom, d.y + (d.h || 0)); });
        return { list: out, w: Math.ceil(o.width), h: Math.ceil(bottom) };
    } finally {
        if (oldStyle == null) root.removeAttribute("style"); else root.setAttribute("style", oldStyle);
        document.documentElement.classList.remove("dg-capture");
        scrolls.forEach(function (s) { s.e.scrollLeft = s.x; s.e.scrollTop = s.y; });
        window.scrollTo(0, pageY);
    }
}

function read(el, o, out) {
    if (el.matches(IMG_SKIP)) return;
    var cs = getComputedStyle(el), b = el.getBoundingClientRect();
    if (cs.display === "none" || cs.visibility === "hidden") return;
    if (el.classList.contains("dg-chart")) {
        var svg = el.querySelector("svg"), s = svg.getBoundingClientRect();
        out.push({ svg: new XMLSerializer().serializeToString(svg), x: s.left - o.left, y: s.top - o.top, w: s.width, h: s.height });
        return;
    }
    var side = ["Top", "Right", "Bottom", "Left"].map(function (n) { return { w: parseFloat(cs["border" + n + "Width"]), c: cs["border" + n + "Color"] }; });
    out.push({
        box: true, x: b.left - o.left, y: b.top - o.top, w: b.width, h: b.height, fill: cs.backgroundColor, side: side,
        r: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(function (v) { return Math.min(parseFloat(v) || 0, b.width / 2, b.height / 2); })
    });
    el.childNodes.forEach(function (n) {
        if (n.nodeType === 1) read(n, o, out);
        else if (n.nodeType === 3 && n.nodeValue.trim()) readText(n, cs, el, o, out);
    });
}

/** 글자를 화면의 줄 단위로 나눠 담는다 */
function readText(node, cs, el, o, out) {
    var range = document.createRange(), lines = [], text = node.nodeValue;
    range.selectNodeContents(node);
    if (range.getClientRects().length === 1) {
        lines.push({ t: text.replace(/\s+/g, " "), b: range.getBoundingClientRect() });
    } else {
        for (var i = 0; i < text.length; i++) {
            range.setStart(node, i); range.setEnd(node, i + 1);
            var b = range.getClientRects()[0], last = lines[lines.length - 1];
            if (!b || !b.width) { if (last && !/\s/.test(text[i])) last.t += text[i]; continue; }   // 이모지처럼 두 글자로 된 문자의 뒷부분
            if (last && Math.abs(last.b.top - b.top) < 3) last.t += text[i];
            else lines.push({ t: text[i], b: b });
        }
    }
    var cut = cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth ? el.getBoundingClientRect().right - parseFloat(cs.paddingRight) : 0;
    lines.forEach(function (l) {
        out.push({ text: l.t, x: l.b.left - o.left, y: l.b.top - o.top, h: l.b.height, w: l.b.width, color: cs.color, spacing: cs.letterSpacing,
                   font: cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily, max: cut ? cut - l.b.left : 0 });
    });
}

function loadSvg(d) {
    return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () { d.img = img; resolve(); };
        img.onerror = function () { reject(new Error("그래프를 이미지로 바꾸지 못했습니다.")); };
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(d.svg);
    });
}

/** "700 28px Pretendard" 에서 글자 크기만 */
function cssSize(font) { return (/([\d.]+)px/.exec(font) || ["", "13"])[1]; }

function paint(ctx, d) {
    if (d.img) { ctx.drawImage(d.img, d.x, d.y, d.w, d.h); return; }
    if (d.box) {
        if (!/, 0\)$/.test(d.fill)) { ctx.fillStyle = d.fill; ctx.beginPath(); ctx.roundRect(d.x, d.y, d.w, d.h, d.r); ctx.fill(); }
        var s = d.side;
        if (s.every(function (x) { return x.w && x.w === s[0].w; })) {
            ctx.strokeStyle = s[0].c; ctx.lineWidth = s[0].w;
            ctx.beginPath(); ctx.roundRect(d.x + s[0].w / 2, d.y + s[0].w / 2, d.w - s[0].w, d.h - s[0].w, d.r); ctx.stroke();
        } else {
            [ [d.x, d.y, d.w, s[0].w], [d.x + d.w - s[1].w, d.y, s[1].w, d.h], [d.x, d.y + d.h - s[2].w, d.w, s[2].w], [d.x, d.y, s[3].w, d.h] ].forEach(function (q, i) {
                if (s[i].w) { ctx.fillStyle = s[i].c; ctx.fillRect(q[0], q[1], q[2], q[3]); }
            });
        }
        return;
    }
    ctx.font = d.font; ctx.fillStyle = d.color; ctx.letterSpacing = d.spacing === "normal" ? "0px" : d.spacing;
    var t = d.text;
    if (d.max) {
        if (ctx.measureText(t).width > d.max) { while (t.length > 1 && ctx.measureText(t + "…").width > d.max) t = t.slice(0, -1); t += "…"; }
    } else {
        // 줄 앞뒤 공백은 화면에서 접혔을 수 있으므로 실제 폭에 가장 가까운 쪽을 쓴다
        t = [t, t.trimStart(), t.trimEnd(), t.trim()].sort(function (a, b) { return Math.abs(ctx.measureText(a).width - d.w) - Math.abs(ctx.measureText(b).width - d.w); })[0];
        // 화면의 고정폭 숫자는 canvas 에서 지정할 수 없어, 글자 사이를 조금씩 조절해 화면과 같은 폭으로 맞춘다
        var gap = (d.w - ctx.measureText(t).width) / t.length;
        if (Math.abs(gap) < parseFloat(cssSize(d.font)) * .15) ctx.letterSpacing = ((parseFloat(ctx.letterSpacing) || 0) + gap).toFixed(3) + "px";
    }
    var fm = ctx.measureText(t);
    ctx.fillText(t, d.x, d.y + (d.h - fm.fontBoundingBoxAscent - fm.fontBoundingBoxDescent) / 2 + fm.fontBoundingBoxAscent);
}

/** root 를 PNG 로 저장. head 가 있으면 [제목, 설명...] 을 위에 적는다 */
function saveImage(root, name, head) {
    Object.keys(charts).forEach(function (id) { charts[id].tooltip.hide(0); });
    var c = capture(root), P = head ? 24 : 0, top = head ? P + 28 + (head.length - 1) * 20 + 14 : 0;
    var W = c.w + P * 2, H = top + c.h + (P || 24);
    return Promise.all(c.list.filter(function (d) { return d.svg; }).map(loadSvg)).then(function () {
        var scale = Math.min(2, IMG_MAX / W, IMG_MAX / H);
        var cv = document.createElement("canvas"), ctx = cv.getContext("2d");
        cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
        ctx.scale(scale, scale);
        ctx.fillStyle = tok("--paper"); ctx.fillRect(0, 0, W, H);
        (head || []).forEach(function (t, i) {
            ctx.font = (i ? "500 13px " : "700 19px ") + FONT; ctx.fillStyle = tok(i ? "--ink-2" : "--ink");
            ctx.textBaseline = "top"; ctx.fillText(t, P, i ? P + 8 + i * 20 : P, c.w);
        });
        ctx.textBaseline = "alphabetic";
        ctx.translate(P, top);
        c.list.forEach(function (d) { paint(ctx, d); });
        return new Promise(function (resolve, reject) {
            cv.toBlob(function (blob) {
                if (!blob) { reject(new Error("PNG 파일을 만들지 못했습니다.")); return; }
                var a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = "설계리스트분석_" + name.replace(/[\\/:*?"<>|\s]+/g, "_") + "_" + stamp() + ".png";
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
                resolve();
            }, "image/png");
        });
    });
}

function stamp() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, "0"); };
    return ymd(d) + "_" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

/** 걸러 보기 상태를 글로 : '402개 중 154개, 기종 GTSS' */
function filterText() {
    var keys = Object.keys(filters);
    return keys.length ? [num(rows.length) + "개 중 " + num(filtered().length) + "개"].concat(keys.map(function (k) {
        return DIMS[k].label + " " + (DIMS[k].show ? DIMS[k].show(filters[k]) : filters[k]);
    })).join(", ") : "";
}

function runSave(btn, job, okText) {
    btn.disabled = true;
    // 버튼이 눌린 모습을 먼저 보여준 뒤 시작한다
    new Promise(function (r) { setTimeout(r, 30); }).then(job)
        .then(function () { toast(okText); })
        .catch(function (e) { toast(e.message || String(e), true); })
        .then(function () { btn.disabled = false; });
}

function toast(msg, isError) {
    var old = document.querySelector(".dg-toast");
    if (old) old.remove();
    var t = document.createElement("div");
    t.className = "dg-toast" + (isError ? " error" : "");
    t.setAttribute("role", isError ? "alert" : "status");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, isError ? 6000 : 3000);
}

/** 카드마다 저장 버튼을 단다 */
function addSaveButtons() {
    document.querySelectorAll("#dgBody section.dg-card").forEach(function (card) {
        var head = card.querySelector(".dg-head"), title = head.querySelector("h3").textContent, tools = head.querySelector(".dg-tools");
        if (!tools) { tools = document.createElement("div"); tools.className = "dg-tools"; head.appendChild(tools); }
        var b = document.createElement("button");
        b.type = "button"; b.className = "dg-btn dg-dl"; b.title = "이미지로 저장 (PNG)";
        b.setAttribute("aria-label", title + " 이미지로 저장");
        b.innerHTML = $("saveAllBtn").querySelector("svg").outerHTML;
        b.addEventListener("click", function () {
            runSave(b, function () { return saveImage(card, title, [$("ctxTitle").textContent, contextText(), filterText()].filter(Boolean)); }, "'" + title + "' 이미지를 저장했습니다");
        });
        tools.appendChild(b);
    });
}

/* =========================================================
   유틸
   ========================================================= */

function outTag(name) { return outNames.has(name) ? " <em class='dl-out'>외주</em>" : ""; }
function badge(v) {
    var b = BADGES[v];
    return v ? "<span class='dl-badge " + (b ? b.cls : "") + "'>" + (b ? "<i aria-hidden='true'>" + b.icon + "</i>" : "") + esc(v) + "</span>" : "-";
}
function num(n) { return n.toLocaleString("ko-KR"); }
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
    var b = e.target.closest("[data-dim]");
    if (!b) return;
    var dim = b.dataset.dim, k = b.dataset.k, box = b.closest(".dg-rank");
    toggle(dim, k);
    if (box) Array.prototype.forEach.call(box.querySelectorAll("[data-k]"), function (x) { if (x.dataset.k === k) x.focus({ preventScroll: true }); });   // 다시 그려도 포커스 유지
});
$("crossBox").addEventListener("click", function (e) {
    var b = e.target.closest("[data-r]");
    if (!b) return;
    var r = b.dataset.r, c = b.dataset.c;
    toggleCross(r, c);
    $("crossBox").querySelectorAll("[data-r]").forEach(function (x) { if (x.dataset.r === r && x.dataset.c === c) x.focus({ preventScroll: true }); });
});
$("crossRow").addEventListener("change", function () { setCross("row", this.value); });
$("crossCol").addEventListener("change", function () { setCross("col", this.value); });
$("crossSwap").addEventListener("click", function () { setCross("row", cross.col); });
document.querySelectorAll("input[name=cross]").forEach(function (r) {
    r.addEventListener("change", function () { cross.mode = this.value; renderCross(filtered()); });
});
$("saveAllBtn").addEventListener("click", function () {
    $("saveAllText").textContent = "만드는 중";
    runSave(this, function () {
        return saveImage(document.querySelector("main"), "전체").finally(function () { $("saveAllText").textContent = "전체 이미지 저장"; });
    }, "화면 전체를 이미지로 저장했습니다");
});
addSaveButtons();
$("clearBtn").addEventListener("click", function () { filters = {}; render(); });
document.querySelectorAll("input[name=gran]").forEach(function (r) {
    r.addEventListener("change", function () { gran = this.value; delete filters.period; render(); });
});
document.querySelectorAll("input[name=stack]").forEach(function (r) {
    r.addEventListener("change", function () { stackBy = this.value; renderTrend(); });
});
document.querySelectorAll("input[name=heat]").forEach(function (r) {
    r.addEventListener("change", function () { heatBy = this.value; renderHeat(); });
});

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

/* ── 사이드바 : 설계리스트 메뉴를 현재 메뉴로 표시 ── */
document.querySelectorAll('#sidebar .sb-link').forEach(function (a) { a.classList.remove('active'); });
var navLink = document.querySelector('#sidebar a[href="/design/list"]');
if (navLink) navLink.classList.add('active');

load();
