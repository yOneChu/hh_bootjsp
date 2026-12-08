package com.kyhslam.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kyhslam.dto.CodeDTO;
import com.kyhslam.dto.PartWhere;
import com.kyhslam.dto.ProductDto;
import com.kyhslam.service.SubaeService;
import com.kyhslam.util.ElvInfoCommonUtil;
import com.kyhslam.util.PLM_DB_Definition;
import com.kyhslam.util.PartRelationUtil;
import org.springframework.web.bind.annotation.RequestParam;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseBody;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Controller
@Slf4j
@RequiredArgsConstructor
public class AnalysisController {
    /**
     * PLM 기반 영업사양-제품 연계 분석(통계)
     */

    private final SubaeService subaeService;

    /**
     * 데이터분석 화면 (최신)
     * @return
     */
    @GetMapping("/dash/searchPartAnalysis")
    public String searchPartFinderTest() {
        //return "subaeLogic/searchPartFinder";
        //return "thymeleaf/searchPartAnalysis";
        return "thymeleaf/logic/searchPartAnalysisV2";
    }

    /**
     * 블럭 자재 수량관계 분석 화면
     * (여러 블럭번호의 자재 수량 관계 — 조회는 /dash/searchMissPartofProduct 를 블럭별로 재사용)
     */
    @GetMapping("/dash/searchPartRelation")
    public String searchPartRelation() {
        return "thymeleaf/logic/searchPartRelationView";
    }

    /**
     * 블럭 자재 수량관계 그래프 분석 화면 (새 탭)
     * 데이터는 분석 화면이 넘겨준 결과(window.opener / localStorage)를 쓴다 — 서버 조회 없음
     */
    @GetMapping("/dash/searchPartRelation/graph")
    public String searchPartRelationGraph() {
        return "thymeleaf/logic/searchPartRelationGraph";
    }

    /**
     * 블럭 수량 동향 분석 화면
     * (블럭번호 1개를 사용하는 호기들의 수량 추이 — 현재는 UI 초안, 샘플 데이터로 렌더)
     */
    @GetMapping("/dash/analyzeOneBlock")
    public String analyzeOneBlock() {
        return "thymeleaf/analysis/analyzeOneBlock";
    }

    /**
     * 블럭 수량 시각화 분석 (analyzeOneBlock 의 [시각화분석] 버튼으로 여는 새 탭)
     * 데이터는 opener(window.__obGraph) / localStorage 로 넘겨받으므로 서버 조회 없음
     */
    @GetMapping("/dash/analyzeOneBlock/graph")
    public String analyzeOneBlockGraph() {
        return "thymeleaf/analysis/analyzeOneBlockGraphy";
    }

    /**
     * 블럭 자재 수량관계 화면 전용 — 호기별 기계담당자(ELV_INFO$VF.MANAGER_M)
     * @param productNos 호기번호 목록 (productNos=A&productNos=B ...)
     */
    @PostMapping("/dash/searchPartRelation/managers")
    @ResponseBody
    public Map<String, String> searchPartRelationManagers(@RequestParam(value = "productNos", required = false) List<String> productNos) {
        return PartRelationUtil.findMechManagers(productNos);
    }

    @PostMapping("/dash/findCodeList")
    @ResponseBody
    @CrossOrigin
    public ArrayList<CodeDTO> findBrand(String typeName) {
        ArrayList<CodeDTO> result = ElvInfoCommonUtil.findCodeList(typeName);
        return result;
    }

    //조회결과 그래프/통계 팝업 화면
    @GetMapping("/dash/searchGraph")
    public String searchGraph() {

        return "thymeleaf/searchPartGraph";
    }

    @GetMapping("/dash/searchInteractive")
    public String searchInteractive() {

        return "thymeleaf/searchInteractive";
    }

    //조회결과 동적 그래프 팝업 화면 (동적 조건 Key 포함 전체 컬럼 자유 분석)
    @GetMapping("/dash/searchDynamicGraph")
    public String searchDynamicGraph() {

        return "thymeleaf/searchDynamicGraph";
    }

    /**
     * 자재번호가 사용되고 있는 모든 제품 찾기
     *
     * @param whereCond – 검색 조건 (kvConditions 포함)
     * @return
     */
    @PostMapping("/dash/searchMissPartofProduct")
    @ResponseBody
    @CrossOrigin
    public ArrayList<HashMap<String, String>> searchMissPartofProduct(PartWhere whereCond) {
        log.info("searchMissPartofProduct whereCond={}", whereCond);

        ArrayList<String> keyList = new ArrayList<>();
        ArrayList<String> opList = new ArrayList<>();
        ArrayList<String> valList = new ArrayList<>();


        /* ── 동적 K-V 조건 파싱 & 출력 ── */
        String kvJson = whereCond.getKvConditions();
        if (kvJson != null && !kvJson.isBlank()) {
            try {
                ObjectMapper mapper = new ObjectMapper();
                List<Map<String, String>> kvList =
                        mapper.readValue(kvJson, new TypeReference<List<Map<String, String>>>() {});

                log.info("=== KV 조건 목록 (총 {}건) ===", kvList.size());
                for (int i = 0; i < kvList.size(); i++) {
                    Map<String, String> kv = kvList.get(i);
                    String key   = kv.getOrDefault("key",   "");
                    String op    = kv.getOrDefault("op",    "");
                    String value = kv.getOrDefault("value", "");
                    keyList.add(key);
                    opList.add(op);
                    valList.add(value);
                    log.info("  [{}] key={} | op={} | value={}", i + 1, key, op, value);
                }
                log.info("================================");
            } catch (Exception e) {
                log.warn("kvConditions 파싱 실패: {}", e.getMessage());
            }
        }

        //ArrayList<ProductDto> result = new ArrayList<>();
        ArrayList<HashMap<String, String>> result = new ArrayList<>();
        result = subaeService.findPartOfProduct_v2(whereCond);
        return result;
    }

    @GetMapping("/dash/viewLogic")
    @CrossOrigin
    public String viewLogic(String key) {
        //http://localhost:8070/dash/viewLogic
        //https://vault-in.hdel.co.kr:8070/apiv2/getPIDMetaInfo?key=subae

        return "thymeleaf/logic/readDBFile";
    }

    @GetMapping("/dash/balance")
    @CrossOrigin
    public String balance(String key) {
        //http://localhost:8070/dash/viewLogic
        //https://vault-in.hdel.co.kr:8070/apiv2/getPIDMetaInfo?key=subae

        return "thymeleaf/balance/balanceManual";
    }

}
