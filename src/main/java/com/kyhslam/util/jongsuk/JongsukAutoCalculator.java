package com.kyhslam.util.jongsuk;

import com.kyhslam.util.pidSimulatorUp.SimContext;
import com.kyhslam.util.pidSimulatorUp.SimUtil;
import com.kyhslam.util.pidSimulatorUp.SimVariant;
import com.kyhslam.util.pidSimulatorUp.SimVariantMap;

import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * AUTO 사양 계산. 원본 : AutoAddHandler.setElvAndFloorMaster + calculateAuto
 *
 * PID 실행은 이 프로젝트의 PID 엔진(util.pidSimulatorUp.SimVariant)을 쓴다.
 * 결과는 DOSChangeable 대신 dataMap(코드값은 description)에 바로 넣는다.
 */
public class JongsukAutoCalculator {

	private final SimContext ctx;
	private final JongsukFieldMeta meta;

	/** AUTO PID 목록 (반복마다 같으므로 한 번만 조회) */
	private List<Map<String, String>> elvPids;
	private List<Map<String, String>> floorPids;

	/** 마지막 calculate() 의 오류 / 미반영 목록 */
	private final List<JongsukResult.PidError> pidErrors = new ArrayList<JongsukResult.PidError>();
	private final List<JongsukResult.NotApplied> notApplied = new ArrayList<JongsukResult.NotApplied>();

	public JongsukAutoCalculator(SimContext ctx, JongsukFieldMeta meta) {
		this.ctx = ctx;
		this.meta = meta;
	}

	public List<JongsukResult.PidError> getPidErrors() { return pidErrors; }
	public List<JongsukResult.NotApplied> getNotApplied() { return notApplied; }

	/** AutoDao.getPidList : 'N' 호기 단위, 'Y' 층별 */
	public List<Map<String, String>> getPidList(boolean floorSpec) throws SQLException {
		if (floorSpec) {
			if (floorPids == null)
				floorPids = ctx.getDb().queryForList(JongsukConsts.SQL_AUTO_PID_LIST, "Y");
			return floorPids;
		}
		if (elvPids == null)
			elvPids = ctx.getDb().queryForList(JongsukConsts.SQL_AUTO_PID_LIST, "N");
		return elvPids;
	}

	/**
	 * AUTO 계산. elvObject / floorObjects 에 결과를 넣는다.
	 * @param elvObject    공사정보 (원본의 elvInfo)
	 * @param floorObjects 층 객체 (원본의 floorInfoList, 층 자신의 값만)
	 */
	public void calculate(HashMap elvObject, List<HashMap> floorObjects) throws Exception {
		pidErrors.clear();
		notApplied.clear();

		Map<String, JongsukFieldMeta.Field> elvFields = meta.getFields(JongsukConsts.ELVINFO_CLASS_OUID);
		Map<String, JongsukFieldMeta.Field> floorFields = meta.getFields(JongsukConsts.FLOOR_CLASS_OUID);

		// setElvAndFloorMaster : 층 dataMap = 층 값 + 공사정보 값 (공사정보 값이 덮어씀)
		HashMap elvMaster = new HashMap(elvObject);
		List<Map> floorMasterList = new ArrayList<Map>();
		for (HashMap floor : floorObjects) {
			HashMap floorMaster = new HashMap(floor);
			floorMaster.putAll(elvMaster);
			floorMasterList.add(floorMaster);
		}

		// 호기 단위 AUTO
		Map<String, String> resultMap = calcAuto(getPidList(false), elvMaster, floorMasterList, "ELV");
		applyAutoResult(elvObject, elvFields, resultMap, "ELV");

		if (floorObjects.isEmpty())
			return;

		// 층별 AUTO
		List<Map<String, String>> pids = getPidList(true);
		for (int i = 0; i < floorObjects.size(); i++) {
			HashMap floorObject = floorObjects.get(i);
			String target = SimUtil.NVL(floorObject.get(JongsukConsts.FIELD_NAME_FLOOR_NAME), "") + "층";
			resultMap = calcAuto(pids, (HashMap) floorMasterList.get(i), floorMasterList, target);
			applyAutoResult(floorObject, floorFields, resultMap, target);
		}

		mergeFloorErrors(elvObject, floorObjects);
		mergeNewInputErrors(elvObject, floorObjects);
	}

	// ------------------------------------------------------------------------ calc_AUTO

	/** calc_AUTO : PID 마다 실행해 OUTPUT 값을 모은다. 같은 회차 안에서는 앞 PID 결과가 뒤 PID 입력에 쓰이지 않는다 (원본과 동일) */
	private Map<String, String> calcAuto(List<Map<String, String>> pidList, HashMap elvEnt, List<Map> floorMasterList, String target) {
		SimVariant variant = new SimVariant(ctx, elvEnt, floorMasterList);
		Map<String, String> resultMap = new LinkedHashMap<String, String>();

		for (Map<String, String> pidMap : pidList) {
			String pid = pidMap.get("PID");
			SimVariantMap localMap = null;
			try {
				localMap = variant.calcVariantPID(pid, null);
			} catch (Exception e) {
				JongsukResult.PidError err = new JongsukResult.PidError();
				err.target = target;
				err.pid = pid;
				err.message = e.getClass().getSimpleName() + (e.getMessage() == null ? "" : " : " + e.getMessage());
				pidErrors.add(err);
			}

			if (localMap != null) {
				SimVariantMap output = localMap.getOUTPUTMap();
				for (Object key : output.keySet())
					resultMap.put(String.valueOf(key), SimUtil.NVL(output.get(key), ""));
			}
		}
		return resultMap;
	}

	// ------------------------------------------------------------------------ setAutoField

	/**
	 * setAutoField : AUTO 결과를 객체에 넣는다.
	 *  - 필드가 아니면 그대로 넣는다 (원본도 put. 단 저장되지는 않는다)
	 *  - 값이 비면 지운다
	 *  - 문자 필드는 그대로, 코드 필드는 코드에 있는 값일 때만 넣는다
	 *  - 그 외 타입은 원본도 넣지 않는다
	 */
	private void applyAutoResult(HashMap object, Map<String, JongsukFieldMeta.Field> fields, Map<String, String> resultMap, String target)
			throws SQLException {
		for (Map.Entry<String, String> e : resultMap.entrySet()) {
			String key = e.getKey();
			String val = e.getValue();
			if (key == null || key.isEmpty() || "null".equals(key))
				continue;

			JongsukFieldMeta.Field field = fields.get(key);
			if (field == null) {
				object.put(key, val);
				continue;
			}

			if (SimUtil.isNullString(val)) {
				object.put(key, "");
				continue;
			}

			if (field.isUtf()) {
				object.put(key, val);
			} else if (field.isCode()) {
				if (meta.hasCodeItem(field.codeOuid, val))
					object.put(key, val);
				else
					addNotApplied(target, key, val, "코드에 없는 값");
			} else {
				addNotApplied(target, key, val, "문자/코드 필드가 아님 (TYPE=" + field.type + ")");
			}
		}
	}

	private void addNotApplied(String target, String field, String value, String reason) {
		JongsukResult.NotApplied n = new JongsukResult.NotApplied();
		n.target = target;
		n.field = field;
		n.value = value;
		n.reason = reason;
		notApplied.add(n);
	}

	// ------------------------------------------------------------------------ 층별 오류 → EL_ZERR1/2/3

	/** 층별사양의 미품목, 오류메시지를 EL_ZERR1/2/3 로 재가공 (원본 하드코딩 그대로) */
	private void mergeFloorErrors(HashMap elvObject, List<HashMap> floorObjects) {
		StringBuilder[] parts = new StringBuilder[JongsukConsts.FLOOR_ERR_FIELDS.length];
		for (int i = 0; i < parts.length; i++)
			parts[i] = new StringBuilder();

		for (HashMap floor : floorObjects) {
			for (int i = 0; i < parts.length; i++) {
				String msg = SimUtil.NVL(floor.get(JongsukConsts.FLOOR_ERR_FIELDS[i]), "");
				if (!msg.isEmpty())
					parts[i].append(msg);
			}
		}

		StringBuilder floorErrMsg = new StringBuilder();
		for (int i = 0; i < parts.length; i++) {
			if (parts[i].length() > 0)
				floorErrMsg.append(JongsukConsts.FLOOR_ERR_TITLES[i]).append("\n").append(parts[i]);
		}

		StringBuilder msgsb = new StringBuilder("미품목\n");
		msgsb.append(groupByMessage(floorErrMsg));

		// 원본 동작 유지 : EL_ZERR1 이 2000자를 넘으면 마지막 줄바꿈 기준으로 EL_ZERR3 로 나눈다
		String EL_ZERR1 = SimUtil.NVL(elvObject.get("EL_ZERR1"), "");
		if (EL_ZERR1.length() > 2000) {
			int beginIndex = EL_ZERR1.substring(1, 2000).lastIndexOf("\n");
			elvObject.put("EL_ZERR1", EL_ZERR1.substring(0, beginIndex + 1));
			elvObject.put("EL_ZERR3", EL_ZERR1.substring(beginIndex + 2));
		} else {
			elvObject.put("EL_ZERR1", EL_ZERR1);
			elvObject.put("EL_ZERR3", "");
		}

		// 원본 동작 유지 : 3000자를 넘으면 substring(1, 3000)
		elvObject.put("EL_ZERR2", msgsb.length() > 3000 ? msgsb.substring(1, 3000) : msgsb.toString());
	}

	// ------------------------------------------------------------------------ 신규 입력오류 EL_ZERR_*

	private void mergeNewInputErrors(HashMap elvObject, List<HashMap> floorObjects) {
		Map<String, StringBuilder> floorMsgs = new HashMap<String, StringBuilder>();
		for (String key : JongsukConsts.ZERR_FLOOR_FIELDS)
			floorMsgs.put(key, new StringBuilder());

		for (HashMap floor : floorObjects) {
			for (String key : JongsukConsts.ZERR_FLOOR_FIELDS) {
				String msg = SimUtil.NVL(floor.get(key), "");
				if (!msg.isEmpty())
					floorMsgs.get(key).append(msg);
			}
		}

		for (String key : JongsukConsts.ZERR_ORDER) {
			String value = floorMsgs.containsKey(key)
					? groupByMessage(floorMsgs.get(key))
					: SimUtil.NVL(elvObject.get(key), "");
			setZERR(elvObject, key, value);
		}
	}

	/** setZERR : 1800자 단위로 _1, _2, _3 에 나눠 담는다 (원본 그대로) */
	private static void setZERR(HashMap elvObject, String zerr, String zerrValue) {
		try {
			if (zerrValue.length() > 3600) {
				int beginIndex = zerrValue.substring(1, 1800).lastIndexOf("\n");
				String trimString2 = zerrValue.substring(beginIndex + 1, 3600);
				int beginIndex2 = beginIndex + trimString2.lastIndexOf("\n");

				elvObject.put(zerr + "_1", zerrValue.substring(0, beginIndex + 1) + JongsukConsts.ZERR_MORE_MSG);
				elvObject.put(zerr + "_2", zerrValue.substring(beginIndex + 2, beginIndex2 + 1));
				elvObject.put(zerr + "_3", zerrValue.substring(beginIndex2 + 2));
			} else if (zerrValue.length() > 1800) {
				int beginIndex = zerrValue.substring(1, 1800).lastIndexOf("\n");
				elvObject.put(zerr + "_1", zerrValue.substring(0, beginIndex + 1) + JongsukConsts.ZERR_MORE_MSG);
				elvObject.put(zerr + "_2", zerrValue.substring(beginIndex + 2));
				elvObject.put(zerr + "_3", "");
			} else {
				elvObject.put(zerr + "_1", zerrValue);
				elvObject.put(zerr + "_2", "");
				elvObject.put(zerr + "_3", "");
			}
		} catch (Exception e) {
			// 원본 메시지는 "존재하지 않는 특성코드입니다" 이지만 실제 원인은 메시지 분할 실패
			throw new JongsukException("입력오류 메시지 분할 실패 : " + zerr + " (길이 " + zerrValue.length() + ")", e);
		}
	}

	/**
	 * setFloorZERR : "1층 메시지" 줄들을 메시지별로 묶어 "1,2,3층 메시지" 로 만든다.
	 * '층' 으로 나눠 두 조각인 줄만 쓴다 (원본 그대로)
	 */
	static String groupByMessage(CharSequence floorErrMsg) {
		Map<String, List<String>> msgMap = new LinkedHashMap<String, List<String>>();
		for (String line : floorErrMsg.toString().split("\n")) {
			String[] split = line.split("층");
			if (split.length != 2)
				continue;
			List<String> floors = msgMap.computeIfAbsent(split[1], k -> new ArrayList<String>());
			if (!floors.contains(split[0]))
				floors.add(split[0]);
		}

		StringBuilder sb = new StringBuilder();
		for (Map.Entry<String, List<String>> e : msgMap.entrySet())
			sb.append(String.join(",", e.getValue())).append("층 ").append(e.getKey()).append("\n");
		return sb.toString();
	}
}
