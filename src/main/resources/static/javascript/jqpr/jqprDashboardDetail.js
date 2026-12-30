/* 설계부서 JQPR 상세 현황 - 실무자용 (templates/thymeleaf/jqpr/jqprDashboardDetail.html) */
(function () {
    var URL_SEARCH = "/jqpr/design/search";
    var FIRST_YEAR = 2023;
    var PAGE_SIZE = 15;
    var CAUSE_MAX = 6;

    /** 표시 순서와 색은 고정. key 는 JqprDTO 의 {key}Cost / {key}Rate */
    var TEAMS = [
        { key: "mechTeam", nm: "기계설계팀", color: "--t-mech" },
        { key: "elecTeam", nm: "전기설계팀", color: "--t-elec" },
        { key: "siTeam",   nm: "SI팀",       color: "--t-si" },
        { key: "dxTeam",   nm: "설계DX팀",   color: "--t-dx" },
        { key: "mgmtTeam", nm: "양산관리팀", color: "--t-mgmt" }
    ];
    /** 상태 선택. 기본값은 종결완료 */
    var STATES = [ { key: "done", nm: "종결완료" }, { key: "open", nm: "미종결" }, { key: "all", nm: "전체" } ];
    /** v: 정렬에 쓰는 값 (없으면 r[k]) */
    var COLUMNS = [
        { k: "stage",       t: "진행 단계", num: true, left: true, v: function (r) { return STAGES.indexOf(flow(r).stage) * 2 + (isDone(r) ? 1 : 0); } },
        { k: "jqprNo",      t: "JQPR / 관리번호" },
        { k: "creDate",     t: "작성일" },
        { k: "projectName", t: "프로젝트 / 호기" },
        { k: "problemName", t: "문제점 / 원인" },
        { k: "handler",     t: "처리 담당자", v: function (r) { return flow(r).who; } },
        { k: "days",        t: "경과일", num: true, v: function (r) { var d = flow(r).days; return d === null ? -1 : d; } },
        { k: "actions",     t: "대책 진행", num: true, v: function (r) { return r.actions.length ? flow(r).acted / r.actions.length : -1; } },
        { k: "designDept",  t: "부담부서" },
        { k: "failCost",    t: "총비용", num: true },
        { k: "share",       t: "부담금액", num: true, v: function (r) { return share(r); } }
    ];

    /* 진행 단계 : 작성 → 접수 → BOM 반영 → 재발방지 대책서 → 종결. s: 막대 아래 이름, say: 현재 단계 문구 */
    var STAGE = {
        write: { nm: "JQPR 작성", s: "작성", say: "JQPR 작성 중" },
        recv:  { nm: "접수", s: "접수", say: "접수 단계" },
        bom:   { nm: "BOM 반영", s: "BOM", say: "BOM 반영 중" },
        act:   { nm: "재발방지 대책서", s: "대책서", say: "대책서 작성 중" },
        end:   { nm: "종결", s: "종결", say: "종결 대기" }
    };
    var STAGES = Object.keys(STAGE);
    var DOT = { done: "완료", now: "진행 중", wait: "미착수", skip: "해당 없음" };
    /** BOM 상태 코드 (ZQMT007.BOM_STAT). st: 단계 표시, who: 처리 주체 */
    var BOM = {
        "A":   { nm: "품질 BOM", st: "now", who: "품질 담당" },
        "B":   { nm: "설계 BOM", st: "now", who: "기계·전기설계 담당" },
        "B-1": { nm: "기계설계 BOM", st: "now", who: "기계설계 담당" },
        "B-2": { nm: "전기설계 BOM", st: "now", who: "전기설계 담당" },
        "C":   { nm: "BOM 완료", st: "done" },
        "D":   { nm: "BOM 불필요", st: "skip" },
        "E":   { nm: "미출하/오출하", st: "now", who: "출하 담당" },
        "F":   { nm: "대책검토중", st: "wait", who: "설계 담당" }
    };
    /** 진행현황 코드 (ZQMT007.PROG_STAT) */
    var PROG = { A: "자재번호 요청중", B: "단가 요청중", C: "견적서 요청중", D: "재발방지 대책서 요청중", E: "자재반납 요청중", F: "대책 회신 대기중", G: "원인규명중" };

    var el = function (id) { return document.getElementById(id); };
    var cache = {};                 // 연도 -> { rows, today }
    var seq = 0;                    // 마지막 조회만 화면에 반영
    var chart = null;
    var viewRows = [];              // 현재 목록 (정렬까지 끝난 것)
    var st = { year: 0, month: 0, team: "", metric: "cost", cause: null, word: "", state: "done", list: null, stage: "", sort: "share", desc: true, page: 0 };

    /* ── 계산 ── */
    function share(r) { return st.team ? r[st.team + "Cost"] : r.designCost; }
    /** 부담 미정인 건은 대책을 요청받은 팀의 건으로 본다 */
    function inTeam(r) { return !st.team || r[st.team + "Rate"] > 0 || (r.requestTeams || "").split(", ").indexOf(teamName()) >= 0; }
    function sum(list, f) { return list.reduce(function (a, r) { return a + f(r); }, 0); }
    function monthOf(r) { return Number(r.creDate.slice(4, 6)); }
    function isDone(r) { return r.status === "종결완료"; }
    function inState(r) { return st.state === "all" || (st.state === "done") === isDone(r); }
    function inMonth(r) { return !st.month || monthOf(r) === st.month; }
    function periodRows() {
        return cache[st.year].rows.filter(function (r) { return inState(r) && inTeam(r) && inMonth(r); });
    }
    /** 목록 전용 상태 필터. st.list 가 null 이면 위쪽 상태 선택을 따른다. 값: all / done / open / "s:" + 상태명 */
    function matchList(r, key) {
        return key === "all" || (key === "done" ? isDone(r) : key === "open" ? !isDone(r) : r.status === key.slice(2));
    }
    function listName() {
        var key = st.list || st.state, s = STATES.find(function (x) { return x.key === key; });
        return s ? s.nm : key.slice(2);
    }
    function stateName() { return STATES.find(function (s) { return s.key === st.state; }).nm; }
    function teamName() {
        var t = TEAMS.find(function (x) { return x.key === st.team; });
        return t ? t.nm : "설계부서 전체";
    }
    function periodName() { return st.year + "년" + (st.month ? " " + st.month + "월" : ""); }

    /* ── 진행 단계 ── */
    /**
     * 현재 단계와 처리 담당자. 한 번 계산하면 r.flow 에 남긴다.
     * 대책완료 이후에는 작성되지 않은 대책 행이 남아 있어도 JQPR 상태를 따른다 (종결 건에도 그런 행이 있다)
     */
    function flow(r) {
        if (r.flow) return r.flow;
        var bom = BOM[r.bomStatus] || { nm: "", st: "wait" }, closed = isDone(r), waiting = r.status === "접수완료";
        var open = r.actions.filter(function (a) { return !a.doneDate; }), last = open[open.length - 1];
        var act = !waiting ? (r.actions.length || closed ? "done" : "wait") : open.length ? "now" : r.actions.length ? "done" : "wait";
        var f = { bom: bom, prog: PROG[r.progStatus] || "", acted: r.actions.length - open.length, both: false, closing: false, sub: "" };

        if (closed) { f.stage = "end"; f.who = r.closer || "품질 담당"; f.note = "종결"; }
        else if (!r.receptDate) { f.stage = "write"; f.who = r.creator || "현장 작성자"; f.note = "작성, 결재"; }
        else if (bom.st === "now" || (bom.nm && bom.st === "wait" && act === "done")) {
            f.stage = "bom"; f.who = bom.who; f.note = f.prog || "BOM 반영"; f.sub = bom.nm;
            f.both = act === "now";
        }
        else if (act === "now") { f.stage = "act"; f.who = last.writer || "대책 작성자"; f.note = [last.dept, f.prog || "대책 작성"].filter(Boolean).join(" · "); f.sub = bom.st === "wait" ? bom.nm : ""; }
        else if (act === "done") { f.stage = "end"; f.closing = true; f.who = "품질 담당"; f.note = "종결 처리 대기"; f.sub = "종결 처리 대기"; }
        else if (r.progStatus === "E") { f.stage = "recv"; f.who = r.creator || "현장 작성자"; f.note = f.prog; f.sub = f.prog; }
        else { f.stage = "recv"; f.who = r.receiver || "접수 담당"; f.note = f.prog || "접수"; }

        if (f.both) f.more = "대책서: " + (last.writer || "미지정") + (last.dept ? " (" + last.dept + ")" : "");
        f.stages = f.both ? ["bom", "act"] : [f.stage];
        var at = STAGES.indexOf(f.stage);
        f.dots = {
            write: at > 0 ? "done" : "now",
            recv:  at > 1 ? "done" : at === 1 ? "now" : "wait",
            bom:   closed && bom.st === "now" ? "wait" : f.stage === "bom" ? "now" : bom.st,
            act:   act,
            end:   closed ? "done" : f.closing ? "now" : "wait"
        };
        // 종결 건은 접수부터 종결까지 걸린 날, 그 외는 접수 후 지난 날
        var to = closed ? r.finishDate : cache[st.year].today.replace(/-/g, "");
        f.days = r.receptDate && to ? Math.max(0, Math.round((toTime(to) - toTime(r.receptDate)) / 864e5)) : null;
        return (r.flow = f);
    }
    function toTime(d) { return Date.UTC(d.slice(0, 4), d.slice(4, 6) - 1, d.slice(6)); }
    /** 현재 단계를 한 문구로 */
    function stageSay(r) {
        var f = flow(r);
        return isDone(r) ? "종결 완료" : f.both ? "BOM 반영, 대책서 작성 중" : STAGE[f.stage].say;
    }
    /** 현재 단계 문구에 이미 있는 말은 빼고 덧붙일 내용만 */
    function stageNote(f) { return f.closing ? "" : f.sub; }
    /** 목록의 진행 단계 칸. 종결 건은 막대 없이 상태만 두고, 거치지 않은 단계가 있으면 적는다 */
    function stageCell(r) {
        var f = flow(r), note = stageNote(f);
        if (isDone(r)) {
            return pill(r) + STAGES.filter(function (k) { return f.dots[k] !== "done"; }).map(function (k) {
                return "<div class='dim'>" + STAGE[k].nm + " " + DOT[f.dots[k]] + "</div>";
            }).join("");
        }
        return "<div class='jq-stg'><b>" + stageSay(r) + "</b>" + pill(r) + "</div>" + steps(r) + (note ? "<div class='dim'>" + esc(note) + "</div>" : "");
    }
    function steps(r) {
        var f = flow(r);
        return "<div class='jq-steps' role='img' aria-label='" + STAGES.map(function (k) { return STAGE[k].nm + " " + DOT[f.dots[k]]; }).join(", ") + "'>"
             + STAGES.map(function (k) { return "<i class='" + f.dots[k] + "' title='" + STAGE[k].nm + ": " + DOT[f.dots[k]] + "'>" + STAGE[k].s + "</i>"; }).join("") + "</div>";
    }
    function daysText(r) {
        var f = flow(r);
        if (f.days === null) return "-";
        if (isDone(r)) return "<span class='jq-days'>" + num(f.days) + "일 소요</span>";
        return "<span class='jq-days" + (f.days >= 7 ? " late" : f.days >= 3 ? " slow" : "") + "'>D+" + num(f.days) + "</span>";
    }

    /* ── 조회 ── */
    function fetchYear(year) {
        if (cache[year]) return Promise.resolve(cache[year]);
        return fetch(URL_SEARCH + "?year=" + year, { headers: { "Accept": "application/json" } }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (json) {
                if (!res.ok || !json.rows) throw new Error(json.error || "서버 응답이 올바르지 않습니다. (HTTP " + res.status + ")");
                json.at = new Date();                // 상단 "실시간" 표시에 쓰는 조회 시각
                return (cache[year] = json);
            });
        });
    }

    function load() {
        var my = ++seq, year = st.year;
        saveUrl();
        if (!cache[year]) showState("<span class='jq-spin' aria-hidden='true'></span><br><b>" + year + "년 JQPR을 조회하고 있습니다</b>");
        fetchYear(year).then(function () {
            if (my !== seq) return;
            el("stateBox").hidden = true;
            el("dash").hidden = false;
            var at = cache[year].at;
            el("live").hidden = false;
            el("liveText").innerHTML = "실시간<span class='tm2'> · " + [at.getHours(), at.getMinutes()].map(function (v) { return String(v).padStart(2, "0"); }).join(":") + " 조회</span>";
            render();
            // 전년 비교 자료는 화면을 먼저 보여준 뒤 이어서 받는다
            fetchYear(year - 1).then(function () { if (my === seq) renderCompare(periodRows()); })
                .catch(function () { if (my === seq) el("heroCmp").textContent = "전년 자료를 불러오지 못했습니다"; });
        }).catch(function (e) {
            if (my !== seq) return;
            showState("<b>JQPR을 조회하지 못했습니다</b><p>" + esc(e.message) + "</p><button type='button' class='jq-ctl' id='btnRetry'>다시 조회</button>");
            el("btnRetry").onclick = load;
        });
    }
    function showState(html) {
        el("dash").hidden = el("live").hidden = true; el("btnCsv").disabled = true;
        el("stateBox").hidden = false; el("stateBox").innerHTML = html;
    }
    function saveUrl() {
        var q = new URLSearchParams({ year: st.year });
        if (st.month) q.set("month", st.month);
        if (st.team) q.set("team", st.team);
        el("toSummary").href = "/jqpr/design?" + q;             // 요약 화면은 상태 조건이 없다
        if (st.state !== "done") q.set("state", st.state);
        history.replaceState(null, "", location.pathname + "?" + q);
    }

    /* ── 표시 ── */
    function render() {
        var rows = periodRows();
        syncControls();
        renderSummary(rows); renderCompare(rows); renderChart(); renderTeams(); renderCauses(rows); renderTop(rows); renderList();
    }

    function syncControls() {
        el("fMonth").value = st.month;
        press("fTeam", "team", st.team);
        press("fMetric", "metric", st.metric);
        // 상태별 건수는 선택한 기간과 부서 기준
        var data = cache[st.year], rows = data ? data.rows.filter(function (r) { return inTeam(r) && inMonth(r); }) : [], done = rows.filter(isDone).length;
        var count = { done: done, open: rows.length - done, all: rows.length };
        el("fState").innerHTML = STATES.map(function (s) {
            return "<button type='button' data-state='" + s.key + "' aria-pressed='" + (st.state === s.key) + "'>" + s.nm + (data ? "<span>" + num(count[s.key]) + "</span>" : "") + "</button>";
        }).join("");
    }
    function press(id, attr, value) {
        Array.prototype.forEach.call(el(id).querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.dataset[attr] === value)); });
    }

    function renderSummary(rows) {
        var fixed = rows.filter(function (r) { return !r.requestTeams; }).length;      // 부담이 정해진 건수
        var cost = sum(rows, share), total = sum(rows, function (r) { return Number(r.failCost); });
        var every = cache[st.year].rows.filter(function (r) { return inTeam(r) && inMonth(r); }), done = every.filter(isDone).length;
        el("heroCap").innerHTML = periodName() + " " + teamName() + " 부담금액<span>" + (st.state === "all" ? "미종결 포함" : stateName()) + "</span>";
        el("heroAmt").innerHTML = bigWon(cost);
        el("facts").innerHTML =
              fact("JQPR 건수", num(rows.length) + "<small>건</small>", st.month ? "" : "월평균 " + num(Math.round(rows.length / monthsPassed())) + "건")
            + fact("건당 평균 부담", fixed ? shortWon(cost / fixed) : "-", fixed < rows.length ? "부담 미정 " + num(rows.length - fixed) + "건 제외" : "")
            + fact("해당 건 총비용", shortWon(total), "타 부서, 협력사 부담 포함")
            + fact("종결률", pct(done, every.length) + "<span class='jq-meter' aria-hidden='true'><i style='width:" + (every.length ? done / every.length * 100 : 0) + "%'></i></span>", num(every.length) + "건 중 " + num(done) + "건 종결");
    }
    function fact(t, v, note) { return "<div><dt>" + t + "</dt><dd>" + v + (note ? "<span class='note'>" + note + "</span>" : "") + "</dd></div>"; }
    function monthsPassed() {
        var today = cache[st.year].today;
        return today.slice(0, 4) === String(st.year) ? Number(today.slice(5, 7)) : 12;
    }

    /** 전년 같은 기간 대비. 올해는 오늘 날짜까지만 잘라 비교한다 */
    function renderCompare(rows) {
        var prev = cache[st.year - 1], box = el("heroCmp");
        if (st.state === "open") { box.textContent = "미종결 건은 처리 중이라 전년과 비교하지 않습니다"; return; }
        if (!prev) { box.textContent = "전년 자료를 불러오는 중"; return; }
        var today = cache[st.year].today, limit = today.slice(0, 4) === String(st.year) ? today.slice(5).replace("-", "") : "1231";
        var before = sum(prev.rows.filter(function (r) {
            return inState(r) && inTeam(r) && inMonth(r) && r.creDate.slice(4) <= limit;
        }), share), now = sum(rows, share);
        if (!before) { box.textContent = "전년 같은 기간에는 부담금액이 없습니다"; return; }
        var diff = now - before, label = "전년 같은 기간(" + shortWon(before) + ") 대비 ";
        box.innerHTML = label + (diff === 0 ? "변동 없음" : "<b>" + (diff > 0 ? "▲ " : "▼ ") + (Math.abs(diff) / before * 100).toFixed(1) + "%</b>");
    }

    function renderChart() {
        var rows = cache[st.year].rows.filter(function (r) { return inState(r) && inTeam(r); }), isCost = st.metric === "cost";
        var months = [], series;
        for (var m = 1; m <= 12; m++) months.push(m);
        function byMonth(f) {
            var out = months.map(function () { return 0; });
            rows.forEach(function (r) { out[monthOf(r) - 1] += f(r); });
            return out.map(function (v, i) { return { y: v, opacity: st.month && st.month !== i + 1 ? .3 : 1 }; });
        }
        if (isCost) {
            series = TEAMS.filter(function (t) { return !st.team || t.key === st.team; }).map(function (t) {
                return { name: t.nm, color: css(t.color), data: byMonth(function (r) { return r[t.key + "Cost"]; }) };
            });
        } else {
            series = [ { name: "JQPR 건수", color: css("--ink-3"), data: byMonth(function () { return 1; }) } ];
        }
        el("legend").innerHTML = isCost ? series.map(function (s) { return "<span><i style='background:" + s.color + "'></i>" + s.name + "</span>"; }).join("") : "";

        if (chart) chart.destroy();
        chart = Highcharts.chart("chart", {
            chart: { type: "column", backgroundColor: "transparent", style: { fontFamily: "inherit" }, animation: false, spacing: [14, 10, 8, 6] },
            title: { text: null }, credits: { enabled: false }, legend: { enabled: false },
            accessibility: { description: st.year + "년 " + teamName() + " 월별 " + (isCost ? "부담금액" : "건수") },
            xAxis: { categories: months.map(function (x) { return x + "월"; }), lineColor: css("--rule"), tickLength: 0,
                     labels: { style: { color: css("--ink-2"), fontSize: "12.5px" } } },
            yAxis: { title: { text: null }, gridLineColor: css("--rule-soft"), allowDecimals: false, reversedStacks: false,
                     labels: { style: { color: css("--ink-3"), fontSize: "12px" }, formatter: function () { return isCost ? (this.value ? num(this.value / 10000) + "만" : "0") : this.value; } },
                     stackLabels: { enabled: true, crop: false, overflow: "allow", allowOverlap: true,
                         style: { color: css("--ink-2"), fontSize: "11.5px", fontWeight: "600", textOutline: "none" },
                         formatter: function () { return !this.total ? "" : isCost ? num(Math.round(this.total / 10000)) : this.total; } } },
            tooltip: { shared: true, useHTML: true, backgroundColor: css("--sheet"), borderColor: css("--rule"), borderRadius: 8, style: { color: css("--ink"), fontSize: "13px" },
                formatter: function () {
                    var total = sum(this.points, function (p) { return p.y; }), unit = isCost ? "원" : "건";
                    return "<b>" + st.year + "년 " + this.points[0].key + " · " + num(total) + unit + "</b>" + (this.points.length > 1 ? this.points.filter(function (p) { return p.y; }).map(function (p) {
                        return "<br><span class='jq-dot' style='background:" + p.series.color + "'></span> " + p.series.name + " " + num(p.y) + "원";
                    }).join("") : "");
                } },
            plotOptions: { column: { stacking: "normal", maxPointWidth: 34, borderWidth: 1, borderColor: css("--sheet"), borderRadius: 4, cursor: "pointer", animation: false,
                states: { inactive: { opacity: 1 } },
                point: { events: { click: function () { setMonth(st.month === this.x + 1 ? 0 : this.x + 1); } } } } },
            series: series
        });
    }

    /** 팀별 막대는 팀 필터와 관계없이 다섯 팀을 모두 보여준다 */
    function renderTeams() {
        var rows = cache[st.year].rows.filter(function (r) { return inState(r) && inMonth(r); });
        var list = TEAMS.map(function (t) {
            return { t: t, v: sum(rows, function (r) { return r[t.key + "Cost"]; }), n: rows.filter(function (r) { return r[t.key + "Rate"] > 0; }).length };
        }).sort(function (a, b) { return b.v - a.v; });
        var max = list[0].v, all = sum(list, function (x) { return x.v; });
        el("teamBars").innerHTML = list.map(function (x) {
            return bar("data-team='" + x.t.key + "'", st.team === x.t.key, x.t.nm, x.v, max, num(x.n) + "건 · " + pct(x.v, all), "var(" + x.t.color + ")");
        }).join("");
    }

    function causes(rows) {
        var map = new Map();
        rows.forEach(function (r) {
            var k = r.problemCause || "미입력", o = map.get(k) || { nm: k, v: 0, n: 0 };
            o.v += share(r); o.n++; map.set(k, o);
        });
        return Array.from(map.values()).sort(function (a, b) { return b.v - a.v || b.n - a.n; });
    }
    function renderCauses(rows) {
        var list = causes(rows), max = list.length ? list[0].v : 0, all = sum(rows, share), rest = list.slice(CAUSE_MAX);
        el("causeBars").innerHTML = list.slice(0, CAUSE_MAX).map(function (c) {
            return bar("data-cause='" + esc(c.nm) + "'", st.cause === c.nm, esc(c.nm), c.v, max, num(c.n) + "건 · " + pct(c.v, all), "var(--accent)");
        }).join("") + (rest.length ? "<p style='padding:6px 10px 0; font-size:12.5px; color:var(--ink-3);'>그 외 " + rest.length + "개 원인 "
            + num(sum(rest, function (c) { return c.n; })) + "건, " + shortWon(sum(rest, function (c) { return c.v; })) + "</p>" : "")
            || "<p class='jq-none'>해당하는 JQPR이 없습니다</p>";
    }
    function bar(attr, on, nm, v, max, sub, color) {
        return "<button type='button' class='jq-bar' " + attr + " aria-pressed='" + on + "'><span class='nm'>" + nm + "</span><span class='vl'>" + shortWon(v) + "</span>"
             + "<span class='ln'><i class='" + (v ? "" : "zero") + "' style='width:" + (max ? v / max * 100 : 0) + "%; background:" + color + "'></i></span><span class='ct'>" + sub + "</span></button>";
    }

    function renderTop(rows) {
        el("topSub").textContent = periodName() + " " + teamName();
        el("topList").innerHTML = rows.filter(function (r) { return share(r) > 0; }).sort(function (a, b) { return share(b) - share(a); }).slice(0, 5).map(function (r, i) {
            return "<li><button type='button' data-no='" + esc(r.manageNo) + "'><span class='rk'>" + (i + 1) + "</span><span><span class='tt'>" + esc(r.problemName || "(제목 없음)")
                 + "</span><br><span class='mt'>" + esc(r.projectName) + " · " + esc(r.designDept) + "</span></span><span class='vl'>" + shortWon(share(r)) + "</span></button></li>";
        }).join("") || "<li class='jq-none'>부담금액이 있는 JQPR이 없습니다</li>";
    }

    function renderList() {
        var word = st.word.trim().toLowerCase();
        var base = cache[st.year].rows.filter(function (r) { return inTeam(r) && inMonth(r); });
        var names = Array.from(new Set(base.filter(function (r) { return !isDone(r); }).map(function (r) { return r.status; })));
        // 기간이나 부서를 바꿔 고른 상태가 없어지면 위쪽 상태 선택으로 돌아간다
        if (st.list && st.list.indexOf("s:") === 0 && names.indexOf(st.list.slice(2)) < 0) st.list = null;
        base = base.filter(function (r) {
            if (st.cause !== null && (r.problemCause || "미입력") !== st.cause) return false;
            return !word || [r.jqprNo, r.manageNo, r.projectName, r.hogi, r.elvType, r.problemName, r.problemCause, r.creator, r.materialList, r.designDept, flow(r).who]
                .some(function (v) { return String(v || "").toLowerCase().indexOf(word) >= 0; });
        });
        var picked = st.list || st.state;
        renderListState(base, names, picked);
        viewRows = base.filter(function (r) { return matchList(r, picked); });
        renderListStage(viewRows);
        if (st.stage) viewRows = viewRows.filter(function (r) { return flow(r).stages.indexOf(st.stage) >= 0; });
        var col = COLUMNS.find(function (c) { return c.k === st.sort; }), dir = st.desc ? -1 : 1;
        viewRows.sort(function (a, b) {
            var x = col.v ? col.v(a) : a[col.k], y = col.v ? col.v(b) : b[col.k];
            return (col.num ? Number(x) - Number(y) : String(x).localeCompare(String(y), "ko")) * dir;
        });

        var pages = Math.max(1, Math.ceil(viewRows.length / PAGE_SIZE));
        st.page = Math.min(st.page, pages - 1);
        el("thead").innerHTML = COLUMNS.map(function (c) {
            return "<th scope='col'" + (c.num && !c.left ? " class='r'" : "") + " aria-sort='" + (st.sort !== c.k ? "none" : st.desc ? "descending" : "ascending") + "'><button type='button' data-sort='" + c.k + "'>" + c.t + "</button></th>";
        }).join("");
        el("tbody").innerHTML = viewRows.slice(st.page * PAGE_SIZE, (st.page + 1) * PAGE_SIZE).map(function (r) {
            var f = flow(r);
            return "<tr data-no='" + esc(r.manageNo) + "'><td class='nw'>" + stageCell(r) + "</td>"
                 + "<td class='nw'><span class='no'>" + esc(r.jqprNo) + "</span><div class='dim no'>" + esc(r.manageNo) + "</div></td><td class='nw'>" + fmtDate(r.creDate) + "</td>"
                 + "<td style='min-width:140px;'>" + esc(r.projectName) + "<div class='dim'>" + esc(r.hogi) + (r.elvType ? " · " + esc(r.elvType) : "") + "</div></td>"
                 + "<td style='min-width:190px;'><button type='button' class='open'>" + esc(r.problemName || "(제목 없음)") + "</button><div class='dim'>" + esc(r.problemCause || "원인 미입력") + "</div></td>"
                 + "<td style='min-width:104px;'><b>" + esc(f.who) + "</b><div class='dim'>" + esc(f.note) + "</div>" + (f.more ? "<div class='dim'>" + esc(f.more) + "</div>" : "") + "</td>"
                 + "<td class='r'>" + daysText(r) + "</td><td class='r'>" + (r.actions.length ? f.acted + " / " + r.actions.length : "-") + "</td><td class='nw'>" + teamCell(r) + "</td>"
                 + "<td class='r'>" + num(r.failCost) + "</td><td class='r strong'>" + num(share(r)) + "</td></tr>";
        }).join("") || "<tr style='cursor:default;'><td class='jq-none' colspan='" + COLUMNS.length + "'>조건에 맞는 JQPR이 없습니다.<br><button type='button' class='jq-ctl' data-reset style='margin-top:12px;'>목록 필터 초기화</button></td></tr>";

        el("listCount").textContent = num(viewRows.length) + "건 · 부담금액 " + num(sum(viewRows, share)) + "원";
        el("pageInfo").textContent = viewRows.length ? num(viewRows.length) + "건 중 " + num(st.page * PAGE_SIZE + 1) + "~" + num(Math.min(viewRows.length, (st.page + 1) * PAGE_SIZE)) : "";
        el("pages").innerHTML = pager(pages);
        el("btnCsv").disabled = !viewRows.length;
        el("causeChip").hidden = st.cause === null;
        el("causeChip").textContent = "원인: " + st.cause + " ✕";
        el("causeChip").setAttribute("aria-label", "원인 " + st.cause + " 필터 해제");
    }
    /** 건수는 기간, 부서, 원인, 검색어까지 적용한 값 */
    function renderListState(rows, names, picked) {
        function chip(key, nm) {
            return "<button type='button' data-list='" + esc(key) + "' aria-pressed='" + (picked === key) + "'>" + esc(nm) + "<b>" + num(rows.filter(function (r) { return matchList(r, key); }).length) + "</b></button>";
        }
        var count = {};
        rows.forEach(function (r) { count[r.status] = (count[r.status] || 0) + 1; });
        names.sort(function (a, b) { return (count[b] || 0) - (count[a] || 0) || a.localeCompare(b, "ko"); });
        el("listState").innerHTML = "<span class='lb'>상태</span>" + chip("all", "전체") + chip("done", "종결완료") + chip("open", "미종결")
            + (names.length ? "<span class='sep' aria-hidden='true'></span>" : "") + names.map(function (n) { return chip("s:" + n, n); }).join("")
            + (picked !== st.state ? "<span class='hint'>목록에만 적용됩니다. 위 요약과 차트는 " + stateName() + " 기준입니다.</span>" : "");
    }
    /** 진행 단계 필터. 건수는 위의 상태 필터까지 적용한 값이고, BOM 반영과 대책서가 병행 중인 건은 양쪽에 모두 센다 */
    function renderListStage(rows) {
        el("listStage").innerHTML = "<span class='lb'>진행 단계</span>" + [""].concat(STAGES).map(function (k) {
            var n = k ? rows.filter(function (r) { return flow(r).stages.indexOf(k) >= 0; }).length : rows.length;
            return "<button type='button' data-stage='" + k + "' aria-pressed='" + (st.stage === k) + "'" + (n || st.stage === k ? "" : " disabled") + ">" + (k ? STAGE[k].nm : "전체") + "<b>" + num(n) + "</b></button>";
        }).join("");
    }
    function teamCell(r) {
        if (r.requestTeams) return "<span class='jq-pill none'>부담 미정</span><div class='dim'>대책 요청<br>" + r.requestTeams.split(", ").map(esc).join("<br>") + "</div>";
        return TEAMS.filter(function (t) { return r[t.key + "Rate"] > 0; }).sort(function (a, b) { return r[b.key + "Rate"] - r[a.key + "Rate"]; }).map(function (t) {
            return "<div class='tm'><i class='jq-dot' style='background:var(" + t.color + ")' aria-hidden='true'></i>" + t.nm + " " + r[t.key + "Rate"] + "%</div>";
        }).join("");
    }
    /** 처음, 끝, 현재 앞뒤 2쪽만 번호로 보여준다 */
    function pager(pages) {
        var out = [], last = -1;
        for (var i = 0; i < pages; i++) {
            if (i && i !== pages - 1 && Math.abs(i - st.page) > 2) continue;
            if (i - last > 1) out.push("<span class='gap'>…</span>");
            out.push("<button type='button' class='jq-ctl pg' data-page='" + i + "'" + (i === st.page ? " aria-current='page'" : "") + " aria-label='" + (i + 1) + "페이지'>" + (i + 1) + "</button>");
            last = i;
        }
        return pages > 1 ? out.join("") : "";
    }
    function pill(r) { return "<span class='jq-pill" + (isDone(r) ? " done" : "") + "'>" + esc(r.status) + "</span>"; }

    /* ── 상세 ── */
    var ICONS = {
        cost:  "<rect x='2.5' y='6' width='19' height='12' rx='2'/><circle cx='12' cy='12' r='2.6'/><path d='M6 12h.01M18 12h.01'/>",
        team:  "<circle cx='9' cy='8' r='3.4'/><path d='M2.5 20c.4-3.6 3-5.6 6.5-5.6s6.100 2 6.500 5.600M16 4.900a3.400 3.400 0 0 1 0 6.200M18.300 14.800c1.900.8 3 2.500 3.200 5.200'/>",
        flow:  "<circle cx='12' cy='12' r='9'/><path d='M12 7v5l3.500 2'/>",
        act:   "<path d='M9 4.500H6v16h12v-16h-3M9 3h6v3.500H9zM9 13.500l2 2 4-4'/>",
        issue: "<path d='M12 3.500L2.500 20h19zM12 10v4.500M12 17.300h.01'/>",
        part:  "<path d='M12 2.800l8.500 4.700v9L12 21.200l-8.500-4.700v-9zM3.500 7.500L12 12.200l8.500-4.700M12 12.200v9'/>"
    };
    function section(icon, title, html, count) {
        return "<section><h3><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>" + ICONS[icon] + "</svg>" + title + (count ? "<span class='cnt'>" + count + "</span>" : "") + "</h3><div class='bd'>" + html + "</div></section>";
    }
    function openDetail(no) {
        var r = cache[st.year].rows.find(function (x) { return x.manageNo === no; });
        if (!r) return;
        function kv(t, v) { return "<div><dt>" + t + "</dt><dd>" + esc(v || "-") + "</dd></div>"; }
        function line(t, v, cls) { return "<tr" + (cls ? " class='" + cls + "'" : "") + "><td>" + t + "</td><td>" + num(v) + "원</td></tr>"; }
        function sub(t, v) { return v ? "<p class='jq-sub'>" + t + "</p>" + longText(v) : ""; }
        var acts = r.actions, acted = acts.filter(function (a) { return a.doneDate; }).length, parts = (r.materialList || "").replace(/, (?=[^,()]+\()/g, "\n");
        el("dlg").innerHTML =
              "<div class='jq-dhead'><div>" + pill(r) + "<h2 id='dTitle'>" + esc(r.problemName || "(제목 없음)") + "</h2><p>" + esc(r.jqprNo) + " · 관리번호 " + esc(r.manageNo) + "</p></div>"
            + "<button type='button' class='icon-btn' style='flex-shrink:0;' id='dClose' aria-label='닫기'><svg width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' aria-hidden='true'><path d='M6 6l12 12M18 6L6 18'/></svg></button></div>"
            + "<div class='jq-dbody'>" + section("flow", "진행 이력", historyList(r))
            + section("issue", "문제점", "<dl class='jq-kv'>" + kv("프로젝트", r.projectName) + kv("호기 / 기종", [r.hogi, r.elvType].filter(Boolean).join(" / "))
                + kv("고장현상 / 원인", [r.problemStatus, r.problemCause].filter(Boolean).join(" / ")) + kv("작성자", r.creator) + "</dl>" + sub("상세 내용", r.problemDetail) + sub("요청사항", r.requestDetail))
            + section("act", "대책 이력", actionList(acts), acts.length ? "작성 완료 " + acted + " / " + acts.length + "건" : "")
            + section("cost", "비용", "<table class='jq-calc'><tbody>"
                + line("자재비", r.jajeCost) + line("노무비", r.nomoCost) + (Number(r.etcCost) ? line("기타비용", r.etcCost) : "") + line("총비용", r.failCost, "tot") + "</tbody></table>")
            + shareSection(r) + (parts ? section("part", "자재목록", longText(parts), num(parts.split("\n").length) + "종") : "") + "</div>";
        el("dClose").onclick = function () { el("dlg").close(); };
        el("dlg").showModal();
        el("dlg").scrollTop = 0;
    }

    /** 현재 단계 요약과 발생부터 종결까지의 일자별 이력 */
    function historyList(r) {
        var f = flow(r), ev = [], note = stageNote(f);
        function add(date, title, sub) { if (date) ev.push({ d: date, t: title, s: sub }); }
        add(r.occurDate, "발생", "");
        add(r.creDate, "JQPR 작성", r.creator);
        add(r.receptDate, "접수", r.receiver);
        r.actions.forEach(function (a, i) {
            var by = [a.writer, a.dept && "(" + a.dept + ")"].filter(Boolean).join(" ");
            add(a.requestDate, "대책 " + (i + 1), by + (a.doneDate ? " · " + fmtDate(a.doneDate) + " 작성 완료" + daysBetween(a) : " · 미작성"));
        });
        add(r.finishDate, "종결", r.closer);
        ev.sort(function (a, b) { return a.d.localeCompare(b.d); });       // 같은 날은 넣은 순서 유지
        return "<div class='jq-now'>" + steps(r) + "<p><b>" + stageSay(r) + "</b>" + (note ? " · " + esc(note) : "") + "</p><p>" + daysText(r) + (isDone(r) ? " (접수부터 종결까지)" : " (접수 후 경과)") + "</p></div>"
             + "<ol class='jq-tl'>" + ev.map(function (e) {
                   return "<li><time>" + fmtDate(e.d) + "</time><div><b>" + e.t + "</b>" + (e.s ? "<span>" + esc(e.s) + "</span>" : "") + "</div></li>";
               }).join("")
             + (isDone(r) ? "" : "<li class='now' aria-current='step'><time>현재</time><div><b>" + esc(f.who) + "</b><span>" + esc(f.note) + (f.more ? " · " + esc(f.more) : "") + "</span></div></li>") + "</ol>";
    }

    /** 대책 이력 : 요청 순서대로. 한 줄 원인과 귀책 의견은 대책 작성자가 적은 값 */
    function actionList(acts) {
        function part(t, v) { return v ? "<dt>" + t + "</dt><dd>" + longText(v) + "</dd>" : ""; }
        if (!acts.length) return "<p class='txt'>등록된 대책이 없습니다.</p>";
        return "<ol class='jq-acts'>" + acts.map(function (a, i) {
            var body = part("원인", a.cause) + part("조치", a.action) + part("재발방지", a.prevent);
            var team = TEAMS.find(function (t) { return t.nm === a.dept; });
            return "<li><span class='no' aria-hidden='true'>" + (i + 1) + "</span><div class='hd'>" + (team ? "<i class='jq-dot' style='background:var(" + team.color + ")' aria-hidden='true'></i>" : "")
                 + "<b>" + esc(a.dept || "부서 미확인") + "</b><span>" + esc(a.writer || "작성자 미지정") + "</span>" + (team ? "<span class='ty'>설계부서</span>" : "")
                 + (a.mainCause ? "<span class='jq-pill main'>주요원인</span>" : "") + "<span class='jq-pill" + (a.doneDate ? " done'>작성 완료" : "'>미작성") + "</span></div>"
                 + (a.summary ? "<p class='sm'>" + esc(a.summary) + "</p>" : "")
                 + "<p class='mt'>" + [ "요청 " + (fmtDate(a.requestDate) || "-") + (a.requester ? " " + esc(a.requester) : "") + (a.doneDate ? " → 완료 " + fmtDate(a.doneDate) + daysBetween(a) : ""),
                       a.causeDept ? "귀책 의견 " + esc(a.causeDept) : "" ].filter(Boolean).join(" · ") + "</p>"
                 + (body ? "<dl>" + body + "</dl>" : "") + "</li>";
        }).join("") + "</ol>";
    }
    /** 대책 요청부터 완료까지 걸린 날 */
    function daysBetween(a) {
        var days = a.requestDate && a.doneDate ? Math.round((toTime(a.doneDate) - toTime(a.requestDate)) / 864e5) : -1;
        return days > 0 ? " (" + days + "일)" : days === 0 ? " (당일)" : "";
    }
    /** 여러 줄 글. 6줄이 넘으면 접어 둔다 (한 줄만 가려지는 경우는 접지 않는다) */
    function longText(v) {
        v = String(v).trim().replace(/\n\s*\n+/g, "\n");
        var long = v.split("\n").length > 6;
        return "<p class='txt" + (long ? " jq-clamp" : "") + "'>" + esc(v) + "</p>" + (long ? "<button type='button' class='jq-more' aria-expanded='false'>전체 보기</button>" : "");
    }

    /** 부담 부서 : 설계 외 부서, 외부업체, 고객귀책까지 모두 보여준다 */
    var SHARE_TYPE = { design: "설계부서", dept: "타 부서", vendor: "외부업체", etc: "기타" };
    function shareSection(r) {
        var list = r.shares || [], others = 0;
        if (r.requestTeams) return section("team", "부담 부서", "<p class='txt'><b>부담 미정</b> · 대책을 요청받은 설계팀: " + esc(r.requestTeams) + "</p>");
        if (!list.length) return "";
        var colors = list.map(function (s) {
            var t = s.type === "design" && TEAMS.find(function (x) { return x.nm === s.name; });
            return t ? "var(" + t.color + ")" : "color-mix(in srgb, var(--ink-3) " + Math.max(40, 100 - 25 * others++) + "%, var(--sheet))";
        });
        var say = list.length === 1 ? "<b>" + esc(list[0].name) + "</b> 단독 부담" : "<b>" + list.map(function (s) { return esc(s.name); }).join("</b>, <b>") + "</b> 공동 부담";
        return section("team", "부담 부서", "<p class='txt'>" + say + "</p>"
             + "<div class='jq-split' aria-hidden='true'>" + list.map(function (s, i) { return "<i style='flex:" + s.rate + " 1 0; background:" + colors[i] + "'></i>"; }).join("") + "</div>"
             + "<ul class='jq-shares'>" + list.map(function (s, i) {
                   return "<li><i class='jq-dot' style='background:" + colors[i] + "' aria-hidden='true'></i><span class='nm'>" + esc(s.name) + (s.type === "vendor" && s.name.indexOf(s.code) < 0 ? "<span class='cd'>" + esc(s.code) + "</span>" : "") + "<span class='ty'>" + SHARE_TYPE[s.type] + "</span></span>"
                        + "<span class='rt'>" + s.rate + "%</span><span class='vl'>" + num(s.cost) + "원</span></li>";
               }).join("")
             + (list.length > 1 ? "<li class='tot'><span class='nm'>설계부서 부담 합계</span><span class='rt'>" + esc(r.designRate) + "%</span><span class='vl'>" + num(r.designCost) + "원</span></li>" : "") + "</ul>");
    }

    /* ── CSV (현재 목록 전체, 엑셀에서 바로 열림) ── */
    function downloadCsv() {
        var cols = [ ["관리번호", "manageNo"], ["JQPR번호", "jqprNo"], ["상태", "status"],
            ["진행단계", function (r) { var f = flow(r); return f.stages.map(function (k) { return STAGE[k].nm; }).join(", ") + (f.closing ? " (처리 대기)" : ""); }],
            ["BOM상태", function (r) { return flow(r).bom.nm; }], ["진행현황", function (r) { return flow(r).prog; }], ["처리담당자", function (r) { return flow(r).who; }],
            ["경과일", function (r) { return flow(r).days; }], ["대책완료", function (r) { return flow(r).acted; }], ["대책전체", function (r) { return r.actions.length; }],
            ["작성일", "creDate"], ["접수일", "receptDate"], ["종결일", "finishDate"], ["작성자", "creator"], ["프로젝트명", "projectName"],
            ["호기", "hogi"], ["기종", "elvType"], ["문제점", "problemName"], ["고장원인", "problemCause"], ["자재목록", "materialList"], ["자재비", "jajeCost"], ["노무비", "nomoCost"], ["기타비용", "etcCost"],
            ["총비용", "failCost"], ["부담부서", "designDept"], ["부담율(%)", "designRate"], ["양산관리팀", "mgmtTeamCost"], ["설계DX팀", "dxTeamCost"], ["기계설계팀", "mechTeamCost"],
            ["전기설계팀", "elecTeamCost"], ["SI팀", "siTeamCost"], ["부담금액합계", "designCost"] ];
        function cell(v) {
            v = String(v == null ? "" : v);
            if (/^[=+\-@]/.test(v) && isNaN(v)) v = "'" + v;       // 엑셀이 수식으로 실행하지 않도록
            return '"' + v.replace(/"/g, '""') + '"';
        }
        var lines = [ cols.map(function (c) { return cell(c[0]); }).join(",") ].concat(viewRows.map(function (r) {
            return cols.map(function (c) { if (typeof c[1] === "function") return cell(c[1](r)); var v = r[ c[1] ]; return cell(/Date$/.test(c[1]) ? fmtDate(v) : v); }).join(",");
        }));
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
        a.download = "설계_JQPR_" + st.year + (st.month ? "-" + String(st.month).padStart(2, "0") : "") + (st.team ? "_" + teamName() : "") + "_" + listName() + (st.stage ? "_" + STAGE[st.stage].nm : "") + ".csv";
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }

    /* ── 유틸 ── */
    function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
    function num(v) { return Number(v || 0).toLocaleString("ko-KR"); }
    function pct(v, all) { return all ? (v / all * 100).toFixed(1) + "%" : "0%"; }
    function split(v) { var man = Math.round(v / 10000); return { eok: Math.floor(man / 10000), man: man % 10000 }; }
    function shortWon(v) {
        if (v < 10000) return num(Math.round(v)) + "원";
        var p = split(v);
        return (p.eok ? num(p.eok) + "억" + (p.man ? " " : "") : "") + (p.man ? num(p.man) + "만" : "") + "원";
    }
    function bigWon(v) { return shortWon(v).replace(/(억|만원|만|원)/g, "<small>$1</small>"); }
    function fmtDate(d) { return /^\d{8}$/.test(d || "") ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) : ""; }
    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
    }

    /* ── 조작 ── */
    function setMonth(m) { st.month = m; st.cause = null; st.page = 0; saveUrl(); render(); }
    function setTeam(t) { st.team = t; st.cause = null; st.page = 0; saveUrl(); render(); }

    el("fYear").onchange = function () { st.year = Number(this.value); st.cause = null; st.page = 0; load(); };
    el("fMonth").onchange = function () { st.month = Number(this.value); if (cache[st.year]) setMonth(st.month); else saveUrl(); };
    el("fTeam").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        if (cache[st.year]) setTeam(b.dataset.team); else { st.team = b.dataset.team; syncControls(); saveUrl(); }
    };
    el("fMetric").onclick = function (e) { var b = e.target.closest("button"); if (b) { st.metric = b.dataset.metric; syncControls(); renderChart(); } };
    el("teamBars").onclick = function (e) { var b = e.target.closest("button"); if (b) setTeam(st.team === b.dataset.team ? "" : b.dataset.team); };
    el("causeBars").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        st.cause = st.cause === b.dataset.cause ? null : b.dataset.cause; st.page = 0;
        renderCauses(periodRows()); renderList();
    };
    el("causeChip").onclick = function () { st.cause = null; st.page = 0; renderCauses(periodRows()); renderList(); };
    el("topList").onclick = el("tbody").onclick = function (e) {
        if (e.target.closest("[data-reset]")) {
            st.list = st.cause = null; st.stage = st.word = el("fWord").value = ""; st.page = 0;
            renderCauses(periodRows()); renderList(); el("fWord").focus();
            return;
        }
        var x = e.target.closest("[data-no]"); if (x) openDetail(x.dataset.no);
    };
    el("thead").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        var k = b.dataset.sort;
        if (st.sort === k) st.desc = !st.desc; else { st.sort = k; st.desc = ["creDate", "days", "failCost", "share"].indexOf(k) >= 0; }
        st.page = 0; renderList();
        el("thead").querySelector("[data-sort='" + k + "']").focus();
    };
    el("fState").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        st.state = b.dataset.state; st.list = null; st.stage = ""; st.cause = null; st.page = 0; saveUrl();
        if (cache[st.year]) render(); else syncControls();
        el("fState").querySelector("[data-state='" + st.state + "']").focus();
    };
    el("listState").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        var key = b.dataset.list;
        st.list = key === st.state ? null : key; st.stage = ""; st.page = 0; renderList();
        Array.from(el("listState").querySelectorAll("button")).find(function (x) { return x.dataset.list === key; }).focus();
    };
    el("listStage").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        st.stage = b.dataset.stage; st.page = 0; renderList();
        el("listStage").querySelector("[data-stage='" + st.stage + "']").focus();
    };
    el("fWord").oninput = function () { st.word = this.value; st.page = 0; renderList(); };
    el("pages").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        st.page = Number(b.dataset.page); renderList();
        el("pages").querySelector("[aria-current]").focus();
    };
    el("btnCsv").onclick = downloadCsv;
    el("dlg").addEventListener("click", function (e) {
        if (e.target === this) { this.close(); return; }
        var b = e.target.closest(".jq-more"); if (!b) return;
        var folded = b.previousElementSibling.classList.toggle("jq-clamp");
        b.textContent = folded ? "전체 보기" : "접기";
        b.setAttribute("aria-expanded", String(!folded));
    });

    /* ── 다크모드 (localStorage 키 'theme' 공유) ── */
    function applyTheme(dark) {
        document.documentElement.classList.toggle("dark", dark);
        localStorage.setItem("theme", dark ? "dark" : "light");
        el("darkModeToggle").checked = dark;
        el("themeLabel").textContent = dark ? "🌙 다크모드" : "☀️ 라이트모드";
        if (chart) renderChart();
    }
    el("darkModeToggle").addEventListener("change", function () { applyTheme(this.checked); });

    /* ── 시작 ── */
    var q = new URLSearchParams(location.search), nowYear = new Date().getFullYear();
    st.year = Number(q.get("year")) || nowYear;
    if (st.year < FIRST_YEAR || st.year > nowYear) st.year = nowYear;
    st.month = Number(q.get("month")) || 0;
    if (st.month < 1 || st.month > 12) st.month = 0;
    st.team = TEAMS.some(function (t) { return t.key === q.get("team"); }) ? q.get("team") : "";

    st.state = STATES.some(function (s) { return s.key === q.get("state"); }) ? q.get("state") : "done";

    var html = "";
    for (var y = nowYear; y >= FIRST_YEAR; y--) html += "<option value='" + y + "'>" + y + "년</option>";
    el("fYear").innerHTML = html; el("fYear").value = st.year;
    html = "<option value='0'>연간 전체</option>";
    for (var m = 1; m <= 12; m++) html += "<option value='" + m + "'>" + m + "월</option>";
    el("fMonth").innerHTML = html;
    el("fTeam").innerHTML = "<button type='button' data-team=''>전체</button>" + TEAMS.map(function (t) { return "<button type='button' data-team='" + t.key + "'>" + t.nm + "</button>"; }).join("");
    syncControls();
    applyTheme(localStorage.getItem("theme") !== "light");

    document.querySelectorAll("#sidebar .sb-link").forEach(function (a) { a.classList.toggle("active", a.getAttribute("href") === "/jqpr/design/detail"); });
    load();
})();
