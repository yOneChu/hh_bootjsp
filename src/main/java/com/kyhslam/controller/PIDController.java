package com.kyhslam.controller;

import com.kyhslam.service.PIDService;
import com.kyhslam.util.PIDCommonUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Description;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseBody;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Controller
@RequiredArgsConstructor
@Slf4j
public class PIDController {

    private final PIDService pidService;


    @GetMapping("/pid/batch")
    @ResponseBody
    public void pidProcess() {
        PIDCommonUtil p = new PIDCommonUtil();

        p.insert_Type01();

        p.insert_Type02();

        p.insert_Type03();
    }

    @Description("PID 상세 조회 화면-팀원용")
    @GetMapping("/pid/searchPIDDetail")
    public String searchPIDDetail() {
        //return "subaeLogic/searchPIDDetail";

        //return "thymeleaf/logic/searchLogicPIDv3"; //원래 사용하던거
        return "thymeleaf/logic/searchLogicPID-M";
    }

    @Description("PID 상세 조회 화면-내꺼")
    @GetMapping("/pid/searchPIDDetailMe")
    public String searchPIDTotal() {
        //return "subaeLogic/searchPIDDetail";
        return "thymeleaf/logic/searchLogicPID";
    }

    @Description("PID 상세 조회 화면 개선 v2")
    @GetMapping("/pid/logicpid")
    public String logicpid() {
        //return "thymeleaf/logic/searchLogicPID";
        return "thymeleaf/logic/searchLogicPIDv3";
    }

    @Description("PID 검색 결과 요약 화면 (사용 맵 · 매트릭스 · 요약표) — 검색 조건은 쿼리스트링으로 전달")
    @GetMapping("/pid/searchPIDSummary")
    public String searchPIDSummary() {
        return "thymeleaf/logic/searchLogicPIDSummary";
    }

    @Description("최초등록 PID — PID 조건 없이 전체를 대상으로 조회 - VAL")
    @PostMapping("/pid/findFirstPID")
    @ResponseBody
    public ArrayList<HashMap<String,String>> findFirstPID(String pid, String word) {
        //return "subaeLogic/searchPIDDetail";
        //return "thymeleaf/logic/searchLogicPIDv4";

        ArrayList<HashMap<String,String>> result = PIDCommonUtil.findFirstPID(word, pid);

        return result;
    }

    @Description("최초등록 PID — PID 조건 없이 전체를 대상으로 조회 - SPEC,CON,KEY,VAL")
    @PostMapping("/pid/findFirstPIDAsALLColumn")
    @ResponseBody
    public ArrayList<HashMap<String,String>> findFirstPIDAsALLColumn(String pid, String word) {
        //return "subaeLogic/searchPIDDetail";
        //return "thymeleaf/logic/searchLogicPIDv4";

        ArrayList<HashMap<String,String>> result = PIDCommonUtil.findFirstPIDAsALLColumn(word, pid);

        return result;
    }

    /**
     * PID 상세조회
     * @param pid
     * @param FIELD
     * @param GUBUN
     * @param connectGubun
     * @param PID02
     * @param SPEC02
     * @param GUBUN02
     * @return
     */
    @PostMapping("/pid/searchPIDSpecViewJson")
    @ResponseBody
    public ArrayList<HashMap<String, String>> searchPIDDetail(String pid, String FIELD, String GUBUN, String connectGubun
                                , String PID02, String SPEC02, String GUBUN02, String CON05, String PID03, String PID04, String PID05, String join) {

        log.info("searchPIDDetail pid:{}", pid);

        ArrayList<HashMap<String, String>> result = new ArrayList<>();
        result = PIDCommonUtil.findPIDDetail(pid, FIELD, GUBUN, connectGubun, PID02, SPEC02, GUBUN02, CON05, PID03, PID04, PID05, join);

        return result;
    }


    @Description("PID 대시보드 화면")
    @GetMapping("/pid/pidDashboard")
    public String pidView() {
        return "dashboard/pidStatusDashboard";
    }

    @Description("PID 대시보드 화면 개선")
    @GetMapping("/pid/pidDashboardV2")
    public String pidDashboardV2() {
        return "thymeleaf/dashboard/pidStatus";
    }

    @Description("PID 작업한 총 라인 수")
    @GetMapping("/pid/findType01")
    @ResponseBody
    public ArrayList<HashMap<String, String>> findType01() {
        //PID 작업한 총 라인 수
        ArrayList<HashMap<String, String>> result = pidService.findType01();
        return result;
    }


    @Description("PID 개수")
    @GetMapping("/pid/findType02")
    @ResponseBody
    public ArrayList<HashMap<String, String>> findType02() {
        //PID 개수
        ArrayList<HashMap<String, String>> result = pidService.findType02();
        return result;
    }


    @Description("PID 별 각 라인 수")
    @GetMapping("/pid/findType03")
    @ResponseBody
    public ArrayList<HashMap<String, String>> findType03() {
        //PID 별 각 라인 수
        ArrayList<HashMap<String, String>> result = pidService.findType03();
        return result;
    }

    @Description("PID명으로 전체 버전 조회")
    @GetMapping("/pid/findPIDList")
    @ResponseBody
    public ArrayList<HashMap<String, String>> findPIDList(String pid) {
        ArrayList<HashMap<String, String>> result = new ArrayList<>();
        result = PIDCommonUtil.findPIDList(pid);

        return result;
    }


    //PID SIMULATOR
    @Description("PID 시뮬레이터")
    @GetMapping("/pid/pidSimulView")
    public String pidSimulView() {
        return "thymeleaf/pid/pidSimulMain"; // 내가 DB로 한 영업사양 데이터 사용
        //return "thymeleaf/pid/pidSimulMainV2"; // PLM 영업사양 API 사용
    }

    @Description("PID 시뮬레이터 - 특성코드 사전 팝업")
    @GetMapping("/pid/pidSimulCodePopup")
    public String pidSimulCodePopup() {
        return "thymeleaf/pid/pidSimulCodePopup";
    }

    @Description("PID 시뮬레이션 결과 조회 (호기 + PID)")
    @GetMapping("/pid/pidSimulLogic")
    @ResponseBody
    public List<Map<String, Object>> pidSimulLogic(String hogi, String pid, String testVersion,
                                                   String isfloor, String floor, String type) {
        log.info("pidSimulLogic hogi:{}, pid:{}, testVersion:{}, isfloor:{}, floor:{}, type:{}",
                hogi, pid, testVersion, isfloor, floor, type);

        List<Map<String, Object>> result = PIDService.pidSimulLogic(hogi, pid, testVersion, isfloor, floor, type);

        return result;
    }


}
