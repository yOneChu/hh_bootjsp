package com.kyhslam.util;

import lombok.extern.slf4j.Slf4j;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/**
 * 블럭 자재 수량관계 분석 화면(searchPartRelationView) 전용 조회
 * - 기존 findPartOfProduct_v2 쿼리는 건드리지 않고, 필요한 값만 따로 조회한다.
 */
@Slf4j
public class PartRelationUtil {

    /** IN 절 한 번에 넣을 호기 수 (Oracle IN 목록 1000개 제한) */
    private static final int CHUNK = 500;

    /**
     * 호기번호 목록 → 기계담당자 (ELV_INFO$VF.MANAGER_M, 작업(wip) 버전 기준)
     *
     * @param productNos 호기번호 목록
     * @return { 호기번호 : 기계담당자 }
     */
    public static Map<String, String> findMechManagers(List<String> productNos) {
        Map<String, String> result = new HashMap<>();
        if (productNos == null || productNos.isEmpty()) return result;

        List<String> list = new ArrayList<>(new LinkedHashSet<>(productNos));
        list.removeIf(s -> s == null || s.isBlank());

        Connection con = null;
        PreparedStatement pstmt = null;
        ResultSet rs = null;
        try {
            con = PLMDBConnection.getConnection();
            for (int i = 0; i < list.size(); i += CHUNK) {
                List<String> part = list.subList(i, Math.min(i + CHUNK, list.size()));
                String marks = String.join(",", Collections.nCopies(part.size(), "?"));
                String sql = "SELECT E.MD$NUMBER AS PRODUCTNO, E.MANAGER_M AS MANAGER_M "
                        + "  FROM ELV_INFO$ID A, ELV_INFO$VF E "
                        + " WHERE A.ID$OUID = E.VF$IDENTITY AND E.VF$OUID = A.ID$WIP "
                        + "   AND E.MD$NUMBER IN (" + marks + ")";
                pstmt = con.prepareStatement(sql);
                for (int k = 0; k < part.size(); k++) pstmt.setString(k + 1, part.get(k));
                rs = pstmt.executeQuery();
                while (rs.next()) {
                    String no = rs.getString("PRODUCTNO");
                    String mgr = rs.getString("MANAGER_M");
                    if (no != null) result.put(no, mgr == null ? "" : mgr);
                }
                rs.close(); rs = null;
                pstmt.close(); pstmt = null;
            }
        } catch (Exception e) {
            log.error("findMechManagers 조회 실패", e);
        } finally {
            PLMDBConnection.disconnect(con, pstmt, rs);
        }
        return result;
    }
}
