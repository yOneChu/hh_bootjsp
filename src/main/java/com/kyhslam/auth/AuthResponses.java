package com.kyhslam.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * 인터셉터 공통 응답
 *  - 화면 요청(GET + text/html)  : 해당 화면으로 redirect
 *  - API 요청(fetch/ajax/POST 등): 상태코드 + JSON
 *    로그인/비밀번호변경 필요 시 X-Auth-Required: 1 헤더 → 사이드바의 fetch 래퍼가 로그인 화면으로 보냄
 */
public final class AuthResponses {

    private AuthResponses() {}

    public static LoginUser currentUser(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        return session == null ? null : (LoginUser) session.getAttribute(LoginUser.SESSION_KEY);
    }

    public static void requireLogin(HttpServletRequest request, HttpServletResponse response) throws Exception {
        String redirect = "/login?redirect=" + encode(currentUrl(request));
        respond(request, response, HttpServletResponse.SC_UNAUTHORIZED, "로그인이 필요합니다.", redirect, true);
    }

    public static void requirePasswordChange(HttpServletRequest request, HttpServletResponse response) throws Exception {
        String redirect = "/account/password?redirect=" + encode(currentUrl(request));
        respond(request, response, HttpServletResponse.SC_FORBIDDEN, "비밀번호를 먼저 변경해 주세요.", redirect, true);
    }

    /** 로그인은 했지만 권한이 없음 — 화면은 /access-denied 로, API 는 403 JSON (로그인 화면으로 보내지 않음) */
    public static void forbidden(HttpServletRequest request, HttpServletResponse response, String menuName) throws Exception {
        String redirect = "/access-denied?menu=" + encode(menuName == null ? "" : menuName);
        respond(request, response, HttpServletResponse.SC_FORBIDDEN,
                "'" + menuName + "' 메뉴를 사용할 권한이 없습니다. 관리자에게 권한을 요청하세요.", redirect, false);
    }

    private static void respond(HttpServletRequest request, HttpServletResponse response,
                                int status, String message, String redirect, boolean authRequired) throws Exception {
        if (isPageRequest(request)) {
            response.sendRedirect(redirect);
            return;
        }
        response.setStatus(status);
        response.setHeader("X-Menu-Denied", "1");   // 미리보기 화면에서 권한 안내 창을 띄우는 데 쓴다
        if (authRequired) response.setHeader("X-Auth-Required", "1");
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"error\":\"" + json(message) + "\",\"login\":\"" + json(redirect) + "\"}");
    }

    public static boolean isPageRequest(HttpServletRequest request) {
        if (!"GET".equalsIgnoreCase(request.getMethod())) return false;
        if ("XMLHttpRequest".equals(request.getHeader("X-Requested-With"))) return false;
        String accept = request.getHeader("Accept");
        return accept != null && accept.contains("text/html");
    }

    static String currentUrl(HttpServletRequest request) {
        String qs = request.getQueryString();
        return request.getRequestURI() + (qs == null ? "" : "?" + qs);
    }

    private static String encode(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private static String json(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
