package com.kyhslam.auth;

import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.util.function.Consumer;

/**
 * 사용자 관리 (/admin/** — ADMIN 권한만, WebConfig 참고)
 * 계정 생성/비밀번호 초기화 시 임시 비밀번호를 한 번만 화면에 보여준다.
 */
@Controller
@RequiredArgsConstructor
public class AdminUserController {

    private final AuthService authService;

    @GetMapping("/admin/users")
    public String users(Model model) {
        model.addAttribute("users", authService.users());
        model.addAttribute("logs", authService.recentLogs());
        model.addAttribute("maxFail", AuthService.MAX_FAIL_COUNT);
        return "thymeleaf/auth/adminUsers";
    }

    @PostMapping("/admin/users/create")
    public String create(@RequestParam String userId, @RequestParam String userName,
                         @RequestParam(defaultValue = "USER") String role,
                         HttpSession session, RedirectAttributes ra) {
        return run(ra, admin -> {
            String tempPw = authService.createUser(userId, userName, role, admin(session));
            ra.addFlashAttribute("tempUser", userId.trim());
            ra.addFlashAttribute("tempPw", tempPw);
            ra.addFlashAttribute("message", "사용자 " + userId.trim() + " 를 등록했습니다.");
        }, session);
    }

    @PostMapping("/admin/users/reset")
    public String reset(@RequestParam String userId, HttpSession session, RedirectAttributes ra) {
        return run(ra, admin -> {
            String tempPw = authService.resetPassword(userId, admin);
            ra.addFlashAttribute("tempUser", userId);
            ra.addFlashAttribute("tempPw", tempPw);
            ra.addFlashAttribute("message", userId + " 의 비밀번호를 초기화했습니다.");
        }, session);
    }

    @PostMapping("/admin/users/unlock")
    public String unlock(@RequestParam String userId, HttpSession session, RedirectAttributes ra) {
        return run(ra, admin -> {
            authService.unlock(userId, admin);
            ra.addFlashAttribute("message", userId + " 의 잠금을 해제했습니다.");
        }, session);
    }

    @PostMapping("/admin/users/use")
    public String use(@RequestParam String userId, @RequestParam boolean use, HttpSession session, RedirectAttributes ra) {
        return run(ra, admin -> {
            authService.setUse(userId, use, admin);
            ra.addFlashAttribute("message", userId + (use ? " 를 사용으로 바꿨습니다." : " 를 사용 중지했습니다."));
        }, session);
    }

    @PostMapping("/admin/users/role")
    public String role(@RequestParam String userId, @RequestParam String role, HttpSession session, RedirectAttributes ra) {
        return run(ra, admin -> {
            authService.setRole(userId, role, admin);
            ra.addFlashAttribute("message", userId + " 의 권한을 " + role + " 로 바꿨습니다.");
        }, session);
    }

    private String run(RedirectAttributes ra, Consumer<String> action, HttpSession session) {
        try {
            action.accept(admin(session));
        } catch (IllegalArgumentException e) {
            ra.addFlashAttribute("error", e.getMessage());
        }
        return "redirect:/admin/users";
    }

    private static String admin(HttpSession session) {
        return ((LoginUser) session.getAttribute(LoginUser.SESSION_KEY)).getUserId();
    }
}
