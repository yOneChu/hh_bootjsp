package com.kyhslam.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * 로그인 검사 — WebConfig 에 등록한 URL 에만 적용된다. (응답 형식은 AuthResponses 참고)
 *  - 비밀번호 변경이 필요한 계정 : /account/password 로 이동 (그 화면은 제외)
 *  - adminOnly 이면 ADMIN 만 통과 (그 외 403)
 * 메뉴별 권한은 menu.MenuPermissionInterceptor 가 따로 검사한다.
 */
public class LoginCheckInterceptor implements HandlerInterceptor {

    private final boolean adminOnly;

    public LoginCheckInterceptor(boolean adminOnly) {
        this.adminOnly = adminOnly;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        LoginUser user = AuthResponses.currentUser(request);

        if (user == null) {
            AuthResponses.requireLogin(request, response);
            return false;
        }
        if (user.isPwChangeRequired() && !request.getRequestURI().startsWith("/account/password")) {
            AuthResponses.requirePasswordChange(request, response);
            return false;
        }
        if (adminOnly && !user.isAdmin()) {
            response.sendError(HttpServletResponse.SC_FORBIDDEN, "관리자만 사용할 수 있습니다.");
            return false;
        }
        return true;
    }
}
