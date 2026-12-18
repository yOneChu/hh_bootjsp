package com.kyhslam.util.jongsuk;

import com.kyhslam.util.pidSimulatorUp.SimFloorInfoHandler;
import com.kyhslam.util.pidSimulatorUp.SimUtil;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * 층 객체 생성 + 층/공사정보 종속 필드 계산.
 * 원본 : FloorInfoHandler.makeFloorInfoList, ElvInfoHandler.setSubordination (calculateAUTO 이전 단계)
 *
 * 원본은 DOSChangeable(코드값은 ouid)로 만든 뒤 ConstructionMaster.setDataMap 에서 description 으로 바꾸지만,
 * 여기서는 처음부터 description 기준 dataMap 으로 만든다. (결과 dataMap 은 같다)
 * DB 에 등록(dos.add / dos.link)하지 않고 메모리에서만 만든다.
 */
public class JongsukFloorBuilder {

	private final JongsukFieldMeta meta;
	private final SimFloorInfoHandler parser = new SimFloorInfoHandler();

	/** 전체 층 (EL_ATF 전개) */
	private List<String> totalFloorList = new ArrayList<String>();
	/** 부정지층 */
	private List<String> nonstopFloorList = new ArrayList<String>();
	/** 층 객체 dataMap (층 자신의 값만. 공사정보 값은 AUTO 계산 직전에 합친다) */
	private List<HashMap> floorList = new ArrayList<HashMap>();

	public JongsukFloorBuilder(JongsukFieldMeta meta) {
		this.meta = meta;
	}

	/**
	 * 층 객체를 만들고 종속 필드를 계산한다. 공사정보(elvData) 에 EL_ANST, EL_ANSTQ, EL_AFF, EL_AFFQ, EL_ARF, EL_ARFQ 를 넣는다.
	 * @return 층 객체 목록 (층이 없으면 빈 목록)
	 */
	public List<HashMap> build(Map elvData) throws Exception {
		String elvNumber = SimUtil.NVL(elvData.get(JongsukConsts.FIELD_NAME_NUMBER), "");

		// ----- Make Floor Objects -----
		makeFloorInfoList(elvNumber, elvData);

		// ----- Set EL_ATF ----- (TOTAL 층표기 병합 → 층 순번)
		setEL_ATF(mergeEL_ATF(elvData));

		// ----- Set Floor Design Fields ----- (EL_EFT 층구분, EL_EFPO 층위치)
		setEL_EFT();
		setEL_EFPO(SimUtil.NVL(elvData.get(JongsukConsts.EL_EMF), ""));

		// ----- Set Elv Design Fields -----
		setNonstopFloorList();
		elvData.put(JongsukConsts.EL_ANSTQ, Integer.toString(floorList.isEmpty() ? 0 : nonstopFloorList.size()));
		elvData.put(JongsukConsts.EL_ANST, floorList.isEmpty() ? "" : join(nonstopFloorList));

		List<String> front = getOpenList(JongsukConsts.EL_AFFT);
		elvData.put(JongsukConsts.EL_AFF, join(front));
		elvData.put(JongsukConsts.EL_AFFQ, Integer.toString(front.size()));

		List<String> rear = getOpenList(JongsukConsts.EL_ARFT);
		elvData.put(JongsukConsts.EL_ARF, join(rear));
		elvData.put(JongsukConsts.EL_ARFQ, Integer.toString(rear.size()));

		return floorList;
	}

	public List<String> getTotalFloorList() { return totalFloorList; }
	public List<String> getNonstopFloorList() { return nonstopFloorList; }

	// ------------------------------------------------------------------------ makeFloorInfoList

	private void makeFloorInfoList(String elvNumber, Map elvData) throws Exception {
		floorList = new ArrayList<HashMap>();
		boolean isOversea = "E".equals(SimUtil.NVL(elvData.get(JongsukConsts.CALLSYS), ""));

		for (int i = 0; i < JongsukConsts.FLOOR_SPEC_COUNT; i++) {
			String EL_AFFT = SimUtil.NVL(elvData.get(JongsukConsts.EL_AFFT + i), "");
			String EL_ARFT = SimUtil.NVL(elvData.get(JongsukConsts.EL_ARFT + i), "");
			if (EL_AFFT.isEmpty() && EL_ARFT.isEmpty())
				continue;

			boolean isFront = true;
			List<String> aftList = wrap("승장(" + i + ") 층표기 FRONT", EL_AFFT, () -> parser.get_EL_AFT_List(EL_AFFT, isOversea));
			if (aftList.isEmpty()) {
				// 원본 : REAR 는 해외 여부와 관계없이 기본 규칙(get_EL_AFT_List(EL_ARFT))으로 전개
				aftList = wrap("승장(" + i + ") 층표기 REAR", EL_ARFT, () -> parser.get_EL_AFT_List(EL_ARFT));
				if (aftList.isEmpty())
					continue;
				isFront = false;
			}

			// 층고 + "," + 층고2
			String FLOORH = SimUtil.NVL(elvData.get(JongsukConsts.EL_EFLOORH + i), "");
			String FLOORHA = SimUtil.NVL(elvData.get(JongsukConsts.EL_EFLOORHA + i), "");
			String EL_EFLOORH = FLOORHA.trim().isEmpty() ? FLOORH : FLOORH + ", " + FLOORHA;
			List<String> efloorhList = wrap("승장(" + i + ") 층고", EL_EFLOORH, () -> parser.get_el_efloorh_list(EL_EFLOORH));

			Iterator<String> itr = efloorhList.iterator();
			String efloorh = itr.hasNext() ? itr.next() : "";
			for (String aft : aftList) {
				floorList.add(makeFloorObject(elvNumber, aft, efloorh, i, elvData, isFront));
				if (itr.hasNext())
					efloorh = itr.next();
			}
		}
	}

	private HashMap makeFloorObject(String elvNumber, String aft, String efloorh, int idx, Map elvData, boolean isFront) {
		HashMap floor = new HashMap();
		floor.put(JongsukConsts.FIELD_NAME_NUMBER, elvNumber);
		floor.put(JongsukConsts.FIELD_NAME_DESC, aft);
		floor.put(JongsukConsts.FIELD_NAME_FLOOR_NAME, aft);
		floor.put(isFront ? JongsukConsts.EL_AFFT : JongsukConsts.EL_ARFT, aft);

		for (String field : JongsukConsts.FLOOR_COPY_FIELDS)
			floor.put(field, SimUtil.NVL(elvData.get(field + idx), ""));
		floor.put(JongsukConsts.EL_EFLOORH, efloorh);
		return floor;
	}

	// ------------------------------------------------------------------------ EL_ATF, 순번

	/** FloorUtil.mergeEL_ATF : EL_ATF, EL_ATF2, EL_ATF3 을 앞뒤 콤마 정리 후 "," 로 합친다 */
	static String mergeEL_ATF(Map elvData) {
		StringBuilder sb = new StringBuilder();
		for (String key : JongsukConsts.EL_ATF_FIELDS) {
			String floorName = SimUtil.NVL(elvData.get(key), "").trim();
			if (floorName.startsWith(","))
				floorName = floorName.substring(1);
			if (floorName.endsWith(","))
				floorName = floorName.substring(0, floorName.length() - 1);
			if (!SimUtil.hasText(floorName))
				continue;
			if (sb.length() > 0)
				sb.append(",");
			sb.append(floorName);
		}
		return sb.length() == 0 ? null : sb.toString();
	}

	private void setEL_ATF(String EL_ATF) throws Exception {
		totalFloorList = wrap("TOTAL 층표기(EL_ATF)", EL_ATF, () -> parser.get_EL_AFT_List(EL_ATF));

		// setFloorIndex : 전체 층 순서대로 md$index 부여
		if (totalFloorList.isEmpty() || floorList.isEmpty())
			return;
		int idx = 0;
		for (String floor : totalFloorList) {
			for (HashMap floorInfo : floorList) {
				if (floor.equals(floorInfo.get(JongsukConsts.FIELD_NAME_FLOOR_NAME))) {
					floorInfo.put(JongsukConsts.FIELD_NAME_INDEX, Integer.toString(idx));
					idx++;
				}
			}
		}
	}

	// ------------------------------------------------------------------------ EL_EFT, EL_EFPO

	private void setEL_EFT() throws Exception {
		if (floorList.isEmpty() || totalFloorList.isEmpty())
			return;

		String top = totalFloorList.get(totalFloorList.size() - 1);
		String bottom = totalFloorList.get(0);
		String topDesc = meta.getCodeItemDesc(JongsukConsts.FLOOR_TOP_OUID);
		String bottomDesc = meta.getCodeItemDesc(JongsukConsts.FLOOR_BOTTOM_OUID);
		String middleDesc = meta.getCodeItemDesc(JongsukConsts.FLOOR_MIDDLE_OUID);

		for (HashMap floorInfo : floorList) {
			String floor = (String) floorInfo.get(JongsukConsts.FIELD_NAME_DESC);
			if (floor.equals(top))
				floorInfo.put(JongsukConsts.EL_EFT, topDesc);         // 최상층
			else if (floor.equals(bottom))
				floorInfo.put(JongsukConsts.EL_EFT, bottomDesc);      // 최하층
			else
				floorInfo.put(JongsukConsts.EL_EFT, middleDesc);      // 중간층
		}
	}

	private void setEL_EFPO(String EL_EMF) throws Exception {
		if (floorList.isEmpty())
			return;
		if (EL_EMF.isEmpty())
			EL_EMF = "1";

		String mainDesc = meta.getCodeItemDesc(JongsukConsts.FLOOR_MAIN_OUID);
		String underDesc = meta.getCodeItemDesc(JongsukConsts.FLOOR_UNDER_OUID);
		String etcDesc = meta.getCodeItemDesc(JongsukConsts.FLOOR_ETC_OUID);

		int main = totalFloorList.indexOf(EL_EMF);
		for (HashMap floorInfo : floorList) {
			int idx = totalFloorList.indexOf(floorInfo.get(JongsukConsts.FIELD_NAME_DESC));
			if (idx == main)
				floorInfo.put(JongsukConsts.EL_EFPO, mainDesc);       // 기준층
			else if (idx < main)
				floorInfo.put(JongsukConsts.EL_EFPO, underDesc);      // 지하층
			else
				floorInfo.put(JongsukConsts.EL_EFPO, etcDesc);        // 기타층
		}
	}

	// ------------------------------------------------------------------------ 부정지층, 열림층

	private void setNonstopFloorList() {
		nonstopFloorList = new ArrayList<String>();
		if (floorList.isEmpty())
			return;

		for (String floor : totalFloorList) {
			boolean stop = false;
			for (HashMap floorInfo : floorList) {
				if (floor.equals(floorInfo.get(JongsukConsts.FIELD_NAME_DESC))) {
					stop = true;
					break;
				}
			}
			if (!stop)
				nonstopFloorList.add(floor);
		}
	}

	/** FloorInfoHandler.setOpenList : 전체 층 순서로, 해당 방향 층표기가 있고 부정지층이 아닌 층 */
	private List<String> getOpenList(String aftFieldName) {
		List<String> openList = new ArrayList<String>();
		if (totalFloorList.isEmpty() || floorList.isEmpty())
			return openList;

		for (String floor : totalFloorList) {
			for (HashMap floorInfo : floorList) {
				String aft = (String) floorInfo.get(aftFieldName);
				if (SimUtil.isNullString(aft))
					continue;
				if (aft.equals(floor) && !nonstopFloorList.contains(floor))
					openList.add(floor);
			}
		}
		return openList;
	}

	// ------------------------------------------------------------------------ util

	/** 원본의 list.toString().replace(", ", ",").replaceAll("[\\[.\\]]", "") 와 같은 결과 */
	private static String join(List<String> list) {
		return list.toString().replace(", ", ",").replaceAll("[\\[.\\]]", "");
	}

	private interface Parse {
		ArrayList<String> run() throws Exception;
	}

	/** 층표기/층고 전개 실패 시 어느 입력값이 문제인지 메시지에 붙인다 */
	private static List<String> wrap(String label, String value, Parse parse) throws Exception {
		try {
			ArrayList<String> list = parse.run();
			return list == null ? new ArrayList<String>() : list;
		} catch (Exception e) {
			throw new JongsukException(label + " 전개 실패 : '" + value + "' - " + e.getMessage(), e);
		}
	}
}
