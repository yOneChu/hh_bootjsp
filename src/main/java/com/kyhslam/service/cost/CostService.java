package com.kyhslam.service.cost;

import com.kyhslam.util.CommonDBConnection;
import com.kyhslam.util.PLMDBConnection;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 원가 로직 PID 상세 검색 (COSTVARIANT_H / COSTVARIANT_D).
 *
 * · 검색 규칙은 로직 PID 상세 검색(PIDCommonUtil.findPIDDetail, VARIANT_H/D)과 같다.
 * · 기존 기능과 완전히 분리된 신규 기능이므로 PIDCommonUtil 은 쓰지 않는다.
 * · 사용자 입력값은 모두 바인드 변수로 넘기고, SQL 에 직접 붙는 컬럼명·연산자는 화이트리스트로만 정한다.
 */
@Slf4j
@Service
public class CostService {

    /** SPEC/CON 은 30개, KEY/VAL 은 20개 (VARIANT_D 와 동일 구조) */
    public static final int SPEC_MAX = 30;
    public static final int KEY_MAX = 20;

    /** 화면/엑셀 공통 컬럼 순서 */
    public static final List<String> COLUMNS = buildColumns();

    private static final Set<String> SLOT_FIELDS = Set.of("SPEC", "CON", "KEY", "VAL");

    /**
     * PID 별 최신 버전 헤더.
     * COSTVARIANT_ID(최신 헤더 ID 테이블)가 없으므로 PID 별 MAX(HOUID) 를 최신으로 본다.
     * 테스트 버전(VERSION = '-1')은 제외한다.
     * ※ COSTVARIANT_ID 테이블이 생기면 이 FROM 절만
     *    "COSTVARIANT_D d, COSTVARIANT_H h, COSTVARIANT_ID id WHERE h.HOUID = id.LAST_HOUID AND h.HOUID = d.HOUID" 로 바꾸면 된다.
     */
    private static final String FROM_LATEST =
            " FROM COSTVARIANT_D d, COSTVARIANT_H h, "
          + "      (SELECT PID, MAX(HOUID) AS LAST_HOUID FROM COSTVARIANT_H "
          + "        WHERE NVL(VERSION, '0') <> '-1' GROUP BY PID) lv "
          + " WHERE h.HOUID = lv.LAST_HOUID "
          + "   AND h.HOUID = d.HOUID ";

    private static List<String> buildColumns() {
        List<String> cols = new ArrayList<>(Arrays.asList("PID", "NO", "ADDR", "REMARKS"));
        for (int i = 1; i <= SPEC_MAX; i++) { cols.add("SPEC" + i); cols.add("CON" + i); }
        for (int i = 1; i <= KEY_MAX; i++)  { cols.add("KEY" + i);  cols.add("VAL" + i); }
        return List.copyOf(cols);
    }

    public static int maxSlot(String field) {
        return ("SPEC".equals(field) || "CON".equals(field)) ? SPEC_MAX : KEY_MAX;
    }

    /** 검색 조건 (화면 파라미터명 그대로) */
    public record Criteria(String pid, String FIELD, String GUBUN,
                           String PID02, String SPEC02, String GUBUN02,
                           String CON05, String PID03, String PID04, String PID05,
                           String join) {}

    /** 연산자 + 바인드값 한 쌍 */
    private record Cmp(String op, String value) {}

    /**
     * 원가 로직 PID 상세 조회
     */
    public List<Map<String, String>> searchCostPID(Criteria c) {
        List<Map<String, String>> result = new ArrayList<>();

        String v1 = trim(c.pid());
        if (v1.isEmpty()) return result;

        String field1 = upper(c.FIELD());
        if (!SLOT_FIELDS.contains(field1) && !"REMARKS".equals(field1)) field1 = "SPEC";

        List<Object> binds = new ArrayList<>();
        StringBuilder sql = new StringBuilder();
        sql.append(" SELECT h.PID, h.NAME AS PID_DESC, d.NO, NVL(d.REMARKS, '-') AS REMARKS, d.ADDR AS ADDR ");
        for (int i = 1; i <= SPEC_MAX; i++) {
            sql.append(", NVL(d.SPEC").append(i).append(", '-') AS SPEC").append(i)
               .append(", NVL(d.CON").append(i).append(", '-') AS CON").append(i);
        }
        for (int i = 1; i <= KEY_MAX; i++) {
            sql.append(", NVL(d.KEY").append(i).append(", '-') AS KEY").append(i)
               .append(", NVL(d.VAL").append(i).append(", '-') AS VAL").append(i);
        }
        sql.append(FROM_LATEST);

        Cmp cmp1 = cmp1(c.GUBUN(), v1);

        // ── 조건 01 / 02 ──
        String v2 = trim(c.PID02());
        String field2 = upper(c.SPEC02());
        boolean useC2 = !v2.isEmpty() && !"REMARKS".equals(field1) && SLOT_FIELDS.contains(field2);
        String join = upper(c.join());

        sql.append(" AND ( ");
        if ("REMARKS".equals(field1)) {
            sql.append(" d.REMARKS ").append(cmp1.op()).append(" ? ");
            binds.add(cmp1.value());

        } else if (!useC2) {
            appendAnySlot(sql, binds, field1, cmp1);

        } else {
            Cmp cmp2 = cmp2(c.GUBUN02(), v2);
            if ("AND".equals(join) || "OR".equals(join)) {
                // 조건1·2 를 각각 만족 (번호 달라도 됨)
                sql.append(" ( ");
                appendAnySlot(sql, binds, field1, cmp1);
                sql.append(" ) ").append(join).append(" ( ");
                appendAnySlot(sql, binds, field2, cmp2);
                sql.append(" ) ");
            } else {
                // 같은 번호끼리 짝지어 비교 (SPEC1↔VAL1 ...) — 컬럼 수가 적은 쪽까지만
                int last = Math.min(maxSlot(field1), maxSlot(field2));
                for (int i = 1; i <= last; i++) {
                    if (i > 1) sql.append(" OR ");
                    sql.append(" (d.").append(field1).append(i).append(' ').append(cmp1.op()).append(" ? ")
                       .append(" AND d.").append(field2).append(i).append(' ').append(cmp2.op()).append(" ?) ");
                    binds.add(cmp1.value());
                    binds.add(cmp2.value());
                }
            }
        }
        sql.append(" ) ");

        // ── PID GROUP (03 → 04 → 05 순차 입력분만) ──
        List<String> groups = new ArrayList<>();
        for (String g : new String[]{c.PID03(), c.PID04(), c.PID05()}) {
            String t = trim(g);
            if (t.isEmpty()) break;
            groups.add(t);
        }
        if (!groups.isEmpty()) {
            String con05 = trim(c.CON05()).toUpperCase();
            String connector = con05.startsWith("NOT") ? " AND " : " OR ";
            Cmp gc = switch (con05) {
                case "NOT LIKE"  -> new Cmp("NOT LIKE", null);
                case "EQUAL"     -> new Cmp("=", null);
                case "NOT EQUAL" -> new Cmp("!=", null);
                default          -> new Cmp("LIKE", null);
            };
            boolean like = gc.op().contains("LIKE");
            sql.append(" AND ( ");
            for (int i = 0; i < groups.size(); i++) {
                if (i > 0) sql.append(connector);
                sql.append(" h.PID ").append(gc.op()).append(" ? ");
                binds.add(like ? "%" + groups.get(i) + "%" : groups.get(i));
            }
            sql.append(" ) ");
        }

        sql.append(" ORDER BY h.PID, d.NO ");

        log.info("[CostService] searchCostPID sql = {}", sql);
        log.info("[CostService] binds = {}", binds);

        Connection con = null;
        PreparedStatement pstmt = null;
        ResultSet rs = null;
        try {
            con = PLMDBConnection.getConnection();
            pstmt = con.prepareStatement(sql.toString());
            for (int i = 0; i < binds.size(); i++) pstmt.setObject(i + 1, binds.get(i));
            rs = pstmt.executeQuery();

            while (rs.next()) {
                Map<String, String> row = new LinkedHashMap<>();
                for (String col : COLUMNS) {
                    String v = rs.getString(col);
                    row.put(col, v == null ? ("ADDR".equals(col) ? "" : "-") : v);
                }
                String desc = rs.getString("PID_DESC"); // PID 설명 (COSTVARIANT_H.NAME) : 결과 요약 화면용
                row.put("PID_DESC", desc == null ? "" : desc.trim());
                result.add(row);
            }
        } catch (Exception e) {
            log.error("[CostService] searchCostPID error", e);
            throw new IllegalStateException("원가 로직 PID 조회 중 오류가 발생했습니다.", e);
        } finally {
            PLMDBConnection.disconnect(con, pstmt, rs);
        }
        return result;
    }

    /* ══════════════════════════════════════════════════════════════
     * 최초 등록 조회 (원가) — 로직 PID 의 PIDCommonUtil.findFirstPID / findFirstPIDAsALLColumn 과 같은 동작.
     * 문구가 처음 등록된 PID / 버전 / 행(NO) / 등록일 / 로직수정자를 COSTVARIANT_H/D 에서 찾는다.
     * · 상세 검색과 달리 최신 버전만이 아니라 PID 의 "모든 버전"을 대상으로 한다 (테스트 버전 -1 제외).
     * · 가장 먼저 등록된 버전(REG_DATE, VERSION 순 1위)의 걸린 행을 모두 돌려준다.
     * ════════════════════════════════════════════════════════════ */

    /** 전체 컬럼 대상 조회 시 훑는 항목 */
    private static final String[] FIRST_ALL_FIELDS = { "SPEC", "CON", "KEY", "VAL" };

    /**
     * @param word      찾을 문구 (필수, LIKE '%word%')
     * @param pid       PID (필수)
     * @param allColumn false: VAL1~VAL20 / true: SPEC1~30 · CON1~30 · KEY1~20 · VAL1~20
     * @return NO, PID, NAME, REG_DATE, VERSION, USERNAME, REMARKS 목록 (NO 오름차순). 없으면 빈 목록.
     */
    public List<Map<String, String>> findFirstCostPID(String word, String pid, boolean allColumn) {
        List<Map<String, String>> result = new ArrayList<>();
        String w = trim(word), p = trim(pid);
        if (w.isEmpty() || p.isEmpty()) return result;

        StringBuilder wordCond = new StringBuilder();
        int bindCount = 0;
        for (String field : allColumn ? FIRST_ALL_FIELDS : new String[]{ "VAL" }) {
            for (int i = 1; i <= maxSlot(field); i++) {
                if (bindCount++ > 0) wordCond.append(" OR ");
                wordCond.append(" d.").append(field).append(i).append(" LIKE '%' || ? || '%' ");
            }
        }

        String sql =
              " WITH TARGET_DATA AS ( "
            + "     SELECT d.NO, h.PID, h.NAME, "
            + "            TO_CHAR(h.REG_DATE, 'YYYY-MM-DD HH24:MI:SS') AS REG_DATE, "
            + "            h.VERSION, h.REMARKS, "
            + "            ( SELECT F.MD$DESC FROM FUSER$SF F WHERE F.MD$NUMBER = h.USERID ) AS USERNAME, "
            // VERSION 은 문자열이라 단독 정렬 시 '10' 이 '2' 보다 앞서므로 REG_DATE 를 먼저 본다
            + "            RANK() OVER (ORDER BY h.REG_DATE ASC, h.VERSION ASC) AS rnk "
            + "       FROM COSTVARIANT_D d, COSTVARIANT_H h "
            + "      WHERE h.HOUID = d.HOUID "
            + "        AND h.PID = ? "
            + "        AND NVL(h.VERSION, '0') <> '-1' "
            + "        AND ( " + wordCond + " ) "
            + " ) "
            + " SELECT NO, PID, NAME, REG_DATE, VERSION, USERNAME, REMARKS "
            + "   FROM TARGET_DATA WHERE rnk = 1 ORDER BY NO ";

        log.info("[CostService] findFirstCostPID word={}, pid={}, allColumn={}", w, p, allColumn);

        Connection con = null;
        PreparedStatement pstmt = null;
        ResultSet rs = null;
        try {
            con = PLMDBConnection.getConnection();
            pstmt = con.prepareStatement(sql);
            int idx = 1;
            pstmt.setString(idx++, p);
            for (int i = 0; i < bindCount; i++) pstmt.setString(idx++, w);
            rs = pstmt.executeQuery();

            while (rs.next()) {
                Map<String, String> row = new LinkedHashMap<>();
                for (String col : new String[]{ "NO", "PID", "NAME", "REG_DATE", "VERSION", "USERNAME", "REMARKS" }) {
                    row.put(col, rs.getString(col));
                }
                result.add(row);
            }
        } catch (Exception e) {
            log.error("[CostService] findFirstCostPID error", e);
            throw new IllegalStateException("원가 최초 등록 조회 중 오류가 발생했습니다.", e);
        } finally {
            PLMDBConnection.disconnect(con, pstmt, rs);
        }
        return result;
    }

    /* ══════════════════════════════════════════════════════════════
     * 자재 단가 조회 (공통DB EPRO.ESPINFO) — SELECT 만 한다.
     * ════════════════════════════════════════════════════════════ */

    /** 단가 조회 제한 시간(초) */
    private static final int PRICE_TIMEOUT_SEC = 20;
    /** 자재번호가 없을 때 비슷한 번호를 찾는 최소 글자 수 / 최대 건수 */
    private static final int CANDIDATE_MIN_LENGTH = 4;
    private static final int CANDIDATE_MAX = 20;

    private static final String[] PRICE_COLUMNS = {
            "PLT_CD", "VD_CD", "VD_NM", "INFO_ID", "APPLY_SD", "APPLY_ED", "ITEM_PRICE", "CUR", "UNIT_CD",
            "LAST_YN", "USE_YN", "STS", "CNTR_NO", "ITEM_NM", "SPEC"
    };

    /** ITEM_CD 인덱스(ESPINFO_ITEM_CD_IDX)를 타도록 자재번호는 가공하지 않고 = 로 비교한다 */
    private static final String PRICE_SQL = """
            SELECT p.PLT_CD, p.VD_CD, v.VD_NM, p.INFO_ID, p.APPLY_SD, p.APPLY_ED, p.ITEM_PRICE, p.CUR, p.UNIT_CD,
                   p.LAST_YN, p.USE_YN, p.STS, p.CNTR_NO, p.ITEM_NM, p.SPEC
              FROM EPRO.ESPINFO p
              LEFT JOIN EPRO.ESMVDGL v ON v.SYS_ID = p.SYS_ID AND v.VD_CD = p.VD_CD
             WHERE p.ITEM_CD = ?
             ORDER BY p.APPLY_SD DESC, p.LAST_YN DESC, LENGTH(p.INFO_ID) DESC, p.INFO_ID DESC
            """;

    private static final String PRICE_CANDIDATE_SQL = """
            SELECT c.ITEM_CD, (SELECT MAX(p.ITEM_NM) FROM EPRO.ESPINFO p WHERE p.ITEM_CD = c.ITEM_CD) AS ITEM_NM
              FROM (SELECT DISTINCT ITEM_CD FROM EPRO.ESPINFO WHERE ITEM_CD LIKE ? ESCAPE '!' ORDER BY ITEM_CD) c
             WHERE ROWNUM <= ?
             ORDER BY c.ITEM_CD
            """;

    /**
     * @param today      단가 상태(적용 중 / 기간 종료) 판단 기준일 YYYYMMDD
     * @param rows       단가 이력 (적용 시작일 내림차순)
     * @param candidates rows 가 없을 때, 입력값으로 시작하는 자재번호 목록 (ITEM_CD, ITEM_NM)
     */
    public record PartPrice(String partNo, String today,
                            List<Map<String, String>> rows, List<Map<String, String>> candidates) {}

    /** 자재번호로 협력사·플랜트별 단가 이력 조회 */
    public PartPrice searchPartPrice(String partNo) {
        String no = upper(partNo);
        String today = LocalDate.now(ZoneId.of("Asia/Seoul")).format(DateTimeFormatter.BASIC_ISO_DATE);
        List<Map<String, String>> rows = new ArrayList<>();
        List<Map<String, String>> candidates = new ArrayList<>();
        if (no.isEmpty()) return new PartPrice(no, today, rows, candidates);

        Connection con = null;
        try {
            con = CommonDBConnection.getConnection();
            if (con == null) throw new IllegalStateException("공통DB 접속 실패");   // getConnection 은 실패하면 null 을 돌려준다

            try (PreparedStatement pstmt = con.prepareStatement(PRICE_SQL)) {
                pstmt.setQueryTimeout(PRICE_TIMEOUT_SEC);
                pstmt.setString(1, no);
                readRows(pstmt, PRICE_COLUMNS, rows);
            }

            if (rows.isEmpty() && no.length() >= CANDIDATE_MIN_LENGTH) {
                try (PreparedStatement pstmt = con.prepareStatement(PRICE_CANDIDATE_SQL)) {
                    pstmt.setQueryTimeout(PRICE_TIMEOUT_SEC);
                    pstmt.setString(1, no.replaceAll("([!%_])", "!$1") + "%");
                    pstmt.setInt(2, CANDIDATE_MAX);
                    readRows(pstmt, new String[]{ "ITEM_CD", "ITEM_NM" }, candidates);
                }
            }
        } catch (Exception e) {
            log.error("[CostService] searchPartPrice error partNo={}", no, e);
            throw new IllegalStateException("자재 단가 조회 중 오류가 발생했습니다.", e);
        } finally {
            CommonDBConnection.disconnect(con, null, null);
        }
        return new PartPrice(no, today, rows, candidates);
    }

    private static void readRows(PreparedStatement pstmt, String[] columns, List<Map<String, String>> out) throws SQLException {
        try (ResultSet rs = pstmt.executeQuery()) {
            while (rs.next()) {
                Map<String, String> row = new LinkedHashMap<>();
                for (String col : columns) {
                    if ("ITEM_PRICE".equals(col)) {
                        BigDecimal price = rs.getBigDecimal(col);
                        row.put(col, price == null ? "" : price.stripTrailingZeros().toPlainString());
                    } else {
                        row.put(col, trim(rs.getString(col)));
                    }
                }
                out.add(row);
            }
        }
    }

    /** field1..fieldN 중 하나라도 만족 */
    private static void appendAnySlot(StringBuilder sql, List<Object> binds, String field, Cmp cmp) {
        int last = maxSlot(field);
        for (int i = 1; i <= last; i++) {
            if (i > 1) sql.append(" OR ");
            sql.append(" d.").append(field).append(i).append(' ').append(cmp.op()).append(" ? ");
            binds.add(cmp.value());
        }
    }

    /** 조건 01 연산자: LIKE / EQUAL */
    private static Cmp cmp1(String gubun, String v) {
        return "LIKE".equals(trim(gubun).toUpperCase())
                ? new Cmp("LIKE", "%" + v + "%")
                : new Cmp("=", v);
    }

    /** 조건 02 연산자: LIKE / NOT LIKE / EQUAL / NOT_EQUAL */
    private static Cmp cmp2(String gubun, String v) {
        return switch (trim(gubun).toUpperCase()) {
            case "LIKE"      -> new Cmp("LIKE", "%" + v + "%");
            case "NOT LIKE"  -> new Cmp("NOT LIKE", "%" + v + "%");
            case "NOT_EQUAL" -> new Cmp("!=", v);
            default          -> new Cmp("=", v);
        };
    }

    private static String trim(String s) { return s == null ? "" : s.trim(); }
    private static String upper(String s) { return trim(s).toUpperCase(); }
}
