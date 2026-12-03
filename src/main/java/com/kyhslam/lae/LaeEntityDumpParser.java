package com.kyhslam.lae;

import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * LAE_EXTR 형상 덤프(&lt;공사번호&gt;_extr.xml, EntityDumpManager.WriteAll) → 웹 렌더링용 압축 구조.
 *
 * 입력 (.NET DataSet.WriteXml)
 *   &lt;EntityDump&gt;
 *     &lt;Entities_Line&gt;&lt;dwg/&gt;&lt;layer/&gt;&lt;x1/&gt;&lt;y1/&gt;&lt;x2/&gt;&lt;y2/&gt;&lt;aci/&gt;&lt;rgb/&gt;&lt;grp/&gt;&lt;/Entities_Line&gt; ...
 *
 * 출력 : 도면명(.dwg 제외) → {
 *   styles : [[layer, aci, rgb, grp, linetype, ltScale], ...]   // 아래 배열의 s 는 이 목록의 인덱스
 *   ltypes : { 선종류명: [대시, ...] }   // 양수=선, 음수=공백, 0=점 (도면 단위)
 *   ltscale: 도면 LTSCALE
 *   line   : [[s, x1, y1, x2, y2], ...]
 *   pline  : [[s, closed(0|1), x, y, bulge, x, y, bulge, ...], ...]
 *   circle : [[s, cx, cy, r], ...]
 *   arc    : [[s, cx, cy, r, sa, ea], ...]            // 라디안, 반시계
 *   fill   : [[s, x, y, x, y, ...], ...]               // 채움 다각형 (치수 화살표 등)
 *   hatch  : [[s, solid(0|1), [x, y, b, ...], [x, y, b, ...]], ...]   // 루프별
 *   text   : [[s, cx, cy, height, rotation, "문자"], ...]
 *   dim    : [[grp, value, dimText, refText], ...]     // 추출값과 연결(강조)용
 *   bbox   : [minX, minY, maxX, maxY]
 * }
 * 객체 배열 대신 숫자 배열을 써서 JSON 크기를 줄인다. 좌표는 소수 2자리로 반올림.
 */
public final class LaeEntityDumpParser {

    private LaeEntityDumpParser() {}

    public static Map<String, Map<String, Object>> parse(File xml) throws Exception {
        XMLInputFactory f = XMLInputFactory.newFactory();
        f.setProperty(XMLInputFactory.SUPPORT_DTD, false);
        f.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);

        Map<String, Builder> byDwg = new LinkedHashMap<>();
        try (InputStream in = new FileInputStream(xml)) {
            XMLStreamReader r = f.createXMLStreamReader(in);
            int depth = 0;
            String table = null, col = null;
            Map<String, String> row = null;
            StringBuilder text = new StringBuilder();

            while (r.hasNext()) {
                int ev = r.next();
                if (ev == XMLStreamConstants.START_ELEMENT) {
                    depth++;
                    if (depth == 2) { table = r.getLocalName(); row = new HashMap<>(); }
                    else if (depth == 3) { col = r.getLocalName(); text.setLength(0); }
                } else if (ev == XMLStreamConstants.CHARACTERS || ev == XMLStreamConstants.CDATA) {
                    if (depth == 3) text.append(r.getText());
                } else if (ev == XMLStreamConstants.END_ELEMENT) {
                    if (depth == 3 && row != null) {
                        row.put(col, text.toString());
                    } else if (depth == 2 && row != null) {
                        String dwg = baseName(row.get("dwg"));
                        byDwg.computeIfAbsent(dwg, k -> new Builder()).add(table, row);
                        row = null;
                    }
                    depth--;
                }
            }
            r.close();
        }

        Map<String, Map<String, Object>> out = new LinkedHashMap<>();
        byDwg.forEach((k, b) -> out.put(k, b.build()));
        return out;
    }

    private static String baseName(String dwg) {
        if (dwg == null) return "";
        return dwg.replaceFirst("(?i)\\.dwg$", "");
    }

    /** 도면 1개 분량을 모으는 빌더 */
    private static final class Builder {
        final Map<String, Integer> styleIdx = new HashMap<>();
        final List<Object[]> styles = new ArrayList<>();
        final List<Object[]> line = new ArrayList<>();
        final List<Object[]> pline = new ArrayList<>();
        final List<Object[]> circle = new ArrayList<>();
        final List<Object[]> arc = new ArrayList<>();
        final List<Object[]> fill = new ArrayList<>();
        final List<Object[]> hatch = new ArrayList<>();
        final List<Object[]> text = new ArrayList<>();
        final List<Object[]> dim = new ArrayList<>();
        final Map<String, double[]> ltypes = new LinkedHashMap<>();
        double ltscale = 1.0;
        double minX = Double.POSITIVE_INFINITY, minY = Double.POSITIVE_INFINITY;
        double maxX = Double.NEGATIVE_INFINITY, maxY = Double.NEGATIVE_INFINITY;

        void add(String table, Map<String, String> m) {
            switch (table) {
                case "Entities_Line": {
                    double x1 = d(m, "x1"), y1 = d(m, "y1"), x2 = d(m, "x2"), y2 = d(m, "y2");
                    grow(x1, y1); grow(x2, y2);
                    line.add(new Object[]{style(m), r2(x1), r2(y1), r2(x2), r2(y2)});
                    break;
                }
                case "Entities_Polyline": {
                    List<Object> a = new ArrayList<>();
                    a.add(style(m));
                    a.add("true".equalsIgnoreCase(m.get("closed")) ? 1 : 0);
                    if (!addVerts(a, m.get("vertices"), true)) return;
                    pline.add(a.toArray());
                    break;
                }
                case "Entities_Circle": {
                    double cx = d(m, "cx"), cy = d(m, "cy"), rr = d(m, "radius");
                    grow(cx - rr, cy - rr); grow(cx + rr, cy + rr);
                    circle.add(new Object[]{style(m), r2(cx), r2(cy), r2(rr)});
                    break;
                }
                case "Entities_Arc": {
                    double cx = d(m, "cx"), cy = d(m, "cy"), rr = d(m, "radius");
                    double sa = d(m, "sa"), ea = d(m, "ea");
                    grow(cx + rr * Math.cos(sa), cy + rr * Math.sin(sa));
                    grow(cx + rr * Math.cos(ea), cy + rr * Math.sin(ea));
                    arc.add(new Object[]{style(m), r2(cx), r2(cy), r2(rr), r4(sa), r4(ea)});
                    break;
                }
                case "Entities_Fill": {
                    List<Object> a = new ArrayList<>();
                    a.add(style(m));
                    if (!addVerts(a, m.get("vertices"), false)) return;
                    fill.add(a.toArray());
                    break;
                }
                case "Entities_Hatch": {
                    List<Object> a = new ArrayList<>();
                    a.add(style(m));
                    a.add("true".equalsIgnoreCase(m.get("solid")) ? 1 : 0);
                    String loops = m.get("loops");
                    if (loops == null || loops.isEmpty()) return;
                    for (String loop : loops.split(";")) {
                        List<Object> la = new ArrayList<>();
                        if (addVerts(la, loop, true)) a.add(la.toArray());
                    }
                    if (a.size() > 2) hatch.add(a.toArray());
                    break;
                }
                case "Entities_Text": {
                    String s = m.get("text");
                    if (s == null || s.isBlank()) return;
                    double cx = d(m, "cx"), cy = d(m, "cy"), h = d(m, "height");
                    grow(cx, cy);
                    text.add(new Object[]{style(m), r2(cx), r2(cy), r2(h), r4(d(m, "rotation")), s});
                    break;
                }
                case "Linetypes": {
                    String name = nz(m.get("name")), pat = m.get("pattern");
                    if (name.isEmpty() || pat == null || pat.isEmpty()) return;
                    String[] p = pat.split(",");
                    double[] a = new double[p.length];
                    for (int i = 0; i < p.length; i++) a[i] = r4(parse(p[i]));
                    ltypes.put(name, a);
                    break;
                }
                case "Dwg_Meta": {
                    double v = d(m, "ltscale");
                    if (v > 0) ltscale = v;
                    break;
                }
                case "Entities_Dimension": {
                    dim.add(new Object[]{nz(m.get("grp")), r2(d(m, "value")), nz(m.get("dimText")), nz(m.get("refText"))});
                    break;
                }
                default:
                    // BlockRef / Other 는 렌더링에 쓰지 않음 (블록은 분해된 형상으로 이미 들어옴)
            }
        }

        /** "x,y[,b]|x,y[,b]|..." → 평탄화 배열에 추가. withBulge 면 점마다 3개 값 */
        private boolean addVerts(List<Object> a, String verts, boolean withBulge) {
            if (verts == null || verts.isEmpty()) return false;
            int n = 0;
            for (String v : verts.split("\\|")) {
                String[] p = v.split(",");
                if (p.length < 2) continue;
                double x = parse(p[0]), y = parse(p[1]);
                if (Double.isNaN(x) || Double.isNaN(y)) continue;
                grow(x, y);
                a.add(r2(x)); a.add(r2(y));
                if (withBulge) a.add(p.length > 2 ? r4(parse(p[2])) : 0);
                n++;
            }
            return n >= 2;
        }

        private int style(Map<String, String> m) {
            String layer = nz(m.get("layer")), grp = nz(m.get("grp"));
            String lt = m.get("lt") == null || m.get("lt").isEmpty() ? "Continuous" : m.get("lt");
            double lts = d(m, "lts");
            if (!(lts > 0)) lts = 1.0;
            int aci = (int) d(m, "aci");
            int rgb = m.get("rgb") == null || m.get("rgb").isEmpty() ? -1 : (int) d(m, "rgb");
            String key = layer + '\u0001' + aci + '\u0001' + rgb + '\u0001' + grp + '\u0001' + lt + '\u0001' + lts;
            Integer i = styleIdx.get(key);
            if (i == null) {
                i = styles.size();
                styleIdx.put(key, i);
                styles.add(new Object[]{layer, aci == 0 ? 7 : aci, rgb, grp, lt, r4(lts)});
            }
            return i;
        }

        private void grow(double x, double y) {
            if (Double.isNaN(x) || Double.isNaN(y) || Double.isInfinite(x) || Double.isInfinite(y)) return;
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
        }

        Map<String, Object> build() {
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("styles", styles);
            o.put("line", line);
            o.put("pline", pline);
            o.put("circle", circle);
            o.put("arc", arc);
            o.put("fill", fill);
            o.put("hatch", hatch);
            o.put("text", text);
            o.put("dim", dim);
            o.put("ltypes", ltypes);
            o.put("ltscale", ltscale);
            o.put("bbox", minX <= maxX ? new double[]{r2(minX), r2(minY), r2(maxX), r2(maxY)} : null);
            return o;
        }
    }

    private static double d(Map<String, String> m, String k) {
        return parse(m.get(k));
    }

    private static double parse(String s) {
        if (s == null || s.isEmpty()) return Double.NaN;
        try { return Double.parseDouble(s.trim()); } catch (NumberFormatException e) { return Double.NaN; }
    }

    private static double r2(double v) { return Double.isNaN(v) ? 0 : Math.round(v * 100.0) / 100.0; }
    private static double r4(double v) { return Double.isNaN(v) ? 0 : Math.round(v * 10000.0) / 10000.0; }
    private static String nz(String s) { return s == null ? "" : s; }
}
