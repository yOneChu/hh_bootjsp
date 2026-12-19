package com.kyhslam.auth.menu;

import com.kyhslam.auth.LoginUser;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.BadSqlGrammarException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 메뉴(URL) 권한 — 사이드바와 무관하게 "컨트롤러 URL" 기준으로 관리한다.
 *  - WEB_MENU_LOCK 에 등록된 URL(과 그 하위 경로)만 잠긴다. 등록 안 된 URL 은 누구나 사용.
 *  - 잠긴 URL 은 로그인 + WEB_USER_MENU 에 허용된 사용자만 사용. ADMIN 은 전부 사용.
 *  - 매 요청마다 DB 를 보지 않도록 메모리에 캐시하고, 관리 화면에서 바꾸면 캐시를 갱신한다.
 *    (SQL 로 테이블을 직접 고치면 서버 재기동 필요. 서버를 여러 대로 띄우면 캐시 만료 추가 필요)
 *
 * 사이드바에서는 ${@menuAuthService.deniedCsv(session.loginUser)} 로 숨길 URL 목록을 받는다.
 * ※ WebConfig(인터셉터 등록)가 이 빈을 쓰므로 RequestMappingHandlerMapping 에 의존하는 빈을 주입하면 순환참조가 된다.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MenuAuthService {

    private final MenuAuthRepository repository;

    /** 잠금 URL -> 이름 (null 이면 아직 안 읽음) */
    private volatile Map<String, String> locks;
    /** 미리보기를 켠 잠금 URL (locks 와 같이 읽는다) */
    private volatile Set<String> previews = Set.of();
    /** 사용자 ID -> 허용 URL */
    private final Map<String, Set<String>> grantCache = new ConcurrentHashMap<>();

    // ───────────── 권한 판단 ─────────────

    /** path 가 잠긴 URL 에 속하면 그 잠금 URL, 아니면 null */
    public String findLock(String path) {
        for (String url : locks().keySet()) {
            if (matches(path, url)) return url;
        }
        return null;
    }

    public boolean canAccess(LoginUser user, String lockUrl) {
        if (user == null) return false;
        if (user.isAdmin()) return true;
        return grants(user.getUserId()).contains(lockUrl);
    }

    /** 이 사용자가 쓸 수 없는 잠금 URL 목록 (사이드바에서 숨길 메뉴) */
    public Set<String> deniedUrls(LoginUser user) {
        Set<String> denied = new HashSet<>();
        if (user != null && user.isAdmin()) return denied;
        Set<String> granted = user == null ? Set.of() : grants(user.getUserId());
        for (String url : locks().keySet()) {
            if (!granted.contains(url)) denied.add(url);
        }
        return denied;
    }

    public String deniedCsv(LoginUser user) {
        return String.join(",", deniedUrls(user));
    }

    /**
     * 권한이 없어도 화면만 열어 줄 경로인지 — 미리보기를 켠 잠금 URL "그 자체"만 true (하위 경로는 계속 차단)
     * 상위 경로도 잠겨 있으면 findLock 이 상위 URL 을 돌려주므로 false 가 된다.
     */
    public boolean isPreview(String path) {
        return path.equals(findLock(path)) && previews.contains(path);
    }

    /** 이 사용자에게 권한은 없지만 미리보기로 열리는 URL (사이드바용) */
    public String previewCsv(LoginUser user) {
        return String.join(",", deniedUrls(user).stream().filter(this::isPreview).toList());
    }

    /** 표시 이름 (잠글 때 입력한 이름, 없으면 경로) */
    public String lockName(String lockUrl) {
        String name = locks().get(lockUrl);
        return name == null || name.isBlank() ? lockUrl : name;
    }

    // ───────────── 관리 ─────────────

    /** 잠금 URL -> 표시 이름 */
    public Map<String, String> lockMap() {
        Map<String, String> map = new LinkedHashMap<>();
        for (String url : locks().keySet()) map.put(url, lockName(url));
        return map;
    }

    public Map<String, Integer> userCountByUrl() {
        return repository.countUsersByUrl();
    }

    public Set<String> userUrls(String userId) {
        return grants(userId);
    }

    /** 잠그기 (이미 잠겨 있으면 이름만 변경) */
    public void lock(String rawUrl, String menuName, String by) {
        String url = normalize(rawUrl);
        if (url == null) throw new IllegalArgumentException("URL 은 / 로 시작하는 경로로 입력하세요.");
        if (url.contains("{") || url.contains("*")) throw new IllegalArgumentException("{변수}, * 가 없는 경로로 입력하세요. (앞부분 경로를 잠그면 하위 경로까지 잠깁니다)");
        if (!isLockable(url)) throw new IllegalArgumentException("잠글 수 없는 경로입니다: " + url);
        String name = menuName == null ? null : menuName.trim();
        if (name != null && name.isEmpty()) name = null;
        if (name != null && name.length() > 200) name = name.substring(0, 200);
        repository.upsertLock(url, name, by);
        reloadLocks();
        log.info("[MENU] 잠금 {} ({}) by {}", url, name, by);
    }

    public void unlock(String rawUrl, String by) {
        String url = normalize(rawUrl);
        if (url == null) return;
        repository.deleteLock(url);
        reloadLocks();
        log.info("[MENU] 잠금 해제 {} by {}", url, by);
    }

    /** 미리보기 켜기/끄기 (잠긴 URL 만) */
    public void setPreview(String rawUrl, boolean preview, String by) {
        String url = normalize(rawUrl);
        int updated;
        try {
            updated = url == null ? 0 : repository.updatePreview(url, preview);
        } catch (BadSqlGrammarException e) {
            log.error("[MENU] 미리보기 저장 실패 (PREVIEW_YN 컬럼 확인)", e);
            throw new IllegalArgumentException("DB 에 미리보기 컬럼(PREVIEW_YN)이 없습니다. auth_schema.sql 을 먼저 실행하세요.");
        }
        if (updated == 0) throw new IllegalArgumentException("잠긴 메뉴만 미리보기를 설정할 수 있습니다.");
        reloadLocks();
        log.info("[MENU] 미리보기 {} {} by {}", preview ? "켬" : "끔", url, by);
    }

    /**
     * 사용자의 허용 URL 저장 — 현재 잠긴 URL 들에 대해서만 체크된 대로 맞춘다.
     * (잠금이 풀려 있는 URL 의 예전 부여 내역은 건드리지 않음)
     */
    @Transactional
    public void saveUserGrants(String userId, Collection<String> checkedUrls, String by) {
        Set<String> checked = new HashSet<>();
        if (checkedUrls != null) {
            for (String u : checkedUrls) {
                String n = normalize(u);
                if (n != null) checked.add(n);
            }
        }
        Set<String> current = new HashSet<>(repository.findUserUrls(userId));
        for (String url : locks().keySet()) {
            boolean want = checked.contains(url);
            boolean has = current.contains(url);
            if (want && !has) repository.insertUserUrl(userId, url, by);
            if (!want && has) repository.deleteUserUrl(userId, url);
        }
        grantCache.remove(userId);
        log.info("[MENU] {} 허용 URL 저장 {} by {}", userId, checked, by);
    }

    /** 관리 화면용: 컨트롤러 URL 어디에도 해당하지 않는 잠금 (컨트롤러 주소가 바뀌었거나 삭제됨) */
    public List<String> orphanLocks(List<ControllerUrl> controllerUrls) {
        return locks().keySet().stream()
                .filter(lock -> controllerUrls.stream().noneMatch(c -> matches(c.getUrl(), lock)))
                .sorted().toList();
    }

    // ───────────── 내부 ─────────────

    private Map<String, String> locks() {
        Map<String, String> l = locks;
        if (l == null) {
            synchronized (this) {
                if (locks == null) reloadLocks();
                l = locks;
            }
        }
        return l;
    }

    private synchronized void reloadLocks() {
        try {
            Map<String, String> fresh = new LinkedHashMap<>();
            repository.findLocks().forEach((k, v) -> fresh.put(k, v == null ? "" : v));
            previews = readPreviews();
            locks = java.util.Collections.unmodifiableMap(fresh);
        } catch (Exception e) {
            // 잠금 정보를 못 읽었을 때 빈 목록으로 두면 잠긴 메뉴가 풀려 버리므로 예외를 그대로 올린다 (다음 요청에서 재시도)
            log.error("[MENU] 잠금 URL 읽기 실패", e);
            throw new IllegalStateException("메뉴 권한 정보를 읽지 못했습니다.", e);
        }
    }

    /** 못 읽으면(컬럼 추가 전 등) 미리보기 없이 모두 차단한다 — 잠금 자체는 그대로 동작 */
    private Set<String> readPreviews() {
        try {
            return Set.copyOf(repository.findPreviewUrls());
        } catch (Exception e) {
            log.warn("[MENU] 미리보기 설정을 읽지 못해 모두 차단합니다 (auth_schema.sql 의 PREVIEW_YN 확인): {}", e.getMessage());
            return Set.of();
        }
    }

    private Set<String> grants(String userId) {
        return grantCache.computeIfAbsent(userId, id -> Set.copyOf(repository.findUserUrls(id)));
    }

    /** path 가 잠금 url 자신이거나 그 하위 경로이면 true */
    public static boolean matches(String path, String lockUrl) {
        return path.equals(lockUrl) || path.startsWith(lockUrl + "/");
    }

    /** 로그인/관리/정적 리소스 등은 잠그면 시스템을 못 쓰게 되므로 제외 */
    public static boolean isLockable(String url) {
        return !(url.equals("/") || url.startsWith("/login") || url.startsWith("/logout")
                || url.startsWith("/account") || url.startsWith("/admin") || url.startsWith("/resources")
                || url.startsWith("/access-denied") || url.startsWith("/error"));
    }

    /** 경로 정규화: 쿼리스트링/끝의 / 제거, / 로 시작하지 않으면 null */
    public static String normalize(String url) {
        if (url == null) return null;
        String u = url.trim();
        int q = u.indexOf('?');
        if (q >= 0) u = u.substring(0, q);
        int h = u.indexOf('#');
        if (h >= 0) u = u.substring(0, h);
        if (!u.startsWith("/") || u.startsWith("//") || u.length() > 300) return null;
        while (u.length() > 1 && u.endsWith("/")) u = u.substring(0, u.length() - 1);
        return u;
    }
}
