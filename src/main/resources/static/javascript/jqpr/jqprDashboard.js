/*
 * 설계부서 JQPR 현황 - 임원, 팀장용 (templates/thymeleaf/jqpr/jqprDashboard.html)
 * 종결완료 건의 설계부서 부담금액과 목록을 보여준다. 미종결 건과 진행 단계는 실무자용(jqprDashboardDetail)에서 본다.
 */
(function () {
    var URL_SEARCH = "/jqpr/design/search";
    var URL_DETAIL = "/jqpr/design/detail";
    var FIRST_YEAR = 2023;
    var TOP = 5;
    var PAGE_SIZE = 15;

    /** 표시 순서와 색은 고정. key 는 JqprDTO 의 {key}Cost / {key}Rate */
    var TEAMS = [
        { key: "mechTeam", nm: "기계설계팀", color: "--t-mech" },
        { key: "elecTeam", nm: "전기설계팀", color: "--t-elec" },
        { key: "siTeam",   nm: "SI팀",       color: "--t-si" },
        { key: "dxTeam",   nm: "설계DX팀",   color: "--t-dx" },
        { key: "mgmtTeam", nm: "양산관리팀", color: "--t-mgmt" }
    ];

    /** 목록 열. v: 정렬에 쓰는 값 (없으면 r[k]) */
    var COLUMNS = [
        { k: "creDate",     t: "작성일" },
        { k: "finishDate",  t: "종결일" },
        { k: "jqprNo",      t: "JQPR 번호" },
        { k: "projectName", t: "프로젝트 / 호기" },
        { k: "problemName", t: "문제점 / 원인" },
        { k: "designDept",  t: "부담 부서" },
        { k: "share",       t: "부담금액", num: true, v: function (r) { return share(r); } }
    ];

    var el = function (id) { return document.getElementById(id); };
    var cache = {};                 // 연도 -> { rows, today }
    var seq = 0;                    // 마지막 조회만 화면에 반영
    var chart = null;
    var st = { year: 0, month: 0, team: "", cause: null, sort: "share", desc: true, page: 0 };

    /* ── 계산 ── */
    function share(r) { return st.team ? r[st.team + "Cost"] : r.designCost; }
    /** 부담 미정인 건은 대책을 요청받은 팀의 건으로 본다 */
    function inTeam(r) { return !st.team || r[st.team + "Rate"] > 0 || (r.requestTeams || "").split(", ").indexOf(teamName()) >= 0; }
    function sum(list, f) { return list.reduce(function (a, r) { return a + f(r); }, 0); }
    function monthOf(r) { return Number(r.creDate.slice(4, 6)); }
    function isDone(r) { return r.status === "종결완료"; }
    function inMonth(r) { return !st.month || monthOf(r) === st.month; }
    function doneRows() { return cache[st.year].rows.filter(function (r) { return isDone(r) && inTeam(r) && inMonth(r); }); }
    /** 전년 같은 기간의 종결완료 건 (팀 조건은 적용 전). 올해를 볼 때는 오늘 날짜까지만 자른다. 아직 받지 못했으면 null */
    function prevRows() {
        var prev = cache[st.year - 1], today = cache[st.year].today;
        if (!prev) return null;
        var limit = today.slice(0, 4) === String(st.year) ? today.slice(5).replace("-", "") : "1231";
        return prev.rows.filter(function (r) { return isDone(r) && inMonth(r) && r.creDate.slice(4) <= limit; });
    }
    function teamName() {
        var t = TEAMS.find(function (x) { return x.key === st.team; });
        return t ? t.nm : "설계부서 전체";
    }
    function periodName() { return st.year + "년" + (st.month ? " " + st.month + "월" : ""); }
    function causeOf(r) { return r.problemCause || "미입력"; }
    function change(now, before) {
        var diff = now - before;
        return !diff ? "변동 없음" : (diff > 0 ? "▲ " : "▼ ") + (Math.abs(diff) / before * 100).toFixed(1) + "%";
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
            if (cache[year - 1]) return;
            // 전년 비교 자료는 화면을 먼저 보여준 뒤 이어서 받는다
            fetchYear(year - 1).then(function () { if (my === seq) { renderCompare(doneRows()); renderChart(); renderTeams(); } })
                .catch(function () { if (my === seq) el("heroCmp").textContent = "전년 자료를 불러오지 못했습니다"; });
        }).catch(function (e) {
            if (my !== seq) return;
            showState("<b>JQPR을 조회하지 못했습니다</b><p>" + esc(e.message) + "</p><button type='button' class='jq-ctl' id='btnRetry'>다시 조회</button>");
            el("btnRetry").onclick = load;
        });
    }
    function showState(html) {
        el("dash").hidden = el("live").hidden = true;
        el("stateBox").hidden = false; el("stateBox").innerHTML = html;
    }
    function saveUrl() {
        var q = new URLSearchParams({ year: st.year });
        if (st.month) q.set("month", st.month);
        if (st.team) q.set("team", st.team);
        history.replaceState(null, "", location.pathname + "?" + q);
        el("toDetail").href = URL_DETAIL + "?" + q;
    }

    /* ── 표시 ── */
    function render() {
        var rows = doneRows();
        syncControls();
        renderSummary(rows); renderCompare(rows); renderChart(); renderTeams(); renderCauses(rows); renderTop(rows); renderList(rows);
    }
    function syncControls() {
        el("fMonth").value = st.month;
        Array.prototype.forEach.call(el("fTeam").children, function (b) { b.setAttribute("aria-pressed", String(b.dataset.team === st.team)); });
    }

    function renderSummary(rows) {
        var cost = sum(rows, share), n = rows.length;
        var every = cache[st.year].rows.filter(function (r) { return inTeam(r) && inMonth(r); }), open = every.length - n;
        var undecided = every.filter(function (r) { return r.requestTeams && !isDone(r); }).length;
        el("heroCap").innerHTML = periodName() + " " + teamName() + " 부담금액<span>종결완료</span>";
        el("heroAmt").innerHTML = shortWon(cost).replace(/(억|만원|만|원)/g, "<small>$1</small>");
        el("facts").innerHTML =
              fact("종결완료", num(n) + "<small>건</small>", st.month ? "" : "월평균 " + num(Math.round(n / monthsPassed())) + "건")
            + fact("처리 중", num(open) + "<small>건</small>", undecided ? "부담 미정 " + num(undecided) + "건 포함" : "")
            + fact("종결률", (every.length ? pct(n, every.length) : "-") + "<span class='jq-meter' aria-hidden='true'><i style='width:" + (every.length ? n / every.length * 100 : 0) + "%'></i></span>", "전체 " + num(every.length) + "건 기준")
            + fact("건당 평균 부담", n ? shortWon(cost / n) : "-", "종결완료 기준");
    }
    function fact(t, v, note) { return "<div><dt>" + t + "</dt><dd>" + v + (note ? "<span class='note'>" + note + "</span>" : "") + "</dd></div>"; }
    function monthsPassed() {
        var today = cache[st.year].today;
        return today.slice(0, 4) === String(st.year) ? Number(today.slice(5, 7)) : 12;
    }

    function renderCompare(rows) {
        var prev = prevRows(), box = el("heroCmp");
        if (!prev) { box.textContent = "전년 자료를 불러오는 중"; return; }
        var before = sum(prev.filter(inTeam), share);
        if (!before) { box.textContent = "전년 같은 기간에는 부담금액이 없습니다"; return; }
        box.innerHTML = "전년 같은 기간(" + shortWon(before) + ") 대비 <b>" + change(sum(rows, share), before) + "</b>";
    }

    /** 팀별 누적 막대와 전년 월별 합계 선 */
    function renderChart() {
        var months = [], prev = cache[st.year - 1], prevName = (st.year - 1) + "년 합계";
        for (var m = 1; m <= 12; m++) months.push(m);
        function byMonth(rows, f) {
            var out = months.map(function () { return 0; });
            rows.forEach(function (r) { if (isDone(r) && inTeam(r)) out[monthOf(r) - 1] += f(r); });
            return out;
        }
        var series = TEAMS.filter(function (t) { return !st.team || t.key === st.team; }).map(function (t) {
            return { type: "column", name: t.nm, color: css(t.color), data: byMonth(cache[st.year].rows, function (r) { return r[t.key + "Cost"]; }).map(function (v, i) {
                return { y: v, opacity: st.month && st.month !== i + 1 ? .3 : 1 };
            }) };
        });
        el("legend").innerHTML = series.map(function (s) { return "<span><i style='background:" + s.color + "'></i>" + s.name + "</span>"; }).join("")
            + (prev ? "<span><i class='ln' style='background:" + css("--ink-3") + "'></i>" + prevName + "</span>" : "");
        if (prev) series.push({ type: "line", name: prevName, color: css("--ink-3"), dashStyle: "ShortDash", lineWidth: 2, data: byMonth(prev.rows, share), marker: { radius: 3, symbol: "circle" } });

        if (chart) chart.destroy();
        chart = Highcharts.chart("chart", {
            chart: { backgroundColor: "transparent", style: { fontFamily: "inherit" }, animation: false, spacing: [14, 10, 8, 6] },
            title: { text: null }, credits: { enabled: false }, legend: { enabled: false },
            accessibility: { description: st.year + "년 " + teamName() + " 월별 부담금액과 전년 월별 합계" },
            xAxis: { categories: months.map(function (x) { return x + "월"; }), lineColor: css("--rule"), tickLength: 0,
                     labels: { style: { color: css("--ink-2"), fontSize: "12.5px" } } },
            yAxis: { title: { text: null }, gridLineColor: css("--rule-soft"), reversedStacks: false, min: 0,
                     labels: { style: { color: css("--ink-3"), fontSize: "12px" }, formatter: function () { return this.value ? num(this.value / 10000) + "만" : "0"; } } },
            tooltip: { shared: true, useHTML: true, backgroundColor: css("--sheet"), borderColor: css("--rule"), borderRadius: 8, style: { color: css("--ink"), fontSize: "13px" },
                formatter: function () {
                    var now = this.points.filter(function (p) { return p.series.type === "column"; }), old = this.points.find(function (p) { return p.series.type === "line"; });
                    return "<b>" + st.year + "년 " + this.points[0].key + " · " + shortWon(sum(now, function (p) { return p.y; })) + "</b>"
                        + (now.length > 1 ? now.filter(function (p) { return p.y; }).map(function (p) {
                            return "<br><span class='jq-dot' style='background:" + p.series.color + "'></span> " + p.series.name + " " + shortWon(p.y);
                        }).join("") : "") + (old ? "<br>전년 같은 달 " + shortWon(old.y) : "");
                } },
            plotOptions: {
                series: { animation: false, cursor: "pointer", states: { inactive: { opacity: 1 } },
                          point: { events: { click: function () { setMonth(st.month === this.x + 1 ? 0 : this.x + 1); } } } },
                column: { stacking: "normal", maxPointWidth: 34, borderWidth: 1, borderColor: css("--sheet"), borderRadius: 4 } },
            series: series
        });
    }

    /** 팀별 막대는 팀 필터와 관계없이 다섯 팀을 모두 보여준다 */
    function renderTeams() {
        var rows = cache[st.year].rows.filter(function (r) { return isDone(r) && inMonth(r); }), prev = prevRows();
        var list = TEAMS.map(function (t) {
            function cost(r) { return r[t.key + "Cost"]; }
            return { t: t, v: sum(rows, cost), old: prev ? sum(prev, cost) : 0, n: rows.filter(function (r) { return r[t.key + "Rate"] > 0; }).length };
        }).sort(function (a, b) { return b.v - a.v; });
        var max = list[0].v, all = sum(list, function (x) { return x.v; });
        el("teamBars").innerHTML = list.map(function (x) {
            return bar("data-team='" + x.t.key + "'", st.team === x.t.key, x.t.nm + (x.old ? "<small>전년 대비 " + change(x.v, x.old) + "</small>" : ""), x.v, max, num(x.n) + "건 · " + pct(x.v, all), "var(" + x.t.color + ")");
        }).join("");
    }

    function causes(rows) {
        var map = new Map();
        rows.forEach(function (r) {
            var k = causeOf(r), o = map.get(k) || { nm: k, v: 0, n: 0 };
            o.v += share(r); o.n++; map.set(k, o);
        });
        return Array.from(map.values()).sort(function (a, b) { return b.v - a.v || b.n - a.n; });
    }
    function renderCauses(rows) {
        var list = causes(rows), max = list.length ? list[0].v : 0, all = sum(rows, share);
        el("causeBars").innerHTML = list.slice(0, TOP).map(function (c) {
            return bar("data-cause='" + esc(c.nm) + "'", st.cause === c.nm, esc(c.nm), c.v, max, num(c.n) + "건 · " + pct(c.v, all), "var(--accent)");
        }).join("") || "<p class='jq-none'>해당하는 JQPR이 없습니다</p>";
    }
    function bar(attr, on, nm, v, max, sub, color) {
        return "<button type='button' class='jq-bar' " + attr + " aria-pressed='" + on + "'><span class='nm'>" + nm + "</span><span class='vl'>" + shortWon(v) + "</span>"
             + "<span class='ln'><i class='" + (v ? "" : "zero") + "' style='width:" + (max ? v / max * 100 : 0) + "%; background:" + color + "'></i></span><span class='ct'>" + sub + "</span></button>";
    }

    function topRows(rows) {
        return rows.filter(function (r) { return share(r) > 0; }).sort(function (a, b) { return share(b) - share(a); }).slice(0, TOP);
    }
    function renderTop(rows) {
        if (st.cause !== null) rows = rows.filter(function (r) { return causeOf(r) === st.cause; });
        el("topSub").textContent = periodName() + " " + teamName() + (st.cause === null ? "" : " · " + st.cause);
        el("topList").innerHTML = topRows(rows).map(function (r, i) {
            return "<li><button type='button' data-no='" + esc(r.manageNo) + "'><span class='rk'>" + (i + 1) + "</span><span><span class='tt'>" + esc(r.problemName || "(제목 없음)")
                 + "</span><br><span class='mt'>" + esc(r.projectName) + " · " + [esc(r.designDept)].concat(partners(r)).join(", ") + "</span></span><span class='vl'>" + shortWon(share(r)) + "</span></button></li>";
        }).join("") || "<li class='jq-none'>부담금액이 있는 JQPR이 없습니다</li>";
    }

    /** 종결완료 목록. 기간, 부서, 고장원인 선택을 따른다 */
    function renderList(rows) {
        var list = st.cause === null ? rows.slice() : rows.filter(function (r) { return causeOf(r) === st.cause; });
        var col = COLUMNS.find(function (c) { return c.k === st.sort; }), dir = st.desc ? -1 : 1;
        list.sort(function (a, b) {
            return (col.num ? col.v(a) - col.v(b) : String(a[col.k] || "").localeCompare(String(b[col.k] || ""), "ko")) * dir;
        });
        var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE)), from = (st.page = Math.min(st.page, pages - 1)) * PAGE_SIZE;
        el("thead").innerHTML = COLUMNS.map(function (c) {
            return "<th scope='col'" + (c.num ? " class='r'" : "") + " aria-sort='" + (st.sort !== c.k ? "none" : st.desc ? "descending" : "ascending") + "'><button type='button' data-sort='" + c.k + "'>" + c.t + "</button></th>";
        }).join("");
        el("tbody").innerHTML = list.slice(from, from + PAGE_SIZE).map(function (r) {
            return "<tr data-no='" + esc(r.manageNo) + "'><td class='nw'>" + fmtDate(r.creDate) + "</td><td class='nw'>" + (fmtDate(r.finishDate) || "-") + "</td><td class='nw'>" + esc(r.jqprNo) + "</td>"
                 + "<td>" + esc(r.projectName) + "<div class='dim'>" + esc(r.hogi) + "</div></td>"
                 + "<td><button type='button' class='open'>" + esc(r.problemName || "(제목 없음)") + "</button><div class='dim'>" + esc(r.problemCause || "원인 미입력") + "</div></td>"
                 + "<td class='nw'>" + teamsOf(r).map(function (t) {
                       return "<div class='tm'><i class='jq-dot' style='background:var(" + t.color + ")' aria-hidden='true'></i>" + t.nm + " " + r[t.key + "Rate"] + "%</div>";
                   }).join("") + partners(r).map(function (p) { return "<div class='dim with'>" + p + "</div>"; }).join("") + "</td><td class='r strong'>" + num(share(r)) + "원</td></tr>";
        }).join("") || "<tr style='cursor:default;'><td class='jq-none' colspan='" + COLUMNS.length + "'>이 조건에 종결완료된 JQPR이 없습니다</td></tr>";
        el("listCount").textContent = num(list.length) + "건 · 부담금액 " + num(sum(list, share)) + "원";
        el("pageInfo").textContent = list.length ? num(list.length) + "건 중 " + num(from + 1) + "~" + num(Math.min(list.length, from + PAGE_SIZE)) : "";
        el("pages").innerHTML = pager(pages);
        el("causeChip").hidden = st.cause === null;
        el("causeChip").textContent = "원인: " + st.cause + " ✕";
        el("causeChip").setAttribute("aria-label", "원인 " + st.cause + " 필터 해제");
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
    /** 부담하는 설계팀 (부담율이 큰 순서) */
    function teamsOf(r) {
        return TEAMS.filter(function (t) { return r[t.key + "Rate"] > 0; }).sort(function (a, b) { return r[b.key + "Rate"] - r[a.key + "Rate"]; });
    }

    /* ── 상세 ── */
    function openDetail(no) {
        var r = cache[st.year].rows.find(function (x) { return x.manageNo === no; });
        if (!r) return;
        function kv(t, v) { return "<div><dt>" + t + "</dt><dd>" + esc(v || "-") + "</dd></div>"; }
        function section(t, html, count) { return "<section><h3>" + t + (count ? "<span class='cnt'>" + count + "</span>" : "") + "</h3><div class='bd'>" + html + "</div></section>"; }
        var acts = r.actions;

        el("dlg").innerHTML =
              "<div class='jq-dhead'><div><h2 id='dTitle'>" + esc(r.problemName || "(제목 없음)") + "</h2><p>" + esc(r.projectName) + " · " + esc(r.jqprNo) + "</p></div>"
            + "<button type='button' class='icon-btn' style='flex-shrink:0;' id='dClose' aria-label='닫기'><svg width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' aria-hidden='true'><path d='M6 6l12 12M18 6L6 18'/></svg></button></div>"
            + "<div class='jq-dbody'>"
            + section("부담 부서", shareList(r), Number(r.designRate) < 100 ? "설계부서 " + esc(r.designRate) + "%" : "")
            + section("문제점", "<dl class='jq-kv'>" + kv("고장원인", r.problemCause) + kv("고장현상", r.problemStatus) + kv("작성일", fmtDate(r.creDate)) + kv("종결일", fmtDate(r.finishDate)) + "</dl>"
                  + (r.problemDetail ? "<div style='margin-top:14px;'>" + longText(r.problemDetail) + "</div>" : ""))
            + section("대책 이력", actionList(acts), acts.length ? "작성 완료 " + acts.filter(function (a) { return a.doneDate; }).length + " / " + acts.length + "건" : "")
            + "</div>";
        el("dClose").onclick = function () { el("dlg").close(); };
        el("dlg").showModal();
        el("dlg").scrollTop = 0;
    }

    /** 부담 부서. 타 부서, 외부업체와 나눠 부담하면 그곳의 부담율과 금액도 보여준다 (설계팀은 팀 색, 그 외는 회색 단계) */
    var SHARE_TYPE = { design: "설계부서", dept: "타 부서", vendor: "외부업체", etc: "기타" };
    function shareList(r) {
        var list = r.shares, others = 0;
        var colors = list.map(function (s) {
            var t = s.type === "design" && TEAMS.find(function (x) { return x.nm === s.name; });
            return t ? "var(" + t.color + ")" : "color-mix(in srgb, var(--ink-3) " + Math.max(40, 100 - 25 * others++) + "%, var(--sheet))";
        });
        return (list.length > 1 ? "<div class='jq-split' aria-hidden='true'>" + list.map(function (s, i) { return "<i style='flex:" + s.rate + " 1 0; background:" + colors[i] + "'></i>"; }).join("") + "</div>" : "")
             + "<ul class='jq-shares'>" + list.map(function (s, i) {
                   return "<li><i class='jq-dot' style='background:" + colors[i] + "' aria-hidden='true'></i><span class='nm'>" + esc(s.name) + "<span class='ty'>" + SHARE_TYPE[s.type] + "</span></span><span class='rt'>" + s.rate + "%</span><span class='vl'>" + num(s.cost) + "원</span></li>";
               }).join("")
             + (list.length > 1 ? "<li class='tot'><span class='nm'>설계부서 부담 합계</span><span class='rt'>" + esc(r.designRate) + "%</span><span class='vl'>" + num(r.designCost) + "원</span></li>" : "") + "</ul>";
    }
    /** 설계부서와 함께 부담하는 곳. 예: (주)이앤엠 50% */
    function partners(r) {
        return r.shares.filter(function (s) { return s.type !== "design"; }).map(function (s) { return esc(s.name) + " " + s.rate + "%"; });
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
                 + "<p class='mt'>" + [ "요청 " + (fmtDate(a.requestDate) || "-") + (a.doneDate ? " → 완료 " + fmtDate(a.doneDate) + daysBetween(a) : ""),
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

    /* ── 유틸 ── */
    function toTime(d) { return Date.UTC(d.slice(0, 4), d.slice(4, 6) - 1, d.slice(6)); }
    function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
    function num(v) { return Number(v || 0).toLocaleString("ko-KR"); }
    function pct(v, all) { return all ? (v / all * 100).toFixed(1) + "%" : "0%"; }
    function shortWon(v) {
        if (v < 10000) return num(Math.round(v)) + "원";
        var all = Math.round(v / 10000), eok = Math.floor(all / 10000), man = all % 10000;
        return (eok ? num(eok) + "억" + (man ? " " : "") : "") + (man ? num(man) + "만" : "") + "원";
    }
    function fmtDate(d) { return /^\d{8}$/.test(d || "") ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) : ""; }
    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
    }

    /* ── 조작 (조회 중이거나 실패한 상태면 조건만 바꿔 둔다) ── */
    function apply() { st.cause = null; st.page = 0; saveUrl(); if (cache[st.year]) render(); else syncControls(); }
    function setMonth(m) { st.month = m; apply(); }
    function setTeam(t) { st.team = t; apply(); }
    function setCause(c) {
        var rows = doneRows();
        st.cause = c; st.page = 0;
        renderCauses(rows); renderTop(rows); renderList(rows);
    }

    el("fYear").onchange = function () { st.year = Number(this.value); st.cause = null; st.page = 0; load(); };
    el("fMonth").onchange = function () { setMonth(Number(this.value)); };
    el("fTeam").onclick = function (e) { var b = e.target.closest("button"); if (b) setTeam(b.dataset.team); };
    el("teamBars").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        var t = b.dataset.team;
        setTeam(st.team === t ? "" : t);
        el("teamBars").querySelector("[data-team='" + t + "']").focus();
    };
    el("causeBars").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        var c = b.dataset.cause;
        setCause(st.cause === c ? null : c);
        Array.from(el("causeBars").querySelectorAll("button")).find(function (x) { return x.dataset.cause === c; }).focus();
    };
    el("causeChip").onclick = function () { setCause(null); };
    el("topList").onclick = el("tbody").onclick = function (e) { var b = e.target.closest("[data-no]"); if (b) openDetail(b.dataset.no); };
    el("thead").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        var k = b.dataset.sort;
        if (st.sort === k) st.desc = !st.desc; else { st.sort = k; st.desc = ["creDate", "finishDate", "share"].indexOf(k) >= 0; }
        st.page = 0; renderList(doneRows());
        el("thead").querySelector("[data-sort='" + k + "']").focus();
    };
    el("pages").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        st.page = Number(b.dataset.page); renderList(doneRows());
        el("pages").querySelector("[aria-current]").focus();
    };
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

    var html = "";
    for (var y = nowYear; y >= FIRST_YEAR; y--) html += "<option value='" + y + "'>" + y + "년</option>";
    el("fYear").innerHTML = html; el("fYear").value = st.year;
    html = "<option value='0'>연간 전체</option>";
    for (var m = 1; m <= 12; m++) html += "<option value='" + m + "'>" + m + "월</option>";
    el("fMonth").innerHTML = html;
    el("fTeam").innerHTML = "<button type='button' data-team=''>전체</button>" + TEAMS.map(function (t) { return "<button type='button' data-team='" + t.key + "'>" + t.nm + "</button>"; }).join("");
    syncControls();
    applyTheme(localStorage.getItem("theme") !== "light");

    document.querySelectorAll("#sidebar .sb-link").forEach(function (a) { a.classList.toggle("active", a.getAttribute("href") === "/jqpr/design"); });
    load();
})();
