package com.kyhslam.auth.menu;

import com.kyhslam.auth.AuthService;
import com.kyhslam.auth.LoginUser;
import com.kyhslam.auth.WebConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.stereotype.Controller;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseBody;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import org.thymeleaf.spring6.SpringTemplateEngine;
import org.thymeleaf.spring6.templateresolver.SpringResourceTemplateResolver;
import org.thymeleaf.spring6.view.ThymeleafViewResolver;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** 메뉴 미리보기 : 첫 화면만 열리고 API·하위 경로는 계속 막히는지 (DB 없이 실행) */
@SpringJUnitWebConfig(MenuPreviewTest.Config.class)
class MenuPreviewTest {

    private static final String SIDEBAR = "thymeleaf/fragments/newSideBar :: newSideBarFragment";

    @Controller
    static class PvController {
        @GetMapping("/pv/on") public String on() { return SIDEBAR; }
        @GetMapping("/pv/free") public String free() { return SIDEBAR; }
        @GetMapping("/pv/off") public String off() { return SIDEBAR; }
        @GetMapping("/pv/on/sub") public String sub() { return SIDEBAR; }
        @PostMapping("/pv/on/search") @ResponseBody public String search() { return "DATA"; }
        @GetMapping("/pv/data") @ResponseBody public String data() { return "DATA"; }
        @GetMapping("/pv/open") @ResponseBody public String open() { return "OPEN"; }
    }

    @Configuration
    @EnableWebMvc
    @Import({WebConfig.class, ControllerUrlReader.class, MenuAdminController.class, PvController.class})
    static class Config {
        @Bean MenuAuthRepository repository() { return mock(MenuAuthRepository.class); }
        @Bean AuthService authService() { return mock(AuthService.class); }
        @Bean MenuAuthService menuAuthService(MenuAuthRepository r) { return new MenuAuthService(r); }   // 템플릿에서 @menuAuthService 로 부르므로 이름 고정
        @Bean ThymeleafViewResolver viewResolver(ApplicationContext ctx) {
            SpringResourceTemplateResolver tr = new SpringResourceTemplateResolver();
            tr.setApplicationContext(ctx);
            tr.setPrefix("classpath:/templates/");
            tr.setSuffix(".html");
            tr.setCharacterEncoding("UTF-8");
            SpringTemplateEngine engine = new SpringTemplateEngine();
            engine.setTemplateResolver(tr);
            ThymeleafViewResolver vr = new ThymeleafViewResolver();
            vr.setTemplateEngine(engine);
            vr.setCharacterEncoding("UTF-8");
            return vr;
        }
    }

    @Autowired WebApplicationContext wac;
    @Autowired MenuAuthRepository repository;
    @Autowired MenuAuthService service;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        reset(repository);
        Map<String, String> locks = new LinkedHashMap<>();
        locks.put("/pv/data", "데이터");
        locks.put("/pv/off", "차단 메뉴");
        locks.put("/pv/on", "미리보기 메뉴");
        when(repository.findLocks()).thenReturn(locks);
        when(repository.findPreviewUrls()).thenReturn(List.of("/pv/on", "/pv/data"));
        when(repository.findUserUrls("granted")).thenReturn(List.of("/pv/on"));
        service.unlock("/none", "test");     // 캐시 다시 읽기
        mvc = MockMvcBuilders.webAppContextSetup(wac).build();
    }

    private static LoginUser user(String id, String role) { return new LoginUser(id, id, role, false); }

    @Test
    void 비로그인도_미리보기_첫화면은_열린다() throws Exception {
        mvc.perform(get("/pv/on").accept("text/html"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(content().string(containsString("data-preview-now=\"/pv/on\"")))
                .andExpect(content().string(containsString("data-preview-name=\"미리보기 메뉴\"")));
    }

    @Test
    void 권한없는_로그인_사용자도_미리보기로_열린다() throws Exception {
        mvc.perform(get("/pv/on").accept("text/html").sessionAttr(LoginUser.SESSION_KEY, user("nobody", "USER")))
                .andExpect(status().isOk()).andExpect(content().string(containsString("data-preview-now=\"/pv/on\"")));
    }

    @Test
    void 권한있는_사용자는_미리보기가_아니다() throws Exception {
        mvc.perform(get("/pv/on").accept("text/html").sessionAttr(LoginUser.SESSION_KEY, user("granted", "USER")))
                .andExpect(status().isOk()).andExpect(content().string(not(containsString("data-preview-now=\""))));
        mvc.perform(post("/pv/on/search").sessionAttr(LoginUser.SESSION_KEY, user("granted", "USER")))
                .andExpect(status().isOk()).andExpect(content().string("DATA"));
    }

    @Test
    void 하위경로_API_쿼리스트링은_계속_막힌다() throws Exception {
        mvc.perform(post("/pv/on/search")).andExpect(status().isUnauthorized()).andExpect(header().string("X-Menu-Denied", "1"));
        mvc.perform(post("/pv/on/search").sessionAttr(LoginUser.SESSION_KEY, user("nobody", "USER")))
                .andExpect(status().isForbidden()).andExpect(header().string("X-Menu-Denied", "1"));
        mvc.perform(get("/pv/on/sub").accept("text/html")).andExpect(status().is3xxRedirection());
        mvc.perform(get("/pv/on?hogi=1").accept("text/html")).andExpect(status().is3xxRedirection());
        mvc.perform(get("/pv/on").accept("application/json")).andExpect(status().isUnauthorized());
    }

    @Test
    void 미리보기_화면에서_부른_공용_API는_막히고_다른_화면은_그대로다() throws Exception {
        String from = "http://localhost:8070/pv/on";
        mvc.perform(get("/pv/open").header("Referer", from)).andExpect(status().isUnauthorized()).andExpect(header().string("X-Menu-Denied", "1"));
        mvc.perform(get("/pv/open").header("Referer", from + "?a=1")).andExpect(status().isUnauthorized());
        mvc.perform(get("/pv/open").header("Referer", from).sessionAttr(LoginUser.SESSION_KEY, user("nobody", "USER"))).andExpect(status().isForbidden());
        mvc.perform(get("/pv/open").header("Referer", from).sessionAttr(LoginUser.SESSION_KEY, user("granted", "USER"))).andExpect(content().string("OPEN"));
        mvc.perform(get("/pv/open").header("Referer", from).sessionAttr(LoginUser.SESSION_KEY, user("admin", "ADMIN"))).andExpect(content().string("OPEN"));
        mvc.perform(get("/pv/open").header("Referer", "http://localhost:8070/other")).andExpect(content().string("OPEN"));
        mvc.perform(get("/pv/free").accept("text/html").header("Referer", from)).andExpect(status().isOk());
    }

    @Test
    void 데이터를_바로_돌려주는_URL은_켜져_있어도_막힌다() throws Exception {
        mvc.perform(get("/pv/data").accept("text/html")).andExpect(status().is3xxRedirection());
    }

    @Test
    void 미리보기를_끈_메뉴는_지금처럼_로그인으로() throws Exception {
        mvc.perform(get("/pv/off").accept("text/html")).andExpect(redirectedUrl("/login?redirect=%2Fpv%2Foff"));
        mvc.perform(get("/pv/open")).andExpect(content().string("OPEN"));
    }

    @Test
    void 컬럼이_없어도_잠금은_유지되고_미리보기만_꺼진다() throws Exception {
        when(repository.findPreviewUrls()).thenThrow(new IllegalStateException("Invalid column name 'PREVIEW_YN'"));
        service.unlock("/none", "test");
        mvc.perform(get("/pv/on").accept("text/html")).andExpect(status().is3xxRedirection());
        mvc.perform(get("/pv/open")).andExpect(status().isOk());
    }

    @Test
    void 관리화면_표시와_설정() throws Exception {
        LoginUser admin = user("admin", "ADMIN");
        mvc.perform(get("/admin/menus").accept("text/html").sessionAttr(LoginUser.SESSION_KEY, admin))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("미리보기 끄기")))
                .andExpect(content().string(containsString("미리보기 켜기")))
                .andExpect(content().string(containsString("⚠ 안 잠긴 API 1개")));
        when(repository.updatePreview(any(), org.mockito.ArgumentMatchers.anyBoolean())).thenReturn(1);
        mvc.perform(post("/admin/menus/preview").param("url", "/pv/off").param("preview", "true").sessionAttr(LoginUser.SESSION_KEY, admin))
                .andExpect(flash().attributeExists("message"));
        mvc.perform(post("/admin/menus/preview").param("url", "/pv/data").param("preview", "true").sessionAttr(LoginUser.SESSION_KEY, admin))
                .andExpect(flash().attributeExists("error"));
        assertThrows(IllegalArgumentException.class, () -> service.setPreview(null, true, "admin"));
    }
}
