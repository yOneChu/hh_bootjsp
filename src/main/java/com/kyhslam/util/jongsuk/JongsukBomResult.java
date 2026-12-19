package com.kyhslam.util.jongsuk;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kyhslam.util.simulate.SimulateBomVO;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 통합 사양 시뮬레이터의 BOM 계산 결과 (블럭 BOM 엔진 결과 + 현재 PLM BOM 비교). 저장하지 않는다.
 */
public class JongsukBomResult {

	private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

	/** 계산 범위 : ALL (전체 블럭 = 품목 C·M·F·1·2·3), OPT (블럭 품목 선택), BLOCK (블럭 지정) */
	public String mode;
	/** mode = ALL / OPT 일 때 품목 */
	public List<String> opts = new ArrayList<String>();
	/** 계산한 블럭 */
	public List<String> blocks = new ArrayList<String>();
	/** mode = BLOCK 일 때 BLOCKNO 에 없는 블럭 */
	public List<String> unknownBlocks = new ArrayList<String>();
	public long elapsedMs;

	/** 자재 1행 (현재 PLM BOM ↔ 시뮬레이션) */
	public static class Row {
		public String blockNo;
		/** ADD / DELETE / UPDATE / REPLACE / SAME */
		public String changeType;
		public String bomPartNo;
		public BigDecimal bomQty;
		public String bomCmt;
		public String bomSpec;
		public String bomGlcode;
		/** 현재 BOM 을 사용자가 직접 수정한 항목 */
		public boolean bomUCheck;
		public String simPartNo;
		public BigDecimal simQty;
		public String simCmt;
		public String simSpec;
		public String simGlcode;
		public String simPartSize;
		/**
		 * 시뮬레이션 자재의 하위부품 중 수량/주석/도장이 PID 로 계산된 것만 (없으면 빈 목록).
		 * key : assoOuid, partNo, partName, glCode, spec, qty, cmt, color. qty 가 비어 있으면 수량은 PID 가 아니다.
		 */
		public List<Map<String, String>> simChildren = new ArrayList<Map<String, String>>();

		public static Row of(SimulateBomVO vo) {
			Row r = new Row();
			r.blockNo = vo.getBlockNo();
			r.changeType = vo.getChangeType();
			r.bomPartNo = vo.getBomPartNo();
			r.bomQty = vo.getBomQty();
			r.bomCmt = vo.getBomCmt();
			r.bomSpec = vo.getBomSpec();
			r.bomGlcode = vo.getBomGlcode();
			r.bomUCheck = vo.getBomUCheck();
			r.simPartNo = vo.getSimulatePartNo();
			r.simQty = vo.getSimulateQty();
			r.simCmt = vo.getSimulateCmt();
			r.simSpec = vo.getSimulateSpec();
			r.simGlcode = vo.getSimulateGlcode();
			r.simPartSize = vo.getSimulatePartSize();
			r.simChildren = decodeChildren(vo.getSimulateVariableData());
			return r;
		}

		/** BlockSimulateService 가 만든 Base64(JSON) 을 푼다. 만들 때 기본 문자셋(getBytes())을 쓰므로 같은 문자셋으로 읽는다 */
		private static List<Map<String, String>> decodeChildren(String data) {
			if (data == null || data.isEmpty())
				return new ArrayList<Map<String, String>>();
			try {
				String json = new String(Base64.getDecoder().decode(data), Charset.defaultCharset());
				return OBJECT_MAPPER.readValue(json, new TypeReference<List<Map<String, String>>>() {});
			} catch (IOException e) {
				throw new UncheckedIOException("하위부품 계산 결과를 읽지 못했습니다.", e);
			}
		}
	}

	public List<Row> rows = new ArrayList<Row>();
	/** changeType → 건수 */
	public Map<String, Integer> summary = new LinkedHashMap<String, Integer>();
	public List<String> warnings = new ArrayList<String>();

	public void addRows(List<SimulateBomVO> list) {
		for (String t : new String[] { "ADD", "DELETE", "REPLACE", "UPDATE", "SAME" })
			summary.put(t, 0);
		for (SimulateBomVO vo : list) {
			Row r = Row.of(vo);
			rows.add(r);
			summary.merge(r.changeType, 1, Integer::sum);
		}
	}
}
