package com.kyhslam.controller.design;

import com.kyhslam.service.design.DesignService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Description;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;

/**
 * 설계리스트 조회, 설계 현황 대시보드 (공통DB COMPRD)
 */
@Slf4j
@Controller
@RequiredArgsConstructor
public class DesignController {

    private final DesignService designService;

    @Description("설계 현황 대시보드 화면")
    @GetMapping("/design/dashboard")
    public String designDashboard() {
        return "thymeleaf/design/designDashboard";
    }

    @Description("설계 현황 대시보드 데이터 (JSON) - 그 해에 기계나 전기 설계를 마친 호기. refresh=true 면 DB 를 다시 읽는다")
    @GetMapping("/design/dashboard/data")
    @ResponseBody
    public ResponseEntity<?> designDashboardData(@RequestParam int year, @RequestParam(defaultValue = "false") boolean refresh) {
        log.info("designDashboardData year:{}, refresh:{}", year, refresh);
        try {
            return ResponseEntity.ok(designService.dashboard(year, refresh));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @Description("설계 현황 대시보드 EXCEL 다운로드 - 화면이 집계한 시트(필터 반영)를 받아 파일로 만든다")
    @PostMapping("/design/dashboard/excel")
    @ResponseBody
    public ResponseEntity<?> designDashboardExcel(@RequestBody List<DesignService.DashboardSheet> sheets) {
        log.info("designDashboardExcel sheets:{}", sheets.size());
        try {
            return excelFile("설계현황", designService.toDashboardExcel(sheets));
        } catch (Exception e) {
            log.error("designDashboardExcel error", e);
            return ResponseEntity.internalServerError().body(Map.of("error", "엑셀 파일을 만들지 못했습니다."));
        }
    }

    @Description("설계리스트 조회 화면")
    @GetMapping("/design/list")
    public String designList() {
        return "thymeleaf/design/designListView";
    }

    @Description("설계리스트 시각화 분석 화면")
    @GetMapping("/design/list/graph")
    public String designListGraph() {
        return "thymeleaf/design/designListGraph";
    }

    @Description("설계리스트 조회 (JSON) - no 가 있으면 현장별, 없으면 설계완료일 기간별")
    @GetMapping("/design/list/search")
    @ResponseBody
    public ResponseEntity<?> searchDesignList(
            @RequestParam(required = false) String no,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        log.info("searchDesignList no:{}, from:{}, to:{}", no, from, to);
        try {
            return ResponseEntity.ok(no != null ? designService.searchByProject(no) : designService.searchByPeriod(from, to));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @Description("설계리스트 EXCEL 다운로드 - 화면에 조회된 행(필터·정렬 반영)을 받아 파일로 만든다")
    @PostMapping("/design/list/excel")
    @ResponseBody
    public ResponseEntity<?> designListExcel(@RequestBody List<Map<String, String>> rows) {
        log.info("designListExcel rows:{}", rows.size());
        try {
            return excelFile("설계리스트", designService.toExcel(rows));
        } catch (Exception e) {
            log.error("designListExcel error rows={}", rows.size(), e);
            return ResponseEntity.internalServerError().body(Map.of("error", "엑셀 파일을 만들지 못했습니다."));
        }
    }

    private static ResponseEntity<byte[]> excelFile(String name, byte[] file) {
        String fileName = name + "_" + LocalDateTime.now(ZoneId.of("Asia/Seoul")).format(DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss")) + ".xlsx";
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(fileName, StandardCharsets.UTF_8).build().toString())
                .body(file);
    }
}
