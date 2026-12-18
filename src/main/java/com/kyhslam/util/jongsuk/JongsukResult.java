package com.kyhslam.util.jongsuk;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * 종속사양산출 결과.
 * DB 에 저장하지 않으므로, 원본이 저장했을 값을 "산출 후(after)" 로 돌려준다.
 */
public class JongsukResult {

	/** 바뀐 필드 1건 */
	public static class Change {
		public String field;
		/** 필드 한글명 (DOSFLD.TIT, 없으면 null) */
		public String title;
		public String before;
		public String after;
	}

	/** 반복(expandFloor4Update) 1회 요약 */
	public static class Iteration {
		public int no;
		/** 직전 회차 대비 바뀐 필드 수. 0 이면 이후 회차도 결과가 같다 */
		public int changedCount;
		public List<String> changedFields = new ArrayList<String>();
		public int floorCount;
		public int pidErrorCount;
		public long elapsedMs;
	}

	/** AUTO PID 실행 오류 (원본은 로그만 남기고 계속 진행) */
	public static class PidError {
		/** "ELV" 또는 층 이름 */
		public String target;
		public String pid;
		public String message;
	}

	/** AUTO 결과 중 반영되지 않은 값 (원본도 반영하지 않는 경우) */
	public static class NotApplied {
		public String target;
		public String field;
		public String value;
		public String reason;
	}

	// ---------------------------------------------------------------- 대상
	public String hogi;
	public String iOuid;
	public String version;
	public String description;

	// ---------------------------------------------------------------- 실행
	public int requestedIterations;
	public int executedIterations;
	/** 더 이상 바뀌지 않게 된 회차 (끝까지 바뀌었으면 null) */
	public Integer stableAt;
	public long elapsedMs;
	public List<Iteration> iterations = new ArrayList<Iteration>();

	// ---------------------------------------------------------------- 결과
	/** 산출 전 공사정보 (DB 값) */
	public Map<String, Object> before = new TreeMap<String, Object>();
	/** 산출 후 공사정보 (원본이 저장했을 값) */
	public Map<String, Object> after = new TreeMap<String, Object>();
	/** 산출 전 → 후 바뀐 필드 */
	public List<Change> changes = new ArrayList<Change>();
	/** 산출 후 층별사양 (마지막 회차, 원본이 새로 등록했을 층 객체) */
	public List<Map<String, Object>> floors = new ArrayList<Map<String, Object>>();
	/** 전체 층 (EL_ATF 전개) */
	public List<String> totalFloors = new ArrayList<String>();
	/** 공사정보 필드 한글명 (after 의 키 중 DOSFLD.TIT 가 있는 것) */
	public Map<String, String> fieldTitles = new TreeMap<String, String>();
	/** 층 필드 한글명 (floors 의 키 중 DOSFLD.TIT 가 있는 것) */
	public Map<String, String> floorFieldTitles = new TreeMap<String, String>();

	/** 마지막 회차의 AUTO PID 오류 */
	public List<PidError> pidErrors = new ArrayList<PidError>();
	/** 마지막 회차에서 반영되지 않은 AUTO 결과 */
	public List<NotApplied> notApplied = new ArrayList<NotApplied>();
	/** 참고 사항 (저장 시 길이 초과 예상 등) */
	public List<String> warnings = new ArrayList<String>();
}
