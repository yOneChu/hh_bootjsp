package com.kyhslam.util.wonga;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 현장 BOM 변경 이력 (searchWongaBOM.html) 조회.
 *
 * 현장번호(공사번호 앞 6자리) 또는 공사번호로 EAI_BOM_BODY 의 전송 이력 전체를 읽는다.
 * (원가절감 실적조회는 자재별 마지막 1행만 남기지만, 여기서는 최초 / 추가 / 수정 / 신규 / 삭제를 나누기 위해 모든 행이 필요)
 *
 * 조회 전용 : SELECT 만 실행하고 연결은 readOnly.
 * EAI_BOM_BODY 에는 WOKNUM 으로 시작하는 인덱스가 없어서 반드시 IF_DATE 기간을 함께 건다 (IF_DATE 선두 인덱스 사용).
 * 측정 : 현장 1곳 1년 약 2~6초, 2년은 30초 초과 → 화면에서 기간을 1년으로 제한한다.
 */
public class SiteBomHistoryService {

    /** 한 번에 받을 수 있는 현장(공사번호) 수 */
    public static final int MAX_SITES = 20;
    /** 돌려줄 최대 행 수 (넘으면 truncated) */
    public static final int MAX_ROWS = 200000;
    /** 쿼리 제한 시간(초) : DB 부하 보호 */
    public static final int QUERY_TIMEOUT = 120;

    private static final Pattern TOKEN = Pattern.compile("^[A-Za-z0-9\\-]{6,24}$");
    private static final Pattern DAY = Pattern.compile("^\\d{8}$");

    /** 결과 컬럼 (화면 JS 가 이 순서로 읽는다) */
    private static final String COLUMNS =
            " a.if_date, a.if_time, a.crdat, a.seqno, a.aennr, a.woknum, a.matnr, a.idnrk, a.matkl, a.item_seq, "
          + " a.menge, a.meins, a.old_quan, a.prctyp, a.ctyp, a.wokver, a.dzeinr ";

    /**
     * 현장 BOM 전송 이력 조회
     *
     * @param sitesText 현장번호 / 공사번호 (콤마 · 공백 · 줄바꿈 구분). 9자리 미만은 앞자리 일치(현장), 그 밖은 정확히 일치(호기)
     * @param start     yyyy-MM-dd 또는 yyyyMMdd
     * @param end       yyyy-MM-dd 또는 yyyyMMdd
     */
    public static Map<String, Object> search(String sitesText, String start, String end) throws Exception {

        List<String> sites = parseSites(sitesText);
        String s = day(start), e = day(end);
        if (sites.isEmpty())
            throw new IllegalArgumentException("현장번호(또는 공사번호)를 입력해 주세요.");
        if (sites.size() > MAX_SITES)
            throw new IllegalArgumentException("현장번호는 한 번에 " + MAX_SITES + "개까지 조회할 수 있습니다.");
        if (s == null || e == null)
            throw new IllegalArgumentException("전송 기간을 형식에 맞게 입력해 주세요 (ex: yyyy-mm-dd)");
        if (s.compareTo(e) > 0)
            throw new IllegalArgumentException("시작/종료 일자를 확인해 주세요.");

        StringBuilder sql = new StringBuilder();
        sql.append(" select ").append(COLUMNS);
        sql.append(" from eai_bom_body a ");
        sql.append(" where a.if_date between ? and ? ");
        sql.append(" and a.woknum not like 'TEST-%' ");
        sql.append(" and ( ");
        appendSiteCondition(sql, "a.woknum", sites);
        sql.append(" ) ");
        sql.append(" order by a.woknum, a.wokver, a.if_date, a.if_time, a.seqno ");
        sql.append(" fetch first " + (MAX_ROWS + 1) + " rows only ");

        long t0 = System.currentTimeMillis();
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        Connection con = null;
        PreparedStatement stat = null;
        ResultSet rs = null;
        try {
            con = PLMDBConnection.getConnection();
            con.setReadOnly(true);

            stat = con.prepareStatement(sql.toString());
            stat.setQueryTimeout(QUERY_TIMEOUT);
            int p = 1;
            stat.setString(p++, s);
            stat.setString(p++, e);
            p = bindSites(stat, p, sites);

            rs = stat.executeQuery();
            ResultSetMetaData md = rs.getMetaData();
            int n = md.getColumnCount();
            List<String> head = new ArrayList<String>();
            for (int i = 1; i <= n; i++) head.add(md.getColumnLabel(i).toUpperCase());

            List<List<String>> rows = new ArrayList<List<String>>();
            boolean truncated = false;
            while (rs.next()) {
                if (rows.size() >= MAX_ROWS) { truncated = true; break; }
                List<String> row = new ArrayList<String>(n);
                for (int i = 1; i <= n; i++) row.add(rs.getString(i));
                rows.add(row);
            }
            rs.close(); rs = null;
            stat.close(); stat = null;

            result.put("head", head);
            result.put("rows", rows);
            result.put("truncated", truncated);
            result.put("names", siteNames(con, sites));
        } finally {
            PLMDBConnection.disconnect(con, stat, rs);
        }
        result.put("sites", sites);
        result.put("start", s);
        result.put("end", e);
        result.put("elapsed", System.currentTimeMillis() - t0);
        return result;
    }

    /**
     * 자재 한 건의 주석 (EAI_BOM_CMT) : 그 자재가 전송된 일자만 골라 읽는다 (IF_DATE 선두 PK 사용)
     *
     * @param dates yyyyMMdd 목록 (콤마 구분, 최대 60개)
     */
    public static List<Map<String, String>> comments(String woknum, String matnr, String idnrk, String dates) throws Exception {

        if (!TOKEN.matcher(nvl(woknum)).matches())
            throw new IllegalArgumentException("공사번호를 확인해 주세요.");
        Set<String> days = new LinkedHashSet<String>();
        for (String d : nvl(dates).split(",")) {
            String x = d.trim();
            if (DAY.matcher(x).matches()) days.add(x);
            if (days.size() >= 60) break;
        }
        List<Map<String, String>> list = new ArrayList<Map<String, String>>();
        if (days.isEmpty()) return list;

        StringBuilder sql = new StringBuilder();
        sql.append(" select b.if_date, b.aennr, b.wokver, b.serial, b.spec_typ, b.text ");
        sql.append(" from eai_bom_cmt b ");
        sql.append(" where b.if_date in (");
        for (int i = 0; i < days.size(); i++) sql.append(i > 0 ? ",?" : "?");
        sql.append(") and b.woknum = ? and b.matnr = ? and b.idnrk = ? ");
        sql.append(" order by b.if_date, b.aennr, b.serial ");

        Connection con = null;
        PreparedStatement stat = null;
        ResultSet rs = null;
        try {
            con = PLMDBConnection.getConnection();
            con.setReadOnly(true);
            stat = con.prepareStatement(sql.toString());
            stat.setQueryTimeout(30);
            int p = 1;
            for (String d : days) stat.setString(p++, d);
            stat.setString(p++, woknum);
            stat.setString(p++, nvl(matnr));
            stat.setString(p++, nvl(idnrk));
            rs = stat.executeQuery();
            while (rs.next()) {
                Map<String, String> m = new LinkedHashMap<String, String>();
                m.put("date", rs.getString(1));
                m.put("aennr", rs.getString(2));
                m.put("wokver", rs.getString(3));
                m.put("serial", rs.getString(4));
                m.put("specTyp", rs.getString(5));
                m.put("text", rs.getString(6));
                list.add(m);
            }
        } finally {
            PLMDBConnection.disconnect(con, stat, rs);
        }
        return list;
    }

    /** 공사번호 -> 공사명 (elv_info 최신 리비전). 실패해도 이력 조회는 그대로 돌려준다 */
    private static Map<String, String> siteNames(Connection con, List<String> sites) {
        Map<String, String> names = new LinkedHashMap<String, String>();
        StringBuilder sql = new StringBuilder();
        sql.append(" select c.md$number, c.md$desc from elv_info$vf c where ( ");
        appendSiteCondition(sql, "c.md$number", sites);
        sql.append(" ) and c.vf$ouid in (select id$last from elv_info$id where id$ouid = c.vf$identity) ");

        PreparedStatement stat = null;
        ResultSet rs = null;
        try {
            stat = con.prepareStatement(sql.toString());
            stat.setQueryTimeout(30);
            bindSites(stat, 1, sites);
            rs = stat.executeQuery();
            while (rs.next()) names.put(rs.getString(1), rs.getString(2));
        } catch (Exception ex) {
            System.out.println("SiteBomHistoryService.siteNames : " + ex.getMessage());
        } finally {
            try { if (rs != null) rs.close(); } catch (Exception ignore) { }
            try { if (stat != null) stat.close(); } catch (Exception ignore) { }
        }
        return names;
    }

    /** 9자리 미만(현장번호) : like 'xxx%' / 그 밖(공사번호) : = */
    private static void appendSiteCondition(StringBuilder sql, String column, List<String> sites) {
        for (int i = 0; i < sites.size(); i++) {
            if (i > 0) sql.append(" or ");
            sql.append(column).append(isSite(sites.get(i)) ? " like ? " : " = ? ");
        }
    }

    private static int bindSites(PreparedStatement stat, int p, List<String> sites) throws Exception {
        for (String site : sites) stat.setString(p++, isSite(site) ? site + "%" : site);
        return p;
    }

    private static boolean isSite(String token) { return token.length() < 9; }

    static List<String> parseSites(String text) {
        Set<String> set = new LinkedHashSet<String>();
        for (String t : nvl(text).split("[\\s,;]+")) {
            String x = t.trim().toUpperCase();
            if (x.isEmpty()) continue;
            if (!TOKEN.matcher(x).matches())
                throw new IllegalArgumentException("현장번호 형식을 확인해 주세요 : " + x);
            set.add(x);
        }
        return new ArrayList<String>(set);
    }

    private static String day(String s) {
        String d = nvl(s).replace("-", "").trim();
        return DAY.matcher(d).matches() ? d : null;
    }

    private static String nvl(String s) { return s == null ? "" : s; }
}
