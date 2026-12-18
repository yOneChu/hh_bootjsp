package com.kyhslam.util.jongsuk;

import com.kyhslam.util.pidSimulatorUp.SimConsts;
import com.kyhslam.util.pidSimulatorUp.SimContext;
import com.kyhslam.util.pidSimulatorUp.SimDb;
import com.kyhslam.util.pidSimulatorUp.SimPidRepository;
import com.kyhslam.util.pidSimulatorUp.SimSpecLoader;
import com.kyhslam.util.pidSimulatorUp.SimUtil;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/**
 * 종속사양산출 (WebContent/script_web/autoSpecCalc4_ACTION.java) - 조회 전용 버전.
 *
 * 원본 흐름 (expandFloor4Update 를 4회 반복)
 *   1. dos.get(elvOuid)            : 공사정보 조회
 *   2. 연결된 층 객체 unlink/remove
 *   3. 층 객체 생성 (makeFloorInfoList) + 종속 필드 (setSubordination)
 *   4. AUTO 계산 (AutoAddHandler.calculateAuto)
 *   5. dos.set(elvInfo), 층 객체 dos.add + dos.link
 *
 * 여기서는 2, 5 의 DB 변경을 하지 않는다. 대신 5 에서 저장되었을 값(공사정보 필드만, 값 trim)을 메모리에 들고
 * 다음 회차의 1 로 넘겨서 원본과 같은 결과를 만든다.
 *
 * 한 회차의 결과는 그 회차 입력(공사정보)으로만 정해지므로, 어떤 회차에서 바뀐 값이 없으면
 * 남은 회차도 결과가 같다. stopWhenStable=true 면 거기서 멈춘다 (결과는 끝까지 돌린 것과 같다).
 */
public class JongsukCalc {

	private JongsukCalc() {}

	/**
	 * @param db             PLM DB (JongsukReadOnlyDb 권장)
	 * @param hogi           호기번호 (elv_info md$number) ex) 206663L01
	 * @param iterations     반복 횟수 (원본 4)
	 * @param stopWhenStable 바뀐 값이 없는 회차가 나오면 멈출지
	 */
	public static JongsukResult run(SimDb db, String hogi, int iterations, boolean stopWhenStable) throws Exception {
		if (SimUtil.isNullString(hogi))
			throw new JongsukException("호기번호가 없습니다.");
		if (iterations < 1 || iterations > JongsukConsts.MAX_ITERATIONS)
			throw new JongsukException("반복 횟수는 1 ~ " + JongsukConsts.MAX_ITERATIONS + " 사이여야 합니다 : " + iterations);

		long start = System.currentTimeMillis();
		JongsukResult result = new JongsukResult();
		result.hogi = hogi.trim();
		result.requestedIterations = iterations;

		// ---- 대상 공사정보 (WIP)
		SimContext ctx = new SimContext(db, new SimPidRepository(), false); // false : variant_errorlog 저장 안 함
		Map<String, String> project = ctx.getSpecLoader().findProject(result.hogi);
		if (project == null)
			throw new JongsukException("공사정보(WIP)가 없습니다 : " + result.hogi);

		result.iOuid = project.get("IOUID");
		result.version = project.get("VF$VERSION");
		result.description = project.get("MD$DESC");
		if (!result.iOuid.startsWith(SimConsts.PREFIX_ELVINFO_OUID))
			throw new JongsukException("종속사양산출은 엘리베이터 공사정보(elv_info)만 지원합니다 : " + result.iOuid);

		SimSpecLoader.SpecObject spec = ctx.getSpecLoader().load(result.iOuid);
		if (spec == null)
			throw new JongsukException("공사정보를 읽지 못했습니다 : " + result.iOuid);

		// ---- 필드 메타
		JongsukFieldMeta meta = new JongsukFieldMeta(db);
		Map<String, JongsukFieldMeta.Field> elvFields = meta.getFields(JongsukConsts.ELVINFO_CLASS_OUID);
		Map<String, JongsukFieldMeta.Field> floorFields = meta.getFields(JongsukConsts.FLOOR_CLASS_OUID);
		if (elvFields.isEmpty())
			result.warnings.add("DOSFLD 에서 공사정보 필드를 찾지 못해 코드값 검사를 생략했습니다.");

		// 저장되는 키 = 공사정보 필드 + 테이블 컬럼 (그 외 AUTO 결과는 원본에서도 저장되지 않는다)
		Set<String> persistKeys = new HashSet<String>(elvFields.keySet());
		for (Object k : spec.dataMap.keySet())
			persistKeys.add(String.valueOf(k));

		HashMap current = normalize(spec.dataMap, persistKeys);
		result.before.putAll(current);

		// ---- 반복 (expandFloor4Update)
		JongsukAutoCalculator auto = new JongsukAutoCalculator(ctx, meta);
		List<HashMap> lastFloors = null;
		JongsukFloorBuilder lastBuilder = null;

		for (int no = 1; no <= iterations; no++) {
			long itStart = System.currentTimeMillis();
			HashMap work = new HashMap(current);

			JongsukFloorBuilder builder = new JongsukFloorBuilder(meta);
			List<HashMap> floors = builder.build(work);
			auto.calculate(work, floors);

			// dos.set → dos.get : 저장되는 필드만 남기고 trim (SimSpecLoader 가 다시 읽을 때와 같게)
			HashMap saved = normalize(work, persistKeys);

			JongsukResult.Iteration it = new JongsukResult.Iteration();
			it.no = no;
			it.changedFields.addAll(diffKeys(current, saved));
			it.changedCount = it.changedFields.size();
			it.floorCount = floors.size();
			it.pidErrorCount = auto.getPidErrors().size();
			it.elapsedMs = System.currentTimeMillis() - itStart;
			result.iterations.add(it);

			current = saved;
			lastFloors = floors;
			lastBuilder = builder;
			result.executedIterations = no;

			if (it.changedCount == 0) {
				if (result.stableAt == null)
					result.stableAt = no;
				if (stopWhenStable)
					break;
			} else {
				result.stableAt = null;
			}
		}

		// ---- 결과
		result.after.putAll(current);
		result.totalFloors.addAll(lastBuilder.getTotalFloorList());
		for (HashMap floor : lastFloors)
			result.floors.add(toFloorView(floor, floorFields));
		putTitles(result.fieldTitles, result.after.keySet(), elvFields);
		for (Map<String, Object> floor : result.floors)
			putTitles(result.floorFieldTitles, floor.keySet(), floorFields);
		result.pidErrors.addAll(auto.getPidErrors());
		result.notApplied.addAll(auto.getNotApplied());

		for (String key : diffKeys(result.before, result.after)) {
			JongsukResult.Change c = new JongsukResult.Change();
			c.field = key;
			JongsukFieldMeta.Field f = elvFields.get(key);
			c.title = f == null ? null : f.title;
			c.before = SimUtil.NVL(result.before.get(key), "");
			c.after = SimUtil.NVL(result.after.get(key), "");
			result.changes.add(c);
		}

		checkLength(meta, result);
		if (result.stableAt == null && result.executedIterations == iterations && iterations > 1)
			result.warnings.add(iterations + "회 반복 후에도 값이 계속 바뀌었습니다. 원본(4회)도 같은 결과입니다.");

		result.elapsedMs = System.currentTimeMillis() - start;
		return result;
	}

	// ------------------------------------------------------------------------

	/** 저장되는 키만 남기고 값은 문자열 trim (null → "") */
	private static HashMap normalize(Map source, Set<String> persistKeys) {
		HashMap map = new HashMap();
		for (Object k : source.keySet()) {
			String key = String.valueOf(k);
			if (!persistKeys.contains(key))
				continue;
			Object v = source.get(k);
			map.put(key, v == null ? "" : String.valueOf(v).trim());
		}
		return map;
	}

	private static Set<String> diffKeys(Map a, Map b) {
		Set<String> keys = new TreeSet<String>();
		Set<Object> all = new HashSet<Object>(a.keySet());
		all.addAll(b.keySet());
		for (Object k : all) {
			String va = SimUtil.NVL(a.get(k), "");
			String vb = SimUtil.NVL(b.get(k), "");
			if (!va.equals(vb))
				keys.add(String.valueOf(k));
		}
		return keys;
	}

	private static void putTitles(Map<String, String> titles, Set<String> keys, Map<String, JongsukFieldMeta.Field> fields) {
		for (String key : keys) {
			JongsukFieldMeta.Field f = fields.get(key);
			if (f != null && !SimUtil.isNullString(f.title))
				titles.put(key, f.title);
		}
	}

	/** 층 객체 중 층 필드(+ md$*, FLOOR_NAME)만. 필드 정보가 없으면 전부 */
	private static Map<String, Object> toFloorView(HashMap floor, Map<String, JongsukFieldMeta.Field> floorFields) {
		Map<String, Object> view = new TreeMap<String, Object>();
		for (Object k : floor.keySet()) {
			String key = String.valueOf(k);
			if (floorFields.isEmpty() || floorFields.containsKey(key) || key.startsWith("md$")
					|| JongsukConsts.FIELD_NAME_FLOOR_NAME.equals(key))
				view.put(key, floor.get(k));
		}
		return view;
	}

	/** 원본은 저장 시 길이 초과면 ORA-01461 (ADD_AR004 'long String') 로 실패한다. 미리 알려준다 */
	private static void checkLength(JongsukFieldMeta meta, JongsukResult result) {
		if (result.changes.isEmpty())
			return;
		Map<String, Integer> lengths = meta.getColumnLengths("ELV_INFO$VF");
		for (JongsukResult.Change c : result.changes) {
			Integer max = lengths.get(c.field.toUpperCase());
			int bytes = c.after.getBytes(StandardCharsets.UTF_8).length;
			if ((max != null && c.after.length() > max) || bytes > 4000)
				result.warnings.add("저장 시 길이 초과 예상 (원본 ADD_AR004 'long String') : " + c.field
						+ " 길이 " + c.after.length() + (max == null ? "" : " / 최대 " + max) + ", " + bytes + "byte");
		}
	}
}
