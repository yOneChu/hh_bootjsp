package com.kyhslam.util.jongsuk;

import com.kyhslam.util.pidSimulatorUp.SimDb;
import com.kyhslam.util.pidSimulatorUp.SimUtil;

import java.sql.SQLException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * DOS 필드/코드 메타 조회 (dos.getFieldWithName, dos.getCodeItem, StringUtil.getDosCodeOuidWithDesc 대체).
 * HDEL_SYSTEM.DOSFLD / DOSCODITM 을 조회만 한다.
 */
public class JongsukFieldMeta {

	/** DOSFLD 1건 */
	public static class Field {
		public final String name;
		/** 필드 한글명 (DOSFLD.TIT) */
		public final String title;
		public final int type;
		/** 코드 필드의 DOSCOD ouid (10진수). 코드 필드가 아니면 null */
		public final String codeOuid;

		Field(String name, String title, int type, String codeOuid) {
			this.name = name;
			this.title = title;
			this.type = type;
			this.codeOuid = codeOuid;
		}

		public boolean isUtf() { return type == JongsukConsts.DATATYPE_UTF; }
		public boolean isCode() { return type == JongsukConsts.DATATYPE_CODE; }
	}

	private final SimDb db;
	/** class ouid(16진수) → (필드명 → Field) */
	private final Map<String, Map<String, Field>> classFieldCache = new HashMap<String, Map<String, Field>>();
	/** DOSCOD ouid → description 목록 */
	private final Map<String, Set<String>> codeDescCache = new HashMap<String, Set<String>>();
	/** 코드아이템 ouid(16진수) → description */
	private final Map<String, String> codeItemDescCache = new HashMap<String, String>();

	public JongsukFieldMeta(SimDb db) {
		this.db = db;
	}

	/** 클래스의 필드 목록 (필드명 → Field). 상위 클래스 필드는 없다 (PidConsts.*_SUPER_CLASS_OUIDS 가 비어 있음) */
	public Map<String, Field> getFields(String classOuidHex) throws SQLException {
		Map<String, Field> fields = classFieldCache.get(classOuidHex);
		if (fields != null)
			return fields;

		fields = new HashMap<String, Field>();
		for (Map<String, String> r : db.queryForList(
				" SELECT NAME, CODE, TIT, TYPE, TYPECLAS FROM HDEL_SYSTEM.DOSFLD WHERE DOSCLAS = ? ",
				Long.parseLong(classOuidHex, 16))) {
			int type = SimUtil.parseInt(r.get("TYPE"));
			Field f = new Field(r.get("NAME"), r.get("TIT"), type, type == JongsukConsts.DATATYPE_CODE ? r.get("TYPECLAS") : null);
			if (f.name != null)
				fields.put(f.name, f);
			// 컬럼명(CODE)으로도 찾을 수 있게 (SimSpecLoader 의 dataMap 키는 컬럼명)
			String code = r.get("CODE");
			if (code != null && !fields.containsKey(code.toUpperCase()))
				fields.put(code.toUpperCase(), f);
		}
		classFieldCache.put(classOuidHex, fields);
		return fields;
	}

	/** StringUtil.getDosCodeOuidWithDesc 대체 : 코드(DOSCOD)에 description 이 val 인 코드아이템이 있는지 */
	public boolean hasCodeItem(String codeOuid, String desc) throws SQLException {
		if (SimUtil.isNullString(codeOuid) || desc == null)
			return false;

		Set<String> descs = codeDescCache.get(codeOuid);
		if (descs == null) {
			descs = new HashSet<String>();
			for (Map<String, String> r : db.queryForList(" SELECT DES FROM DOSCODITM WHERE DOSCOD = ? ", Long.parseLong(codeOuid))) {
				if (r.get("DES") != null)
					descs.add(r.get("DES"));
			}
			codeDescCache.put(codeOuid, descs);
		}
		return descs.contains(desc);
	}

	/** dos.getCodeItem(ouid).get("description") 대체. 없으면 원래 값을 돌려준다 (ConstructionMaster.setDataMap 과 동일) */
	public String getCodeItemDesc(String codeItemOuidHex) throws SQLException {
		if (codeItemDescCache.containsKey(codeItemOuidHex))
			return codeItemDescCache.get(codeItemOuidHex);

		Map<String, String> row = db.queryForFirst(" SELECT DES FROM DOSCODITM WHERE OUID = ? ", Long.parseLong(codeItemOuidHex, 16));
		String desc = (row == null || row.get("DES") == null) ? codeItemOuidHex : row.get("DES");
		codeItemDescCache.put(codeItemOuidHex, desc);
		return desc;
	}

	/**
	 * 테이블 컬럼 길이 (ALL_TAB_COLUMNS). 저장 시 ORA-01461(길이 초과) 이 날 값을 미리 알려주는 용도.
	 * 조회에 실패하면 빈 Map (검사 생략).
	 */
	public Map<String, Integer> getColumnLengths(String tableName) {
		Map<String, Integer> result = new HashMap<String, Integer>();
		try {
			for (Map<String, String> r : db.queryForList(
					" SELECT COLUMN_NAME, MAX(CHAR_LENGTH) CHAR_LENGTH FROM ALL_TAB_COLUMNS "
					+ " WHERE TABLE_NAME = ? AND DATA_TYPE IN ('VARCHAR2', 'NVARCHAR2', 'CHAR') GROUP BY COLUMN_NAME ",
					tableName.toUpperCase())) {
				int len = SimUtil.parseInt(r.get("CHAR_LENGTH"));
				if (len > 0)
					result.put(r.get("COLUMN_NAME"), len);
			}
		} catch (Exception e) {
			result.clear();
		}
		return result;
	}
}
