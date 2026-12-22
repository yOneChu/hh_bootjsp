package com.kyhslam.service.jungsuk;

import com.kyhslam.service.simulate.BlockSimulateService;
import com.kyhslam.util.jongsuk.JongsukBlockSpecLoader;
import com.kyhslam.util.jongsuk.JongsukBomResult;
import com.kyhslam.util.jongsuk.JongsukSimExcel;
import com.kyhslam.util.jongsuk.JongsukCalc;
import com.kyhslam.util.jongsuk.JongsukConsts;
import com.kyhslam.util.jongsuk.JongsukException;
import com.kyhslam.util.jongsuk.JongsukFieldMeta;
import com.kyhslam.util.jongsuk.JongsukProgress;
import com.kyhslam.util.jongsuk.JongsukReadOnlyBlockDb;
import com.kyhslam.util.jongsuk.JongsukReadOnlyDb;
import com.kyhslam.util.jongsuk.JongsukResult;
import com.kyhslam.util.jongsuk.JongsukValidationException;
import com.kyhslam.util.pidSimulatorUp.SimConsts;
import com.kyhslam.util.pidSimulatorUp.SimContext;
import com.kyhslam.util.pidSimulatorUp.SimPidRepository;
import com.kyhslam.util.pidSimulatorUp.SimSpecLoader;
import com.kyhslam.util.simulate.BlockDb;
import com.kyhslam.util.simulate.SimulateBomVO;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;

/**
 * 통합 사양 시뮬레이터 (조회 전용, 저장하지 않음)
 *
 *   1. 호기의 영업사양 일부를 지정값으로 바꾼다 (메모리)
 *   2. 바뀐 영업사양으로 종속사양을 산출한다 (JongsukCalc)
 *   3. 산출된 사양으로 BOM 을 계산하고 현재 PLM BOM 과 비교한다 (블럭 BOM 엔진)
 *
 * 한 번에 수 분 걸리므로 작업(job)으로 실행하고, 화면은 작업 상태를 주기적으로 조회한다.
 * PLM DB 는 조회 전용 연결(JongsukReadOnlyDb / JongsukReadOnlyBlockDb)로만 읽는다.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class JongsukSimService {

    /** PLM BOM 계산(c/m/f/1/2/3)과 같은 범위 = "전체 블럭" */
    public static final List<String> ALL_OPTS = List.of("C", "M", "F", "1", "2", "3");
    /** 동시에 실행하는 작업 수 (나머지는 대기) */
    private static final int MAX_CONCURRENT = 2;
    /** 끝난 작업을 보관하는 시간 */
    private static final long JOB_TTL_MS = 60 * 60 * 1000L;
    /** 블럭 목록 캐시 유지시간 */
    private static final long BLOCK_CACHE_TTL_MS = 30 * 60 * 1000L;
    private static final int MAX_BLOCKS = 3000;

    private static final Pattern HOGI_PATTERN = Pattern.compile("^[0-9A-Z_\\-]{3,30}$");
    private static final Pattern BLOCK_PATTERN = Pattern.compile("^[0-9A-Z_\\-]{1,30}$");
    private static final Pattern OPT_PATTERN = Pattern.compile("^[0-9A-Z]$");

    private final BlockSimulateService blockSimulateService;

    private final ExecutorService executor = Executors.newFixedThreadPool(MAX_CONCURRENT, r -> {
        Thread t = new Thread(r, "jongsuk-sim-" + THREAD_NO.incrementAndGet());
        t.setDaemon(true);
        return t;
    });
    private static final AtomicInteger THREAD_NO = new AtomicInteger();

    private final Map<String, Job> jobs = new ConcurrentHashMap<>();
    /** 산출 중인 호기 → 작업 id (같은 호기 중복 실행 방지. 종속사양산출 화면과 공유) */
    private final Map<String, String> runningHogi = new ConcurrentHashMap<>();

    private volatile List<Map<String, String>> blockCache;
    private volatile long blockCacheAt;

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }

    // ================================================================ 요청 / 작업

    /** 시뮬레이션 요청 */
    public static class SimRequest {
        public String hogi;
        /** {특성코드: 값} */
        public Map<String, String> overrides = new LinkedHashMap<>();
        public int iterations = JongsukConsts.DEFAULT_ITERATIONS;
        public boolean stopWhenStable = true;
        /** NONE (BOM 계산 안 함) / ALL / OPT / BLOCK */
        public String bomMode = "NONE";
        public List<String> opts = new ArrayList<>();
        public List<String> blocks = new ArrayList<>();
    }

    /** 작업 상태 (화면에 그대로 보낸다) */
    public static class Job {
        public String id;
        public String hogi;
        /** QUEUED / RUNNING / DONE / ERROR */
        public volatile String status = "QUEUED";
        /** 진행 단계 키 (queue, load, override, iter, bomPrep, bom, done) */
        public volatile String stage = "queue";
        public volatile String message = "대기 중";
        public final List<Map<String, Object>> log = Collections.synchronizedList(new ArrayList<>());
        public long createdAt = System.currentTimeMillis();
        public volatile Long startedAt;
        public volatile Long finishedAt;
        public String bomMode;
        public int overrideCount;
        public volatile String error;
        public volatile Map<String, String> fieldErrors;
        /** DONE 일 때 {jongsuk, bom} */
        public volatile Map<String, Object> result;

        void step(String stage, String message) {
            this.stage = stage;
            this.message = message;
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("at", System.currentTimeMillis());
            e.put("stage", stage);
            e.put("message", message);
            log.add(e);
        }
    }

    /** 다른 작업이 같은 호기를 산출 중일 때 */
    public static class BusyException extends JongsukException {
        public final String jobId;

        BusyException(String hogi, String jobId) {
            super(hogi + " 호기는 이미 산출 중입니다. 끝난 뒤 다시 시도하세요.");
            this.jobId = jobId;
        }
    }

    /**
     * 시뮬레이션 작업을 등록하고 id 를 돌려준다. 입력 형식은 여기서 검사하고, 특성코드/값 검사는 작업 안에서 한다.
     */
    public Job start(SimRequest req) {
        purge();
        String hogi = req.hogi == null ? "" : req.hogi.trim().toUpperCase();
        if (!HOGI_PATTERN.matcher(hogi).matches())
            throw new JongsukException("호기번호 형식이 올바르지 않습니다 : " + req.hogi);
        if (req.iterations < 1 || req.iterations > JongsukConsts.MAX_ITERATIONS)
            throw new JongsukException("반복 횟수는 1 ~ " + JongsukConsts.MAX_ITERATIONS + " 사이여야 합니다.");

        String mode = req.bomMode == null ? "NONE" : req.bomMode.trim().toUpperCase();
        List<String> opts = new ArrayList<>();
        List<String> blocks = new ArrayList<>();
        switch (mode) {
            case "NONE":
                break;
            case "ALL":
                opts.addAll(ALL_OPTS);
                break;
            case "OPT":
                for (String o : req.opts == null ? List.<String>of() : req.opts) {
                    String v = o == null ? "" : o.trim().toUpperCase();
                    if (!OPT_PATTERN.matcher(v).matches())
                        throw new JongsukException("블럭 품목 형식이 올바르지 않습니다 : " + o);
                    if (!opts.contains(v))
                        opts.add(v);
                }
                if (opts.isEmpty())
                    throw new JongsukException("BOM 을 계산할 블럭 품목을 하나 이상 고르세요.");
                break;
            case "BLOCK":
                for (String b : req.blocks == null ? List.<String>of() : req.blocks) {
                    String v = b == null ? "" : b.trim().toUpperCase();
                    if (v.isEmpty())
                        continue;
                    if (!BLOCK_PATTERN.matcher(v).matches())
                        throw new JongsukException("블럭번호 형식이 올바르지 않습니다 : " + b);
                    if (!blocks.contains(v))
                        blocks.add(v);
                }
                if (blocks.isEmpty())
                    throw new JongsukException("BOM 을 계산할 블럭번호를 하나 이상 입력하세요.");
                if (blocks.size() > MAX_BLOCKS)
                    throw new JongsukException("블럭은 " + MAX_BLOCKS + "개까지 지정할 수 있습니다.");
                break;
            default:
                throw new JongsukException("BOM 계산 범위가 올바르지 않습니다 : " + req.bomMode);
        }

        Map<String, String> overrides = new LinkedHashMap<>();
        if (req.overrides != null) {
            req.overrides.forEach((k, v) -> {
                if (k != null && !k.trim().isEmpty())
                    overrides.put(k.trim(), v == null ? "" : v.trim());
            });
        }
        if (overrides.size() > JongsukCalc.MAX_OVERRIDES)
            throw new JongsukException("영업사양은 한 번에 " + JongsukCalc.MAX_OVERRIDES + "건까지 지정할 수 있습니다.");

        Job job = new Job();
        job.id = UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        job.hogi = hogi;
        job.bomMode = mode;
        job.overrideCount = overrides.size();

        String other = runningHogi.putIfAbsent(hogi, job.id);
        if (other != null)
            throw new BusyException(hogi, other);

        jobs.put(job.id, job);
        job.step("queue", "대기 중");
        try {
            executor.submit(() -> execute(job, overrides, req.iterations, req.stopWhenStable, mode, opts, blocks));
        } catch (RuntimeException e) {
            runningHogi.remove(hogi, job.id);
            jobs.remove(job.id);
            throw e;
        }
        return job;
    }

    public Job getJob(String id) {
        purge();
        return id == null ? null : jobs.get(id);
    }

    /**
     * 끝난 작업의 결과 엑셀 (다시 계산하지 않는다)
     * @param filter 화면에서 고른 변경 구분 (CHANGED / ALL / ADD / DELETE / REPLACE / UPDATE / SAME)
     * @param q      화면의 BOM 검색어
     */
    public byte[] excel(Job job, String filter, String q) throws Exception {
        if (!JongsukSimExcel.isFilter(filter))
            throw new JongsukException("변경 구분이 올바르지 않습니다 : " + filter);
        if (job.result == null || job.result.get("bom") == null)
            throw new JongsukException("엑셀로 받을 BOM 계산 결과가 없습니다.");
        Map<String, String> names = new HashMap<>();
        for (Map<String, String> b : blockList())
            names.put(b.get("no").toUpperCase(), b.get("name"));
        return JongsukSimExcel.create((JongsukResult) job.result.get("jongsuk"), (JongsukBomResult) job.result.get("bom"), names, filter, q);
    }

    /** 같은 호기 중복 실행 방지 (종속사양산출 화면용). 실행 중이면 false */
    public boolean tryLockHogi(String hogi, String owner) {
        return runningHogi.putIfAbsent(hogi, owner) == null;
    }

    public void unlockHogi(String hogi, String owner) {
        runningHogi.remove(hogi, owner);
    }

    private void purge() {
        long now = System.currentTimeMillis();
        jobs.values().removeIf(j -> j.finishedAt != null && now - j.finishedAt > JOB_TTL_MS);
    }

    // ================================================================ 실행

    private void execute(Job job, Map<String, String> overrides, int iterations, boolean stopWhenStable,
                         String mode, List<String> opts, List<String> blocks) {
        job.status = "RUNNING";
        job.startedAt = System.currentTimeMillis();
        JongsukProgress progress = job::step;
        try {
            Map<String, Object> result = new LinkedHashMap<>();
            JongsukResult jr;
            Map<String, String> elvOverlay = new LinkedHashMap<>();
            Map<String, String> codeNameOverlay = new LinkedHashMap<>();

            try (JongsukReadOnlyDb db = JongsukReadOnlyDb.openPooled()) {
                jr = JongsukCalc.run(db, job.hogi, iterations, stopWhenStable, overrides, progress);

                // BOM 엔진에 넘길 공사정보 변경분 (지정값 포함) + 코드 필드 표시값
                if (!"NONE".equals(mode)) {
                    job.step("bomPrep", "BOM 계산 준비 · 산출된 사양 정리");
                    JongsukFieldMeta meta = new JongsukFieldMeta(db);
                    Map<String, JongsukFieldMeta.Field> fields = meta.getFields(JongsukConsts.ELVINFO_CLASS_OUID);
                    for (JongsukResult.Change c : jr.changes) {
                        elvOverlay.put(c.field, c.after);
                        JongsukFieldMeta.Field f = fields.get(c.field);
                        if (f != null && f.isCode())
                            codeNameOverlay.put("name@" + c.field, c.after.isEmpty() ? null : meta.getCodeItemDisplay(f.codeOuid, c.after));
                    }
                }
            }
            result.put("jongsuk", jr);

            if (!"NONE".equals(mode)) {
                result.put("bom", calculateBom(job, jr, mode, opts, blocks, elvOverlay, codeNameOverlay));
            }

            job.result = result;
            job.status = "DONE";
            job.step("done", "완료");
        } catch (JongsukValidationException e) {
            job.fieldErrors = e.getFieldErrors();
            fail(job, e.getMessage(), null);
        } catch (JongsukException e) {
            fail(job, e.getMessage(), null);
        } catch (Throwable e) {
            fail(job, "처리 중 오류가 발생했습니다 : " + e.getMessage(), e);
        } finally {
            job.finishedAt = System.currentTimeMillis();
            runningHogi.remove(job.hogi, job.id);
            log.info("[통합 사양 시뮬레이터] {} {} ({}ms, 지정 {}건, BOM {})", job.hogi, job.status,
                    job.finishedAt - (job.startedAt == null ? job.createdAt : job.startedAt), job.overrideCount, job.bomMode);
        }
    }

    private void fail(Job job, String message, Throwable e) {
        if (e == null)
            log.warn("[통합 사양 시뮬레이터] {} : {}", job.hogi, message);
        else
            log.error("[통합 사양 시뮬레이터] {} 실패", job.hogi, e);
        job.error = message;
        job.status = "ERROR";
        job.step("error", message);
    }

    private JongsukBomResult calculateBom(Job job, JongsukResult jr, String mode, List<String> opts, List<String> blocks,
                                          Map<String, String> elvOverlay, Map<String, String> codeNameOverlay) throws Exception {
        long start = System.currentTimeMillis();
        JongsukBomResult bom = new JongsukBomResult();
        bom.mode = mode;

        try (JongsukReadOnlyBlockDb db = JongsukReadOnlyBlockDb.openPooled()) {
            if ("BLOCK".equals(mode)) {
                Set<String> known = findExistingBlocks(db, blocks);
                for (String b : blocks) {
                    if (known.contains(b))
                        bom.blocks.add(b);
                    else
                        bom.unknownBlocks.add(b);
                }
                if (!bom.unknownBlocks.isEmpty())
                    bom.warnings.add("블럭 정보(BLOCKNO)에 없는 블럭은 빼고 계산했습니다 : " + String.join(", ", bom.unknownBlocks));
                if (bom.blocks.isEmpty())
                    throw new JongsukException("입력한 블럭번호가 블럭 정보(BLOCKNO)에 없습니다 : " + String.join(", ", blocks));
            } else {
                bom.opts.addAll(opts);
                bom.blocks.addAll(findBlocksByOpts(db, opts));
                if (bom.blocks.isEmpty())
                    throw new JongsukException("품목 " + String.join(", ", opts) + " 에 해당하는 블럭이 없습니다.");
            }

            job.step("bom", "BOM 계산 · 블럭 " + bom.blocks.size() + "개 (구성·자재 전개)");
            JongsukBlockSpecLoader loader = new JongsukBlockSpecLoader(db, jr.iOuid, elvOverlay, codeNameOverlay, jr.finalFloors);
            List<SimulateBomVO> rows = blockSimulateService.simulateWithSpecLoader(db, loader, jr.hogi, bom.blocks);
            bom.addRows(rows);
        }
        bom.elapsedMs = System.currentTimeMillis() - start;
        return bom;
    }

    // ================================================================ 조회 (화면 보조)

    /**
     * 호기의 현재 영업사양 (지정값 입력 화면에서 현재값을 보여주는 용도)
     * @return hogi, iOuid, version, description, values {특성코드: 값}
     */
    public Map<String, Object> currentSpec(String hogi) throws Exception {
        String key = hogi == null ? "" : hogi.trim().toUpperCase();
        if (!HOGI_PATTERN.matcher(key).matches())
            throw new JongsukException("호기번호 형식이 올바르지 않습니다 : " + hogi);

        try (JongsukReadOnlyDb db = JongsukReadOnlyDb.openPooled()) {
            SimSpecLoader loader = new SimContext(db, new SimPidRepository(), false).getSpecLoader();
            Map<String, String> project = loader.findProject(key);
            if (project == null)
                throw new JongsukException("공사정보(WIP)가 없습니다 : " + key);
            String iOuid = project.get("IOUID");
            if (!iOuid.startsWith(SimConsts.PREFIX_ELVINFO_OUID))
                throw new JongsukException("엘리베이터 공사정보(elv_info)만 지원합니다 : " + iOuid);
            SimSpecLoader.SpecObject spec = loader.load(iOuid);
            if (spec == null)
                throw new JongsukException("공사정보를 읽지 못했습니다 : " + iOuid);

            Map<String, String> values = new TreeMap<>();
            for (Object k : spec.dataMap.keySet()) {
                Object v = spec.dataMap.get(k);
                values.put(String.valueOf(k), v == null ? "" : String.valueOf(v).trim());
            }
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("hogi", key);
            res.put("iOuid", iOuid);
            res.put("version", project.get("VF$VERSION"));
            res.put("description", project.get("MD$DESC"));
            res.put("values", values);
            return res;
        }
    }

    /** 블럭 목록 (블럭 지정 화면용) : [{no, name, opt}] */
    public List<Map<String, String>> blockList() throws Exception {
        List<Map<String, String>> cached = blockCache;
        if (cached != null && System.currentTimeMillis() - blockCacheAt < BLOCK_CACHE_TTL_MS)
            return cached;

        List<Map<String, String>> list = new ArrayList<>();
        try (JongsukReadOnlyBlockDb db = JongsukReadOnlyBlockDb.openPooled()) {
            for (Map<String, String> r : db.queryForList(
                    " SELECT MD$NUMBER NO, MD$DESC NAME, cod(BLOCK_OPT) OPT FROM BLOCKNO$SF WHERE MD$NUMBER IS NOT NULL ORDER BY MD$NUMBER ")) {
                Map<String, String> m = new LinkedHashMap<>();
                m.put("no", r.get("NO"));
                m.put("name", r.get("NAME") == null ? "" : r.get("NAME"));
                m.put("opt", r.get("OPT") == null ? "" : r.get("OPT"));
                list.add(m);
            }
        }
        blockCache = Collections.unmodifiableList(list);
        blockCacheAt = System.currentTimeMillis();
        return blockCache;
    }

    private static List<String> findBlocksByOpts(BlockDb db, List<String> opts) throws Exception {
        StringBuilder sql = new StringBuilder(" SELECT DISTINCT MD$NUMBER FROM BLOCKNO$SF WHERE MD$NUMBER IS NOT NULL AND cod(BLOCK_OPT) IN (");
        for (int i = 0; i < opts.size(); i++)
            sql.append(i == 0 ? "?" : ",?");
        sql.append(") ORDER BY MD$NUMBER ");
        List<String> list = new ArrayList<>();
        for (Map<String, String> r : db.queryForList(sql.toString(), opts.toArray()))
            list.add(r.get("MD$NUMBER"));
        return list;
    }

    private static Set<String> findExistingBlocks(BlockDb db, List<String> blocks) throws Exception {
        Set<String> found = new HashSet<>();
        for (int start = 0; start < blocks.size(); start += 500) {
            List<String> chunk = blocks.subList(start, Math.min(start + 500, blocks.size()));
            StringBuilder sql = new StringBuilder(" SELECT MD$NUMBER FROM BLOCKNO$SF WHERE MD$NUMBER IN (");
            for (int i = 0; i < chunk.size(); i++)
                sql.append(i == 0 ? "?" : ",?");
            sql.append(")");
            for (Map<String, String> r : db.queryForList(sql.toString(), chunk.toArray()))
                found.add(r.get("MD$NUMBER"));
        }
        return found;
    }
}
