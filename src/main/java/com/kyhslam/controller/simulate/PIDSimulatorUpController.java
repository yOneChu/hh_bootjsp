package com.kyhslam.controller.simulate;

import com.kyhslam.service.simulate.PIDAsOfGuard;
import com.kyhslam.service.simulate.PIDSimulatorUpService;
import com.kyhslam.util.pidSimulatorUp.PIDSimulResult;
import com.kyhslam.util.pidSimulatorUp.SimConsts;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Description;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Controller
@RequestMapping("/simulateup")
@RequiredArgsConstructor
@Slf4j
public class PIDSimulatorUpController {

    private final PIDSimulatorUpService pidSimulatorUpService;
    private final PIDAsOfGuard pidAsOfGuard;

    /**
     * @apiNote PID 시뮬레이터 화면 (PLM DB 직접 실행)
     * @return
     */
    @GetMapping("/pidSimulatorUp")
    @CrossOrigin
    public String pidSimulatorUpView() {
        //http://localhost:8070/simulateup/pidSimulatorUp
        //http://localhost:8070/simulateup/pidSimulatorUp?project=206663L01&pid=D375A&version=-1
        return "thymeleaf/pid/pidSimulatorUp";
    }

    /**
     * @apiNote PID 시뮬레이터 화면 - '수량 계산' 버튼을 뺀 화면 (나머지 기능/API 는 pidSimulatorUp 과 동일)
     * @return
     */
    @GetMapping("/pidSimulatorUpMinus")
    @CrossOrigin
    public String pidSimulatorUpMinusView() {
        //http://localhost:8070/simulateup/pidSimulatorUpMinus
        return "thymeleaf/pid/pidSimulatorUpMinus";
    }

    /**
     * @apiNote PID 호출 관계도 (마인드맵) 팝업 : 시뮬레이터 화면(opener)의 실행 결과를 읽어 그린다
     * @return
     */
    @GetMapping("/pidSimulatorMindMap")
    public String pidSimulatorMindMapView() {
        //http://localhost:8070/simulateup/pidSimulator MindMap
        return "thymeleaf/pid/pidSimulatorMindMap_v03";
    }

    /**
     * @apiNote PID 호출 관계 v03 : PID 하나를 가운데 놓고 호출하는 쪽 / 호출되는 쪽을 읽는 화면 (기존 관계도와 같은 데이터를 opener 에서 읽는다)
     * @return
     */
    @GetMapping("/pidSimulatorMindMapV03")
    public String pidSimulatorMindMapV03View() {
        //http://localhost:8070/simulateup/pidSimulatorMindMapV03
        return "thymeleaf/pid/pidSimulatorMindMap_v03";
    }

    /**
     * @apiNote 영업사양 영향도 팝업 : 시뮬레이터 화면(opener)의 실행 결과로 PID 별 영업사양 사용(직접 / CALL 하위)을 보여준다
     * @return
     */
    @GetMapping("/pidSimulatorEffectMap")
    public String pidSimulatorEffectMapView() {
        //http://localhost:8070/simulateup/pidSimulatorEffectMap
        return "thymeleaf/pid/pidSimulatorEffectMap";
    }

    /**
     * @apiNote 영업사양 흐름도 팝업 : PID → 영업사양(상→하), 영업사양 → PID → 상위 PID(하→상) 를 그래프로 보여준다
     * @return
     */
    @GetMapping("/pidSimulatorSalesMap")
    public String pidSimulatorSalesMapView() {
        //http://localhost:8070/simulateup/pidSimulatorSalesMap
        return "thymeleaf/pid/pidSimulatorSalesMap";
    }

    /**
     * @apiNote Graphify 팝업 : 실행한 PID 를 가운데 두고 상위(호출하는) / 하위(호출되는) PID 를 그래프로 보여준다.
     *          호출 관계는 /subae/logicRelationData (최신 로직 정적 분석), 이번 실행 여부는 시뮬레이터(opener) 결과에서 읽는다.
     *          opener 없이 ?pid=&project= 로 열어도 동작한다.
     * @return
     */
    @GetMapping("/pidSimulatorGraphify")
    public String pidSimulatorGraphifyView() {
        //http://localhost:8070/simulateup/pidSimulatorGraphify?pid=D375A
        return "thymeleaf/pid/pidSimulatorGraphify";
    }

    /**
     * @apiNote 영업사양 Graphify 팝업 : 실행한 PID 가 쓰는 사양마다 그 사양을 읽는 / KEY 로 넣는 다른 PID 를 그래프로 보여준다.
     *          사양 목록과 값은 시뮬레이터(opener) 결과에서, 사용처는 /subae/specUsage (최신 로직 정적 분석) 에서 읽는다.
     * @return
     */
    @GetMapping("/pidSimulatorSpecGraphify")
    public String pidSimulatorSpecGraphifyView() {
        //http://localhost:8070/simulateup/pidSimulatorSpecGraphify
        return "thymeleaf/pid/pidSimulatorSpecGraphify";
    }

    /**
     * @apiNote 라인분석 Graphify 팝업 : 시뮬레이터(opener)의 TRUE 라인을 입력 사양 → 라인 → 결과값 흐름 그래프로 보여준다 (서버 호출 없음)
     * @return
     */
    @GetMapping("/pidSimulatorLineGraphify")
    public String pidSimulatorLineGraphifyView() {
        //http://localhost:8070/simulateup/pidSimulatorLineGraphify
        return "thymeleaf/pid/pidSimulatorLineGraphify";
    }

    /**
     * @apiNote 최신 버전 비교 팝업 : 시뮬레이터 화면(opener)의 버전 지정 실행 결과와 전체 최신 버전 실행 결과의 최종 OUTPUT 비교
     * @return
     */
    @GetMapping("/pidSimulatorCompare")
    public String pidSimulatorCompareView() {
        //http://localhost:8070/simulateup/pidSimulatorCompare
        return "thymeleaf/pid/pidSimulatorCompare";
    }

    /**
     * @apiNote 블럭 수량 계산 팝업 : 주소 파라미터(project, pid, version, floor, beforePid)로 calcBlockQty 를 호출해 표로 보여준다
     * @return
     */
    @GetMapping("/pidSimulatorUpCalPopUp")
    public String pidSimulatorUpCalPopUpView() {
        //http://localhost:8070/simulateup/pidSimulatorUpCalPopUp?project=206663L01&pid=B181B
        return "thymeleaf/pid/pidSimulatorUpCalPopUp";
    }

    @Description("PID 시뮬레이션 (PIDSimulator 화면의 [실행] : 행별 조건/결과, 최종 결과값, 최종 영업사양)")
    @GetMapping("/simulatePid")
    @ResponseBody
    @CrossOrigin
    public ResponseEntity<Object> simulatePid(@RequestParam String project,
                                              @RequestParam String pid,
                                              @RequestParam(required = false) String floor,
                                              @RequestParam(required = false) Integer version,
                                              @RequestParam(defaultValue = "false") boolean test,
                                              @RequestParam(required = false) String beforePid,
                                              @RequestParam(required = false) String subVersions) {
        //http://localhost:8070/simulateup/simulatePid?project=206663L01&pid=D375A
        //http://localhost:8070/simulateup/simulatePid?project=206663L01&pid=D375A&version=3
        //http://localhost:8070/simulateup/simulatePid?project=206663L01&pid=D375A&version=-1&floor=1F&beforePid=EL_P001,EL_P002
        //http://localhost:8070/simulateup/simulatePid?project=206663L01&pid=D375A&subVersions=EL_P001:3,EL_P002:-1
        log.info("simulatePid project:{}, pid:{}, floor:{}, version:{}, test:{}, beforePid:{}, subVersions:{}",
                project, pid, floor, version, test, beforePid, subVersions);

        try {
            // 버전을 고르면 그 버전, 아니면 테스트 토글(-1), 둘 다 없으면 최신(null)
            Integer runVersion = version != null ? version : (test ? (Integer) SimConsts.TEST_VERSION : null);
            PIDSimulResult result = pidSimulatorUpService.simulate(project, pid, floor, runVersion, splitParam(beforePid),
                    parseSubVersions(subVersions));
            return ResponseEntity.ok(result);
        } catch (Exception e) {
            log.error("simulatePid error project:{}, pid:{}", project, pid, e);

            Map<String, Object> error = new HashMap<>();
            error.put("error", e.getMessage());
            return ResponseEntity.internalServerError().body(error);
        }
    }

    @Description("블럭 수량 계산 (EL_P+블럭 결과변수마다 PICK 을 넣어 블럭 PID 실행)")
    @GetMapping("/calcBlockQty")
    @ResponseBody
    @CrossOrigin
    public ResponseEntity<Object> calcBlockQty(@RequestParam String project,
                                               @RequestParam String pid,
                                               @RequestParam(required = false) String floor,
                                               @RequestParam(required = false) Integer version,
                                               @RequestParam(required = false) Integer elpVersion,
                                               @RequestParam(required = false) String beforePid,
                                               @RequestParam(required = false) String asOfDate,
                                               @RequestParam(defaultValue = "false") boolean pickCmt) {
        //http://localhost:8070/simulateup/calcBlockQty?project=206663L01&pid=B181B
        //http://localhost:8070/simulateup/calcBlockQty?project=206663L01&pid=B181B&asOfDate=2026-10-01
        //http://localhost:8070/simulateup/calcBlockQty?project=206663L01&pid=B181B&version=-1&elpVersion=3
        //http://localhost:8070/simulateup/calcBlockQty?project=206663L01&pid=B181B&pickCmt=true
        log.info("calcBlockQty project:{}, pid:{}, floor:{}, version:{}, elpVersion:{}, beforePid:{}, asOfDate:{}, pickCmt:{}",
                project, pid, floor, version, elpVersion, beforePid, asOfDate, pickCmt);
        try {
            return ResponseEntity.ok(pidSimulatorUpService.calcBlockQty(project, pid, floor, version, elpVersion,
                    splitParam(beforePid), asOfDate, pickCmt));
        } catch (Exception e) {
            log.error("calcBlockQty error project:{}, pid:{}", project, pid, e);

            Map<String, Object> error = new HashMap<>();
            error.put("error", e.getMessage());
            return ResponseEntity.internalServerError().body(error);
        }
    }

    @Description("블럭번호 PID 의 PICK 후보 (자재수배 PID 결과변수 elpPid / elpPid_번호)")
    @GetMapping("/pickKeys")
    @ResponseBody
    @CrossOrigin
    public ResponseEntity<Object> pickKeys(@RequestParam String project,
                                           @RequestParam String pid,
                                           @RequestParam(required = false) String floor,
                                           @RequestParam(required = false) String beforePid) {
        //http://localhost:8070/simulateup/pickKeys?project=206663L01&pid=B181B
        try {
            return ResponseEntity.ok(pidSimulatorUpService.getPickKeys(project, pid, floor, splitParam(beforePid)));
        } catch (Exception e) {
            log.error("pickKeys error project:{}, pid:{}", project, pid, e);

            Map<String, Object> error = new HashMap<>();
            error.put("error", e.getMessage());
            return ResponseEntity.internalServerError().body(error);
        }
    }

    @Description("블럭번호 PID 를 PICK 지정으로 시뮬레이션 (응답은 simulatePid 와 동일)")
    @GetMapping("/simulatePidPick")
    @ResponseBody
    @CrossOrigin
    public ResponseEntity<Object> simulatePidPick(@RequestParam String project,
                                                  @RequestParam String pid,
                                                  @RequestParam String pick,
                                                  @RequestParam(required = false) String floor,
                                                  @RequestParam(required = false) Integer version,
                                                  @RequestParam(required = false) String beforePid,
                                                  @RequestParam(required = false) String subVersions) {
        //http://localhost:8070/simulateup/simulatePidPick?project=206663L01&pid=B181B&pick=EL_PB181B_1
        log.info("simulatePidPick project:{}, pid:{}, pick:{}, floor:{}, version:{}, beforePid:{}, subVersions:{}",
                project, pid, pick, floor, version, beforePid, subVersions);
        try {
            PIDSimulResult result = pidSimulatorUpService.simulateWithPick(project, pid, floor, version, splitParam(beforePid),
                    parseSubVersions(subVersions), pick);
            return ResponseEntity.ok(result);
        } catch (Exception e) {
            log.error("simulatePidPick error project:{}, pid:{}, pick:{}", project, pid, pick, e);

            Map<String, Object> error = new HashMap<>();
            error.put("error", e.getMessage());
            return ResponseEntity.internalServerError().body(error);
        }
    }

    @Description("기준일 PID 실행 API : 호기번호 + 일자 + PID → 그 일자 이전 가장 가까운 버전(하위 PID 포함)으로 실행한 최종 OUTPUT")
    @PostMapping("/simulatePidAsOf")
    @ResponseBody
    @CrossOrigin
    public ResponseEntity<Object> simulatePidAsOf(@RequestParam String hogi,
                                                  @RequestParam String date,
                                                  @RequestParam String pid) {
        //POST http://localhost:8070/simulateup/simulatePidAsOf   (hogi=206663L01, date=20261001, pid=EL_A101A)
        log.info("simulatePidAsOf hogi:{}, date:{}, pid:{}", hogi, date, pid);
        try {
            // 부하 보호 : 같은 (호기, 기준일, PID) 는 캐시 결과, 동시 실행 수를 넘으면 429
            return ResponseEntity.ok(pidAsOfGuard.execute(hogi, date, pid,
                    () -> pidSimulatorUpService.simulateAsOf(hogi, date, pid)));
        } catch (PIDAsOfGuard.TooManyRequestsException e) {
            Map<String, Object> error = new HashMap<>();
            error.put("error", e.getMessage());
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).header("Retry-After", "5").body(error);
        } catch (Exception e) {
            log.error("simulatePidAsOf error hogi:{}, date:{}, pid:{}", hogi, date, pid, e);

            Map<String, Object> error = new HashMap<>();
            error.put("error", e.getMessage());
            return ResponseEntity.internalServerError().body(error);
        }
    }

    @Description("PID 버전 목록 (TEST 버전 먼저, 그 다음 최신순 / 항목 {version, latest})")
    @GetMapping("/pidVersions")
    @ResponseBody
    @CrossOrigin
    public ResponseEntity<Object> pidVersions(@RequestParam String pid) {
        //http://localhost:8070/simulateup/pidVersions?pid=D375A
        try {
            return ResponseEntity.ok(pidSimulatorUpService.getPidVersions(pid));
        } catch (Exception e) {
            log.error("pidVersions error pid:{}", pid, e);

            Map<String, Object> error = new HashMap<>();
            error.put("error", e.getMessage());
            return ResponseEntity.internalServerError().body(error);
        }
    }

    /** "EL_P001:3,EL_P002:-1" → {EL_P001=3, EL_P002=-1} (형식이 틀리면 오류) */
    private static Map<String, Integer> parseSubVersions(String value) {
        Map<String, Integer> map = new LinkedHashMap<>();
        for (String item : splitParam(value)) {
            int i = item.lastIndexOf(':');
            if (i <= 0 || i == item.length() - 1)
                throw new IllegalArgumentException("하위 PID 버전 형식이 잘못되었습니다 (PID:버전) : " + item);
            try {
                map.put(item.substring(0, i).trim(), Integer.valueOf(item.substring(i + 1).trim()));
            } catch (NumberFormatException e) {
                throw new IllegalArgumentException("하위 PID 버전이 숫자가 아닙니다 : " + item);
            }
        }
        return map;
    }

    /** "a, b,c" → [a, b, c] (빈 값 제외) */
    private static List<String> splitParam(String value) {
        List<String> list = new ArrayList<>();
        if (value == null)
            return list;
        for (String v : value.split("[,\\s]+")) {
            if (!v.trim().isEmpty())
                list.add(v.trim());
        }
        return list;
    }
}
