package com.kyhslam.util.jongsuk;

import com.kyhslam.util.pidSimulatorUp.SimDb;
import com.kyhslam.util.pidSimulatorUp.SimPidRepository;
import lombok.extern.slf4j.Slf4j;

import java.util.Map;

/**
 * 종속사양 산출이 요청 간에 공유하는 PID 캐시 (PID 정보 + 로직).
 *
 * 산출 1건에 AUTO PID 와 그 하위 CALL PID 가 약 850개 쓰이는데, 실행마다 캐시를 새로 만들면
 * 그 로직을 매번 DB 에서 다시 읽는다 (약 1,700회 조회, 40~50초).
 *
 * 정책은 BOM 시뮬레이션(BlockSimulateService.getPidRepository)과 같다.
 *  - 요청마다 VARIANT_ID 의 건수 / LAST_HOUID 해시를 비교해, PID 가 새 버전으로 바뀌었으면 새로 만든다.
 *  - 같은 버전을 직접 고친 경우는 감지하지 못하므로 TTL 이 지나도 새로 만든다.
 * SimPidRepository 는 ConcurrentHashMap 이라 동시 실행에서 같이 써도 된다.
 */
@Slf4j
public final class JongsukPidCache {

	/** 캐시 최대 유지시간 */
	public static final long TTL_MS = 10 * 60 * 1000L;

	private static final String SQL_STAMP = " SELECT COUNT(1) CNT, SUM(ORA_HASH(PID || '#' || LAST_HOUID)) HSUM FROM VARIANT_ID ";

	private static SimPidRepository repository;
	private static String stamp;
	private static long loadedAt;

	private JongsukPidCache() {}

	/** 공유 PID 캐시. PID 가 바뀌었거나 TTL 이 지났으면 새로 만든다 */
	public static synchronized SimPidRepository get(SimDb db) {
		String now;
		try {
			Map<String, String> row = db.queryForFirst(SQL_STAMP);
			now = row == null ? null : row.get("CNT") + "#" + row.get("HSUM");
		} catch (Exception e) {
			log.warn("[jongsuk] PID 변경 확인 실패, PID 캐시를 새로 만듭니다.", e);
			now = null;
		}

		long t = System.currentTimeMillis();
		String reason = null;
		if (repository == null)
			reason = "최초";
		else if (now == null || !now.equals(stamp))
			reason = "PID 변경";
		else if (t - loadedAt > TTL_MS)
			reason = "유효시간 경과";

		if (reason != null) {
			SimPidRepository fresh = new SimPidRepository();
			// 이전 캐시가 쓰던 PID 를 묶음 조회로 미리 채운다 (PID 마다 하던 조회를 줄임. 내용은 지금 DB 값)
			int filled = fresh.prefetchFrom(repository, db);
			log.info("[jongsuk] PID 캐시 새로 생성 ({}) : 미리 읽은 로직 {}건, {}ms", reason, filled, System.currentTimeMillis() - t);
			repository = fresh;
			stamp = now;
			loadedAt = t;
		}
		return repository;
	}

	/** 캐시를 비운다 (다음 요청에서 새로 만든다) */
	public static synchronized void clear() {
		repository = null;
		stamp = null;
	}
}
