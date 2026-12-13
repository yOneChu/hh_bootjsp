package com.kyhslam.auth.menu;

import lombok.Value;

/** 컨트롤러에 등록된 URL 한 개 (같은 URL 의 GET/POST 는 하나로 합침) */
@Value
public class ControllerUrl {
    String url;          // 경로
    String methods;      // GET, POST ...
    String controller;   // 컨트롤러 클래스명 (예: GongsaExtractController)
    String handlers;     // 메서드명 (예: gongsaExtract)
    boolean page;        // true: 화면(템플릿 반환), false: API(@ResponseBody, ResponseEntity, 다운로드 등)
}
