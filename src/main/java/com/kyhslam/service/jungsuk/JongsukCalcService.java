package com.kyhslam.service.jungsuk;

import com.kyhslam.util.jongsuk.JongsukCalc;
import com.kyhslam.util.jongsuk.JongsukConsts;
import com.kyhslam.util.jongsuk.JongsukReadOnlyDb;
import com.kyhslam.util.jongsuk.JongsukResult;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 종속사양산출 서비스 (PLM autoSpecCalc4_ACTION 의 조회 전용 버전)
 *
 * 특정 호기의 영업사양(공사정보)으로 층별사양을 만들고 AUTO 로직을 돌려 종속사양을 산출한다.
 * PLM DB(PLMDBConnection) / 공통DB(CommonDBConnection) 를 조회만 하며, 결과는 저장하지 않고 돌려준다.
 */
@Slf4j
@Service
public class JongsukCalcService {

    /**
     * 원본과 같이 4회 반복 산출한다. 바뀐 값이 없는 회차가 나오면 거기서 멈춘다 (결과는 4회 모두 돌린 것과 같다).
     * @param hogi 호기번호 ex) 206663L01
     */
    public JongsukResult calculate(String hogi) throws Exception {
        return calculate(hogi, JongsukConsts.DEFAULT_ITERATIONS, true);
    }

    /**
     * @param hogi           호기번호
     * @param iterations     반복 횟수 (1 ~ 10, 원본 4)
     * @param stopWhenStable true 면 바뀐 값이 없는 회차에서 멈춘다. false 면 iterations 만큼 모두 돌린다
     */
    public JongsukResult calculate(String hogi, int iterations, boolean stopWhenStable) throws Exception {
        JongsukResult result;
        try (JongsukReadOnlyDb db = JongsukReadOnlyDb.open()) {
            result = JongsukCalc.run(db, hogi, iterations, stopWhenStable);
        }

        log.info("[종속사양산출] {} ({}) {}/{}회{} : {}ms, 변경 {}건, 층 {}개, PID 오류 {}건",
                result.hogi, result.iOuid, result.executedIterations, result.requestedIterations,
                result.stableAt == null ? "" : " (" + result.stableAt + "회차 안정)",
                result.elapsedMs, result.changes.size(), result.floors.size(), result.pidErrors.size());
        for (String w : result.warnings)
            log.warn("[종속사양산출] {} : {}", result.hogi, w);
        return result;
    }

    /**
     * 산출 결과 중 바뀐 값만 필드 → 산출 후 값으로 돌려준다.
     * @param hogi 호기번호
     */
    public Map<String, String> calculateChangedValues(String hogi) throws Exception {
        Map<String, String> changed = new LinkedHashMap<>();
        for (JongsukResult.Change c : calculate(hogi).changes)
            changed.put(c.field, c.after);
        return changed;
    }

    /**
     * 여러 호기를 차례로 산출한다. 한 호기가 실패해도 나머지는 계속한다.
     * @return 호기 → 결과 (실패한 호기는 warnings 에 오류 메시지만 담긴 결과)
     */
    public Map<String, JongsukResult> calculateAll(List<String> hogiList) {
        Map<String, JongsukResult> results = new LinkedHashMap<>();
        for (String hogi : hogiList == null ? new ArrayList<String>() : hogiList) {
            if (hogi == null || hogi.trim().isEmpty())
                continue;
            try {
                results.put(hogi.trim(), calculate(hogi.trim()));
            } catch (Exception e) {
                log.error("[종속사양산출] {} 실패 : {}", hogi, e.getMessage(), e);
                JongsukResult failed = new JongsukResult();
                failed.hogi = hogi.trim();
                failed.warnings.add("산출 실패 : " + e.getMessage());
                results.put(hogi.trim(), failed);
            }
        }
        return results;
    }
}
