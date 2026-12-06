package com.kyhslam.controller.extract;

import com.kyhslam.service.WongaService;
import com.kyhslam.util.wonga.DrwNumberSearchCondition;
import com.kyhslam.util.wonga.SiteBomHistoryService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * 원가절감 실적조회 화면
 * (원본: jsp/plmetc/product/ListSearchOfCondition/ListOfBasedOnDrwNumber.jsp)
 *
 *   GET  /extract/wonga         : 빈 조회 화면
 *   POST /extract/wonga/search  : 조회 후 같은 화면에 결과 표시
 */
@Controller
@Slf4j
@RequiredArgsConstructor
public class WongaController {

    private static final String VIEW = "thymeleaf/wonga/searchWonga";

    private final WongaService wongaService;

    /**
     * 처음 화면 진입
     * 입력칸은 비우고, 추출데이터만 기본 목록으로 채워서 보여준다.
     */
    @GetMapping("/extract/wonga")
    public String searchWonga(Model model) {
        model.addAttribute("form", wongaService.toForm(new HashMap<String, String>()));
        model.addAttribute("defaultSpecList", DrwNumberSearchCondition.DEFAULT_SPEC_LIST);   // 추출데이터 '기본값으로' 버튼
        return VIEW;
    }

    /**
     * 조회 실행
     * 화면 form 입력값을 그대로 받아 서비스로 조회하고,
     * 결과(또는 안내 메시지)와 입력값을 같은 화면에 다시 담아 보여준다.
     */
    @PostMapping("/extract/wonga/search")
    public String search(@RequestParam Map<String, String> form, Model model) {
        log.info("WongaController.search = {}", form);

        model.addAllAttributes(wongaService.search(form));
        model.addAttribute("form", wongaService.toForm(form));
        model.addAttribute("defaultSpecList", DrwNumberSearchCondition.DEFAULT_SPEC_LIST);
        return VIEW;
    }

    /**
     * 시각화 Graphy (조회 화면의 '시각화 Graphy' 버튼이 새 탭으로 연다)
     * 데이터는 조회 화면이 브라우저에서 넘겨주므로 서버는 화면만 돌려준다.
     */
    @GetMapping("/extract/wonga/chart")
    public String searchWongaChart() {
        return "thymeleaf/wonga/searchWongaChart";
    }

    /**
     * 현장 BOM 변경 이력 화면 (현장별 최초 / 추가 / 수정 / 신규 / 삭제 자재)
     * 예) /extract/wonga/bom?site=209460  (site 가 있으면 화면이 바로 조회)
     */
    @GetMapping("/extract/wonga/bom")
    public String searchWongaBom() {
        return "thymeleaf/wonga/searchWongaBOM";
    }

    /**
     * 현장 BOM 변경 분석 Graphy (이력 화면의 '시각화 Graphy' 버튼이 새 탭으로 연다)
     * 데이터는 이력 화면이 브라우저에서 넘겨주므로 서버는 화면만 돌려준다.
     */
    @GetMapping("/extract/wonga/bom/chart")
    public String searchWongaBomChart() {
        return "thymeleaf/wonga/searchWongaBOMChart";
    }

    /**
     * 현장 BOM 전송 이력 조회 (조회 전용)
     * 파라미터 : sites (현장번호 / 공사번호, 콤마·줄바꿈 구분), start, end (yyyy-MM-dd)
     */
    @PostMapping("/extract/wonga/bom/search")
    @ResponseBody
    public ResponseEntity<Map<String, Object>> searchWongaBomData(@RequestParam(defaultValue = "") String sites,
                                                                  @RequestParam(defaultValue = "") String start,
                                                                  @RequestParam(defaultValue = "") String end) {
        log.info("WongaController.searchWongaBomData sites={}, {} ~ {}", sites, start, end);
        try {
            return ResponseEntity.ok(SiteBomHistoryService.search(sites, start, end));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Collections.<String, Object>singletonMap("error", e.getMessage()));
        } catch (Exception e) {
            log.error("searchWongaBomData", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Collections.<String, Object>singletonMap("error", "조회 중 오류가 발생했습니다 : " + e.getMessage()));
        }
    }

    /**
     * 자재 한 건의 주석 (EAI_BOM_CMT, 조회 전용)
     * 파라미터 : woknum, matnr, idnrk, dates (그 자재가 전송된 yyyyMMdd 목록, 콤마 구분)
     */
    @GetMapping("/extract/wonga/bom/comments")
    @ResponseBody
    public ResponseEntity<?> searchWongaBomComments(@RequestParam String woknum,
                                                    @RequestParam(defaultValue = "") String matnr,
                                                    @RequestParam(defaultValue = "") String idnrk,
                                                    @RequestParam(defaultValue = "") String dates) {
        try {
            return ResponseEntity.ok(SiteBomHistoryService.comments(woknum, matnr, idnrk, dates));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Collections.singletonMap("error", e.getMessage()));
        } catch (Exception e) {
            log.error("searchWongaBomComments", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Collections.singletonMap("error", e.getMessage()));
        }
    }

    /**
     * 조회 URL 을 주소창에서 직접 열거나 새로고침한 경우 빈 화면으로 보낸다.
     */
    @GetMapping("/extract/wonga/search")
    public String searchRedirect() {
        return "redirect:/extract/wonga";
    }
}
