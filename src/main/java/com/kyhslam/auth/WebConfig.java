package com.kyhslam.auth;

import com.kyhslam.auth.menu.MenuAuthService;
import com.kyhslam.auth.menu.MenuPermissionInterceptor;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * 인터셉터 등록
 *
 * 1) 메뉴 권한 (MenuPermissionInterceptor, 모든 요청)
 *    잠글 메뉴와 사용자별 허용은 화면(/admin/menus)에서 관리한다 — 코드 수정 불필요.
 *    잠긴 URL 은 하위 경로까지 막히므로 화면과 그 화면 API 를 같이 막으려면
 *    공통 접두 경로로 잠그면 된다. 예) /extract/gongsa → /extract/gongsa/search, /download ...
 *
 * 2) 로그인만 필요 (LoginCheckInterceptor, LOGIN_PATHS) — 내 계정 화면
 * 3) 관리자 전용 (/admin/**)
 */
@Configuration
@RequiredArgsConstructor
public class WebConfig implements WebMvcConfigurer {

    private final MenuAuthService menuAuthService;

    public static final String[] LOGIN_PATHS = {
            "/account/**",
    };

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new MenuPermissionInterceptor(menuAuthService))
                .addPathPatterns("/**")
                .excludePathPatterns("/resources/**", "/login", "/logout", "/account/**", "/admin/**",
                        "/access-denied", "/error", "/favicon.ico")
                .order(1);

        registry.addInterceptor(new LoginCheckInterceptor(false))
                .addPathPatterns(LOGIN_PATHS)
                .order(2);

        registry.addInterceptor(new LoginCheckInterceptor(true))
                .addPathPatterns("/admin/**")
                .order(3);
    }
}
