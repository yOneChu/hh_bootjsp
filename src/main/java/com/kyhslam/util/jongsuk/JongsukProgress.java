package com.kyhslam.util.jongsuk;

/**
 * 진행 상황 알림 (화면의 진행 표시용). 알림 중 예외는 계산에 영향을 주지 않도록 호출하는 쪽에서 무시한다.
 */
@FunctionalInterface
public interface JongsukProgress {

	/**
	 * @param stage   단계 키 (load, override, iter, bom, done)
	 * @param message 화면에 보일 문장
	 */
	void step(String stage, String message);

	JongsukProgress NONE = (stage, message) -> { };

	/** 알림 중 예외를 삼킨다 */
	static void safe(JongsukProgress p, String stage, String message) {
		if (p == null)
			return;
		try {
			p.step(stage, message);
		} catch (RuntimeException ignored) {
			// 진행 표시는 계산 결과에 영향을 주지 않는다
		}
	}
}
