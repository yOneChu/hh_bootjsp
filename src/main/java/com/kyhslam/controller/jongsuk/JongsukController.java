package com.kyhslam.controller.jongsuk;

import com.kyhslam.service.jungsuk.JongsukCalcService;
import com.kyhslam.service.jungsuk.JongsukSimService;
import com.kyhslam.util.jongsuk.JongsukConsts;
import com.kyhslam.util.jongsuk.JongsukException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * 종속사양산출 (PLM autoSpecCalc4_ACTION 조회 전용 버전) / 통합 사양 시뮬레이터 화면 / API
 *
 *   GET  /jongsuk/calc              : 종속사양산출 화면
 *   GET  /jongsuk/api/calc?hogi=    : 종속사양산출 실행 (동기)
 *
 *   GET  /jongsuk/sim               : 통합 사양 시뮬레이터 화면 (영업사양 지정 → 종속사양 산출 → BOM 계산)
 *   GET  /jongsuk/api/spec?hogi=    : 호기의 현재 영업사양
 *   GET  /jongsuk/api/blocks        : 블럭 목록 (블럭번호, 블럭명, 품목)
 *   POST /jongsuk/api/sim           : 시뮬레이션 작업 시작 { hogi, overrides{코드:값}, iterations, stopWhenStable, bomMode, opts[], blocks[] } → { jobId }
 *   GET  /jongsuk/api/sim/{jobId}   : 작업 상태 (끝나면 result 포함)
 *   GET  /jongsuk/api/sim/{jobId}/excel?filter=&q= : 결과 엑셀
 *
 * 모두 PLM DB 를 조회만 하고 저장하지 않는다.
 */
@Controller
@RequestMapping("/jongsuk")
@RequiredArgsConstructor
@Slf4j
public class JongsukController {

    private final JongsukCalcService jongsukCalcService;
    private final JongsukSimService jongsukSimService;

    // ================================================================ 종속사양산출

    /**
     * @apiNote 종속사양산출 화면
     */
    @GetMapping("/calc")
    public String jongsukCalcView() {
        //http://localhost:8070/jongsuk/calc
        //http://localhost:8070/jongsuk/calc?hogi=206663L01
        return "thymeleaf/jongsuk/jongsukCalc";
    }

    /**
     * @apiNote 종속사양산출 실행 (조회 전용, 저장하지 않음)
     * @param hogi           호기번호
     * @param iterations     반복 횟수 (1 ~ 4, 기본 4)
     * @param stopWhenStable 바뀐 값이 없는 회차에서 멈출지 (기본 true. 결과는 끝까지 돌린 것과 같다)
     */
    @GetMapping("/api/calc")
    @ResponseBody
    public ResponseEntity<Object> calc(@RequestParam String hogi,
                                       @RequestParam(defaultValue = "" + JongsukConsts.DEFAULT_ITERATIONS) int iterations,
                                       @RequestParam(defaultValue = "true") boolean stopWhenStable) {
        //http://localhost:8070/jongsuk/api/calc?hogi=206663L01
        String key = hogi == null ? "" : hogi.trim().toUpperCase();
        if (key.isEmpty())
            return error(HttpStatus.BAD_REQUEST, "호기번호를 입력하세요.");
        // 같은 호기 중복 실행 방지 (시뮬레이션 화면과 공유)
        String owner = "calc-" + UUID.randomUUID();
        if (!jongsukSimService.tryLockHogi(key, owner))
            return error(HttpStatus.CONFLICT, key + " 호기는 이미 산출 중입니다. 끝난 뒤 다시 시도하세요.");

        try {
            return ResponseEntity.ok(jongsukCalcService.calculate(key, iterations, stopWhenStable));
        } catch (JongsukException e) {
            log.warn("[종속사양산출] {} : {}", key, e.getMessage());
            return error(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (Exception e) {
            log.error("[종속사양산출] {} 실패", key, e);
            return error(HttpStatus.INTERNAL_SERVER_ERROR, "산출 중 오류가 발생했습니다 : " + e.getMessage());
        } finally {
            jongsukSimService.unlockHogi(key, owner);
        }
    }

    // ================================================================ 통합 사양 시뮬레이터

    /**
     * @apiNote 통합 사양 시뮬레이터 화면 (영업사양 지정 → 종속사양 산출 → BOM 계산)
     */
    @GetMapping("/sim")
    public String jongsukSimView() {
        //http://localhost:8070/jongsuk/sim
        return "thymeleaf/jongsuk/jongsukSim";
    }

    /**
     * @apiNote 호기의 현재 영업사양 (지정값 입력 시 현재값 표시)
     */
    @GetMapping("/api/spec")
    @ResponseBody
    public ResponseEntity<Object> spec(@RequestParam String hogi) {
        try {
            return ResponseEntity.ok(jongsukSimService.currentSpec(hogi));
        } catch (JongsukException e) {
            return error(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (Exception e) {
            log.error("[통합 사양 시뮬레이터] 영업사양 조회 실패 : {}", hogi, e);
            return error(HttpStatus.INTERNAL_SERVER_ERROR, "영업사양을 조회하지 못했습니다 : " + e.getMessage());
        }
    }

    /**
     * @apiNote 블럭 목록 (블럭 지정용)
     */
    @GetMapping("/api/blocks")
    @ResponseBody
    public ResponseEntity<Object> blocks() {
        try {
            return ResponseEntity.ok(jongsukSimService.blockList());
        } catch (Exception e) {
            log.error("[통합 사양 시뮬레이터] 블럭 목록 조회 실패", e);
            return error(HttpStatus.INTERNAL_SERVER_ERROR, "블럭 목록을 조회하지 못했습니다 : " + e.getMessage());
        }
    }

    /**
     * @apiNote 시뮬레이션 작업 시작
     */
    @PostMapping("/api/sim")
    @ResponseBody
    public ResponseEntity<Object> startSim(@RequestBody JongsukSimService.SimRequest req) {
        try {
            JongsukSimService.Job job = jongsukSimService.start(req);
            return ResponseEntity.ok(status(job, false));
        } catch (JongsukSimService.BusyException e) {
            Map<String, Object> body = new HashMap<>();
            body.put("error", e.getMessage());
            body.put("jobId", e.jobId);
            return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
        } catch (JongsukException e) {
            return error(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (Exception e) {
            log.error("[통합 사양 시뮬레이터] 시작 실패", e);
            return error(HttpStatus.INTERNAL_SERVER_ERROR, "작업을 시작하지 못했습니다 : " + e.getMessage());
        }
    }

    /**
     * @apiNote 작업 상태. DONE 이면 result 를 함께 보낸다
     */
    @GetMapping("/api/sim/{jobId}")
    @ResponseBody
    public ResponseEntity<Object> simStatus(@PathVariable String jobId) {
        JongsukSimService.Job job = jongsukSimService.getJob(jobId);
        if (job == null)
            return error(HttpStatus.NOT_FOUND, "작업을 찾을 수 없습니다. 끝난 지 1시간이 지났거나 서버가 다시 시작되었습니다.");
        return ResponseEntity.ok(status(job, true));
    }

    /**
     * @apiNote 끝난 작업의 결과 엑셀 (BOM 변경 / 하위부품 / 지정한 영업사양 시트). 파일 이름은 화면에서 정한다
     */
    @GetMapping("/api/sim/{jobId}/excel")
    @ResponseBody
    public ResponseEntity<Object> simExcel(@PathVariable String jobId,
                                           @RequestParam(defaultValue = "CHANGED") String filter,
                                           @RequestParam(defaultValue = "") String q) {
        JongsukSimService.Job job = jongsukSimService.getJob(jobId);
        if (job == null)
            return error(HttpStatus.NOT_FOUND, "시뮬레이션이 끝난 지 1시간이 지났거나 서버가 다시 시작되어 엑셀을 만들 수 없습니다. 다시 실행한 뒤 받으세요.");
        try {
            byte[] file = jongsukSimService.excel(job, filter, q);
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"SPEC_SIM_" + job.hogi + ".xlsx\"")
                    .body(file);
        } catch (JongsukException e) {
            return error(HttpStatus.BAD_REQUEST, e.getMessage());
        } catch (Exception e) {
            log.error("[통합 사양 시뮬레이터] 엑셀 생성 실패 : {}", job.hogi, e);
            return error(HttpStatus.INTERNAL_SERVER_ERROR, "엑셀을 만들지 못했습니다 : " + e.getMessage());
        }
    }

    private static Map<String, Object> status(JongsukSimService.Job job, boolean withResult) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jobId", job.id);
        m.put("hogi", job.hogi);
        m.put("status", job.status);
        m.put("stage", job.stage);
        m.put("message", job.message);
        m.put("bomMode", job.bomMode);
        m.put("overrideCount", job.overrideCount);
        m.put("createdAt", job.createdAt);
        m.put("startedAt", job.startedAt);
        m.put("finishedAt", job.finishedAt);
        m.put("now", System.currentTimeMillis());
        synchronized (job.log) {
            m.put("log", new ArrayList<>(job.log));
        }
        if (job.error != null)
            m.put("error", job.error);
        if (job.fieldErrors != null)
            m.put("fieldErrors", job.fieldErrors);
        if (withResult && job.result != null)
            m.put("result", job.result);
        return m;
    }

    private static ResponseEntity<Object> error(HttpStatus status, String message) {
        Map<String, Object> body = new HashMap<>();
        body.put("error", message);
        return ResponseEntity.status(status).body(body);
    }
}
