package com.kyhslam.lae;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** LAE 도면 추출 테스트 화면 */
@Controller
public class LaePageController {

    @GetMapping("/lae/cadExtract")
    public String cadExtract() {
        return "thymeleaf/lae/cadExtract";
    }
}
