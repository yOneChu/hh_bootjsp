package com.kyhslam.controller.jongsuk;

import com.kyhslam.service.jungsuk.JongsukCalcService;
import com.kyhslam.util.jongsuk.JongsukConsts;
import com.kyhslam.util.jongsuk.JongsukException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 종속사양산출 (PLM autoSpecCalc4_ACTION 조회 전용 버전) 화면 / API
 */
@Controller
@RequestMapping("/jongsuk")
@RequiredArgsConstructor
@Slf4j
public class JongsukController {

    private final JongsukCalcService jongsukCalcService;

    /** 산출 중인 호기 (같은 호기 중복 실행 방지. 한 번에 수 분 걸리고 DB 조회가 많다) */
    private final Set<String> running = ConcurrentHashMap.newKeySet();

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
     * @param iterations     반복 횟수 (1 ~ 10, 기본 4)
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
        if (!running.add(key))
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
            running.remove(key);
        }
    }

    private static ResponseEntity<Object> error(HttpStatus status, String message) {
        Map<String, Object> body = new HashMap<>();
        body.put("error", message);
        return ResponseEntity.status(status).body(body);
    }
}
