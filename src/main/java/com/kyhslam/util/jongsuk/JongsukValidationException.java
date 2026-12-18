package com.kyhslam.util.jongsuk;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 지정한 영업사양 값 오류 (특성코드 없음, 코드 목록에 없는 값 등). 항목별 오류를 함께 돌려준다.
 */
public class JongsukValidationException extends JongsukException {

	private final Map<String, String> fieldErrors;

	public JongsukValidationException(Map<String, String> fieldErrors) {
		super("지정한 영업사양 " + fieldErrors.size() + "건을 확인하세요.");
		this.fieldErrors = Collections.unmodifiableMap(new LinkedHashMap<String, String>(fieldErrors));
	}

	/** 특성코드 → 오류 문장 */
	public Map<String, String> getFieldErrors() {
		return fieldErrors;
	}
}
