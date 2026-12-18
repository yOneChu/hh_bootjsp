package com.kyhslam.util.jongsuk;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * 종속사양산출 (autoSpecCalc4_ACTION) 상수
 * 원본 : dyna.plmetc.floor.FloorConst, dyna.plmetc.elvInfo.ElvConst, dyna.framework.iip.IIP
 */
public final class JongsukConsts {

	private JongsukConsts() {}

	// ---------------------------------------------------------------- 실행
	/** autoSpecCalc4_ACTION 의 반복 횟수 (expandFloor4Update 4회) */
	public static final int DEFAULT_ITERATIONS = 4;
	/** 반복 횟수 상한 (PLM autoSpecCalc4 와 같은 4회까지) */
	public static final int MAX_ITERATIONS = 4;

	// ---------------------------------------------------------------- class ouid (16진수)
	public static final String ELVINFO_CLASS_OUID = "860cebeb";
	public static final String FLOOR_CLASS_OUID = "860cece3";

	// ---------------------------------------------------------------- IIP 데이터 타입 (DOSFLD.TYPE)
	public static final int DATATYPE_UTF = 13;
	public static final int DATATYPE_CODE = 24;

	// ---------------------------------------------------------------- 층 (FloorConst)
	/** 승장 수 : EL_AFFT0 ~ EL_AFFT7 */
	public static final int FLOOR_SPEC_COUNT = 8;

	public static final String FIELD_NAME_NUMBER = "md$number";
	public static final String FIELD_NAME_DESC = "md$description";
	public static final String FIELD_NAME_FLOOR_NAME = "FLOOR_NAME";
	public static final String FIELD_NAME_INDEX = "md$index";

	public static final String EL_AFFT = "EL_AFFT";         // 층표기 (FRONT)
	public static final String EL_ARFT = "EL_ARFT";         // 층표기 (REAR)
	public static final String EL_EFLOORH = "EL_EFLOORH";   // 층고
	public static final String EL_EFLOORHA = "EL_EFLOORHA"; // 층고2
	public static final String EL_EFLOORQ = "EL_EFLOORQ";   // 적용수량
	public static final String EL_CHPIT = "EL_CHPIT";       // HPI 사양/재질 (원본에서 코드 → description 변환)
	public static final String EL_CHLT = "EL_CHLT";         // 홀랜턴 사양/재질 (원본에서 코드 → description 변환)

	/**
	 * FloorInfoHandler.makeFloorObject 에서 승장(idx)별 값을 층 객체로 복사하는 필드.
	 * (EL_EFLOORH 는 층고 전개값, EL_AFFT/EL_ARFT 는 층표기로 따로 넣는다)
	 */
	public static final List<String> FLOOR_COPY_FIELDS = Collections.unmodifiableList(Arrays.asList(
			"EL_CMDL",    // 표준의장
			"EL_CJAMBT",  // JAMB종류
			"EL_CJAMBM",  // JAMB재질
			"EL_CJAMBC",  // JAMB색상/무늬
			"EL_CHDM",    // DOOR재질/무늬
			"EL_CHPB",    // BUTTON 사양
			"EL_CHPBMA",  // BUTTON 재질
			EL_CHPIT,     // HPI사양/재질
			"EL_CHSM",    // SILL재질
			"EL_DHSE",    // 재료분리대
			EL_CHLT,      // 홀랜턴 사양/재질
			"EL_CHDFR",   // 방화도어
			"EL_EJMJD",   // JAMB;JD
			"EL_EJMMH",   // JAMB;MH
			"EL_CHCARD",  // 카드키;적용
			"EL_CHLCDT",  // LCD;사양/재질
			"EL_DHFGAD",  // 손끼임 방지장치
			"EL_CHDET",   // 엣칭테둘림
			"EL_CHDAD",   // 풍음대책
			"EL_CHDGD",   // 특수도어재질
			"EL_CHDC",    // DOOR색상/무늬
			"EL_CHDOD",   // 열림방향
			EL_EFLOORQ    // 적용수량
	));

	// 층 종속사양
	public static final String EL_EFT = "EL_EFT";   // 층구분
	public static final String EL_EFPO = "EL_EFPO"; // 층위치

	/** EL_EFT 코드아이템 ouid (16진수) */
	public static final String FLOOR_TOP_OUID = "95035786";
	public static final String FLOOR_MIDDLE_OUID = "95038a41";
	public static final String FLOOR_BOTTOM_OUID = "95038a42";
	/** EL_EFPO 코드아이템 ouid (16진수) */
	public static final String FLOOR_MAIN_OUID = "9503d3d1";
	public static final String FLOOR_UNDER_OUID = "9503d3d2";
	public static final String FLOOR_ETC_OUID = "9503d3d3";

	// ---------------------------------------------------------------- 공사정보 (ElvConst)
	public static final List<String> EL_ATF_FIELDS = Collections.unmodifiableList(Arrays.asList("EL_ATF", "EL_ATF2", "EL_ATF3"));
	public static final String EL_ANST = "EL_ANST";   // 부정지층 표기
	public static final String EL_ANSTQ = "EL_ANSTQ"; // 부정지층 수
	public static final String EL_EMF = "EL_EMF";     // 기준층 표기
	public static final String EL_AFFQ = "EL_AFFQ";   // FRONT 열림층 수
	public static final String EL_AFF = "EL_AFF";     // FRONT 열림층 표기
	public static final String EL_ARFQ = "EL_ARFQ";   // REAR 열림층 수
	public static final String EL_ARF = "EL_ARF";     // REAR 열림층 표기
	public static final String CALLSYS = "CALLSYS";   // 'E' 면 해외 층표기 규칙

	// ---------------------------------------------------------------- AUTO 오류 필드
	public static final String[] FLOOR_ERR_FIELDS = { "ERR_MSG_COMMON", "ERR_MSG_MEC", "ERR_MSG_ELEC", "ERR_MSG_UNFOUND" };
	public static final String[] FLOOR_ERR_TITLES = { "공통", "기계", "전기", "미품목" };

	/** 신규 입력오류 : 공사정보 값 그대로 쓰는 필드 */
	public static final List<String> ZERR_ELV_FIELDS = Collections.unmodifiableList(Arrays.asList(
			"EL_ZERR_C", "EL_ZERR_A", "EL_ZERR_M1", "EL_ZERR_M3", "EL_ZERR_M5", "EL_ZERR_E1", "EL_ZERR_E3", "EL_ZERR_E5"));
	/** 신규 입력오류 : 층별 값을 모아 "1,2,3층 메시지" 로 묶는 필드 */
	public static final List<String> ZERR_FLOOR_FIELDS = Collections.unmodifiableList(Arrays.asList(
			"EL_ZERR_M2", "EL_ZERR_M4", "EL_ZERR_M6", "EL_ZERR_E2", "EL_ZERR_E4", "EL_ZERR_E6"));
	/** setZERR 처리 순서 (원본 순서 유지) */
	public static final List<String> ZERR_ORDER = Collections.unmodifiableList(Arrays.asList(
			"EL_ZERR_C", "EL_ZERR_A", "EL_ZERR_M1", "EL_ZERR_M2", "EL_ZERR_M3", "EL_ZERR_M4", "EL_ZERR_M5", "EL_ZERR_M6",
			"EL_ZERR_E1", "EL_ZERR_E2", "EL_ZERR_E3", "EL_ZERR_E4", "EL_ZERR_E5", "EL_ZERR_E6"));

	public static final String ZERR_MORE_MSG = "\n\n 입력오류메시지가 추가로 있으니 필히 <입력오류 확인> 버튼을 클릭하여 전체 내용을 확인할 것!!!";

	// ---------------------------------------------------------------- SQL (AutoDao.getPidList)
	public static final String SQL_AUTO_PID_LIST =
			" SELECT A.PID, A.METHOD FROM VARIANT_H A, VARIANT_ID B "
			+ " WHERE A.PID = B.PID AND A.HOUID = B.LAST_HOUID AND A.PID LIKE 'AUTO%' AND NVL(ISFLOORSPEC, 'N') = ? "
			+ " ORDER BY PID ";
}
