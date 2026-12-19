package com.kyhslam.auth.menu;

import com.kyhslam.auth.AuthResponses;
import com.kyhslam.auth.LoginUser;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.util.UrlPathHelper;

import java.net.URI;

/**
 * 메뉴 권한 검사 (모든 요청, WebConfig 참고)
 *  - 잠긴 메뉴(WEB_MENU_LOCK)가 아니면 그대로 통과
 *  - 미리보기를 켠 메뉴의 첫 화면(GET, 쿼리스트링 없음, 템플릿 반환)은 권한이 없어도 화면만 연다.
 *    하위 경로·API·다운로드는 계속 막는다. 그 화면이 부르는 API 가 잠금 밖의 공용 URL 이어도
 *    권한 없는 사람이 미리보기 화면에서 보낸 요청(Referer)이면 막는다. 다른 화면에서 부르는 것은 영향 없다. 화면에는 요청 속성 menuPreview 로 알린다 (newSideBar.html 의 안내 띠)
 *  - 잠긴 메뉴: 로그인 필요 → 비밀번호 변경 완료 필요 → 허용된 사용자(또는 ADMIN)만 통과
 */
@RequiredArgsConstructor
public class MenuPermissionInterceptor implements HandlerInterceptor {

    /** 미리보기로 연 화면의 잠금 URL 을 담는 요청 속성 */
    public static final String PREVIEW_ATTR = "menuPreview";

    private static final UrlPathHelper PATH_HELPER = new UrlPathHelper();

    private final MenuAuthService menuAuthService;

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        // ;jsessionid 같은 경로 파라미터와 인코딩을 정리한 경로로 비교해야 우회되지 않는다
        String path = MenuAuthService.normalize(PATH_HELPER.getLookupPathForRequest(request));
        if (path == null) return true;

        String lock = menuAuthService.findLock(path);
        if (lock == null) return checkPreviewCaller(request, response, handler);

        LoginUser user = AuthResponses.currentUser(request);
        if (!menuAuthService.canAccess(user, lock) && isPreviewRequest(request, handler, path)) {
            request.setAttribute(PREVIEW_ATTR, lock);
            response.setHeader("Cache-Control", "no-store");   // 권한을 받은 뒤 미리보기 화면이 캐시로 남지 않게
            return true;
        }
        if (user == null) {
            AuthResponses.requireLogin(request, response);
            return false;
        }
        if (user.isPwChangeRequired()) {
            AuthResponses.requirePasswordChange(request, response);
            return false;
        }
        if (!menuAuthService.canAccess(user, lock)) {
            AuthResponses.forbidden(request, response, menuAuthService.lockName(lock));
            return false;
        }
        return true;
    }

    /**
     * 잠기지 않은 URL 이라도 미리보기 화면에서 보낸 API·다운로드 요청이면 막는다 (다른 화면으로 이동하는 것은 통과)
     * Referer 는 바꿔 보낼 수 있으므로, 주소를 직접 호출하는 것까지 막으려면 그 API 도 잠가야 한다.
     */
    private boolean checkPreviewCaller(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        if (!(handler instanceof HandlerMethod hm) || ControllerUrlReader.isPage(hm)) return true;
        String caller = refererPath(request);
        if (caller == null || !menuAuthService.isPreview(caller)) return true;

        LoginUser user = AuthResponses.currentUser(request);
        if (menuAuthService.canAccess(user, caller)) return true;
        if (user == null) AuthResponses.requireLogin(request, response);
        else AuthResponses.forbidden(request, response, menuAuthService.lockName(caller));
        return false;
    }

    private static String refererPath(HttpServletRequest request) {
        String referer = request.getHeader("Referer");
        if (referer == null) return null;
        try {
            return MenuAuthService.normalize(URI.create(referer).getPath());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private boolean isPreviewRequest(HttpServletRequest request, Object handler, String path) {
        String query = request.getQueryString();
        return (query == null || query.isEmpty())
                && AuthResponses.isPageRequest(request)
                && handler instanceof HandlerMethod hm && ControllerUrlReader.isPage(hm)
                && menuAuthService.isPreview(path);
    }
}
