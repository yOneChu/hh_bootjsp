package com.kyhslam.auth.menu;

import com.kyhslam.auth.AuthService;
import com.kyhslam.auth.LoginUser;
import com.kyhslam.auth.WebUser;
import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import lombok.Value;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * 메뉴(URL) 권한 관리 (/admin/** — ADMIN 만)
 *  - 컨트롤러 URL 잠금/해제 (목록은 Spring 에 등록된 컨트롤러 URL 을 자동으로 읽음 — 사이드바와 무관)
 *  - 사용자별 허용 URL 체크
 */
@Controller
@RequiredArgsConstructor
public class MenuAdminController {

    private final MenuAuthService menuAuthService;
    private final ControllerUrlReader controllerUrlReader;
    private final AuthService authService;

    /** 화면 표시용 한 행 */
    @Value
    public static class UrlRow {
        String url;
        String methods;
        String handlers;
        boolean page;
        boolean locked;     // 이 URL 자체가 잠김
        String coveredBy;   // 상위 경로 잠금에 포함됨 (예: /extract/gongsa/search ← /extract/gongsa)
        String name;
        int userCount;
    }

    @GetMapping("/admin/menus")
    public String menus(@RequestParam(required = false) String userId, Model model) {
        List<ControllerUrl> urls = controllerUrlReader.read();
        Map<String, String> locks = menuAuthService.lockMap();
        Map<String, Integer> counts = menuAuthService.userCountByUrl();

        // 컨트롤러별로 묶기
        Map<String, List<UrlRow>> grouped = new TreeMap<>();
        for (ControllerUrl c : urls) {
            boolean locked = locks.containsKey(c.getUrl());
            String cover = locked ? null : menuAuthService.findLock(c.getUrl());
            grouped.computeIfAbsent(c.getController(), k -> new ArrayList<>()).add(new UrlRow(
                    c.getUrl(), c.getMethods(), c.getHandlers(), c.isPage(), locked, cover,
                    locked ? locks.get(c.getUrl()) : "", counts.getOrDefault(c.getUrl(), 0)));
        }

        List<WebUser> users = authService.users();
        model.addAttribute("grouped", grouped);
        model.addAttribute("urlCount", urls.size());
        model.addAttribute("locks", locks);
        model.addAttribute("userCounts", counts);
        model.addAttribute("orphanLocks", menuAuthService.orphanLocks(urls));
        model.addAttribute("users", users);

        if (userId != null && !userId.isBlank()) {
            WebUser selected = users.stream().filter(u -> u.getUserId().equals(userId)).findFirst().orElse(null);
            if (selected != null) {
                model.addAttribute("selected", selected);
                model.addAttribute("selectedUrls", menuAuthService.userUrls(selected.getUserId()));
            }
        }
        return "thymeleaf/auth/adminMenus";
    }

    /** 잠그기(locked=true, 이미 잠겨 있으면 이름 변경) / 잠금 해제(locked=false) */
    @PostMapping("/admin/menus/lock")
    public String lock(@RequestParam String url, @RequestParam(required = false) String menuName,
                       @RequestParam boolean locked, @RequestParam(required = false) String userId,
                       HttpSession session, RedirectAttributes ra) {
        try {
            if (locked) {
                menuAuthService.lock(url, menuName, admin(session));
                ra.addFlashAttribute("message", "'" + label(menuName, url) + "' 를 잠갔습니다. 사용할 사람에게 권한을 주세요.");
            } else {
                menuAuthService.unlock(url, admin(session));
                ra.addFlashAttribute("message", "'" + url + "' 잠금을 풀었습니다. 이제 누구나 사용할 수 있습니다.");
            }
        } catch (IllegalArgumentException e) {
            ra.addFlashAttribute("error", e.getMessage());
        }
        return back(userId);
    }

    @PostMapping("/admin/menus/grants")
    public String grants(@RequestParam String userId,
                         @RequestParam(name = "urls", required = false) List<String> urls,
                         HttpSession session, RedirectAttributes ra) {
        boolean exists = authService.users().stream().anyMatch(u -> u.getUserId().equals(userId));
        if (!exists) {
            ra.addFlashAttribute("error", "없는 사용자입니다.");
            return back(null);
        }
        menuAuthService.saveUserGrants(userId, urls, admin(session));
        ra.addFlashAttribute("message", userId + " 의 메뉴 권한을 저장했습니다.");
        return back(userId);
    }

    private static String back(String userId) {
        return userId == null || userId.isBlank()
                ? "redirect:/admin/menus"
                : "redirect:/admin/menus?userId=" + URLEncoder.encode(userId, StandardCharsets.UTF_8);
    }

    private static String label(String name, String url) {
        return name == null || name.isBlank() ? url : name;
    }

    private static String admin(HttpSession session) {
        return ((LoginUser) session.getAttribute(LoginUser.SESSION_KEY)).getUserId();
    }
}
