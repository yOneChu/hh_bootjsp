package com.kyhslam.auth.menu;

import com.kyhslam.auth.AuthResponses;
import com.kyhslam.auth.LoginUser;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.util.UrlPathHelper;

/**
 * 메뉴 권한 검사 (모든 요청, WebConfig 참고)
 *  - 잠긴 메뉴(WEB_MENU_LOCK)가 아니면 그대로 통과
 *  - 잠긴 메뉴: 로그인 필요 → 비밀번호 변경 완료 필요 → 허용된 사용자(또는 ADMIN)만 통과
 */
@RequiredArgsConstructor
public class MenuPermissionInterceptor implements HandlerInterceptor {

    private static final UrlPathHelper PATH_HELPER = new UrlPathHelper();

    private final MenuAuthService menuAuthService;

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        // ;jsessionid 같은 경로 파라미터와 인코딩을 정리한 경로로 비교해야 우회되지 않는다
        String path = MenuAuthService.normalize(PATH_HELPER.getLookupPathForRequest(request));
        if (path == null) return true;

        String lock = menuAuthService.findLock(path);
        if (lock == null) return true;

        LoginUser user = AuthResponses.currentUser(request);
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
}
