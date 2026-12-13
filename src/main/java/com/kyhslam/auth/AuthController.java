package com.kyhslam.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * 로그인 / 로그아웃 / 비밀번호 변경
 */
@Slf4j
@Controller
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;

    @GetMapping("/login")
    public String loginForm(@RequestParam(required = false) String redirect, HttpSession session, Model model) {
        if (session.getAttribute(LoginUser.SESSION_KEY) != null) {
            return "redirect:" + safeRedirect(redirect);
        }
        model.addAttribute("redirect", safeRedirect(redirect));
        return "thymeleaf/auth/login";
    }

    @PostMapping("/login")
    public String login(@RequestParam String username,
                        @RequestParam String password,
                        @RequestParam(required = false) String redirect,
                        HttpServletRequest request,
                        Model model) {
        String target = safeRedirect(redirect);
        AuthService.LoginResult r = authService.login(username, password, request.getRemoteAddr());

        if (r.result() != AuthService.Result.SUCCESS) {
            model.addAttribute("redirect", target);
            model.addAttribute("username", username);
            model.addAttribute("error", switch (r.result()) {
                case LOCKED -> "비밀번호를 " + AuthService.MAX_FAIL_COUNT + "회 이상 틀려 계정이 잠겼습니다. 관리자에게 잠금 해제를 요청하세요.";
                case DISABLED -> "사용이 중지된 계정입니다. 관리자에게 문의하세요.";
                default -> r.remainingTries() > 0
                        ? "사번 또는 비밀번호가 올바르지 않습니다. (남은 시도 " + r.remainingTries() + "회)"
                        : "사번 또는 비밀번호가 올바르지 않습니다.";
            });
            return "thymeleaf/auth/login";
        }

        // 세션 고정 공격 방지: 로그인 전 세션을 버리고 새 세션 발급
        HttpSession old = request.getSession(false);
        if (old != null) old.invalidate();
        HttpSession session = request.getSession(true);
        session.setAttribute(LoginUser.SESSION_KEY, r.user());
        log.info("[AUTH] 로그인 {} ({})", r.user().getUserId(), request.getRemoteAddr());

        if (r.user().isPwChangeRequired()) {
            return "redirect:/account/password?redirect=" + java.net.URLEncoder.encode(target, java.nio.charset.StandardCharsets.UTF_8);
        }
        return "redirect:" + target;
    }

    @PostMapping("/logout")
    public String logout(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            authService.logout((LoginUser) session.getAttribute(LoginUser.SESSION_KEY), request.getRemoteAddr());
            session.invalidate();
        }
        return "redirect:/login?logout";
    }

    // ───────────── 비밀번호 변경 (/account/** 는 로그인 필요) ─────────────

    @GetMapping("/account/password")
    public String passwordForm(@RequestParam(required = false) String redirect, Model model) {
        model.addAttribute("redirect", safeRedirect(redirect));
        return "thymeleaf/auth/changePassword";
    }

    @PostMapping("/account/password")
    public String changePassword(@RequestParam String currentPassword,
                                 @RequestParam String newPassword,
                                 @RequestParam String newPasswordConfirm,
                                 @RequestParam(required = false) String redirect,
                                 HttpSession session,
                                 Model model) {
        LoginUser user = (LoginUser) session.getAttribute(LoginUser.SESSION_KEY);
        String error = authService.changePassword(user.getUserId(), currentPassword, newPassword, newPasswordConfirm);
        if (error != null) {
            model.addAttribute("redirect", safeRedirect(redirect));
            model.addAttribute("error", error);
            return "thymeleaf/auth/changePassword";
        }
        session.setAttribute(LoginUser.SESSION_KEY, user.withPwChanged());
        return "redirect:" + safeRedirect(redirect);
    }

    /** 잠긴 메뉴에 권한 없이 들어왔을 때 (menu.MenuPermissionInterceptor) */
    @GetMapping("/access-denied")
    public String accessDenied(@RequestParam(required = false) String menu, Model model,
                               jakarta.servlet.http.HttpServletResponse response) {
        response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_FORBIDDEN);
        model.addAttribute("menu", menu == null || menu.length() > 200 ? "" : menu);
        return "thymeleaf/auth/accessDenied";
    }

    /** 외부 사이트로 튀는 open redirect 방지: 같은 사이트의 절대경로만 허용 */
    static String safeRedirect(String redirect) {
        if (redirect == null || redirect.isBlank()) return "/extract/gongsa";
        if (!redirect.startsWith("/") || redirect.startsWith("//") || redirect.startsWith("/\\")) return "/extract/gongsa";
        if (redirect.startsWith("/login") || redirect.startsWith("/logout")) return "/extract/gongsa";
        if (redirect.contains("\r") || redirect.contains("\n")) return "/extract/gongsa";
        return redirect;
    }
}
