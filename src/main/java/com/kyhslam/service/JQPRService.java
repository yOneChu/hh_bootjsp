package com.kyhslam.service;

import com.kyhslam.domain.JQPR;
import com.kyhslam.dto.HogiExportDTO;
import com.kyhslam.dto.JqprDTO;
import com.kyhslam.repository.JQPRRepository;
import com.kyhslam.repository.JqprSearchCond;
import com.kyhslam.util.CommonDBConnection;
import com.kyhslam.util.VaultDBConnection;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.File;
import java.io.FileInputStream;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.text.SimpleDateFormat;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Slf4j
@Service
@RequiredArgsConstructor
public class JQPRService {

    private final JQPRRepository jqprRepository;


    public ArrayList<JqprDTO> getJqplDashbard() {
        LocalDate now = LocalDate.now();
        String todayValue = now.toString();

        ArrayList<JqprDTO> result = new ArrayList<>();

        PreparedStatement pstmt = null;
        ResultSet rs 			= null;
        Connection con          = null;
        try {
            con = VaultDBConnection.getConnection();

            StringBuffer sql = new StringBuffer();
            sql.append(" SELECT  ");
            sql.append(" A.DASH_PUBLICDATA_ID, BOM_STATUS, COMPLETE_STATUS, CRE_DATE, CREATOR, E_USER, ETC_TEAM, ETC_TEAM_COST, ");
            sql.append(" F_COMPANY, F_COMPANY_COST, FAIL_COST, HOGI, ITEM_TYPE, JAJE_COST, JQPR_NO, JQPR_TYPE, M_USER, MANAGE_NO, ");
            sql.append(" NOMO_COST, PROBLEM_CAUSE, ");
            sql.append(" PROBLEM_PART, PROBLEM_STATUS, PROJECT_NAME, RECEPT_DATE, STATUS, STATUS02, ");
            sql.append(" TEAM01, TEAM01COST, TEAM02, TEAM02COST, TEAM03, TEAM03COST, TYPE_CODE ");
            sql.append(" FROM jqpr_data A ");

            pstmt = con.prepareStatement(sql.toString());

            rs = pstmt.executeQuery();

            while(rs.next()) {
                //String batch_date = rs.getString("batch_date") == null ? "" : rs.getString("batch_date");
                String BOM_STATUS = rs.getString("BOM_STATUS") == null ? "" : rs.getString("BOM_STATUS");
                String COMPLETE_STATUS = rs.getString("COMPLETE_STATUS") == null ? "" : rs.getString("COMPLETE_STATUS");


                String CRE_DATE = rs.getString("CRE_DATE") == null ? "" : rs.getString("CRE_DATE");
                String CREATOR = rs.getString("CREATOR") == null ? "" : rs.getString("CREATOR");
                String E_USER = rs.getString("E_USER") == null ? "" : rs.getString("E_USER");
                String ETC_TEAM = rs.getString("ETC_TEAM") == null ? "" : rs.getString("ETC_TEAM");
                String ETC_TEAM_COST = rs.getString("ETC_TEAM_COST") == null ? "" : rs.getString("ETC_TEAM_COST");

                String F_COMPANY = rs.getString("F_COMPANY") == null ? "" : rs.getString("F_COMPANY");
                String F_COMPANY_COST = rs.getString("F_COMPANY_COST") == null ? "" : rs.getString("F_COMPANY_COST");
                String FAIL_COST = rs.getString("FAIL_COST") == null ? "" : rs.getString("FAIL_COST");

                String HOGI = rs.getString("HOGI") == null ? "" : rs.getString("HOGI");
                String JAJE_COST = rs.getString("JAJE_COST") == null ? "" : rs.getString("JAJE_COST");
                String ITEM_TYPE = rs.getString("ITEM_TYPE") == null ? "" : rs.getString("ITEM_TYPE");
                String JQPR_NO = rs.getString("JQPR_NO") == null ? "" : rs.getString("JQPR_NO");
                String JQPR_TYPE = rs.getString("JQPR_TYPE") == null ? "" : rs.getString("JQPR_TYPE");

                String M_USER = rs.getString("M_USER") == null ? "" : rs.getString("M_USER");
                String MANAGE_NO = rs.getString("MANAGE_NO") == null ? "" : rs.getString("MANAGE_NO");
                String NOMO_COST = rs.getString("NOMO_COST") == null ? "" : rs.getString("NOMO_COST");
                String PROBLEM_CAUSE = rs.getString("PROBLEM_CAUSE") == null ? "" : rs.getString("PROBLEM_CAUSE");


                String PROBLEM_PART = rs.getString("PROBLEM_PART") == null ? "" : rs.getString("PROBLEM_PART");
                String PROBLEM_STATUS = rs.getString("PROBLEM_STATUS") == null ? "" : rs.getString("PROBLEM_STATUS");
                String PROJECT_NAME = rs.getString("PROJECT_NAME") == null ? "" : rs.getString("PROJECT_NAME");
                String RECEPT_DATE = rs.getString("RECEPT_DATE") == null ? "" : rs.getString("RECEPT_DATE");
                String STATUS = rs.getString("STATUS") == null ? "" : rs.getString("STATUS");
                String STATUS02 = rs.getString("STATUS02") == null ? "" : rs.getString("STATUS02");

                String TEAM01 = rs.getString("TEAM01") == null ? "" : rs.getString("TEAM01");
                String TEAM01COST = rs.getString("TEAM01COST") == null ? "" : rs.getString("TEAM01COST");
                String TEAM02 = rs.getString("TEAM02") == null ? "" : rs.getString("TEAM02");
                String TEAM02COST = rs.getString("TEAM02COST") == null ? "" : rs.getString("TEAM02COST");
                String TEAM03 = rs.getString("TEAM03") == null ? "" : rs.getString("TEAM03");
                String TEAM03COST = rs.getString("TEAM03COST") == null ? "" : rs.getString("TEAM03COST");

                String TYPE_CODE = rs.getString("TYPE_CODE") == null ? "" : rs.getString("TYPE_CODE");

                JqprDTO dto = new JqprDTO();
                dto.setJqprNo(JQPR_NO);
                dto.setManageNo(MANAGE_NO);
                dto.setStatus(STATUS);
                dto.setStatus02(STATUS02);
                dto.setBomStatus(BOM_STATUS);
                dto.setReceptDate(RECEPT_DATE);

                dto.setEUser(E_USER);
                dto.setMUser(M_USER);

                dto.setProjectName(PROJECT_NAME);
                dto.setProblemPart(PROBLEM_PART);
                dto.setHogi(HOGI);
                dto.setCreator(CREATOR);
                dto.setCreDate(CRE_DATE);
                dto.setJqprType(JQPR_TYPE);
                dto.setProblemStatus(PROBLEM_STATUS);
                dto.setProblemCause(PROBLEM_CAUSE);
                dto.setTypeCode(TYPE_CODE);
                dto.setItemType(ITEM_TYPE);
                dto.setJajeCost(JAJE_COST);
                dto.setNomoCost(NOMO_COST);
                dto.setFailCost(FAIL_COST);

                dto.setTeam01(TEAM01);
                dto.setTeam01Cost(TEAM01COST);
                dto.setTeam02(TEAM02);
                dto.setTeam02Cost(TEAM02COST);
                dto.setTeam03(TEAM03);
                dto.setTeam03Cost(TEAM03COST);

                dto.setFCompany(F_COMPANY);
                dto.setFCompanyCost(F_COMPANY_COST);

                dto.setEtcTeam(ETC_TEAM);
                dto.setEtcTeamCost(ETC_TEAM_COST);
                dto.setCompleteStatus(COMPLETE_STATUS);
                //System.out.println(JQPR_NO + " > " + PROBLEM_CAUSE + " > " + JQPR_TYPE);

                result.add(dto);
            } // end while



        } catch (Exception e) {
            e.printStackTrace();
        } finally {
            VaultDBConnection.disconnect(con, pstmt, rs);
        }

        return result;
    }

    @Transactional
    public void getJQPRData() {
        LocalDate now = LocalDate.now();
        String todayValue = now.toString();

        Connection con = null;
        PreparedStatement pstmt = null;
        ResultSet rs = null;

        try {
            Class.forName("com.microsoft.sqlserver.jdbc.SQLServerDriver").newInstance();
            String url = "jdbc:sqlserver://;serverName=10.225.80.35;port=1433;databaseName=PLMPRDIF;encrypt=false;";
            String id = "SA";
            String pw = "AutodeskVault@26200";

            StringBuffer sql = new StringBuffer();


            sql.append(" with dummytalbe as    ");

            pstmt = con.prepareStatement(sql.toString());

            String type = "";
            pstmt.setString(1, type);
            pstmt.setString(2, type);
            pstmt.setString(3, type);
            pstmt.setString(4, type);
            pstmt.setString(5, type);

            rs = pstmt.executeQuery();

            int totalCnt = 0;
            while (rs.next()) {

            }
        } catch (Exception e) {
            e.printStackTrace();
        } finally {
            try {
                if (rs != null)
                    rs.close();
            } catch (SQLException ex) {
            }

            try {
                if (pstmt != null)
                    pstmt.close();
            } catch (SQLException ex) {
            }

            try {
                if (con != null)
                    con.close();
            } catch (SQLException ex) {
            }
        }
    }


    public void excelWriteProcess() {

        try {

            FileInputStream file = new FileInputStream(new File("JQPL-20250131.XLSX"));

            Workbook workbook = WorkbookFactory.create(file);
            Sheet sheet = workbook.getSheetAt(0);

            int rowCnt = sheet.getPhysicalNumberOfRows();

            System.out.println("rowCnt = " + rowCnt);

            for (int i = 1; i < rowCnt; i++) {
                Row row = sheet.getRow(i);

                Cell cell00 = row.getCell(0); //상태
                String status = cell00.getStringCellValue();

                Cell cell01 = row.getCell(1); //변상합의상태
                String status02 = cell01.getStringCellValue();

                Cell cell04 = row.getCell(4); //BOM상태
                String bomStatus = cell04.getStringCellValue();

                Cell cell05 = row.getCell(5); //기계설계
                String mUser = cell05.getStringCellValue();

                Cell cell06 = row.getCell(6); //전기설계
                String eUser = cell06.getStringCellValue();

                Cell cell08 = row.getCell(8); //JQPR NO
                String jqprNo = cell08.getStringCellValue();


                Cell cell09 = row.getCell(9); //접수일
                //String receptDate = cell09.getStringCellValue();
                Date cell09Date = cell09.getDateCellValue();
                //String a = new SimpleDateFormat("yyyy-mm-dd").format(receptDate);

                String receptDate = "";
                if (cell09Date != null) {
                    receptDate =new SimpleDateFormat("yyyy-MM-dd").format(cell09Date);
                }

                Cell cell10 = row.getCell(10); //관리번호
                String manageNo = cell10.getStringCellValue();

                Cell cell11 = row.getCell(11); //프로젝트명
                String pjtName = cell11.getStringCellValue();

                Cell cell12 = row.getCell(12); //문제자재명
                String problemPart = cell12.getStringCellValue();

                Cell cell13 = row.getCell(13); //호기
                String hogi = cell13.getStringCellValue();

                Cell cell15 = row.getCell(15); //작성자
                String creator = cell15.getStringCellValue();

                Cell cell26 = row.getCell(26); //JQPR 유형
                String jqprtType = cell26.getStringCellValue();

                Cell cell27 = row.getCell(27); //승인부서 결재상신자
                String comTeamCuser = cell27.getStringCellValue();

                Cell cell28 = row.getCell(28); //승인부서 결재상신일
                Date cell28Date = cell28.getDateCellValue();

                String comTeamDate = "";
                if (cell28Date != null) {
                    comTeamDate =new SimpleDateFormat("yyyy-MM-dd").format(cell28Date);
                }


                Cell cell29 = row.getCell(29); //최종결재자
                String comTeamRuser = cell29.getStringCellValue();

                Cell cell30 = row.getCell(30); //종결완료일
                Date cell30Date = cell30.getDateCellValue();
                String completeDate = "";
                if (cell30Date != null) {
                    completeDate =new SimpleDateFormat("yyyy-MM-dd").format(cell30Date);
                }



                Cell cell31 = row.getCell(31); //고장현상
                String problemStatus = cell31.getStringCellValue();

                Cell cell32 = row.getCell(32); //고장원인
                String problemCause = cell32.getStringCellValue();

                Cell cell33 = row.getCell(33); //분류코드
                String typeCode = cell33.getStringCellValue();

                Cell cell34 = row.getCell(34); //item분류명
                String itemType = cell34.getStringCellValue();

                Cell cell35 = row.getCell(35); //자재비
                String cost01 = Integer.toString((int)cell35.getNumericCellValue());

                Cell cell36 = row.getCell(36); //노무비
                String cost02 = Integer.toString((int)cell36.getNumericCellValue());

                Cell cell38 = row.getCell(38); //실패비용
                String failCost = Integer.toString((int)cell38.getNumericCellValue());


                Cell cell40 = row.getCell(40); //내부부서명1
                String team01 = "";
                if (cell40.getStringCellValue() != null) {
                    team01 = cell40.getStringCellValue();
                }

                Cell cell41 = row.getCell(41); //내부부서명1 비용
                String team01Cost = Integer.toString((int)cell41.getNumericCellValue());

                Cell cell42 = row.getCell(42); //내부부서명2
                String team02 = cell42.getStringCellValue();
                Cell cell43 = row.getCell(43); //내부부서명2 비용
                String team02Cost = Integer.toString((int)cell43.getNumericCellValue());

                Cell cell44 = row.getCell(44); //내부부서명3
                String team03 = cell44.getStringCellValue();
                Cell cell45 = row.getCell(45); //내부부서명3 비용
                String team03Cost = Integer.toString((int)cell45.getNumericCellValue());


                Cell cell46 = row.getCell(46); //외부업체명
                String fCompanyName = cell46.getStringCellValue();

                Cell cell47 = row.getCell(47); //업체변상금액
                String fCompanyCost = Integer.toString((int)cell47.getNumericCellValue());

                Cell cell50 = row.getCell(50); //기타부서명
                String etcTeamName = cell50.getStringCellValue();

                Cell cell51 = row.getCell(51); //기타부서비
                String etcTeamCost = Integer.toString((int)cell51.getNumericCellValue());

                Cell cell53 = row.getCell(53); //조치상태
                String completeStatus = cell53.getStringCellValue();

                JQPR dto = new JQPR();
                dto.setStatus(status);
                dto.setStatus02(status02);
                dto.setBomStatus(bomStatus);

                dto.setJqprNo(jqprNo);
                dto.setJqprType(jqprtType);
                dto.setEUser(eUser);
                dto.setMUser(mUser);
                dto.setReceptDate(receptDate); //접수일

                dto.setProjectName(pjtName);
                dto.setProblemPart(problemPart);
                dto.setProblemStatus(problemStatus); //고장현상
                dto.setHogi(hogi);
                dto.setCreator(creator);

                dto.setTypeCode(typeCode); //분류코드
                dto.setItemType(itemType); //ITEM분류명

                dto.setTeam01(team01);
                dto.setTeam01Cost(team01Cost);
                dto.setTeam02(team02);
                dto.setTeam02Cost(team02Cost);
                dto.setTeam03(team03);
                dto.setTeam03Cost(team03Cost);

                dto.setJajeCost(cost01); //자재비
                dto.setNomoCost(cost02); //노무비
                dto.setFailCost(failCost); //실패비용

                dto.setFCompany(fCompanyName);
                dto.setFCompanyCost(fCompanyCost);
                dto.setEtcTeam(etcTeamName);
                dto.setEtcTeamCost(etcTeamCost);
                dto.setCompleteStatus(completeStatus);
                jqprRepository.save(dto);

                System.out.println(jqprNo + " > " + receptDate + " + " + cost02 + " - " + failCost);
            }

            file.close();
        } catch (Exception e) {
            e.printStackTrace();
        } finally {

        }
    }

    public String returnStringValue(XSSFWorkbook workbook, Cell cell) {
        CellType cellType = cell.getCellType();
        switch (cellType) {
            case NUMERIC:
                double doubleVal = cell.getNumericCellValue();

                if (DateUtil.isValidExcelDate(doubleVal)) {
                    SimpleDateFormat dateFormat = new SimpleDateFormat("yyyy-MM-dd");
                    return String.valueOf(dateFormat.format(cell.getDateCellValue()));
                } else {
                    return String.valueOf(doubleVal);
                }
                //return String.valueOf(doubleVal);
            case STRING:
                return cell.getStringCellValue();
            case ERROR:
                return String.valueOf(cell.getErrorCellValue());
            case BLANK:
                return "";
            case FORMULA:
                FormulaEvaluator evaluator = workbook.getCreationHelper().createFormulaEvaluator();
                DataFormatter dataFormatter = new DataFormatter();
                //return cell.getCellFormula(); 수식그대로
                return dataFormatter.formatCellValue(evaluator.evaluateInCell(cell));
            case BOOLEAN:
                return String.valueOf(cell.getBooleanCellValue());
            default:
                return "";
        }

    }


    //조회
    public List<JQPR> findAll(JqprSearchCond cond) {


        return jqprRepository.findAll(cond);
    }


    // 공통DB에서 조회
    public HashMap<String, String> findJQPRDetailAsSAP(String jqprNo) {
        Connection con = null;
        PreparedStatement stmt = null;
        ResultSet rs = null;
        HashMap<String, String> r = new HashMap<>();
        //HashMap<String, HogiExportDTO> resultMap = new HashMap<>();
        try {


            con = CommonDBConnection.getConnection();
            //con = DriverManager.getConnection(url,id,pass);

            String sql = """
                    SELECT
                           B.JQPRNUM, -- 관리번호
                           B.JQPRNO,
                           B.HOGI,
                           B.GUBUN,
                           B.STATUS, -- 상태 > 9:종결완료, 2:접수완료, 1:반려, Z:반려, 3:대책완료
                           B.BOM_STAT, -- BOM상태 > C:BOM완료, A:품질BOM, B-1:기계설계BOM, D:BOM불필요
                           B.CREDT, --작성일
                           B.CRENM, --작성자명
                           B.POST1, -- 프로젝트명
                           B.SPEC A, -- 사양
                           B.MANDT,
                           B.ATYPE AS ATYPE, -- 기종/전기
                           --B.MATCOST AS 자재비, --재료비
                           --B.IWBTR AS 노무비, -- 노무비
                           B.TEMNO,
                           B.IMPKTL, -- 내부부서1 코드
                           B.IMPKTL_P,
                           B.IMPKTL2,
                           B.IMPKTL2_P,
                           B.IMPKTL3,
                           B.IMPKTL3_P, -- 내부비용 퍼센테이지
                           B.IMPLFN,
                           B.IMPLFN_P,
                           B.REJTXT AS REJTXT, -- 문제점 제목
                           B.REJLT AS REJLT, -- 문제점 상세
                           B.REQLT AS REQLT, -- 요청사항
                           B.CAUSEGRP,
                           B.CAUSECOD,
                           B.CAUSETXT AS CAUSETXT, -- 고장원인
                           B.PHENOTXT AS PHENOTXT, -- 고장현상
                           B.CORLT AS CORLT, -- 조치확인
                           B.CLODT AS CLODT, --종결처리일
                           B.CLOID,
                           B.WRKLFN AS 사업자등록번호, --사업자등록번호
                           B.CATCODE -- 품목번호
                           , B.ZPROFCHK AS 귀책증빙, -- 귀책증빙
                           B.PROG_STAT AS 진행현황
                    --, B.*
                    FROM ZQMT007 B
                    WHERE
                      B.JQPRNUM IS NOT NULL
                      AND B.JQPRNO = ?
                      --and SUBSTR(b.CREDT, 1, 4)  = '2025'
                    AND B.ZPROFCHK IS NOT NULL
                    """;


            stmt = con.prepareStatement(sql.toString());
            stmt.setString(1, jqprNo);

            rs = stmt.executeQuery();

            while(rs.next()) {

                String REJLT = rs.getString("REJLT"); //호기
                String REQLT = rs.getString("REQLT");

                r.put("problemDetail", REJLT);
                r.put("requestDetail", REQLT);

            }

        } catch (Exception e) {
            e.printStackTrace();
        } finally {
            CommonDBConnection.disconnect(con, stmt, rs);
        }
        return r;
    }

    // 여러건 조회 - 문제점상세
    public HashMap<String, JqprDTO> findJQPRDetailAsSAP_V2(ArrayList<String> noList) {
        Connection con = null;
        PreparedStatement stmt = null;
        ResultSet rs = null;
        
        HashMap<String, JqprDTO> result = new HashMap<>();
        
        try {


            con = CommonDBConnection.getConnection();
            //con = DriverManager.getConnection(url,id,pass);

            String sql = """
                    SELECT
                           B.JQPRNUM, -- 관리번호
                           B.JQPRNO,
                           B.HOGI,
                           B.GUBUN,
                           B.STATUS, -- 상태 > 9:종결완료, 2:접수완료, 1:반려, Z:반려, 3:대책완료
                           B.BOM_STAT, -- BOM상태 > C:BOM완료, A:품질BOM, B-1:기계설계BOM, D:BOM불필요
                           B.CREDT, --작성일
                           B.CRENM, --작성자명
                           B.POST1, -- 프로젝트명
                           B.SPEC, -- 사양
                           B.MANDT,
                           B.ATYPE AS ATYPE, -- 기종/전기
                           --B.MATCOST AS 자재비, --재료비
                           --B.IWBTR AS 노무비, -- 노무비
                           B.TEMNO,
                           B.IMPKTL, -- 내부부서1 코드
                           B.IMPKTL_P,
                           B.IMPKTL2,
                           B.IMPKTL2_P,
                           B.IMPKTL3,
                           B.IMPKTL3_P, -- 내부비용 퍼센테이지
                           B.IMPLFN,
                           B.IMPLFN_P,
                           B.REJTXT AS REJTXT, -- 문제점 제목
                           B.REJLT AS REJLT, -- 문제점 상세
                           B.REQLT AS REQLT, -- 요청사항
                           B.CAUSEGRP,
                           B.CAUSECOD,
                           B.CAUSETXT AS CAUSETXT, -- 고장원인
                           B.PHENOTXT AS PHENOTXT, -- 고장현상
                           B.CORLT AS CORLT, -- 조치확인
                           B.CLODT AS CLODT, --종결처리일
                           B.CLOID,
                           B.WRKLFN AS 사업자등록번호, --사업자등록번호
                           B.CATCODE -- 품목번호
                           , B.ZPROFCHK AS 귀책증빙, -- 귀책증빙
                           B.PROG_STAT AS 진행현황
                    --, B.*
                    FROM ZQMT007 B
                    WHERE
                      B.JQPRNO IS NOT NULL
                      AND B.ZPROFCHK IS NOT NULL
                    """;

            sql += "AND B.JQPRNO IN ( ";



            String whereXp = "";
            for (int i = 0; i < noList.size(); i++) {
                if (i == 0) {
                    sql += "'" + noList.get(i) + "'";
                } else {
                    sql += ", '" + noList.get(i) + "'";
                }
            }
            sql += " )";

            System.out.println("sql = " + sql.toString());

            stmt = con.prepareStatement(sql.toString());
            rs = stmt.executeQuery();

            while(rs.next()) {
                String JQPRNO = rs.getString("JQPRNO");
                String REJTXT = rs.getString("REJTXT"); // 문제점 제목
                String REJLT = rs.getString("REJLT"); // 호기
                String REQLT = rs.getString("REQLT");

                JqprDTO dto =  new JqprDTO();
                dto.setJqprNo(JQPRNO);
                dto.setProblemDetail(REJLT);
                dto.setRequestDetail(REQLT);
                dto.setProblemName(REJTXT);

                result.put(JQPRNO, dto);
            }

        } catch (Exception e) {
            e.printStackTrace();
        } finally {
            CommonDBConnection.disconnect(con, stmt, rs);
        }
        return result;
    }

    private static final int DESIGN_TIMEOUT_SEC = 60;

    /** 설계 5개 팀이 부담하는 JQPR 과, 부담이 아직 정해지지 않았지만 5개 팀에 대책이 요청된 JQPR (작성일 기준). 부담금액 = 총비용 x 부담율. 파라미터: 작성일 시작, 종료 (yyyyMMdd) */
    private static final String DESIGN_JQPR_SQL = """
            WITH DEPT AS (
                -- 현재 부서: 인사 테이블에서 조회
                SELECT Z.COST AS CC, O.NAME AS TEAM
                  FROM COMPRD.ZHRT001 Z
                  JOIN COMPRD.ZHRT011 O ON O.C_CD = Z.C_CD AND O.DEPT = Z.DEPT
                 WHERE Z.LEAV = '00000000'                  -- 재직자만
                   AND O.BUMO = '10000093'                  -- 양산제품개발담당 산하
                   AND O.NAME IN ('양산관리팀', '설계DX팀', '기계설계팀', '전기설계팀', 'SI팀')
                   AND Z.COST LIKE '15034%'
                 GROUP BY Z.COST, O.NAME
                UNION ALL
                -- 폐지된 코드: 현재 팀으로 연결
                SELECT '15034205', '기계설계팀' FROM DUAL UNION ALL   -- 구 중저속설계팀
                SELECT '15034305', '전기설계팀' FROM DUAL UNION ALL   -- 구 고속설계팀
                SELECT '15034705', 'SI팀'       FROM DUAL             -- 구 고속SI팀
            ),
            H AS (   -- 조회 조건
                SELECT *
                  FROM COMPRD.ZQMT007
                 WHERE MANDT = '100'
                   AND GUBUN = 'J'                                 -- 일반 JQPR
                   AND STATUS NOT IN ('1', 'Z')                    -- 반려 제외
                   AND CREDT BETWEEN ? AND ?                       -- 작성일
            ),
            U AS (   -- 부담 미정: 부담율이 하나도 없고 5개 팀에 대책이 요청된 JQPR
                SELECT DISTINCT H.JQPRNUM, D.TEAM
                  FROM H
                  JOIN COMPRD.ZQMT009 F ON F.MANDT = H.MANDT AND F.JQPRNUM = H.JQPRNUM
                  JOIN DEPT D ON D.CC = TRIM(F.KOSTL)
                 WHERE NVL(H.IMPKTL_P, 0) + NVL(H.IMPKTL2_P, 0) + NVL(H.IMPKTL3_P, 0) + NVL(H.IMPLFN_P, 0) + NVL(H.IMPETC_P, 0) = 0
            ),
            S AS (   -- 5개 팀이 부담하는 JQPR과 팀별 부담율
                SELECT JQPRNUM,
                       LISTAGG(TEAM || ' ' || RATE || '%', ', ') WITHIN GROUP (ORDER BY RATE DESC, TEAM) AS DESIGN_DEPT,
                       SUM(CASE WHEN TEAM = '양산관리팀' THEN RATE ELSE 0 END) AS R_MGMT,
                       SUM(CASE WHEN TEAM = '설계DX팀'   THEN RATE ELSE 0 END) AS R_DX,
                       SUM(CASE WHEN TEAM = '기계설계팀' THEN RATE ELSE 0 END) AS R_MECH,
                       SUM(CASE WHEN TEAM = '전기설계팀' THEN RATE ELSE 0 END) AS R_ELEC,
                       SUM(CASE WHEN TEAM = 'SI팀'       THEN RATE ELSE 0 END) AS R_SI,
                       SUM(RATE) AS R_TOTAL,
                       CAST(NULL AS VARCHAR2(200)) AS REQ_TEAMS
                  FROM (SELECT X.JQPRNUM, D.TEAM, SUM(X.RATE) AS RATE
                          FROM (SELECT JQPRNUM, IMPKTL  AS CC, IMPKTL_P  AS RATE FROM H UNION ALL
                                SELECT JQPRNUM, IMPKTL2,       IMPKTL2_P         FROM H UNION ALL
                                SELECT JQPRNUM, IMPKTL3,       IMPKTL3_P         FROM H) X
                          JOIN DEPT D ON D.CC = TRIM(X.CC)
                         WHERE X.RATE > 0
                         GROUP BY X.JQPRNUM, D.TEAM)
                 GROUP BY JQPRNUM
                UNION ALL
                SELECT JQPRNUM, '부담 미정', 0, 0, 0, 0, 0, 0, LISTAGG(TEAM, ', ') WITHIN GROUP (ORDER BY TEAM)
                  FROM U
                 GROUP BY JQPRNUM
            ),
            C AS (   -- 비용·자재 (원)
                SELECT C.JQPRNUM,
                       LISTAGG(CASE WHEN C.CATLOG = '1' THEN C.MATNR || '(' || C.MAKTX || ') x' || C.MENGE END,
                               ', ' ON OVERFLOW TRUNCATE) WITHIN GROUP (ORDER BY C.SERNO) AS MAT_LIST,
                       SUM(CASE WHEN C.WAERS = 'KRW' AND C.CATLOG = '1' THEN C.WRBTR * 100 ELSE 0 END) AS MAT_AMT,
                       SUM(CASE WHEN C.WAERS = 'KRW' AND C.CATLOG = '2' THEN C.WRBTR * 100 ELSE 0 END) AS LABOR_AMT,
                       SUM(CASE WHEN C.WAERS = 'KRW' AND C.CATLOG = '3' THEN C.WRBTR * 100 ELSE 0 END) AS ETC_AMT,
                       SUM(CASE WHEN C.WAERS = 'KRW' THEN C.WRBTR * 100 ELSE 0 END) AS TOTAL_AMT
                  FROM COMPRD.ZQMT010 C
                  JOIN S ON S.JQPRNUM = C.JQPRNUM
                 WHERE C.MANDT = '100'
                 GROUP BY C.JQPRNUM
            ),
            HR AS (   -- 코스트센터별 현재 부서명 (한 코드에 여러 부서가 있으면 인원이 가장 많은 부서)
                SELECT CC, NAME
                  FROM (SELECT Z.COST AS CC, O.NAME,
                               ROW_NUMBER() OVER (PARTITION BY Z.COST ORDER BY COUNT(*) DESC, O.NAME) AS RN
                          FROM COMPRD.ZHRT001 Z
                          JOIN COMPRD.ZHRT011 O ON O.C_CD = Z.C_CD AND O.DEPT = Z.DEPT
                         WHERE Z.LEAV = '00000000'
                         GROUP BY Z.COST, O.NAME)
                 WHERE RN = 1
            ),
            VD AS (   -- 외부업체 코드(IMPLFN)별 업체명. ZMMT012 의 LIFNR 은 사업자번호이고 KUNNR 이 업체코드다
                -- 업체 마스터(ZMMT012)에 없으면 거래처 마스터(ZSDAT1000)의 이름을 쓴다
                SELECT CD, MAX(NAME) KEEP (DENSE_RANK FIRST ORDER BY PRI) AS NAME
                  FROM (SELECT KUNNR AS CD, NAME1 AS NAME, 1 AS PRI FROM COMPRD.ZMMT012
                         WHERE KUNNR IN (SELECT IMPLFN FROM H WHERE IMPLFN_P > 0)
                        UNION ALL
                        SELECT PARTNER, NAME1, 2 FROM COMPRD.ZSDAT1000
                         WHERE PARTNER IN (SELECT IMPLFN FROM H WHERE IMPLFN_P > 0))
                 GROUP BY CD
            )
            SELECT H.JQPRNUM, H.JQPRNO,
                   CASE H.STATUS WHEN '9' THEN '종결완료' WHEN '3' THEN '대책완료'
                                 WHEN '2' THEN '접수완료' ELSE '기타(' || H.STATUS || ')' END AS STATUS_NM,
                   H.BOM_STAT, H.PROG_STAT,
                   NULLIF(H.OCCDT, '00000000') AS OCCDT, NULLIF(H.REGDT, '00000000') AS REGDT,
                   (SELECT MAX(P.IRUM) FROM COMPRD.ZHRT001 P WHERE P.PSNO = H.REGID) AS REG_NM,
                   (SELECT MAX(P.IRUM) FROM COMPRD.ZHRT001 P WHERE P.PSNO = H.CLOID) AS CLO_NM,
                   H.CREDT, NULLIF(H.CLODT, '00000000') AS CLODT, H.CRENM, H.POST1, H.HOGI, H.ATYPE,
                   H.REJTXT, H.REJLT, H.REQLT, H.PHENOTXT, H.CAUSETXT,
                   C.MAT_LIST,
                   -- 부담 주체: 내부부서 1~3, 외부업체, 기타
                   TRIM(H.IMPKTL) AS IMPKTL, H.IMPKTL_P,
                   (SELECT MAX(D.TEAM) FROM DEPT D WHERE D.CC = TRIM(H.IMPKTL)) AS IMPKTL_TEAM,
                   (SELECT MAX(HR.NAME) FROM HR WHERE HR.CC = TRIM(H.IMPKTL)) AS IMPKTL_NM,
                   TRIM(H.IMPKTL2) AS IMPKTL2, H.IMPKTL2_P,
                   (SELECT MAX(D.TEAM) FROM DEPT D WHERE D.CC = TRIM(H.IMPKTL2)) AS IMPKTL2_TEAM,
                   (SELECT MAX(HR.NAME) FROM HR WHERE HR.CC = TRIM(H.IMPKTL2)) AS IMPKTL2_NM,
                   TRIM(H.IMPKTL3) AS IMPKTL3, H.IMPKTL3_P,
                   (SELECT MAX(D.TEAM) FROM DEPT D WHERE D.CC = TRIM(H.IMPKTL3)) AS IMPKTL3_TEAM,
                   (SELECT MAX(HR.NAME) FROM HR WHERE HR.CC = TRIM(H.IMPKTL3)) AS IMPKTL3_NM,
                   TRIM(H.IMPLFN) AS IMPLFN, H.IMPLFN_P,
                   (SELECT VD.NAME FROM VD WHERE VD.CD = H.IMPLFN) AS IMPLFN_NM,
                   TRIM(H.IMPETC) AS IMPETC, H.IMPETC_P,
                   ROUND(NVL(C.MAT_AMT, 0))   AS MAT_AMT,
                   ROUND(NVL(C.LABOR_AMT, 0)) AS LABOR_AMT,
                   ROUND(NVL(C.ETC_AMT, 0))   AS ETC_AMT,
                   ROUND(NVL(C.TOTAL_AMT, 0)) AS TOTAL_AMT,
                   S.DESIGN_DEPT, S.REQ_TEAMS, S.R_MGMT, S.R_DX, S.R_MECH, S.R_ELEC, S.R_SI, S.R_TOTAL,
                   ROUND(NVL(C.TOTAL_AMT, 0) * S.R_MGMT  / 100) AS A_MGMT,
                   ROUND(NVL(C.TOTAL_AMT, 0) * S.R_DX    / 100) AS A_DX,
                   ROUND(NVL(C.TOTAL_AMT, 0) * S.R_MECH  / 100) AS A_MECH,
                   ROUND(NVL(C.TOTAL_AMT, 0) * S.R_ELEC  / 100) AS A_ELEC,
                   ROUND(NVL(C.TOTAL_AMT, 0) * S.R_SI    / 100) AS A_SI,
                   ROUND(NVL(C.TOTAL_AMT, 0) * S.R_TOTAL / 100) AS A_TOTAL
              FROM S
              JOIN H      ON H.JQPRNUM = S.JQPRNUM
              LEFT JOIN C ON C.JQPRNUM = S.JQPRNUM
             ORDER BY A_TOTAL DESC, H.JQPRNUM
            """;

    /** 대책 이력. 설계 코스트센터(15034*)가 부담하거나 부담 미정이면서 대책을 요청받은 건만 읽고, 화면에 쓰는 건은 관리번호로 고른다. 파라미터: 작성일 시작, 종료 */
    private static final String DESIGN_ACTION_SQL = """
            WITH HR AS (   -- 코스트센터별 현재 부서명 (인원이 가장 많은 부서)
                SELECT CC, NAME
                  FROM (SELECT COST AS CC, DEPT_N AS NAME,
                               ROW_NUMBER() OVER (PARTITION BY COST ORDER BY COUNT(*) DESC, DEPT_N) AS RN
                          FROM COMPRD.ZHRT001
                         WHERE LEAV = '00000000'
                         GROUP BY COST, DEPT_N)
                 WHERE RN = 1
            )
            SELECT F.JQPRNUM,
                   (SELECT MAX(P.IRUM) FROM COMPRD.ZHRT001 P WHERE P.PSNO = F.RQSTID) AS RQST_NM,
                   NULLIF(F.RQSTDT, '00000000') AS RQSTDT, F.FIXNM, HR.NAME AS FIX_DEPT, TRIM(F.KOSTL) AS FIX_CC,
                   (SELECT MAX(P.DEPT_N) FROM COMPRD.ZHRT001 P WHERE P.PSNO = F.FIXID) AS FIXER_DEPT,
                   NULLIF(F.FIXDT, '00000000') AS FIXDT, F.MCAUCHK, F.CAUTXT, F.CAUDEP, F.LTCAS, F.LTRST, F.LTFIX
              FROM COMPRD.ZQMT007 H
              JOIN COMPRD.ZQMT009 F ON F.MANDT = H.MANDT AND F.JQPRNUM = H.JQPRNUM
              LEFT JOIN HR ON HR.CC = TRIM(F.KOSTL)
             WHERE H.MANDT = '100'
               AND H.GUBUN = 'J'
               AND H.STATUS NOT IN ('1', 'Z')
               AND H.CREDT BETWEEN ? AND ?
               AND ((TRIM(H.IMPKTL)  LIKE '15034%' AND H.IMPKTL_P  > 0)
                 OR (TRIM(H.IMPKTL2) LIKE '15034%' AND H.IMPKTL2_P > 0)
                 OR (TRIM(H.IMPKTL3) LIKE '15034%' AND H.IMPKTL3_P > 0)
                 OR (NVL(H.IMPKTL_P, 0) + NVL(H.IMPKTL2_P, 0) + NVL(H.IMPKTL3_P, 0) + NVL(H.IMPLFN_P, 0) + NVL(H.IMPETC_P, 0) = 0
                     AND EXISTS (SELECT 1 FROM COMPRD.ZQMT009 X
                                  WHERE X.MANDT = H.MANDT AND X.JQPRNUM = H.JQPRNUM AND TRIM(X.KOSTL) LIKE '15034%')))
             ORDER BY F.JQPRNUM, F.RQSTDT, F.SERNO
            """;

    // 설계부서 JQPR 현황 - 해당 연도에 작성된 건 (공통DB, 조회 전용)
    public List<JqprDTO> findDesignJqpr(int year) {
        List<JqprDTO> result = new ArrayList<>();
        Connection con = null;
        PreparedStatement pstmt = null;
        ResultSet rs = null;
        try {
            con = CommonDBConnection.getConnection();
            if (con == null) throw new IllegalStateException("공통DB 접속 실패"); // getConnection 은 실패하면 null 을 돌려준다

            pstmt = con.prepareStatement(DESIGN_JQPR_SQL);
            pstmt.setQueryTimeout(DESIGN_TIMEOUT_SEC);
            pstmt.setFetchSize(500);
            pstmt.setString(1, year + "0101");
            pstmt.setString(2, year + "1231");
            rs = pstmt.executeQuery();

            while (rs.next()) {
                JqprDTO dto = new JqprDTO();
                dto.setManageNo(text(rs, "JQPRNUM"));
                dto.setJqprNo(text(rs, "JQPRNO"));
                dto.setStatus(text(rs, "STATUS_NM"));
                dto.setCreDate(text(rs, "CREDT"));
                dto.setFinishDate(text(rs, "CLODT"));
                dto.setBomStatus(text(rs, "BOM_STAT"));
                dto.setProgStatus(text(rs, "PROG_STAT"));
                dto.setOccurDate(text(rs, "OCCDT"));
                dto.setReceptDate(text(rs, "REGDT"));
                dto.setReceiver(text(rs, "REG_NM"));
                dto.setCloser(text(rs, "CLO_NM"));
                dto.setCreator(text(rs, "CRENM"));
                dto.setProjectName(text(rs, "POST1"));
                dto.setHogi(text(rs, "HOGI"));
                dto.setElvType(text(rs, "ATYPE"));

                dto.setProblemName(text(rs, "REJTXT"));
                dto.setProblemDetail(text(rs, "REJLT"));
                dto.setRequestDetail(text(rs, "REQLT"));
                dto.setProblemStatus(text(rs, "PHENOTXT"));
                dto.setProblemCause(text(rs, "CAUSETXT"));

                dto.setMaterialList(text(rs, "MAT_LIST"));
                dto.setJajeCost(text(rs, "MAT_AMT"));
                dto.setNomoCost(text(rs, "LABOR_AMT"));
                dto.setEtcCost(text(rs, "ETC_AMT"));
                dto.setFailCost(text(rs, "TOTAL_AMT"));

                dto.setDesignDept(text(rs, "DESIGN_DEPT"));
                dto.setRequestTeams(text(rs, "REQ_TEAMS"));
                dto.setDesignRate(text(rs, "R_TOTAL"));
                dto.setMgmtTeamRate(rs.getDouble("R_MGMT"));
                dto.setDxTeamRate(rs.getDouble("R_DX"));
                dto.setMechTeamRate(rs.getDouble("R_MECH"));
                dto.setElecTeamRate(rs.getDouble("R_ELEC"));
                dto.setSiTeamRate(rs.getDouble("R_SI"));

                dto.setMgmtTeamCost(rs.getLong("A_MGMT"));
                dto.setDxTeamCost(rs.getLong("A_DX"));
                dto.setMechTeamCost(rs.getLong("A_MECH"));
                dto.setElecTeamCost(rs.getLong("A_ELEC"));
                dto.setSiTeamCost(rs.getLong("A_SI"));
                dto.setDesignCost(rs.getLong("A_TOTAL"));
                dto.setShares(readShares(rs));
                result.add(dto);
            }

            Map<String, List<JqprDTO.Action>> actions = findDesignActions(con, year);
            for (JqprDTO dto : result) dto.setActions(actions.getOrDefault(dto.getManageNo(), List.of()));
        } catch (Exception e) {
            log.error("[JQPRService] findDesignJqpr error year={}", year, e);
            throw new IllegalStateException("설계부서 JQPR 조회 중 오류가 발생했습니다.", e);
        } finally {
            CommonDBConnection.disconnect(con, pstmt, rs);
        }
        return result;
    }

    // 관리번호 -> 대책 이력 (요청일 순)
    private static Map<String, List<JqprDTO.Action>> findDesignActions(Connection con, int year) throws SQLException {
        Map<String, List<JqprDTO.Action>> result = new HashMap<>();
        try (PreparedStatement pstmt = con.prepareStatement(DESIGN_ACTION_SQL)) {
            pstmt.setQueryTimeout(DESIGN_TIMEOUT_SEC);
            pstmt.setFetchSize(500);
            pstmt.setString(1, year + "0101");
            pstmt.setString(2, year + "1231");
            try (ResultSet rs = pstmt.executeQuery()) {
                while (rs.next()) {
                    result.computeIfAbsent(text(rs, "JQPRNUM"), k -> new ArrayList<>()).add(new JqprDTO.Action(
                            text(rs, "RQST_NM"), text(rs, "RQSTDT"), text(rs, "FIXNM"),
                            actionDept(text(rs, "FIX_DEPT"), text(rs, "FIX_CC"), text(rs, "FIXER_DEPT")),
                            text(rs, "FIXDT"), "X".equals(text(rs, "MCAUCHK")), text(rs, "CAUTXT"), text(rs, "CAUDEP"),
                            text(rs, "LTCAS"), text(rs, "LTRST"), text(rs, "LTFIX")));
                }
            }
        }
        return result;
    }

    /** 폐지된 설계 코스트센터와 이어받은 팀 (DESIGN_JQPR_SQL 의 DEPT 와 같은 연결) */
    private static final Map<String, String> OLD_DESIGN_CC = Map.of("15034205", "기계설계팀", "15034305", "전기설계팀", "15034705", "SI팀");
    private static final Set<String> DESIGN_TEAMS = Set.of("기계설계팀", "전기설계팀", "SI팀", "설계DX팀", "양산관리팀");

    /**
     * 대책 작성 부서명. 조직개편으로 폐지된 코스트센터는 현재 부서명(name)이 없어 따로 찾는다.
     * 옛 설계 코드에는 지금의 여러 설계팀 인원이 섞여 있어, 작성자가 현재 설계팀 소속이면 그 팀을 쓴다
     */
    private static String actionDept(String name, String cc, String writerDept) {
        if (!name.isEmpty()) return name;
        String old = OLD_DESIGN_CC.get(cc);
        if (old != null) return DESIGN_TEAMS.contains(writerDept) ? writerDept : old;
        return SHARE_NAMES.getOrDefault(cc, writerDept);
    }

    /**
     * DB 에서 이름을 찾을 수 없는 코드의 이름. SAP JQPR 엑셀(jqpr_data)의 명칭과 대조해 확인한 것만 둔다.
     * 폐지된 부서코드 / 기타 귀책 코드(Z) / 마스터에 없는 업체. 없는 코드는 화면에 코드로 표시된다
     */
    private static final Map<String, String> SHARE_NAMES = Map.ofEntries(
            Map.entry("16012103", "케이지개발팀"),
            Map.entry("11023202", "STO영업1팀"),
            Map.entry("Z0003", "부서공통"),
            Map.entry("Z0005", "원인불명"),
            Map.entry("Z0006", "해외현장"),
            Map.entry("Z0008", "중국법인(EL)"),
            Map.entry("Z0011", "고객귀책(영업)"),
            Map.entry("Z0013", "고객귀책(AS)"),
            // 업체/거래처 마스터에 없는 업체 (SAP JQPR 엑셀과 대조해 확인한 이름)
            Map.entry("211019", "태광엔지니어링(주)"),
            Map.entry("229159", "진성로프 주식회사"),
            Map.entry("313239", "아주스틸(주)"));

    // 부담 주체 목록 - 같은 팀의 신/구 코드는 한 줄로 합친다
    private static List<JqprDTO.Share> readShares(ResultSet rs) throws SQLException {
        Map<String, JqprDTO.Share> shares = new LinkedHashMap<>();
        double total = rs.getDouble("TOTAL_AMT");
        for (String col : new String[]{"IMPKTL", "IMPKTL2", "IMPKTL3"}) {
            String team = text(rs, col + "_TEAM");
            if (!team.isEmpty()) addShare(shares, "design", text(rs, col), team, rs.getDouble(col + "_P"), total);
            else addShare(shares, "dept", text(rs, col), shareName(text(rs, col + "_NM"), text(rs, col), "부서코드 "), rs.getDouble(col + "_P"), total);
        }
        String vendor = text(rs, "IMPLFN").replaceFirst("^0+", "");
        addShare(shares, "vendor", vendor, shareName(text(rs, "IMPLFN_NM"), vendor, "업체코드 "), rs.getDouble("IMPLFN_P"), total);
        addShare(shares, "etc", text(rs, "IMPETC"), shareName("", text(rs, "IMPETC"), "기타 "), rs.getDouble("IMPETC_P"), total);

        List<JqprDTO.Share> result = new ArrayList<>(shares.values());
        result.sort(Comparator.comparingDouble(JqprDTO.Share::rate).reversed());
        return result;
    }

    private static String shareName(String name, String code, String prefix) {
        if (!name.isEmpty()) return name;
        if (code.isEmpty()) return "미지정";
        return SHARE_NAMES.getOrDefault(code, prefix + code);
    }

    private static void addShare(Map<String, JqprDTO.Share> shares, String type, String code, String name, double rate, double total) {
        if (rate <= 0) return;
        JqprDTO.Share before = shares.get(type + name);
        double sum = before == null ? rate : Math.round((before.rate() + rate) * 100) / 100.0;
        shares.put(type + name, new JqprDTO.Share(type, code, name, sum, Math.round(total * sum / 100)));
    }

    private static String text(ResultSet rs, String column) throws SQLException {
        String value = rs.getString(column);
        return value == null ? "" : value.strip(); // strip: 업체명 뒤의 전각 공백까지 제거
    }
}
