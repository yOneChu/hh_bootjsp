package com.kyhslam.util.pidSimulatorUp;

import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 호기 1건 시뮬레이션 동안 공유하는 실행 환경 (DB, PID 캐시, 영업사양 로더)
 */
public class SimContext {

	private final SimDb db;
	private final SimPidRepository pidRepository;
	private final SimSpecLoader specLoader;
	/** variant_errorlog 에 오류 저장 여부 (원본은 항상 저장, 기본 false : 콘솔 출력만) */
	private final boolean saveErrorLog;
	/** 공사정보 ouid → "name@필드" 값 (원본의 dos.get(ouid) = elvData) */
	private final Map<String, Map<String, String>> codeNameCache = new HashMap<String, Map<String, String>>();
	/** CALL 하위 PID 의 실행 버전 지정 (PID → 버전, -1 : TEST). 없으면 원본과 같이 최신 버전 */
	private final Map<String, Integer> subPidVersions = new HashMap<String, Integer>();
	/** CALL 로 실행된 하위 PID 기록 (처음 호출된 순서) */
	private final Map<String, SubPidRun> subPidRuns = new LinkedHashMap<String, SubPidRun>();
	/** CALL 호출 관계 (호출한 PID → 호출된 PID, 처음 호출된 순서). 호출 관계도(마인드맵) 화면용 */
	private final Map<String, SubPidCall> subPidCalls = new LinkedHashMap<String, SubPidCall>();

	/** CALL 호출 관계 1건 (같은 관계는 횟수만 더한다) */
	public static class SubPidCall {
		/** 호출한 PID */
		public String from;
		/** 호출된 PID */
		public String to;
		/** 호출된 PID 의 깊이 (대상 PID 가 1, 바로 아래 CALL 이 2) */
		public int depth;
		/** 호출 횟수 */
		public int count;
	}

	/** CALL 로 실행된 하위 PID 1건의 기록 */
	public static class SubPidRun {
		public String pid;
		public String name;
		/** 실제 실행한 버전 (실패시 null) */
		public Integer runVersion;
		/** 지정한 버전 (null : 최신) */
		public Integer requestedVersion;
		/** 처음 호출된 깊이 (대상 PID 가 1, 바로 아래 CALL 이 2) */
		public int depth;
		/** 호출 횟수 */
		public int callCount;
		/** 실행 실패 사유 (지정 버전 없음 등) */
		public String error;
	}

	public SimContext(SimDb db, SimPidRepository pidRepository, boolean saveErrorLog) {
		this.db = db;
		this.pidRepository = pidRepository;
		this.specLoader = new SimSpecLoader(db);
		this.saveErrorLog = saveErrorLog;
	}

	public SimDb getDb() { return db; }
	public SimPidRepository getPidRepository() { return pidRepository; }
	public SimSpecLoader getSpecLoader() { return specLoader; }
	public boolean isSaveErrorLog() { return saveErrorLog; }

	/** 실행 1건 동안 같은 결과를 내는 조회의 캐시 (sql + 파라미터 → 결과). 결과는 읽기만 한다 */
	private final Map<String, List<Map<String, String>>> queryCache = new java.util.concurrent.ConcurrentHashMap<String, List<Map<String, String>>>();

	/**
	 * 실행 1건 동안 결과가 바뀌지 않는 조회를 한 번만 한다 (예 : 수주번호로 찾는 ABENGBYSALES$SF).
	 * PID 마다 / 층마다 같은 조회를 반복하는 JAVA 메소드용. 돌려준 목록은 고치지 말 것.
	 */
	public List<Map<String, String>> queryForListCached(String sql, Object... params) throws java.sql.SQLException {
		String key = sql + '\u0001' + java.util.Arrays.toString(params);
		List<Map<String, String>> rows = queryCache.get(key);
		if (rows == null) {
			rows = db.queryForList(sql, params);
			queryCache.put(key, rows);
		}
		return rows;
	}

	/** 실행 1건 동안의 계산 결과 캐시 (key → 값) */
	private final Map<String, Object> memo = new java.util.concurrent.ConcurrentHashMap<String, Object>();

	/**
	 * 실행 1건 동안 같은 key 의 결과를 한 번만 계산한다.
	 * 자체 접속(PLMDBConnection / 공통DB)으로 조회하는 JAVA 메소드가 층/PID 마다 같은 인자로 반복 호출될 때 쓴다.
	 * 예외가 나면 캐시하지 않는다. 돌려준 값은 고치지 말 것 (호출하는 쪽에서 필요하면 복사).
	 */
	@SuppressWarnings("unchecked")
	public <T> T memo(String key, java.util.concurrent.Callable<T> loader) throws Exception {
		Object v = memo.get(key);
		if (v == null) {
			v = loader.call();
			if (v != null)
				memo.put(key, v);
		}
		return (T) v;
	}

	/** dos.get(ouid) 의 "name@필드" 값 */
	public Map<String, String> getCodeNames(String ouid) throws Exception {
		if (!codeNameCache.containsKey(ouid)) {
			SimSpecLoader.SpecObject obj = specLoader.load(ouid);
			codeNameCache.put(ouid, obj == null ? null : obj.codeNameMap);
		}
		return codeNameCache.get(ouid);
	}

	/** true 인 동안만 하위 PID 버전 지정을 적용하고 기록한다 (대상 PID 실행 구간. 전처리 PID 는 제외) */
	private boolean subPidTracking = false;

	/**
	 * 대상 PID 실행 시작 : 이후 CALL 하위 PID 는 지정 버전으로 실행하고 기록한다.
	 * @param versions 하위 PID 버전 지정 (null 이면 지정 없음 = 전부 최신)
	 */
	public void startSubPidTracking(Map<String, Integer> versions) {
		setSubPidVersions(versions);
		subPidTracking = true;
	}

	/** CALL 하위 PID 버전 지정 (null 이면 지정 없음 = 전부 최신) */
	public void setSubPidVersions(Map<String, Integer> versions) {
		subPidVersions.clear();
		if (versions != null) {
			for (Map.Entry<String, Integer> e : versions.entrySet()) {
				if (e.getKey() != null && e.getValue() != null)
					subPidVersions.put(e.getKey().trim(), e.getValue());
			}
		}
	}

	/** CALL 하위 PID 에 지정한 버전 (없으면 null : 최신) */
	public Integer getSubPidVersion(String pid) {
		return (!subPidTracking || pid == null) ? null : subPidVersions.get(pid.trim());
	}

	/** CALL 하위 PID 실행 기록 (같은 PID 는 처음 기록에 횟수만 더한다) */
	public void recordSubPid(String pid, String name, Integer runVersion, int depth, String error) {
		if (!subPidTracking)
			return;
		SubPidRun run = subPidRuns.get(pid);
		if (run == null) {
			run = new SubPidRun();
			run.pid = pid;
			run.depth = depth;
			run.requestedVersion = getSubPidVersion(pid);
			subPidRuns.put(pid, run);
		}
		run.callCount++;
		if (run.name == null)
			run.name = name;
		if (run.runVersion == null)
			run.runVersion = runVersion;
		if (run.error == null)
			run.error = error;
	}

	public Collection<SubPidRun> getSubPidRuns() { return subPidRuns.values(); }

	/** CALL 호출 관계 기록 (대상 PID 실행 구간만. 호출한 PID 를 모르면 남기지 않는다) */
	public void recordSubPidCall(String from, String to, int depth) {
		if (!subPidTracking || from == null || to == null)
			return;
		String key = from + " -> " + to;
		SubPidCall call = subPidCalls.get(key);
		if (call == null) {
			call = new SubPidCall();
			call.from = from;
			call.to = to;
			call.depth = depth;
			subPidCalls.put(key, call);
		}
		call.count++;
	}

	public Collection<SubPidCall> getSubPidCalls() { return subPidCalls.values(); }

	/** 실행한 PID 의 로직에 적힌 CALL 대상 (조건과 무관하게 전부. 실행 여부는 subPidCalls 와 비교) */
	private final Map<String, SubPidCall> declaredCalls = new LinkedHashMap<String, SubPidCall>();

	/** 실행한 PID 로직의 CALL 라인 기록 (대상 PID 실행 구간만. 같은 관계는 라인 수만 더한다) */
	public void recordDeclaredCall(String from, String to) {
		if (!subPidTracking || from == null || to == null)
			return;
		String key = from + " -> " + to;
		SubPidCall call = declaredCalls.get(key);
		if (call == null) {
			call = new SubPidCall();
			call.from = from;
			call.to = to;
			declaredCalls.put(key, call);
		}
		call.count++;
	}

	public Collection<SubPidCall> getDeclaredCalls() { return declaredCalls.values(); }

	// ---------------------------------------------------------------- 영업사양 사용 기록 (영업사양 영향도 화면용)
	// 실행 결과에는 영향이 없다 : 기록만 하고, 시뮬레이터 화면 실행(PIDSimul)에서만 켠다

	/** PID 로직 1개가 영업사양 코드 1개를 쓰는 방식 */
	public static class SpecUse {
		public String code;
		/** SPEC(조건) 칸에 쓴 라인 수 */
		public int cond;
		/** CON / VAL / 계산식 안에서 {코드} 로 읽은 라인 수 */
		public int ref;
		/** KEY 로 값을 만든(덮어쓴) 라인 수 */
		public int write;
		/** 이번 실행에서 실제로 비교 / 읽기 / 쓰기한 횟수 (0 이면 로직에만 있고 이번엔 안 쓰임) */
		public int runCount;
	}

	/** PID 1개의 영업사양 사용 기록 (로직에 적힌 순서) */
	public static class PidSpecUse {
		public String pid;
		/** JAVA 방식 PID : 로직이 없어 사용 사양을 알 수 없다 */
		public boolean javaMethod;
		public final Map<String, SpecUse> specs = new LinkedHashMap<String, SpecUse>();
	}

	private boolean specUsageTracking = false;
	/** 대상 PID 실행 직전의 영업사양 (원본 + 전처리 PID 결과) */
	private Map<String, Object> baseSpec = new HashMap<String, Object>();
	private final Map<String, PidSpecUse> specUsages = new LinkedHashMap<String, PidSpecUse>();

	/** 영업사양 사용 기록 시작 (base : 대상 PID 실행 직전의 영업사양) */
	@SuppressWarnings("unchecked")
	public void startSpecUsageTracking(Map base) {
		specUsageTracking = true;
		baseSpec = base == null ? new HashMap<String, Object>() : new HashMap<String, Object>(base);
	}

	public boolean isSpecUsageTracking() { return specUsageTracking; }

	/** PID 로직 기록을 시작한다. 기록 중이 아니거나 이미 기록한 PID 면 null */
	public PidSpecUse beginSpecUsage(String pid) {
		if (!specUsageTracking || pid == null || specUsages.containsKey(pid))
			return null;
		PidSpecUse use = new PidSpecUse();
		use.pid = pid;
		specUsages.put(pid, use);
		return use;
	}

	/** 이번 실행에서 실제로 쓴 사양 (로직에 기록된 코드만 센다) */
	public void markSpecRun(String pid, String code) {
		if (!specUsageTracking || pid == null || code == null)
			return;
		PidSpecUse use = specUsages.get(pid);
		if (use == null)
			return;
		SpecUse s = use.specs.get(code);
		if (s != null)
			s.runCount++;
	}

	public Collection<PidSpecUse> getSpecUsages() { return specUsages.values(); }

	public Map<String, Object> getBaseSpec() { return baseSpec; }

	/** StringUtil.isPidPattern */
	public boolean isPidPattern(String value) throws Exception {
		if (value == null)
			return false;
		return value.matches("^[A-Z]{1,2}[0-9]{2,4}[_A-Z0-9]{0,8}") || pidRepository.hasPid(db, value);
	}
}
