package com.kyhslam.lae;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.File;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * LAE_EXTR 결과 XML 파서.
 *
 * 1) 도면별 XML (.NET DataSet.WriteXml 형식, 스키마 없음)
 *    <NewDataSet>
 *      <Sheet>  <도번>..</도번><공사명>..</공사명><호기>..</호기><도명>..</도명> </Sheet>
 *      <Layout> <hogi>NO.1</hogi><EL_EHH>..</EL_EHH> ... </Layout>
 *      <Error>  <dwgName/><dwgType/><msg/> </Error>
 *    </NewDataSet>
 *    -> 루트의 자식 엘리먼트 1개 = 테이블의 행 1개, 엘리먼트 이름 = 테이블 이름.
 *       값이 null 인 컬럼은 XML에 아예 안 나오므로 키가 없을 수 있음.
 *
 * 2) <도번>_Custom.xml
 *    <Project ProjectNo=".." ProjectName="..">
 *      <Hogi Name="NO.1"><Item Code="EL_DMCBWH" Value=".."/></Hogi>
 *    </Project>
 */
public final class LaeXmlParser {

    /** .NET XmlConvert.EncodeName 이 만든 _xHHHH_ 를 원래 문자로 복원 (예: _x0028_ -> '(') */
    private static final Pattern ENCODED = Pattern.compile("_x([0-9A-Fa-f]{4})_");

    private LaeXmlParser() {}

    /** 도면별 XML -> { "Sheet":[{..}], "Layout":[{..}], "Error":[{..}], ... } */
    public static Map<String, List<Map<String, String>>> parseDataSet(File xml) throws Exception {
        Element root = load(xml).getDocumentElement();
        Map<String, List<Map<String, String>>> tables = new LinkedHashMap<>();

        for (Element row : childElements(root)) {
            String table = decode(row.getTagName());
            Map<String, String> cols = new LinkedHashMap<>();
            for (Element col : childElements(row)) {
                cols.put(decode(col.getTagName()), col.getTextContent());
            }
            tables.computeIfAbsent(table, k -> new ArrayList<>()).add(cols);
        }
        return tables;
    }

    /** _Custom.xml -> { projectNo, projectName, hogis: { "NO.1": { code: value } } } */
    public static Map<String, Object> parseCustom(File xml) throws Exception {
        Element root = load(xml).getDocumentElement();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("projectNo", root.getAttribute("ProjectNo"));
        result.put("projectName", root.getAttribute("ProjectName"));

        Map<String, Map<String, String>> hogis = new LinkedHashMap<>();
        for (Element hogi : childElements(root)) {
            if (!"Hogi".equals(hogi.getTagName())) continue;
            Map<String, String> items = new LinkedHashMap<>();
            for (Element item : childElements(hogi)) {
                items.put(item.getAttribute("Code"), item.getAttribute("Value"));
            }
            hogis.put(hogi.getAttribute("Name"), items);
        }
        result.put("hogis", hogis);
        return result;
    }

    static String decode(String name) {
        Matcher m = ENCODED.matcher(name);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            char c = (char) Integer.parseInt(m.group(1), 16);
            m.appendReplacement(sb, Matcher.quoteReplacement(String.valueOf(c)));
        }
        m.appendTail(sb);
        return sb.toString();
    }

    private static Document load(File xml) throws Exception {
        DocumentBuilderFactory f = DocumentBuilderFactory.newInstance();
        f.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        DocumentBuilder b = f.newDocumentBuilder();
        return b.parse(xml); // XML 선언의 인코딩(UTF-8)을 그대로 따름
    }

    private static List<Element> childElements(Element parent) {
        List<Element> list = new ArrayList<>();
        NodeList nodes = parent.getChildNodes();
        for (int i = 0; i < nodes.getLength(); i++) {
            Node n = nodes.item(i);
            if (n.getNodeType() == Node.ELEMENT_NODE) list.add((Element) n);
        }
        return list;
    }
}
