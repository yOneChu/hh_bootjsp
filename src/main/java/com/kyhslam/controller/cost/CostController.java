package com.kyhslam.controller.cost;

import com.kyhslam.service.cost.CostService;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.springframework.context.annotation.Description;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Map;

/**
 * 원가 로직 PID 상세 검색 (COSTVARIANT_H / COSTVARIANT_D), 자재 단가 조회 (EPRO.ESPINFO)
 */
@Slf4j
@Controller
@RequiredArgsConstructor
public class CostController {

    private final CostService costService;

    @Description("원가 로직 PID 상세 검색 화면")
    @GetMapping("/cost/logicpid")
    public String costLogicPid() {
        return "thymeleaf/cost/searchCostLogicPID";
    }

    @Description("원가 로직 PID 상세 조회 (JSON)")
    @PostMapping("/cost/searchCostPIDJson")
    @ResponseBody
    public List<Map<String, String>> searchCostPIDJson(@ModelAttribute CostService.Criteria criteria) {
        log.info("searchCostPIDJson criteria:{}", criteria);
        try {
            return costService.searchCostPID(criteria);
        } catch (Exception e) {
            // 화면은 data[0].msg 를 토스트로 보여준다
            return List.of(Map.of("msg", "조회 중 오류가 발생했습니다. (" + e.getMessage() + ")"));
        }
    }

    @Description("원가 최초 등록 조회 - VAL1 ~ VAL20 컬럼 대상")
    @PostMapping("/cost/findFirstCostPID")
    @ResponseBody
    public List<Map<String, String>> findFirstCostPID(String pid, String word) {
        return firstCostPID(pid, word, false);
    }

    @Description("원가 최초 등록 조회 - SPEC1~30, CON1~30, KEY1~20, VAL1~20 전체 컬럼 대상")
    @PostMapping("/cost/findFirstCostPIDAsALLColumn")
    @ResponseBody
    public List<Map<String, String>> findFirstCostPIDAsALLColumn(String pid, String word) {
        return firstCostPID(pid, word, true);
    }

    private List<Map<String, String>> firstCostPID(String pid, String word, boolean allColumn) {
        log.info("findFirstCostPID pid:{}, word:{}, allColumn:{}", pid, word, allColumn);
        try {
            return costService.findFirstCostPID(word, pid, allColumn);
        } catch (Exception e) {
            // 화면은 [ { msg } ] 형태면 안내 메시지로 보여준다
            return List.of(Map.of("msg", "조회 중 오류가 발생했습니다. (" + e.getMessage() + ")"));
        }
    }

    @Description("원가 로직 PID 상세 조회 EXCEL 다운로드")
    @PostMapping("/cost/searchCostPIDExcel")
    public void searchCostPIDExcel(HttpServletResponse response, @ModelAttribute CostService.Criteria criteria) throws IOException {

        List<Map<String, String>> dataList = costService.searchCostPID(criteria);
        List<String> cols = CostService.COLUMNS;

        String timestamp = new SimpleDateFormat("yyyyMMdd_HHmmss").format(new Date());
        String fileName = URLEncoder.encode("COST_" + (criteria.pid() == null ? "" : criteria.pid().trim()) + "_" + timestamp + ".xlsx",
                StandardCharsets.UTF_8).replace("+", "%20");

        response.setContentType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        response.setHeader("Content-Disposition", "attachment; filename=\"" + fileName + "\"");

        SXSSFWorkbook workbook = new SXSSFWorkbook(100);
        try {
            Sheet sheet = workbook.createSheet("Sheet1");

            CellStyle headerStyle = workbook.createCellStyle();
            headerStyle.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
            headerStyle.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            setThinBorder(headerStyle);
            headerStyle.setAlignment(HorizontalAlignment.CENTER);
            headerStyle.setVerticalAlignment(VerticalAlignment.CENTER);
            Font headerFont = workbook.createFont();
            headerFont.setBold(true);
            headerFont.setFontHeightInPoints((short) 11);
            headerFont.setFontName("맑은 고딕");
            headerStyle.setFont(headerFont);

            CellStyle bodyStyle = workbook.createCellStyle();
            setThinBorder(bodyStyle);
            bodyStyle.setVerticalAlignment(VerticalAlignment.CENTER);
            bodyStyle.setAlignment(HorizontalAlignment.LEFT);
            Font bodyFont = workbook.createFont();
            bodyFont.setFontHeightInPoints((short) 10);
            bodyFont.setFontName("맑은 고딕");
            bodyStyle.setFont(bodyFont);

            Row header = sheet.createRow(0);
            for (int i = 0; i < cols.size(); i++) {
                Cell cell = header.createCell(i);
                cell.setCellValue(cols.get(i));
                cell.setCellStyle(headerStyle);
            }
            sheet.setAutoFilter(new CellRangeAddress(0, 0, 0, cols.size() - 1));
            sheet.createFreezePane(1, 1);

            for (int r = 0; r < dataList.size(); r++) {
                Map<String, String> dto = dataList.get(r);
                Row row = sheet.createRow(r + 1);
                for (int i = 0; i < cols.size(); i++) {
                    Cell cell = row.createCell(i);
                    cell.setCellValue(dto.getOrDefault(cols.get(i), ""));
                    cell.setCellStyle(bodyStyle);
                }
            }

            for (int i = 0; i < 4; i++) sheet.setColumnWidth(i, 18 * 256);

            workbook.write(response.getOutputStream());
            response.getOutputStream().flush();
        } finally {
            workbook.dispose();
            workbook.close();
        }
    }

    @Description("자재 단가 조회 화면")
    @GetMapping("/cost/partprice")
    public String partPrice() {
        return "thymeleaf/cost/searchPartCostView";
    }

    @Description("자재 단가 조회 (JSON) - 공통DB EPRO.ESPINFO")
    @GetMapping("/cost/partprice/search")
    @ResponseBody
    public ResponseEntity<?> searchPartPrice(@RequestParam(defaultValue = "") String partNo) {
        log.info("searchPartPrice partNo:{}", partNo);
        if (partNo.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "자재번호를 입력하세요."));
        }
        try {
            return ResponseEntity.ok(costService.searchPartPrice(partNo));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    private static void setThinBorder(CellStyle style) {
        style.setBorderTop(BorderStyle.THIN);
        style.setBorderBottom(BorderStyle.THIN);
        style.setBorderLeft(BorderStyle.THIN);
        style.setBorderRight(BorderStyle.THIN);
    }
}
