package com.kyhslam.auth.menu;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.http.HttpEntity;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.ResponseBody;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * 컨트롤러에 등록된 URL 목록 (Spring 이 실행 중에 알고 있는 @GetMapping/@PostMapping 등)
 * 메뉴 권한 관리 화면이 이 목록에서 잠글 URL 을 고른다 — 사이드바와 무관하므로 사이드바를 바꿔도 영향 없음.
 *  - 경로 변수({id})나 와일드카드(*)가 들어간 URL 은 목록에서 뺀다 (필요하면 앞부분 경로를 직접 입력해서 잠금)
 *  - 로그인/관리 화면 등 잠그면 안 되는 경로도 뺀다
 */
@Component
public class ControllerUrlReader {

    private final RequestMappingHandlerMapping handlerMapping;

    public ControllerUrlReader(@Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping handlerMapping) {
        this.handlerMapping = handlerMapping;
    }

    public List<ControllerUrl> read() {
        Map<String, Acc> byUrl = new TreeMap<>();
        for (Map.Entry<RequestMappingInfo, HandlerMethod> e : handlerMapping.getHandlerMethods().entrySet()) {
            HandlerMethod hm = e.getValue();
            Set<RequestMethod> methods = e.getKey().getMethodsCondition().getMethods();
            for (String pattern : e.getKey().getPatternValues()) {
                String url = MenuAuthService.normalize(pattern);
                if (url == null || url.contains("{") || url.contains("*") || !MenuAuthService.isLockable(url)) continue;
                if (hm.getBeanType().getName().startsWith("org.springframework")) continue;   // /error 등

                Acc a = byUrl.computeIfAbsent(url, k -> new Acc());
                a.controllers.add(hm.getBeanType().getSimpleName());
                a.handlers.add(hm.getMethod().getName());
                if (methods.isEmpty()) a.methods.add("ALL");
                else methods.forEach(m -> a.methods.add(m.name()));
                if (isPage(hm)) a.page = true;
            }
        }

        List<ControllerUrl> list = new ArrayList<>(byUrl.size());
        byUrl.forEach((url, a) -> list.add(new ControllerUrl(
                url, String.join(", ", a.methods), String.join(", ", a.controllers), String.join(", ", a.handlers), a.page)));
        list.sort(Comparator.comparing(ControllerUrl::getController).thenComparing(ControllerUrl::getUrl));
        return list;
    }

    /** 화면 요청인지: @ResponseBody(@RestController 포함)·ResponseEntity·void(직접 응답 작성)가 아니면 화면 */
    private static boolean isPage(HandlerMethod hm) {
        if (AnnotatedElementUtils.hasAnnotation(hm.getMethod(), ResponseBody.class)) return false;
        if (AnnotatedElementUtils.hasAnnotation(hm.getBeanType(), ResponseBody.class)) return false;
        Class<?> rt = hm.getMethod().getReturnType();
        return rt != void.class && !HttpEntity.class.isAssignableFrom(rt);
    }

    private static final class Acc {
        final Set<String> methods = new LinkedHashSet<>();
        final Set<String> controllers = new LinkedHashSet<>();
        final Set<String> handlers = new LinkedHashSet<>();
        boolean page;
    }
}
