package com.kyhslam.util.jongsuk;

import com.kyhslam.util.simulate.BlockConsts;
import com.kyhslam.util.simulate.BlockDb;
import com.kyhslam.util.simulate.BlockSpecLoader;
import com.kyhslam.util.simulate.BlockUtil;

import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 블럭 BOM 엔진에 메모리에서 산출한 사양을 넘기는 로더.
 *
 * 블럭 BOM 엔진(BlockSubaeManager)은 공사정보/층 정보를 DB 에서 읽는다. 여기서는
 *  - 공사정보 : DB 에서 읽은 값 위에 종속사양 산출로 바뀐 값(지정값 포함)을 덮어쓰고
 *  - 층 정보   : DB 의 층 객체 대신 종속사양 산출이 새로 만든 층 객체를 쓴다 (PLM 은 산출 때 층을 지우고 다시 만든다)
 * 를 돌려준다. 즉 "PLM 에서 지정값 저장 → 종속사양산출 → BOM 계산" 했을 때 BOM 엔진이 읽었을 사양과 같다.
 * 그 밖의 객체(파트 등)는 DB 값 그대로다.
 */
public class JongsukBlockSpecLoader extends BlockSpecLoader {

	private final String elvOuid;
	/** 공사정보에 덮어쓸 값 (산출 전 → 후 바뀐 필드) */
	private final Map<String, String> elvOverlay;
	/** "name@필드" 표시값을 바꿀 코드 필드 (값이 null 이면 지운다) */
	private final Map<String, String> codeNameOverlay;
	/** 산출 후 층 객체 (null 이면 DB 의 층 객체) */
	private final List<HashMap> floors;

	/**
	 * @param elvOuid         대상 공사정보 ouid (elv_info$vf@...)
	 * @param elvOverlay      공사정보에 덮어쓸 값
	 * @param codeNameOverlay "name@필드" → 표시값 (null 이면 지움)
	 * @param floors          산출 후 층 객체 (저장되는 층 필드만)
	 */
	public JongsukBlockSpecLoader(BlockDb db, String elvOuid, Map<String, String> elvOverlay,
			Map<String, String> codeNameOverlay, List<HashMap> floors) {
		super(db);
		this.elvOuid = elvOuid;
		this.elvOverlay = elvOverlay == null ? Collections.<String, String>emptyMap() : elvOverlay;
		this.codeNameOverlay = codeNameOverlay == null ? Collections.<String, String>emptyMap() : codeNameOverlay;
		this.floors = floors;
	}

	@Override
	@SuppressWarnings("unchecked")
	public SpecObject load(String ouid) throws SQLException {
		SpecObject obj = super.load(ouid);
		if (obj == null || !elvOuid.equalsIgnoreCase(ouid))
			return obj;

		// SpecObject 는 매번 새로 만들어지므로 덮어써도 다른 호출에 영향이 없다
		obj.dataMap.putAll(elvOverlay);
		for (Map.Entry<String, String> e : codeNameOverlay.entrySet()) {
			if (e.getValue() == null)
				obj.codeNameMap.remove(e.getKey());
			else
				obj.codeNameMap.put(e.getKey(), e.getValue());
		}
		return obj;
	}

	/** BlockSpecLoader.loadFloors 와 같게 층 데이터에 공사정보 데이터를 덮어쓰고(addElvObjectData) md$index 순으로 정렬 */
	@Override
	@SuppressWarnings("unchecked")
	public List<HashMap> loadFloors(String ouid, Map elvDataMap) throws SQLException {
		if (floors == null || !elvOuid.equalsIgnoreCase(ouid))
			return super.loadFloors(ouid, elvDataMap);
		if (floors.isEmpty())
			return null;

		List<HashMap> list = new ArrayList<HashMap>();
		for (HashMap floor : floors) {
			HashMap data = new HashMap(floor);
			data.putAll(elvDataMap);
			list.add(data);
		}
		Collections.sort(list, (p1, p2) -> Integer.compare(
				BlockUtil.parseInt(p1.get(BlockConsts.FIELD_NAME_INDEX)), BlockUtil.parseInt(p2.get(BlockConsts.FIELD_NAME_INDEX))));
		return list;
	}
}
