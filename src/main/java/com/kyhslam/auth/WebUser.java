package com.kyhslam.auth;

import lombok.Data;

import java.time.LocalDateTime;

/** WEB_USER 테이블 한 행 */
@Data
public class WebUser {
    private String userId;
    private String userName;
    private String passwordHash;
    private String role;
    private String useYn;
    private String pwChangeYn;
    private int failCount;
    private LocalDateTime lastLoginAt;
    private LocalDateTime pwChangedAt;
    private LocalDateTime createdAt;
    private String createdBy;

    public boolean isLocked() {
        return failCount >= AuthService.MAX_FAIL_COUNT;
    }

    public boolean isEnabled() {
        return "Y".equals(useYn);
    }
}
