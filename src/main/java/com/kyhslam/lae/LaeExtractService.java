package com.kyhslam.lae;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

/**
 * LAE_EXTR.exe 를 외부 프로세스로 실행하고 결과 XML 을 JSON 용 Map 으로 돌려준다.
 *
 * LAE_EXTR 동작 요약 (Program.cs 기준)
 *  - 인수: 프로젝트 폴더 1개. 그 아래 *.dwg 를 하위폴더까지 전부 처리
 *  - 출력: <폴더>\Output\<도면명>.xml , <폴더>\Output\<도번>_Custom.xml
 *  - Main 이 void 라서 실패해도 종료코드는 항상 0 -> 종료코드로 성공 판단 불가.
 *    stdout 의 "ERROR:" 줄과 XML 생성 여부로 판단한다.
 *  - 도면 종류는 파일명 마지막 '_' 뒤 첫 글자로 판정 -> 업로드 원본 파일명을 그대로 유지해야 함.
 */
@Service
public class LaeExtractService {

    private static final Logger log = LoggerFactory.getLogger(LaeExtractService.class);

    private final String exePath;
    private final Path workRoot;
    private final long timeoutSec;
    private final Charset consoleCharset;
    private final boolean keepWorkDir;
    private final Semaphore slots;

    public LaeExtractService(
            @Value("${lae.exe-path}") String exePath,
            @Value("${lae.work-root}") String workRoot,
            @Value("${lae.timeout-sec:300}") long timeoutSec,
            @Value("${lae.console-charset:MS949}") String consoleCharset,
            @Value("${lae.keep-work-dir:false}") boolean keepWorkDir,
            @Value("${lae.max-concurrent:2}") int maxConcurrent) {
        this.exePath = exePath;
        this.workRoot = Paths.get(workRoot);
        this.timeoutSec = timeoutSec;
        this.consoleCharset = Charset.forName(consoleCharset);
        this.keepWorkDir = keepWorkDir;
        this.slots = new Semaphore(maxConcurrent);
    }

    /** 실행 모드 : LAE 레이아웃 도면(값 추출 + 형상) / 일반 도면(형상만) */
    public enum Mode {
        LAE, GEOM;
        public static Mode of(String s) {
            return s != null && s.trim().equalsIgnoreCase("geom") ? GEOM : LAE;
        }
    }

    /** 업로드된 DWG 들을 한 작업폴더에 모아 추출 (LAE 모드) */
    public Map<String, Object> extract(List<MultipartFile> files) throws Exception {
        return extract(files, Mode.LAE);
    }

    /** 업로드된 DWG 들을 한 작업폴더에 모아 추출 */
    public Map<String, Object> extract(List<MultipartFile> files, Mode mode) throws Exception {
        // 요청마다 별도 폴더: Output 폴더의 모든 XML 을 합쳐 _Custom.xml 을 만들기 때문에
        // 폴더를 공유하면 다른 요청/이전 결과가 섞인다.
        Path jobDir = workRoot.resolve(UUID.randomUUID().toString());
        Files.createDirectories(jobDir);
        try {
            int copied = 0;
            List<String> badNames = new ArrayList<>();
            for (MultipartFile f : files) {
                if (f.getOriginalFilename() == null || f.isEmpty()) continue;
                String name = Paths.get(f.getOriginalFilename()).getFileName().toString(); // 경로 조작 방지
                if (!name.toLowerCase().endsWith(".dwg")) continue;
                // 일반 도면(형상만)은 LAE 파일명 규칙을 따르지 않아도 됨
                String problem = mode == Mode.LAE ? checkFileName(name) : null;
                if (problem != null) { badNames.add(name + " : " + problem); continue; }
                // 스트림을 꼭 닫는다 : 열린 채로 두면 Windows 에서 Tomcat 이 업로드 임시파일(upload_*.tmp)을
                // 지우지 못해 "Failed to deleted temporary file used for part [files]" 경고와 함께 임시파일이 쌓인다
                try (InputStream in = f.getInputStream()) {
                    Files.copy(in, jobDir.resolve(name), StandardCopyOption.REPLACE_EXISTING);
                }
                copied++;
            }
            if (!badNames.isEmpty()) {
                throw new IllegalArgumentException("파일명 규칙 오류 - " + String.join(" / ", badNames));
            }
            if (copied == 0) {
                throw new IllegalArgumentException("업로드된 파일 중 .dwg 파일이 없습니다.");
            }
            return extractFolder(jobDir, mode);
        } finally {
            if (!keepWorkDir) deleteQuietly(jobDir);
        }
    }

    /**
     * LAE_EXTR 파일명 규칙 검사. 문제가 없으면 null.
     *  - LAEExtractorBase : 첫 대문자 'L' 앞을 공사번호로 Substring → 'L' 이 없거나 맨 앞이면
     *    "길이는 0보다 작을 수 없습니다" 예외
     *  - LAEUtil.GetDrawingType : 마지막 '_' 뒤 첫 글자로 도면 종류 판정 (C 는 "CWT") → 아니면 "추출기 생성 실패"
     * 화면(cadExtract.html validateName)과 같은 규칙.
     */
    static String checkFileName(String name) {
        int li = name.indexOf('L');
        if (li < 0) return "대문자 L 이 없습니다 (예: 210330L005_0A_(NO.1)_E.dwg)";
        if (li == 0) return "파일명이 L 로 시작합니다. L 앞에 공사번호가 있어야 합니다";

        String base = name.replaceFirst("(?i)\\.dwg$", "");
        int ui = base.lastIndexOf('_');
        if (ui < 0 || ui == base.length() - 1) return "마지막 '_' 뒤에 도면 종류(E/H/S/M/P/T/CWT)가 없습니다";
        String tok = base.substring(ui + 1);
        char c = Character.toUpperCase(tok.charAt(0));
        if (c == 'C') return tok.startsWith("CWT") ? null : "C 계열 도면은 마지막 '_' 뒤를 대문자 CWT 로 시작해야 합니다";
        if ("PTHMES".indexOf(c) < 0) return "마지막 '_' 뒤 첫 글자 '" + tok.charAt(0) + "' 는 도면 종류가 아닙니다";
        return null;
    }

    /** 이미 서버에 있는 폴더를 그대로 추출 (Output 은 그 폴더 아래 생성됨) */
    public Map<String, Object> extractFolder(Path projectDir) throws Exception {
        return extractFolder(projectDir, Mode.LAE);
    }

    public Map<String, Object> extractFolder(Path projectDir, Mode mode) throws Exception {
        if (!slots.tryAcquire(timeoutSec, TimeUnit.SECONDS)) {
            throw new IllegalStateException("LAE 추출 대기 시간 초과 (동시 실행 한도)");
        }
        try {
            List<String> console = run(projectDir, mode);
            Map<String, Object> result = collect(projectDir.resolve("Output"), console, mode);
            result.put("mode", mode.name().toLowerCase());
            return result;
        } finally {
            slots.release();
        }
    }

    private List<String> run(Path projectDir, Mode mode) throws Exception {
        File exe = new File(exePath);
        List<String> cmd = new ArrayList<>(List.of(exe.getAbsolutePath(), projectDir.toAbsolutePath().toString()));
        if (mode == Mode.GEOM) cmd.add("--geom-only");   // LAE_EXTR : 값 추출 없이 형상 덤프만
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.directory(exe.getParentFile());   // Teigha DLL / .tx 모듈이 exe 폴더에 있어야 로드됨
        pb.redirectErrorStream(true);

        Process p = pb.start();
        List<String> lines = new ArrayList<>();
        // stdout 을 계속 읽어줘야 버퍼가 차서 프로세스가 멈추는 일이 없음
        Thread reader = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(p.getInputStream(), consoleCharset))) {
                String line;
                while ((line = br.readLine()) != null) {
                    synchronized (lines) { lines.add(line); }
                    log.debug("[LAE] {}", line);
                }
            } catch (IOException ignored) { }
        });
        reader.start();

        if (!p.waitFor(timeoutSec, TimeUnit.SECONDS)) {
            p.destroyForcibly();
            throw new IllegalStateException("LAE_EXTR 실행 시간 초과: " + timeoutSec + "초");
        }
        reader.join(5000);
        synchronized (lines) { return new ArrayList<>(lines); }
    }

    private Map<String, Object> collect(Path outputDir, List<String> console, Mode mode) throws Exception {
        Map<String, Object> result = new LinkedHashMap<>();
        Map<String, Object> drawings = new LinkedHashMap<>();
        Map<String, Object> entities = new LinkedHashMap<>();
        Object custom = null;

        if (Files.isDirectory(outputDir)) {
            try (Stream<Path> s = Files.list(outputDir)) {
                for (Path xml : (Iterable<Path>) s.filter(x -> x.toString().toLowerCase().endsWith(".xml"))::iterator) {
                    String base = xml.getFileName().toString().replaceFirst("(?i)\\.xml$", "");
                    if (base.endsWith("_Custom")) {
                        custom = LaeXmlParser.parseCustom(xml.toFile());
                    } else if (base.endsWith("_extr")) {
                        // 형상 덤프 (공사번호 단위, 여러 도면이 섞여 있음) -> 도면명별로 나눠서 합침
                        try {
                            entities.putAll(LaeEntityDumpParser.parse(xml.toFile()));
                        } catch (Exception e) {
                            log.warn("형상 덤프 파싱 실패: {}", xml, e);
                        }
                    } else {
                        drawings.put(base, LaeXmlParser.parseDataSet(xml.toFile()));
                    }
                }
            }
        }

        List<String> errors = new ArrayList<>();
        for (String l : console) if (l.startsWith("ERROR")) errors.add(l);

        // 일반 도면은 추출값 XML 이 없으므로 형상이 나왔는지로 성공 판단
        result.put("success", errors.isEmpty() && (mode == Mode.GEOM ? !entities.isEmpty() : !drawings.isEmpty()));
        result.put("drawings", drawings);   // 도면명 -> { Sheet, Layout, Error, ... }
        result.put("custom", custom);       // 호기별 커스텀 항목 통합
        result.put("entities", entities);   // 도면명 -> 실제 형상 (LaeEntityDumpParser 참고)
        result.put("errors", errors);
        result.put("console", console);
        return result;
    }

    private static void deleteQuietly(Path dir) {
        try (Stream<Path> s = Files.walk(dir)) {
            s.sorted(Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        } catch (IOException ignored) { }
    }
}
