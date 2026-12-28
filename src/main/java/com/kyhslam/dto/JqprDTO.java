package com.kyhslam.dto;

import lombok.Data;
import lombok.Getter;
import lombok.Setter;

import java.util.List;

@Data
public class JqprDTO {

    private String status; // JQPR 상태
    private String status02; //변상합의상태
    private String bomStatus; //bom상태


    private String eUser; //전기설계
    private String mUser; //기계설계
    private String jqprNo;

    private String global;
    private String manageNo; // 관리번호

    private String projectName; // 프로젝트명
    private String problemPart; //문제자재명
    private String hogi; // 호기
    private String creator; //작성자
    private String creDate; //작성일
    private String jqprType; //JQPR 유형

    private String receptDate; //접수일

    private String finishDate; // 종결완료일
    private String problemStatus; // 고장현상
    private String problemCause; // 고장원인
    private String typeCode; //분류코드
    private String itemType; //ITEM분류명
    private String jajeCost; //자재비
    private String nomoCost; //노무비
    private String failCost; //실패비용

    private String team01; //내부부서1
    private String team01Cost; //내부비용1
    private String team02;
    private String team02Cost;
    private String team03;
    private String team03Cost;


    private String fCompany; //외부업체명
    private String fCompanyCost; //업체변상금액

    private String etcTeam; //기타부서명
    private String etcTeamCost; //기타부서비용
    private String completeStatus; //조치상태

    private String problemName; // 문제점 제목
    private String problemDetail; // 문제점상세
    private String requestDetail; // 요청사항

    // ── 설계부서 JQPR 현황 대시보드 (JQPRService.findDesignJqpr) ──
    // 총비용은 failCost, 자재비/노무비는 jajeCost/nomoCost 를 그대로 쓴다
    private String elvType; // 기종
    private String materialList; // 자재목록
    private String etcCost; // 기타비용

    private String designDept; // 부담부서와 부담율 (예: 기계설계팀 70%, SI팀 30%)
    private String designRate; // 설계부서 부담율 합계(%)
    private long designCost; // 설계부서 부담금액 합계(원)
    private long mgmtTeamCost; // 양산관리팀 부담금액
    private long dxTeamCost; // 설계DX팀 부담금액
    private long mechTeamCost; // 기계설계팀 부담금액
    private long elecTeamCost; // 전기설계팀 부담금액
    private long siTeamCost; // SI팀 부담금액
    // 부담율은 있지만 비용이 0원인 건도 팀 건수에 포함하기 위해 부담율을 따로 둔다
    private double mgmtTeamRate;
    private double dxTeamRate;
    private double mechTeamRate;
    private double elecTeamRate;
    private double siTeamRate;

    private String requestTeams; // 부담 미정인 건만: 대책을 요청받은 설계팀 (예: SI팀, 기계설계팀). 부담이 정해졌으면 빈 값
    private List<Share> shares; // 부담 주체 전체 (설계 외 부서, 외부업체, 기타 포함). 부담율 큰 순

    /** 부담 주체 1곳. type: design(설계 5개 팀) / dept(그 외 내부부서) / vendor(외부업체) / etc(고객귀책 등) */
    public record Share(String type, String code, String name, double rate, long cost) {}

    // 진행 단계와 이력. 접수일은 receptDate, BOM 상태 코드는 bomStatus 를 쓴다
    private String progStatus; // 진행현황 코드 (A 자재번호 요청중 ~ G 원인규명중)
    private String occurDate; // 발생일
    private String receiver; // 접수자
    private String closer; // 종결자
    private List<Action> actions; // 대책 이력 (요청일 순)

    /** 대책 1건 (ZQMT009). doneDate 가 비어 있으면 아직 작성되지 않은 대책 */
    public record Action(String requester, String requestDate, String writer, String dept, String doneDate, boolean mainCause,
                         String summary, String causeDept, String cause, String action, String prevent) {}

}
