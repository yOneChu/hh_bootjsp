package com.kyhslam.controller;

import com.kyhslam.domain.JQPR;
import com.kyhslam.dto.JqprDTO;
import com.kyhslam.repository.JqprSearchCond;
import com.kyhslam.service.JQPRService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Controller
@RequiredArgsConstructor
@RequestMapping("/jqpr")
@Slf4j
public class JqprController {

    private final JQPRService jqprService;

    // 대시보드 화면
    @GetMapping("/dashboard")
    public String jqprDashboard() {
        return "dashboard/jqprDashboard";
    }


    //EXCEL읽어서 넣기
    @GetMapping("/excelWrite")
    @ResponseBody
    public void excelWrite() {

        jqprService.excelWriteProcess();
        log.info("excelWriteProcess END ----------------");
    }

    @PostMapping("/getSearchFinish")
    @ResponseBody
    public List<JQPR> getSearchFinish(JqprSearchCond condition) {

        log.info("getSearch  ----------------" + condition);
        System.out.println("getSearch  ----------------" + condition);

        List<HashMap<String, String>> result = new ArrayList<>();

        //condition.setState("종결완료");

        List<JQPR> list = jqprService.findAll(condition);
        for (JQPR jqpr : list) {
            //System.out.println(jqpr.getJqprNo());
        }

        //System.out.println(list);
        return list;
        //return result;
    }

    @PostMapping("/getSearch")
    @ResponseBody
    public List<JQPR> getSearch(JqprSearchCond condition) {

        log.info("getSearch  ----------------" + condition);

        List<HashMap<String, String>> result = new ArrayList<>();


        List<JQPR> list = jqprService.findAll(condition);
        for (JQPR jqpr : list) {
            //System.out.println(jqpr.getJqprNo());
        }

        //System.out.println(list);
        return list;
        //return result;
    }

    // 설계부서 JQPR 현황 화면 (임원, 팀장용 요약)
    @GetMapping("/design")
    public String designDashboard() {
        return "thymeleaf/jqpr/jqprDashboard";
    }

    // 설계부서 JQPR 상세 현황 화면 (실무자용)
    @GetMapping("/design/detail")
    public String designDashboardDetail() {
        return "thymeleaf/jqpr/jqprDashboardDetail";
    }

    // 설계부서 JQPR 현황 조회 (JSON) - 1년치를 한 번에 내려주고 월/팀 필터는 화면에서 처리
    @GetMapping("/design/search")
    @ResponseBody
    public ResponseEntity<?> searchDesignJqpr(@RequestParam(required = false) Integer year) {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        int target = year == null ? today.getYear() : year;
        if (target < 2017 || target > today.getYear()) {
            return ResponseEntity.badRequest().body(Map.of("error", "조회할 수 없는 연도입니다."));
        }
        try {
            List<JqprDTO> rows = jqprService.findDesignJqpr(target);
            return ResponseEntity.ok(Map.of("year", target, "today", today.toString(), "rows", rows));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }
}
