package com.kyhslam.lae;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/lae")
public class LaeExtractController {

    private static final Logger log = LoggerFactory.getLogger(LaeExtractController.class);

    private final LaeExtractService service;

    public LaeExtractController(LaeExtractService service) {
        this.service = service;
    }

    /**
     * DWG 업로드 -> JSON
     * curl -F "files=@210330L005_0A_(NO.1)_E.dwg" -F "files=@210330L005_0A_(NO.1)_H.dwg" http://서버:포트/api/lae/extract
     * mode=lae (기본) : LAE 레이아웃 도면 - 파일명 규칙 검사 + 값 추출 + 형상
     * mode=geom      : 일반 도면 - 파일명 무관, 형상만
     */
    @PostMapping("/extract")
    public ResponseEntity<Map<String, Object>> extract(@RequestParam("files") List<MultipartFile> files,
                                                       @RequestParam(value = "mode", defaultValue = "lae") String mode) throws Exception {
        return ResponseEntity.ok(service.extract(files, LaeExtractService.Mode.of(mode)));
    }

    /** 화면에서 원인을 바로 보여줄 수 있도록 오류도 JSON 으로 돌려준다 */
    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> serverError(Exception e) {
        log.error("LAE 추출 실패", e);
        String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of("success", false, "message", msg));
    }
}
