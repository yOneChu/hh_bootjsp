package com.kyhslam.service.design;

import com.kyhslam.util.CommonDBConnection;
import com.kyhslam.util.PLMDBConnection;
import lombok.extern.slf4j.Slf4j;
import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.ConditionalFormattingThreshold;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;

/**
 * 설계리스트 조회 (공통DB COMPRD) — SELECT 만 한다. 테이블과 코드 설명은 doc/comDB/설계리스트.md 참고
 * 구분은 10:EL, 12:MW 만 조회한다. 11:ES 는 제외 (대시보드는 13 의 기계설계도 센다)
 */
@Slf4j
@Service
public class DesignService {

    /** 조회 대상 시작일. 이보다 먼저 설계가 완료된 호기는 보여주지 않는다 */
    public static final LocalDate MIN_DATE = LocalDate.of(2026, 1, 1);

    /** 기간별 조회 최대 개월 수 (1년치 약 1만 2천 건, 약 30초) */
    private static final int MAX_MONTHS = 12;
    private static final int TIMEOUT_SEC = 120;
    private static final int PROJECT_NO_LENGTH = 6;
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter YMD = DateTimeFormatter.BASIC_ISO_DATE;

    /** 호기 목록 K(PSPID, POSID)에 기계·전기 완료일(T)과 설계완료일(L)을 붙이는 WITH 절 */
    private static final String WITH_TL = """
            , T AS (
                SELECT K.PSPID, K.POSID,
                       MAX(CASE WHEN G.ACTIV = 'G31' THEN G.ILDAT END) AS MECH_DONE,
                       MAX(CASE WHEN G.ACTIV = 'G32' THEN G.ILDAT END) AS ELEC_DONE
                  FROM K LEFT JOIN COMPRD.ZPPT027G G
                    ON G.MANDT = '100' AND G.PSPID = K.PSPID AND G.POSID = K.POSID
                   AND G.ACTIV IN ('G31', 'G32') AND G.GUBUN = '02'
                 GROUP BY K.PSPID, K.POSID
            ), L AS (
                SELECT T.*,
                       (SELECT MAX(D.ILDAT) FROM COMPRD.ZPPT027 D
                         WHERE D.MANDT = '100' AND D.PSPID = T.PSPID AND D.POSID = T.POSID
                           AND D.ACTIV = '03' AND D.GUBUN = '02') AS DESIGN_DONE
                  FROM T
            )
            """;

    private static final String SELECT_COLUMNS = """
            SELECT M.POSID AS PRJ_NO, P.ZSITE_NM AS SITE_NM, M.POSID_1 AS HOGI, M.POSID_DONG AS DONG,
                   M.ZZGUBUN AS GUBUN, M.ZSPEC1 AS MODEL, M.ZSPEC2 AS SPEC, M.TXT30 AS STATUS,
                   NVL((SELECT MAX(H.IRUM) FROM COMPRD.ZHRT001 H WHERE H.PSNO = 'H' || M.PDMMPNO), M.PDMMPNO) AS MECH_NM,
                   L.MECH_DONE,
                   NVL((SELECT MAX(H.IRUM) FROM COMPRD.ZHRT001 H WHERE H.PSNO = 'H' || M.PDMEPNO), M.PDMEPNO) AS ELEC_NM,
                   L.ELEC_DONE, L.DESIGN_DONE, M.ETDAT AS DUE_DT, M.ZZSHIP1 AS SHIP_DT
            """;

    /** 현장별 : 설계가 끝나지 않은 호기도 나온다. 바인드 = 현장번호, 현장번호 */
    private static final String PROJECT_SQL = """
            WITH K AS (
                SELECT POSID AS PSPID, POSID_1 AS POSID
                  FROM COMPRD.ZMASTER02
                 WHERE MANDT = '100' AND POSID = ?
            )
            """ + WITH_TL + SELECT_COLUMNS + """
              FROM COMPRD.ZMASTER02 M
              LEFT JOIN COMPRD.ZMASTER01 P ON P.MANDT = M.MANDT AND P.POSID = M.POSID
              LEFT JOIN L ON L.PSPID = M.POSID AND L.POSID = M.POSID_1
             WHERE M.MANDT = '100' AND M.POSID = ? AND M.ZZGUBUN IN ('10', '12')
             ORDER BY M.POSID_1
            """;

    /**
     * 기간별(설계완료일 기준). 기계·전기 완료 기록이 없는 호기도 있어 설계완료 기록(ZPPT027)으로 호기를 추린다.
     * 바인드 = 시작일, 종료일, 시작일, 종료일
     */
    private static final String PERIOD_SQL = """
            WITH K AS (
                SELECT DISTINCT PSPID, POSID
                  FROM COMPRD.ZPPT027
                 WHERE MANDT = '100' AND ACTIV = '03' AND GUBUN = '02'
                   AND ILDAT BETWEEN ? AND ?
            )
            """ + WITH_TL + SELECT_COLUMNS + """
              FROM L
              JOIN COMPRD.ZMASTER02 M ON M.MANDT = '100' AND M.POSID = L.PSPID AND M.POSID_1 = L.POSID
              LEFT JOIN COMPRD.ZMASTER01 P ON P.MANDT = M.MANDT AND P.POSID = M.POSID
             WHERE L.DESIGN_DONE BETWEEN ? AND ?
               AND M.ZZGUBUN IN ('10', '12')
             ORDER BY L.DESIGN_DONE DESC, L.POSID
            """;

    /** 대시보드에서 세는 호기. 13 은 기계설계만 있는 기종(WSH, STSH 등). 취소 호기와 시험용 가설계 현장은 뺀다 */
    private static final String DASHBOARD_WHERE = """
               AND M.ZZGUBUN IN ('10', '12', '13')
               AND NVL(M.TXT30, ' ') <> '취소' AND NVL(P.ZSITE_NM, ' ') NOT LIKE '%가설계%'
            """;
    private static final String DASHBOARD_FROM = WITH_TL + SELECT_COLUMNS + """
                   , DECODE(P.ISREMD, 'Y', 'RM', 'NI') AS RMNI
              FROM L
              JOIN COMPRD.ZMASTER02 M ON M.MANDT = '100' AND M.POSID = L.PSPID AND M.POSID_1 = L.POSID
              LEFT JOIN COMPRD.ZMASTER01 P ON P.MANDT = M.MANDT AND P.POSID = M.POSID
            """;
    /**
     * 대시보드 : 기계나 전기 설계를 그 기간에 마친 호기. 설계완료 전인 호기도 나온다.
     * 바인드 = 시작일, 종료일, 시작일, 종료일, 시작일, 종료일
     */
    private static final String DASHBOARD_SQL = """
            WITH K AS (
                SELECT DISTINCT PSPID, POSID
                  FROM COMPRD.ZPPT027G
                 WHERE MANDT = '100' AND ACTIV IN ('G31', 'G32') AND GUBUN = '02'
                   AND ILDAT BETWEEN ? AND ?
            )
            """ + DASHBOARD_FROM + """
             WHERE (L.MECH_DONE BETWEEN ? AND ? OR L.ELEC_DONE BETWEEN ? AND ?)
            """ + DASHBOARD_WHERE;
    /** 대시보드 : 호기번호로 조회. :units 는 호기 수만큼의 바인드로 바꿔 쓴다 */
    private static final String DASHBOARD_UNITS_SQL = """
            WITH K AS (
                SELECT POSID AS PSPID, POSID_1 AS POSID
                  FROM COMPRD.ZMASTER02
                 WHERE MANDT = '100' AND POSID_1 IN (:units)
            )
            """ + DASHBOARD_FROM + " WHERE 1 = 1 " + DASHBOARD_WHERE;
    /** 바인드(IN 목록)는 1000개까지라 나눠서 조회한다 */
    private static final int UNITS_PER_QUERY = 900;

    /**
     * 호기별 PLM 버전 이력. 바인드 = 이 날짜 이후에 버전이 생긴 호기만 본다.
     * 공통DB 에는 자동설계 표시가 없고 완료일이 빠진 호기도 있어 PLM 에서 가져온다
     */
    private static final String VERSION_SQL = """
            SELECT A.MD$NUMBER AS HOGI, SUBSTR(A.MD$CDATE, 1, 8) AS CREATED, SUBSTR(A.MD$MDATE, 1, 8) AS CHANGED,
                   DECODE(A.MD$STATUS, 'RLS', 1, 0) AS RELEASED,
                   A.EBOM_MANAGER AS BOM, A.MANAGER_M AS MECH, A.MANAGER_E AS ELEC
              FROM HDEL_DEFAULT.ELV_INFO$VF A
             WHERE A.MD$NUMBER IN (SELECT X.MD$NUMBER FROM HDEL_DEFAULT.ELV_INFO$VF X WHERE X.MD$CDATE >= ?)
             ORDER BY A.MD$NUMBER, A.MD$CDATE
            """;
    /** 구분 13 의 기계 담당자. 공통DB 에는 담당 사번이 비어 있다 */
    private static final String SHIP_SQL = """
            SELECT MD$NUMBER AS HOGI, MIN(MANAGER_M) KEEP (DENSE_RANK FIRST ORDER BY MD$CDATE) AS MECH
              FROM HDEL_DEFAULT.SHIPELV_INFO$VF
             WHERE MANAGER_M IS NOT NULL
             GROUP BY MD$NUMBER
            """;
    /** 외주 사번별 이름. 인사 정보에 없어서, 그 사번이 만든 PLM 버전의 BOM 확정자 중 가장 많은 이름을 쓴다 */
    private static final String OUTSOURCED_SQL = """
            SELECT USER_ID, MIN(NAME) KEEP (DENSE_RANK LAST ORDER BY CNT) AS NAME
              FROM (SELECT MD$USER AS USER_ID, EBOM_MANAGER AS NAME, COUNT(*) AS CNT
                      FROM HDEL_DEFAULT.ELV_INFO$VF
                     WHERE MD$USER LIKE '7%' AND EBOM_MANAGER IS NOT NULL AND EBOM_MANAGER NOT IN ('자동설계', '자동설계전기')
                     GROUP BY MD$USER, EBOM_MANAGER)
             GROUP BY USER_ID
            """;
    private static final String OUTSOURCED_NO = "7\\d{6}";      // 7로 시작하는 사번은 외주
    private static final String AUTO = "자동설계", AUTO_ELEC = "자동설계전기";      // PLM 자동설계 계정의 이름

    /** 대시보드 화면에서 쓰는 열만 보낸다 */
    private static final List<String> DASHBOARD_KEYS = List.of(
            "HOGI", "SITE_NM", "MODEL", "STATUS", "RMNI", "MECH_NM", "MECH_DONE", "ELEC_NM", "ELEC_DONE", "DESIGN_DONE", "SHIP_DT");
    /** 1년치 조회가 오래 걸려 연도별 결과를 잠시 보관한다 */
    private static final Duration DASHBOARD_TTL = Duration.ofMinutes(10);
    private final Map<Integer, Dashboard> dashboards = new HashMap<>();

    private static final Duration NAMES_TTL = Duration.ofHours(12), NAMES_RETRY = Duration.ofMinutes(5);
    private static final int NAMES_TIMEOUT_SEC = 30;
    private final Object namesLock = new Object();
    private Map<String, String> names = Map.of();                   // 외주 사번별 이름
    private LocalDateTime namesExpireAt = LocalDateTime.MIN;

    /**
     * @param loadedAt DB 에서 읽은 시각
     * @param plmKnown PLM 을 읽었는지. false 면 자동설계가 직영·외주에 섞여 있고, 외주 담당자가 사번으로 나오고, 완료일이 빠진 호기를 채우지 못했다
     * @param rows     해당할 때만 "Y" 가 붙는 열 (MECH_ 와 ELEC_) : AUTO 자동설계, OUT 외주. MECH_ONLY 는 기계설계만 있는 호기.
     *                 MECH_SRC, ELEC_SRC 는 공통DB 에 완료일이 없어 다른 날짜로 채웠을 때 그 출처 ("PLM", "설계완료일")
     */
    public record Dashboard(int year, LocalDateTime loadedAt, boolean plmKnown, List<Map<String, String>> rows) {}

    /** PLM 호기 버전 하나. created·changed = 만든 날·마지막으로 고친 날, bom = BOM 을 확정한 사람, mech·elec = 담당자 (없으면 빈 문자열) */
    private record Version(String created, String changed, boolean released, String bom, String mech, String elec) {
        boolean isAuto() { return bom.equals(AUTO) || bom.equals(AUTO_ELEC); }
    }

    /** units = 호기별 버전(만든 순서대로), ship = 구분 13 의 기계 담당자, outsourced = 외주 사번별 이름 */
    private record Plm(Map<String, List<Version>> units, Map<String, String> ship, Map<String, String> outsourced) {}

    /** 한 해의 설계 현황. refresh 면 보관한 결과를 쓰지 않고 다시 읽는다. 동시에 여러 번 DB 를 읽지 않도록 한 번에 하나씩 처리한다 */
    public synchronized Dashboard dashboard(int year, boolean refresh) {
        LocalDateTime now = LocalDateTime.now(SEOUL);
        if (year < MIN_DATE.getYear() || year > now.getYear()) {
            throw new IllegalArgumentException(MIN_DATE.getYear() + "년부터 " + now.getYear() + "년까지 조회할 수 있습니다.");
        }
        Dashboard kept = dashboards.get(year);
        if (!refresh && kept != null && kept.loadedAt().plus(DASHBOARD_TTL).isAfter(now)) return kept;

        String f = year + "0101", t = year + "1231";
        CompletableFuture<Plm> plmTask = CompletableFuture.supplyAsync(() -> readPlm((year - 1) + "1201"));
        List<Map<String, String>> rows = new ArrayList<>(query(DASHBOARD_SQL, f, t, f, t, f, t));
        Plm plm = plmTask.join();
        if (plm != null) rows.addAll(unitsWithoutDates(plm, rows, f, t));

        for (Map<String, String> row : rows) {
            boolean mechOnly = "13".equals(row.get("GUBUN"));
            String hogi = row.get("HOGI");
            row.keySet().retainAll(DASHBOARD_KEYS);
            if (mechOnly) {
                row.put("MECH_ONLY", "Y");
                row.put("ELEC_DONE", "");
                if (plm != null && row.get("MECH_NM").isEmpty()) row.put("MECH_NM", plm.ship().getOrDefault(hogi, ""));
            }
            List<Version> history = plm == null ? List.of() : plm.units().getOrDefault(hogi, List.of());
            if (!mechOnly) fillDates(row, history);
            String mech = row.get("MECH_DONE"), elec = row.get("ELEC_DONE");
            if (isAuto(history, mech, elec, false)) row.put("MECH_AUTO", "Y");
            if (isAuto(history, elec, mech, true)) row.put("ELEC_AUTO", "Y");
            for (String part : List.of("MECH", "ELEC")) {
                String no = row.get(part + "_NM");
                if (!no.matches(OUTSOURCED_NO)) continue;
                row.put(part + "_OUT", "Y");
                if (plm != null) row.put(part + "_NM", plm.outsourced().getOrDefault(no, no));
            }
        }
        Dashboard loaded = new Dashboard(year, LocalDateTime.now(SEOUL).withNano(0), plm != null, rows);
        if (loaded.plmKnown()) dashboards.put(year, loaded);    // PLM 을 못 읽었으면 다음 요청에서 다시 읽는다
        else dashboards.remove(year);
        return loaded;
    }

    /** PLM 에서는 설계를 마쳤지만 공통DB 에 기계·전기 완료일이 둘 다 없어 DASHBOARD_SQL 에 나오지 않는 호기 */
    private List<Map<String, String>> unitsWithoutDates(Plm plm, List<Map<String, String>> found, String from, String to) {
        Set<String> known = new HashSet<>();
        for (Map<String, String> row : found) known.add(row.get("HOGI"));
        List<String> units = new ArrayList<>();
        plm.units().forEach((hogi, history) -> {
            if (!known.contains(hogi) && (within(plmDone(history, false), from, to) || within(plmDone(history, true), from, to))) units.add(hogi);
        });
        List<Map<String, String>> out = new ArrayList<>();
        for (int i = 0; i < units.size(); i += UNITS_PER_QUERY) {
            List<String> part = units.subList(i, Math.min(units.size(), i + UNITS_PER_QUERY));
            String sql = DASHBOARD_UNITS_SQL.replace(":units", String.join(",", Collections.nCopies(part.size(), "?")));
            for (Map<String, String> row : query(sql, part.toArray(new String[0]))) {
                Map<String, String> filled = new HashMap<>(row);
                if (!"13".equals(row.get("GUBUN"))) fillDates(filled, plm.units().get(row.get("HOGI")));
                if (within(filled.get("MECH_DONE"), from, to) || within(filled.get("ELEC_DONE"), from, to)) out.add(row);
            }
        }
        return out;
    }

    private static boolean within(String day, String from, String to) {
        return day.compareTo(from) >= 0 && day.compareTo(to) <= 0;
    }

    /** 공통DB 에 완료일이 없으면 채운다. 기계는 설계완료일이 있으면 그 날짜, 나머지는 PLM 에서 마친 날 */
    private static void fillDates(Map<String, String> row, List<Version> history) {
        if (row.get("MECH_DONE").isEmpty()) {
            boolean design = !row.get("DESIGN_DONE").isEmpty();
            String day = design ? row.get("DESIGN_DONE") : plmDone(history, false);
            if (!day.isEmpty()) { row.put("MECH_DONE", day); row.put("MECH_SRC", design ? "설계완료일" : "PLM"); }
        }
        if (row.get("ELEC_DONE").isEmpty()) {
            String day = plmDone(history, true);
            if (!day.isEmpty()) { row.put("ELEC_DONE", day); row.put("ELEC_SRC", "PLM"); }
        }
    }

    /** PLM 에서 그 분야 설계를 마친 날 : 담당자가 BOM 을 확정해 배포한 첫 버전. 자동설계는 매일 버전을 새로 만들므로 마지막 자동 버전. 없으면 "" */
    private static String plmDone(List<Version> history, boolean elec) {
        for (Version v : history) {
            String person = elec ? v.elec() : v.mech();
            if (!v.released() || person.isEmpty() || !(v.isAuto() || v.bom().equals(person))) continue;
            if (!v.isAuto()) return v.changed();
            String last = v.created();
            for (Version a : history) if (a.isAuto()) last = a.created();
            return last;
        }
        return "";
    }

    /**
     * 그 분야 설계를 마친 날의 마지막 버전을 자동설계가 확정했으면 자동설계. 다른 분야 담당자가 확정한 버전은 건너뛴다.
     * 다른 분야보다 먼저 마친 설계는 자동으로 세지 않는다 (설계 현황 BI 가 그렇게 센다)
     */
    private static boolean isAuto(List<Version> history, String done, String otherDone, boolean elec) {
        if (done.isEmpty() || done.compareTo(otherDone) < 0) return false;
        Version last = null;
        for (Version v : history) {
            if (v.created().compareTo(done) > 0) break;
            boolean other = !v.bom().isEmpty() && !v.mech().equals(v.elec()) && v.bom().equals(elec ? v.mech() : v.elec());
            if (!other) last = v;
        }
        return last != null && (last.bom().equals(AUTO) || elec && last.bom().equals(AUTO_ELEC));
    }

    /** PLM 을 읽지 못하면 null */
    private static Plm readPlm(String since) {
        Connection con = null;
        try {
            con = PLMDBConnection.getSelectConnection();
            if (con == null) throw new IllegalStateException("PLM DB 접속 실패");
            Map<String, List<Version>> units = new HashMap<>();
            try (PreparedStatement pstmt = con.prepareStatement(VERSION_SQL)) {
                pstmt.setQueryTimeout(TIMEOUT_SEC);
                pstmt.setFetchSize(2000);
                pstmt.setString(1, since);
                try (ResultSet rs = pstmt.executeQuery()) {
                    while (rs.next()) {
                        Version v = new Version(text(rs, "CREATED"), text(rs, "CHANGED"), rs.getInt("RELEASED") == 1, text(rs, "BOM"), text(rs, "MECH"), text(rs, "ELEC"));
                        units.computeIfAbsent(rs.getString("HOGI"), k -> new ArrayList<>()).add(v);
                    }
                }
            }
            Map<String, String> ship = new HashMap<>();
            try (PreparedStatement pstmt = con.prepareStatement(SHIP_SQL)) {
                pstmt.setQueryTimeout(TIMEOUT_SEC);
                pstmt.setFetchSize(1000);
                try (ResultSet rs = pstmt.executeQuery()) {
                    while (rs.next()) ship.put(rs.getString("HOGI"), text(rs, "MECH"));
                }
            }
            return new Plm(units, ship, readOutsourced(con));
        } catch (Exception e) {
            log.error("[DesignService] PLM 이력 조회 실패 since={}", since, e);
            return null;
        } finally {
            PLMDBConnection.disconnect(con, null, null);
        }
    }

    private static Map<String, String> readOutsourced(Connection con) throws SQLException {
        Map<String, String> names = new HashMap<>();
        try (PreparedStatement pstmt = con.prepareStatement(OUTSOURCED_SQL)) {
            pstmt.setQueryTimeout(NAMES_TIMEOUT_SEC);
            try (ResultSet rs = pstmt.executeQuery()) {
                while (rs.next()) names.put(text(rs, "USER_ID"), text(rs, "NAME"));
            }
        }
        return names;
    }

    /** 설계리스트의 외주 담당자에 표시(MECH_OUT, ELEC_OUT = "Y")를 붙이고 사번을 이름으로 바꾼다. 이름을 모르면 사번을 그대로 둔다 */
    private void nameOutsourced(List<Map<String, String>> rows) {
        Map<String, String> names = null;
        for (Map<String, String> row : rows) {
            for (String part : List.of("MECH", "ELEC")) {
                String no = row.get(part + "_NM");
                if (!no.matches(OUTSOURCED_NO)) continue;
                if (names == null) names = outsourcedNames();       // 외주가 있을 때만 PLM 을 읽는다
                row.put(part + "_OUT", "Y");
                row.put(part + "_NM", names.getOrDefault(no, no));
            }
        }
    }

    /** 외주 사번별 이름. 거의 바뀌지 않아 보관해 두고 쓴다. PLM 을 못 읽으면 전에 읽은 이름을 쓰고 잠시 뒤 다시 읽는다 */
    private Map<String, String> outsourcedNames() {
        synchronized (namesLock) {
            LocalDateTime now = LocalDateTime.now(SEOUL);
            if (now.isBefore(namesExpireAt)) return names;
            Connection con = null;
            try {
                con = PLMDBConnection.getSelectConnection();
                if (con == null) throw new IllegalStateException("PLM DB 접속 실패");
                names = readOutsourced(con);
                namesExpireAt = now.plus(NAMES_TTL);
            } catch (Exception e) {
                log.error("[DesignService] 외주 이름 조회 실패", e);
                namesExpireAt = now.plus(NAMES_RETRY);
            } finally {
                PLMDBConnection.disconnect(con, null, null);
            }
            return names;
        }
    }

    private static String text(ResultSet rs, String column) throws SQLException {
        String s = rs.getString(column);
        return s == null ? "" : s.trim();
    }

    /**
     * @param rows     호기별 한 줄
     * @param excluded 현장별 조회에서 MIN_DATE 이전에 설계가 완료되어 뺀 호기 수
     */
    public record DesignList(List<Map<String, String>> rows, int excluded) {}

    /** 설계완료일 기간으로 조회. 조건이 잘못되면 IllegalArgumentException */
    public DesignList searchByPeriod(LocalDate from, LocalDate to) {
        if (from == null || to == null) throw new IllegalArgumentException("시작일과 종료일을 입력하세요.");
        if (from.isBefore(MIN_DATE)) throw new IllegalArgumentException("시작일은 " + MIN_DATE + " 이후로 입력하세요.");
        if (to.isBefore(from)) throw new IllegalArgumentException("종료일은 시작일보다 빠를 수 없습니다.");
        if (!to.isBefore(from.plusMonths(MAX_MONTHS))) throw new IllegalArgumentException("한 번에 최대 1년까지 조회할 수 있습니다.");

        String f = from.format(YMD), t = to.format(YMD);
        List<Map<String, String>> rows = query(PERIOD_SQL, f, t, f, t);
        nameOutsourced(rows);
        return new DesignList(rows, 0);
    }

    /** 현장번호(207380) 또는 호기번호(207380L01)로 조회. 조건이 잘못되면 IllegalArgumentException */
    public DesignList searchByProject(String input) {
        String no = input == null ? "" : input.trim().toUpperCase(Locale.ROOT);
        if (!no.matches("[A-Z0-9]{" + PROJECT_NO_LENGTH + ",20}")) {
            throw new IllegalArgumentException("현장번호 6자리 또는 호기번호를 입력하세요. 예) 207380, 207380L01");
        }
        String project = no.substring(0, PROJECT_NO_LENGTH);
        String min = MIN_DATE.format(YMD);

        List<Map<String, String>> rows = new ArrayList<>();
        int excluded = 0;
        for (Map<String, String> row : query(PROJECT_SQL, project, project)) {
            if (no.length() > PROJECT_NO_LENGTH && !no.equals(row.get("HOGI"))) continue;
            String done = row.get("DESIGN_DONE");
            if (!done.isEmpty() && done.compareTo(min) < 0) excluded++;
            else rows.add(row);
        }
        nameOutsourced(rows);
        return new DesignList(rows, excluded);
    }

    /** 엑셀 열. done = 비어 있으면 '미완료'(설계완료된 호기는 '기록 없음')로 쓰는 완료일 */
    private record ExcelColumn(String key, String title, int width, boolean date, boolean done) {}

    private static final List<ExcelColumn> EXCEL_COLUMNS = List.of(
            new ExcelColumn("HOGI", "호기번호", 14, false, false),
            new ExcelColumn("STAGE", "설계현황", 11, false, false),
            new ExcelColumn("PRJ_NO", "현장번호", 11, false, false),
            new ExcelColumn("SITE_NM", "현장명", 36, false, false),
            new ExcelColumn("DONG", "동정보", 14, false, false),
            new ExcelColumn("GUBUN", "구분", 8, false, false),
            new ExcelColumn("MODEL", "기종", 10, false, false),
            new ExcelColumn("SPEC", "사양", 22, false, false),
            new ExcelColumn("STATUS", "호기상태", 11, false, false),
            new ExcelColumn("MECH_NM", "기계 담당", 12, false, false),
            new ExcelColumn("MECH_DONE", "기계설계완료일", 17, true, true),
            new ExcelColumn("ELEC_NM", "전기 담당", 12, false, false),
            new ExcelColumn("ELEC_DONE", "전기설계완료일", 17, true, true),
            new ExcelColumn("DESIGN_DONE", "설계완료일", 14, true, true),
            new ExcelColumn("DUE_DT", "납기일(영업)", 15, true, false),
            new ExcelColumn("SHIP_DT", "출하요청일", 14, true, false)
    );

    private static final Map<String, String> GUBUN_NAMES = Map.of("10", "EL", "11", "ES", "12", "MW");

    /** 조회 결과(rows)를 엑셀 파일로 만든다. DB 는 다시 조회하지 않는다 */
    public byte[] toExcel(List<Map<String, String>> rows) throws IOException {
        SXSSFWorkbook workbook = new SXSSFWorkbook(100);
        try {
            Sheet sheet = workbook.createSheet("설계리스트");
            CellStyle headerStyle = excelStyle(workbook, true);
            CellStyle textStyle = excelStyle(workbook, false);
            CellStyle dateStyle = excelStyle(workbook, false);
            dateStyle.setAlignment(HorizontalAlignment.CENTER);
            dateStyle.setDataFormat(workbook.createDataFormat().getFormat("yyyy-mm-dd"));

            Row header = sheet.createRow(0);
            for (int i = 0; i < EXCEL_COLUMNS.size(); i++) {
                ExcelColumn col = EXCEL_COLUMNS.get(i);
                sheet.setColumnWidth(i, col.width() * 256);
                Cell cell = header.createCell(i);
                cell.setCellValue(col.title());
                cell.setCellStyle(headerStyle);
            }
            sheet.createFreezePane(1, 1);
            sheet.setAutoFilter(new CellRangeAddress(0, rows.size(), 0, EXCEL_COLUMNS.size() - 1));

            for (int r = 0; r < rows.size(); r++) {
                Row row = sheet.createRow(r + 1);
                for (int i = 0; i < EXCEL_COLUMNS.size(); i++) {
                    ExcelColumn col = EXCEL_COLUMNS.get(i);
                    String v = rows.get(r).get(col.key()), designDone = rows.get(r).get("DESIGN_DONE");
                    if (v == null) v = "";
                    Cell cell = row.createCell(i);
                    cell.setCellStyle(col.date() ? dateStyle : textStyle);
                    LocalDate date = col.date() ? parseYmd(v) : null;
                    if (date != null) cell.setCellValue(date);          // 엑셀에서 날짜로 정렬·필터할 수 있게
                    else if (col.done() && v.isEmpty()) cell.setCellValue(designDone == null || designDone.isEmpty() ? "미완료" : "기록 없음");
                    else if (col.key().endsWith("_NM") && "Y".equals(rows.get(r).get(col.key().replace("_NM", "_OUT")))) cell.setCellValue(v + " (외주)");
                    else cell.setCellValue("GUBUN".equals(col.key()) ? GUBUN_NAMES.getOrDefault(v, v) : v);
                }
            }

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            workbook.write(out);
            return out.toByteArray();
        } finally {
            workbook.dispose();
            workbook.close();
        }
    }

    /**
     * 대시보드 엑셀의 시트 하나. 집계는 화면(designDashboard.js)이 하고 서버는 그대로 옮겨 적는다
     * @param freeze 고정할 왼쪽 열 수
     * @param total  마지막 행이 합계인지
     * @param heat   설계자별 표처럼 값이 클수록 진하게 칠할지 (고정 열과 합계는 빼고)
     */
    public record DashboardSheet(String name, int freeze, boolean total, boolean heat, List<DashboardColumn> columns, List<List<Object>> rows) {}

    /** @param type text, number, percent(0~1), date(yyyyMMdd) */
    public record DashboardColumn(String title, int width, String type) {}

    public byte[] toDashboardExcel(List<DashboardSheet> sheets) throws IOException {
        SXSSFWorkbook workbook = new SXSSFWorkbook(100);
        try {
            CellStyle headerStyle = excelStyle(workbook, true);
            Map<String, CellStyle> styles = new HashMap<>(), totalStyles = new HashMap<>();
            for (String type : List.of("text", "number", "percent", "date")) {
                styles.put(type, typedStyle(workbook, type, false));
                totalStyles.put(type, typedStyle(workbook, type, true));
            }
            for (DashboardSheet s : sheets) writeSheet(workbook.createSheet(s.name()), s, headerStyle, styles, totalStyles);

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            workbook.write(out);
            return out.toByteArray();
        } finally {
            workbook.dispose();
            workbook.close();
        }
    }

    private static void writeSheet(Sheet sheet, DashboardSheet s, CellStyle headerStyle, Map<String, CellStyle> styles, Map<String, CellStyle> totalStyles) {
        int cols = s.columns().size(), dataRows = s.rows().size() - (s.total() ? 1 : 0);
        Row header = sheet.createRow(0);
        for (int i = 0; i < cols; i++) {
            sheet.setColumnWidth(i, s.columns().get(i).width() * 256);
            Cell cell = header.createCell(i);
            cell.setCellValue(s.columns().get(i).title());
            cell.setCellStyle(headerStyle);
        }
        sheet.createFreezePane(s.freeze(), 1);
        sheet.setAutoFilter(new CellRangeAddress(0, Math.max(dataRows, 0), 0, cols - 1));

        for (int r = 0; r < s.rows().size(); r++) {
            Row row = sheet.createRow(r + 1);
            Map<String, CellStyle> use = r >= dataRows ? totalStyles : styles;
            for (int i = 0; i < cols; i++) {
                String type = s.columns().get(i).type();
                Object v = s.rows().get(r).get(i);
                Cell cell = row.createCell(i);
                cell.setCellStyle(use.getOrDefault(v instanceof Number && "text".equals(type) ? "number" : type, use.get("text")));
                LocalDate date = "date".equals(type) && v != null ? parseYmd(v.toString()) : null;
                if (date != null) cell.setCellValue(date);
                else if (v instanceof Number n) cell.setCellValue(n.doubleValue());
                else if (v != null) cell.setCellValue(v.toString());
            }
        }

        if (s.heat() && dataRows > 0 && cols - 2 >= s.freeze()) {
            var formatting = sheet.getSheetConditionalFormatting();
            var rule = formatting.createConditionalFormattingColorScaleRule();
            var scale = rule.getColorScaleFormatting();
            scale.setNumControlPoints(2);
            scale.getThresholds()[0].setRangeType(ConditionalFormattingThreshold.RangeType.MIN);
            scale.getThresholds()[1].setRangeType(ConditionalFormattingThreshold.RangeType.MAX);
            scale.setColors(new XSSFColor[] { new XSSFColor(new byte[] { (byte) 0xEA, (byte) 0xF3, (byte) 0xFD }, null), new XSSFColor(new byte[] { 0x5A, (byte) 0x9D, (byte) 0xEA }, null) });
            formatting.addConditionalFormatting(new CellRangeAddress[] { new CellRangeAddress(1, dataRows, s.freeze(), cols - 2) }, rule);
        }
    }

    private static CellStyle typedStyle(SXSSFWorkbook workbook, String type, boolean total) {
        CellStyle style = excelStyle(workbook, total);
        style.setAlignment(switch (type) {
            case "number", "percent" -> HorizontalAlignment.RIGHT;
            case "date" -> HorizontalAlignment.CENTER;
            default -> HorizontalAlignment.LEFT;
        });
        String format = switch (type) {
            case "number" -> "#,##0";
            case "percent" -> "0.0%";
            case "date" -> "yyyy-mm-dd";
            default -> null;
        };
        if (format != null) style.setDataFormat(workbook.createDataFormat().getFormat(format));
        return style;
    }

    private static CellStyle excelStyle(SXSSFWorkbook workbook, boolean header) {
        CellStyle style = workbook.createCellStyle();
        style.setBorderTop(BorderStyle.THIN);
        style.setBorderBottom(BorderStyle.THIN);
        style.setBorderLeft(BorderStyle.THIN);
        style.setBorderRight(BorderStyle.THIN);
        style.setVerticalAlignment(VerticalAlignment.CENTER);
        Font font = workbook.createFont();
        font.setFontName("맑은 고딕");
        font.setFontHeightInPoints((short) 10);
        if (header) {
            font.setBold(true);
            style.setAlignment(HorizontalAlignment.CENTER);
            style.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
            style.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        }
        style.setFont(font);
        return style;
    }

    private static LocalDate parseYmd(String v) {
        try {
            return LocalDate.parse(v, YMD);
        } catch (DateTimeParseException e) {
            return null;                                                // 날짜가 아니면 원래 값을 그대로 쓴다
        }
    }

    private static List<Map<String, String>> query(String sql, String... binds) {
        List<Map<String, String>> rows = new ArrayList<>();
        Connection con = null;
        try {
            con = CommonDBConnection.getConnection();
            if (con == null) throw new IllegalStateException("공통DB 접속 실패");   // getConnection 은 실패하면 null 을 돌려준다

            try (PreparedStatement pstmt = con.prepareStatement(sql)) {
                pstmt.setQueryTimeout(TIMEOUT_SEC);
                pstmt.setFetchSize(500);
                for (int i = 0; i < binds.length; i++) pstmt.setString(i + 1, binds[i]);
                readRows(pstmt, rows);
            }
        } catch (Exception e) {
            log.error("[DesignService] query error binds={}", List.of(binds), e);
            throw new IllegalStateException("설계리스트 조회 중 오류가 발생했습니다.", e);
        } finally {
            CommonDBConnection.disconnect(con, null, null);
        }
        return rows;
    }

    /** 설계현황 : 설계완료일이 있으면 완료, 기계·전기 중 하나라도 끝났으면 진행, 둘 다 없으면 대기 */
    private static String stageOf(Map<String, String> row) {
        if (!row.get("DESIGN_DONE").isEmpty()) return "완료";
        return row.get("MECH_DONE").isEmpty() && row.get("ELEC_DONE").isEmpty() ? "대기" : "진행";
    }

    private static void readRows(PreparedStatement pstmt, List<Map<String, String>> out) throws SQLException {
        try (ResultSet rs = pstmt.executeQuery()) {
            List<String> columns = new ArrayList<>();
            for (int i = 1; i <= rs.getMetaData().getColumnCount(); i++) columns.add(rs.getMetaData().getColumnLabel(i));
            while (rs.next()) {
                Map<String, String> row = new LinkedHashMap<>();
                for (String col : columns) {
                    String v = rs.getString(col);
                    v = v == null ? "" : v.trim();
                    row.put(col, "00000000".equals(v) ? "" : v);   // SAP 의 빈 날짜
                }
                row.put("STAGE", stageOf(row));
                out.add(row);
            }
        }
    }
}
