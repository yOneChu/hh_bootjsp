package com.kyhslam.excel;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kyhslam.util.ProductCommonUtil;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.util.StopWatch;

import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * PID 'CALC_CAR_WT' 시뮬을 돌려서 엑셀에 입력된 호기들의 카자중에 사용되는 변수값 추출하는 기능
 */
public class EXCEL_20261208 {

    /** 서버 주소 */
    private static final String BASE_URL = System.getProperty("baseUrl", "https://vault-in.hdel.co.kr:8070");
    private static final String API_PATH = "/simulateup/simulatePidAsOf";


    public static void main(String[] args) {

        StopWatch sw = new StopWatch();
        sw.start();

        String fileName = "c:\\excel\\BALANCE_2026.xlsx";
        // 원본 보호를 위해 결과는 별도 파일로 저장
        //String outFileName = fileName.replace(".xlsx", "_result.xlsx");

        final String BLOCK_NO = "B120B03";
        final int START_ROW = 7800;      // 데이터 시작 행 (0부터 셈)
        final int HOGI_COL = 0;       // 호기번호 열
        final int RESULT_COL = 27;    // 결과 기록 열
        final int BATCH_SIZE = 300;   // 한 번에 조회할 호기 수

        Workbook workbook = null;

        try {

            // 1. 엑셀 파일 읽기
            try (FileInputStream fis = new FileInputStream(fileName)) {
                workbook = new XSSFWorkbook(fis);
            }

            //Sheet sheet = workbook.getSheet("Sheet2");
            Sheet sheet = workbook.getSheetAt(0);
            System.out.println("sheet = " + sheet.getSheetName());

            // 2. 0열의 호기번호 수집 (행 번호 → 호기번호). 빈 행·숨김 행·빈 호기는 건너뜀
            DataFormatter fmt = new DataFormatter();
            Map<Integer, String> rowHogi = new LinkedHashMap<>();
            int lastRow = sheet.getLastRowNum();
            for (int i = START_ROW; i <= lastRow; i++) {
                Row row = sheet.getRow(i);
                if (row == null || row.getZeroHeight()) continue;

                String hogi = fmt.formatCellValue(row.getCell(HOGI_COL)).trim();
                if (hogi.isEmpty()) continue;

                rowHogi.put(i, hogi);
            }
            List<String> hogiList = new ArrayList<>(new LinkedHashSet<>(rowHogi.values()));
            System.out.println("대상 행 = " + rowHogi.size() + " , 호기(중복 제외) = " + hogiList.size());

            // 3. 300개씩 끊어서 조회 → 호기번호 → "1"/"0"
            Map<String, String> flagByHogi = new HashMap<>();
            for (int from = 0; from < hogiList.size(); from += BATCH_SIZE) {
                List<String> batch = hogiList.subList(from, Math.min(from + BATCH_SIZE, hogiList.size()));
                System.out.println("조회 " + (from + 1) + " ~ " + (from + batch.size()) + " / " + hogiList.size());

                ArrayList<HashMap<String, String>> res = ProductCommonUtil.checkModifyAsBlockNoList(batch, BLOCK_NO);
                for (HashMap<String, String> m : res) {
                    flagByHogi.putAll(m);
                }
            }

            // 4. 각 행의 27열에 결과 기록
            int modifiedCnt = 0;
            for (Map.Entry<Integer, String> e : rowHogi.entrySet()) {
                String flagVal = flagByHogi.getOrDefault(e.getValue(), "0");
                if ("1".equals(flagVal)) modifiedCnt++;

                Row row = sheet.getRow(e.getKey());
                Cell cell = row.getCell(RESULT_COL);
                if (cell == null) cell = row.createCell(RESULT_COL);
                cell.setCellValue(flagVal);
            }
            System.out.println("수정 이력 있음 = " + modifiedCnt + " 행 / " + rowHogi.size() + " 행");


            // 5. 저장
            try (FileOutputStream fos = new FileOutputStream(fileName)) {
                workbook.write(fos);
            }

        } catch (Exception e) {
            e.printStackTrace();
        } finally {
            try {
                if (workbook != null) workbook.close();
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        sw.stop();

        long millis = sw.getTotalTimeMillis();

        double seconds = millis / 1000.0;
        double minutes = seconds / 60.0;

        System.out.println("⏱ 수행 시간:");
        System.out.printf("   - %.3f 초%n", seconds);
        System.out.printf("   - %.3f 분%n", minutes);
    }



    /**
     * API 호출 → 최종 OUTPUT (KEY → 값). 200 이 아니면 실패 처리한다.
     */
    private static Map<String, Object> callAsOf(String hogi, String date, String pid) throws Exception {
        String form = "hogi=" + enc(hogi) + "&date=" + enc(date) + "&pid=" + enc(pid);

        HttpRequest request = HttpRequest.newBuilder(URI.create(BASE_URL + API_PATH))
                .timeout(Duration.ofMinutes(5))
                .header("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
                .header("Accept", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(form))
                .build();

        System.out.println("POST " + BASE_URL + API_PATH + "  (" + form + ")");
        long start = System.currentTimeMillis();
        HttpResponse<String> response = HttpClient.newHttpClient()
                .send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        //System.out.println("Response Code : " + response.statusCode()
                //+ " (" + (System.currentTimeMillis() - start) + "ms)");

        if (response.statusCode() != 200)
            System.out.println("Response Body : " + response.body());
        assertEquals(200, response.statusCode(), "API 호출 실패 : " + response.body());

        ObjectMapper mapper = new ObjectMapper();

        return mapper.readValue(response.body(), new TypeReference<LinkedHashMap<String, Object>>() {});
    }

    private static String enc(String v) {
        return URLEncoder.encode(v, StandardCharsets.UTF_8);
    }
}
