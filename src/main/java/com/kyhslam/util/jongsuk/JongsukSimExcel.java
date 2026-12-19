package com.kyhslam.util.jongsuk;

import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.PrintSetup;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFFont;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 통합 사양 시뮬레이터 결과 엑셀 (BOM 변경 / 하위부품 / 지정한 영업사양 시트). 파일 1개마다 새로 만든다.
 * 구분 이름, 거르는 조건, 정렬은 화면(jongsukSim.js 의 CHANGE_TYPES, bomRows, renderResult)과 같게 유지한다.
 */
public class JongsukSimExcel {

	private static final Map<String, String> TYPE_LABEL = new LinkedHashMap<String, String>();
	static {
		TYPE_LABEL.put("ADD", "추가");
		TYPE_LABEL.put("DELETE", "삭제");
		TYPE_LABEL.put("REPLACE", "자재 변경");
		TYPE_LABEL.put("UPDATE", "수량·주석 변경");
		TYPE_LABEL.put("SAME", "같음");
	}
	/** 엑셀 셀 1개의 최대 글자 수 */
	private static final int MAX_CELL_TEXT = 32767;

	private static final String INK = "1D1D1F", GRAY = "6E6E73", LINE = "D9DCE3", WHITE = "FFFFFF";
	private static final String HEAD_BASE = "44546A", HEAD_BOM = "7F7F7F", HEAD_SIM = "0062C4";

	private final XSSFWorkbook wb = new XSSFWorkbook();
	private final Map<String, XSSFCellStyle> styles = new HashMap<String, XSSFCellStyle>();

	private JongsukSimExcel() {}

	/**
	 * @param filter     CHANGED / ALL / ADD / DELETE / REPLACE / UPDATE / SAME (화면에서 고른 변경 구분)
	 * @param q          화면의 BOM 검색어
	 * @param blockNames 블럭번호(대문자) → 블럭명
	 */
	public static byte[] create(JongsukResult jr, JongsukBomResult bom, Map<String, String> blockNames, String filter, String q) throws IOException {
		JongsukSimExcel x = new JongsukSimExcel();
		try (XSSFWorkbook wb = x.wb; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
			List<JongsukBomResult.Row> rows = selectRows(bom, filter, q);
			x.bomSheet(jr, rows, blockNames, conditionText(filter, q));
			x.childSheet(jr, rows, blockNames);
			x.overrideSheet(jr);
			wb.write(out);
			return out.toByteArray();
		}
	}

	public static boolean isFilter(String filter) {
		return "CHANGED".equals(filter) || "ALL".equals(filter) || TYPE_LABEL.containsKey(filter);
	}

	// ================================================================ 대상 행

	static List<JongsukBomResult.Row> selectRows(JongsukBomResult bom, String filter, String q) {
		String word = text(q).trim().toLowerCase(Locale.ROOT);
		List<JongsukBomResult.Row> list = new ArrayList<JongsukBomResult.Row>();
		for (JongsukBomResult.Row r : bom.rows) {
			if ("CHANGED".equals(filter) ? "SAME".equals(r.changeType) : !"ALL".equals(filter) && !filter.equals(r.changeType))
				continue;
			if (word.isEmpty() || contains(word, r.blockNo, r.bomPartNo, r.simPartNo, r.bomSpec, r.simSpec, r.bomCmt, r.simCmt))
				list.add(r);
		}
		// 블럭번호(첫 글자 뒤) → 블럭번호. 같은 블럭 안의 순서는 유지
		list.sort(Comparator.comparing((JongsukBomResult.Row r) -> text(r.blockNo).length() > 1 ? r.blockNo.substring(1) : "")
				.thenComparing(r -> text(r.blockNo)));
		return list;
	}

	private static boolean contains(String word, String... values) {
		for (String v : values)
			if (v != null && v.toLowerCase(Locale.ROOT).contains(word))
				return true;
		return false;
	}

	private static String conditionText(String filter, String q) {
		String s = "CHANGED".equals(filter) ? "바뀐 것" : "ALL".equals(filter) ? "전체" : TYPE_LABEL.get(filter);
		return "조건: " + s + (text(q).trim().isEmpty() ? "" : " · 검색 \"" + q.trim() + "\"");
	}

	// ================================================================ 시트

	private void bomSheet(JongsukResult jr, List<JongsukBomResult.Row> rows, Map<String, String> blockNames, String condition) {
		String[] heads = { "블럭", "블럭명", "구분", "현재 자재", "현재 수량", "현재 주석", "현재 사양", "수정 여부",
				"시뮬 자재", "시뮬 수량", "시뮬 주석", "시뮬 사양", "하위부품 수", "G/L" };
		int[] widths = { 10, 24, 16, 18, 11, 32, 34, 11, 18, 11, 32, 34, 13, 10 };
		Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
		for (String t : TYPE_LABEL.keySet())
			counts.put(t, 0);
		for (JongsukBomResult.Row r : rows)
			counts.merge(r.changeType, 1, Integer::sum);
		StringBuilder sum = new StringBuilder(condition + " · " + rows.size() + "건");
		counts.forEach((t, n) -> { if (n > 0) sum.append("  |  ").append(label(t)).append(' ').append(n); });

		XSSFSheet sh = sheet("BOM 변경", widths, "0062C4", jr.hogi + " BOM 변경 (현재 PLM ↔ 시뮬레이션)", subTitle(jr), sum.toString());
		// 묶음 머리글 + 필터 머리글
		Row band = sh.createRow(4);
		band.setHeightInPoints(20);
		for (int i = 0; i < heads.length; i++)
			put(band, i, i == 0 ? "블럭 · 구분" : i == 3 ? "현재 PLM BOM" : i == 8 ? "시뮬레이션" : "", head(headColor(i)));
		sh.addMergedRegion(new CellRangeAddress(4, 4, 0, 2));
		sh.addMergedRegion(new CellRangeAddress(4, 4, 3, 7));
		sh.addMergedRegion(new CellRangeAddress(4, 4, 8, 13));
		Row hr = sh.createRow(5);
		hr.setHeightInPoints(24);
		for (int i = 0; i < heads.length; i++)
			put(hr, i, heads[i], head(headColor(i)));

		int n = 6;
		String prev = null;
		boolean shade = false;
		for (JongsukBomResult.Row r : rows) {
			if (!text(r.blockNo).equals(prev)) {
				shade = !shade;
				prev = text(r.blockNo);
			}
			String bg = shade ? WHITE : "F7F9FC";
			boolean gone = "DELETE".equals(r.changeType) || "REPLACE".equals(r.changeType);
			boolean both = r.bomPartNo != null && r.simPartNo != null;
			boolean qtyChg = both && !sameQty(r.bomQty, r.simQty);
			boolean cmtChg = both && !text(r.bomCmt).trim().equals(text(r.simCmt).trim());
			Row row = sh.createRow(n++);
			put(row, 0, r.blockNo, body(bg, INK, "b"));
			put(row, 1, blockName(blockNames, r.blockNo), body(bg, GRAY, ""));
			put(row, 2, label(r.changeType), typeStyle(r.changeType));
			put(row, 3, r.bomPartNo, body(bg, gone ? GRAY : INK, gone ? "s" : "b"));
			put(row, 4, r.bomQty, body(bg, INK, "n"));
			put(row, 5, r.bomCmt, body(bg, INK, ""));
			put(row, 6, r.bomSpec, body(bg, GRAY, ""));
			put(row, 7, r.bomUCheck ? "수정" : "", body(bg, INK, "c"));
			put(row, 8, r.simPartNo, body("REPLACE".equals(r.changeType) ? "FFF2AB" : bg, INK, "b"));
			put(row, 9, r.simQty, body(qtyChg ? "FFF2AB" : bg, INK, qtyChg ? "nb" : "n"));
			put(row, 10, cmtChg && text(r.simCmt).trim().isEmpty() ? "(없어짐)" : r.simCmt, body(cmtChg ? "FFF2AB" : bg, INK, ""));
			put(row, 11, r.simSpec, body(bg, GRAY, ""));
			put(row, 12, r.simChildren.isEmpty() ? null : BigDecimal.valueOf(r.simChildren.size()), body(bg, INK, "n"));
			put(row, 13, text(r.simGlcode).isEmpty() ? r.bomGlcode : r.simGlcode, body(bg, GRAY, "c"));
		}
		finish(sh, 5, n, heads.length, 3, "조건에 맞는 자재가 없습니다.");
	}

	private static String headColor(int col) {
		return col < 3 ? HEAD_BASE : col < 8 ? HEAD_BOM : HEAD_SIM;
	}

	/** 하위부품이 있을 때만 만든다 */
	private void childSheet(JongsukResult jr, List<JongsukBomResult.Row> rows, Map<String, String> blockNames) {
		int total = rows.stream().mapToInt(r -> r.simChildren.size()).sum();
		if (total == 0)
			return;
		String[] heads = { "블럭", "블럭명", "상위 구분", "상위 자재", "하위 자재", "자재명", "수량", "주석", "도장", "사양", "G/L" };
		XSSFSheet sh = sheet("하위부품", new int[] { 10, 24, 16, 18, 18, 28, 10, 34, 18, 36, 10 }, "1E7A34", jr.hogi + " 하위부품 (PID 로 계산된 것만)", subTitle(jr),
				"총 " + total + "건  |  현재 PLM 과 비교하지 않은 시뮬레이션 값이며, 수량이 비어 있으면 PID 로 계산된 수량이 없다는 뜻입니다.");
		header(sh, heads);
		int n = 5;
		boolean shade = false;
		for (JongsukBomResult.Row r : rows) {
			if (r.simChildren.isEmpty())
				continue;
			shade = !shade;
			String bg = shade ? WHITE : "F7F9FC";
			for (Map<String, String> c : r.simChildren) {
				Row row = sh.createRow(n++);
				put(row, 0, r.blockNo, body(bg, INK, "b"));
				put(row, 1, blockName(blockNames, r.blockNo), body(bg, GRAY, ""));
				put(row, 2, label(r.changeType), typeStyle(r.changeType));
				put(row, 3, r.simPartNo, body(bg, INK, ""));
				put(row, 4, c.get("partNo"), body(bg, INK, "b"));
				put(row, 5, c.get("partName"), body(bg, INK, ""));
				put(row, 6, number(c.get("qty")), body(bg, INK, "n"));
				put(row, 7, c.get("cmt"), body(bg, INK, ""));
				put(row, 8, c.get("color"), body(bg, INK, ""));
				put(row, 9, c.get("spec"), body(bg, GRAY, ""));
				put(row, 10, c.get("glCode"), body(bg, GRAY, "c"));
			}
		}
		finish(sh, 4, n, heads.length, 1, "");
	}

	private void overrideSheet(JongsukResult jr) {
		String[] heads = { "특성코드", "사양명", "PLM 현재값", "지정값", "지정값 이름", "산출 후", "결과" };
		XSSFSheet sh = sheet("지정한 영업사양", new int[] { 20, 30, 26, 26, 30, 26, 16 }, "A04A00", jr.hogi + " 지정한 영업사양", subTitle(jr),
				"총 " + jr.overrides.size() + "건  |  \"AUTO 가 바꿈\" 은 종속사양 산출 중에 AUTO 로직이 지정값을 다른 값으로 바꾼 특성입니다.");
		header(sh, heads);
		int n = 5;
		for (JongsukResult.SpecOverride o : jr.overrides) {
			boolean auto = "CHANGED_BY_AUTO".equals(o.status);
			Row row = sh.createRow(n++);
			put(row, 0, o.field, body(WHITE, INK, "b"));
			put(row, 1, o.title, body(WHITE, INK, ""));
			put(row, 2, blank(o.before, "(비어 있음)"), body(WHITE, GRAY, ""));
			put(row, 3, blank(o.value, "(빈 값)"), body("EAF3FD", INK, "b"));
			put(row, 4, o.valueName, body(WHITE, INK, ""));
			put(row, 5, blank(o.after, "(비어 있음)"), body(auto ? "FFF2AB" : WHITE, INK, ""));
			put(row, 6, auto ? "AUTO 가 바꿈" : "그대로 반영", auto ? body("FFE9CC", "8A4000", "cb") : body("DDF4E3", "1E7A34", "cb"));
		}
		finish(sh, 4, n, heads.length, 1, "지정한 영업사양 없이 현재 사양 그대로 계산했습니다.");
	}

	// ================================================================ 시트 공통

	/** 제목(1행) / 대상(2행) / 요약(3행) / 빈 줄(4행) */
	private XSSFSheet sheet(String name, int[] widths, String tabColor, String title, String sub, String summary) {
		XSSFSheet sh = wb.createSheet(name);
		sh.setTabColor(color(tabColor));
		sh.setDisplayGridlines(false);
		for (int i = 0; i < widths.length; i++)
			sh.setColumnWidth(i, widths[i] * 256);
		String[] lines = { title, sub, summary };
		float[] heights = { 30, 18, 18 };
		for (int i = 0; i < lines.length; i++) {
			Row r = sh.createRow(i);
			r.setHeightInPoints(heights[i]);
			put(r, 0, lines[i], i == 0 ? plain(16, INK, true) : plain(10, GRAY, false));
		}
		sh.createRow(3).setHeightInPoints(6);
		return sh;
	}

	private void header(XSSFSheet sh, String[] heads) {
		Row hr = sh.createRow(4);
		hr.setHeightInPoints(24);
		for (int i = 0; i < heads.length; i++)
			put(hr, i, heads[i], head(HEAD_BASE));
	}

	/** 자동 필터, 틀 고정, 인쇄 설정. end = 마지막 행 다음 번호 */
	private void finish(XSSFSheet sh, int headRow, int end, int cols, int freezeCols, String emptyText) {
		if (end == headRow + 1) {
			Row row = sh.createRow(end);
			row.setHeightInPoints(30);
			put(row, 0, emptyText, plain(10, GRAY, false));
		}
		sh.setAutoFilter(new CellRangeAddress(headRow, Math.max(headRow, end - 1), 0, cols - 1));
		sh.createFreezePane(freezeCols, headRow + 1);
		sh.setRepeatingRows(new CellRangeAddress(headRow, headRow, -1, -1));
		sh.setFitToPage(true);
		PrintSetup ps = sh.getPrintSetup();
		ps.setPaperSize(PrintSetup.A4_PAPERSIZE);
		ps.setLandscape(true);
		ps.setFitWidth((short) 1);
		ps.setFitHeight((short) 0);
		// POI 가 붙이는 usePrinterDefaults="false" 가 있으면 Excel 이 가로 방향을 읽지 않는다
		if (sh.getCTWorksheet().getPageSetup().isSetUsePrinterDefaults())
			sh.getCTWorksheet().getPageSetup().unsetUsePrinterDefaults();
		sh.getFooter().setCenter("&P / &N");
	}

	private static String subTitle(JongsukResult jr) {
		List<String> p = new ArrayList<String>();
		if (!text(jr.description).isEmpty()) p.add(jr.description);
		if (!text(jr.version).isEmpty()) p.add("버전 " + jr.version);
		p.add("받은 시각 " + new SimpleDateFormat("yyyy-MM-dd HH:mm").format(new Date()));
		p.add("PLM 에 저장하지 않은 시뮬레이션 결과");
		return String.join("  ·  ", p);
	}

	// ================================================================ 셀

	private static void put(Row row, int col, Object value, XSSFCellStyle style) {
		Cell c = row.createCell(col);
		c.setCellStyle(style);
		if (value instanceof BigDecimal) {
			c.setCellValue(((BigDecimal) value).doubleValue());
		} else if (value != null && !value.toString().isEmpty()) {
			String s = value.toString().replace("\r\n", "\n");
			c.setCellValue(s.length() > MAX_CELL_TEXT ? s.substring(0, MAX_CELL_TEXT - 3) + "..." : s);
		}
	}

	/** 숫자면 숫자로, 아니면(PID 오류 문구 등) 글자 그대로 */
	private static Object number(String v) {
		try {
			return text(v).trim().isEmpty() ? null : new BigDecimal(v.trim());
		} catch (NumberFormatException e) {
			return v;
		}
	}

	private XSSFCellStyle typeStyle(String type) {
		switch (text(type)) {
			case "ADD": return body("DCEBFB", "0062C4", "cb");
			case "DELETE": return body("FFE1DF", "C4001A", "cb");
			case "REPLACE": return body("F1E3F8", "8E3BB8", "cb");
			case "UPDATE": return body("FFE9CC", "8A4000", "cb");
			default: return body("EFEFF2", GRAY, "c");
		}
	}

	private XSSFCellStyle plain(int size, String fg, boolean bold) {
		return styles.computeIfAbsent("plain" + size + fg + bold, k -> {
			XSSFCellStyle s = wb.createCellStyle();
			s.setFont(font(size, fg, bold, false));
			s.setVerticalAlignment(VerticalAlignment.CENTER);
			return s;
		});
	}

	private XSSFCellStyle head(String bg) {
		return styles.computeIfAbsent("head" + bg, k -> {
			XSSFCellStyle s = box(bg, WHITE);
			s.setFont(font(10, WHITE, true, false));
			s.setAlignment(HorizontalAlignment.CENTER);
			s.setVerticalAlignment(VerticalAlignment.CENTER);
			return s;
		});
	}

	/** opt : b 굵게, s 취소선, n 숫자(오른쪽), c 가운데 */
	private XSSFCellStyle body(String bg, String fg, String opt) {
		return styles.computeIfAbsent("body" + bg + fg + opt, k -> {
			XSSFCellStyle s = box(bg, LINE);
			s.setFont(font(10, fg, opt.contains("b"), opt.contains("s")));
			s.setVerticalAlignment(VerticalAlignment.TOP);
			s.setWrapText(true);
			if (opt.contains("c"))
				s.setAlignment(HorizontalAlignment.CENTER);
			// 자릿수를 정하지 않는다 (#,##0.### 은 정수에 소수점이 남는다)
			if (opt.contains("n"))
				s.setAlignment(HorizontalAlignment.RIGHT);
			return s;
		});
	}

	private XSSFCellStyle box(String bg, String line) {
		XSSFCellStyle s = wb.createCellStyle();
		s.setFillForegroundColor(color(bg));
		s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
		s.setBorderTop(BorderStyle.THIN);
		s.setBorderBottom(BorderStyle.THIN);
		s.setBorderLeft(BorderStyle.THIN);
		s.setBorderRight(BorderStyle.THIN);
		s.setTopBorderColor(color(line));
		s.setBottomBorderColor(color(line));
		s.setLeftBorderColor(color(line));
		s.setRightBorderColor(color(line));
		return s;
	}

	private XSSFFont font(int size, String fg, boolean bold, boolean strike) {
		XSSFFont f = wb.createFont();
		f.setFontName("맑은 고딕");
		f.setFontHeightInPoints((short) size);
		f.setColor(color(fg));
		f.setBold(bold);
		f.setStrikeout(strike);
		return f;
	}

	private static XSSFColor color(String rgb) {
		int v = Integer.parseInt(rgb, 16);
		return new XSSFColor(new byte[] { (byte) (v >> 16), (byte) (v >> 8), (byte) v }, null);
	}

	// ================================================================ 값

	private static String text(String v) {
		return v == null ? "" : v;
	}

	private static String blank(String v, String alt) {
		return text(v).isEmpty() ? alt : v;
	}

	private static String label(String type) {
		return TYPE_LABEL.getOrDefault(type, type);
	}

	private static String blockName(Map<String, String> names, String blockNo) {
		return names.get(text(blockNo).toUpperCase(Locale.ROOT));
	}

	private static boolean sameQty(BigDecimal a, BigDecimal b) {
		return a == null || b == null ? a == b : a.compareTo(b) == 0;
	}
}
