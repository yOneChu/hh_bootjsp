package com.kyhslam.auth;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.BeanPropertyRowMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 로그인 테이블 접근 (WEB_USER, WEB_USER_LOGIN_LOG)
 * DB 는 application.properties 의 spring.datasource (= VaultDBConnection 과 같은 PLMPRDIF) 를 쓴다.
 */
@Repository
@RequiredArgsConstructor
public class AuthRepository {

    private final JdbcTemplate jdbcTemplate;

    private static final BeanPropertyRowMapper<WebUser> USER_MAPPER = new BeanPropertyRowMapper<>(WebUser.class);

    private static final String USER_COLUMNS = """
            USER_ID, USER_NAME, PASSWORD_HASH, ROLE, USE_YN, PW_CHANGE_YN, FAIL_COUNT,
            LAST_LOGIN_AT, PW_CHANGED_AT, CREATED_AT, CREATED_BY
            """;

    public Optional<WebUser> findById(String userId) {
        List<WebUser> list = jdbcTemplate.query(
                "SELECT " + USER_COLUMNS + " FROM dbo.WEB_USER WHERE USER_ID = ?", USER_MAPPER, userId);
        return list.stream().findFirst();
    }

    public List<WebUser> findAll() {
        return jdbcTemplate.query(
                "SELECT " + USER_COLUMNS + " FROM dbo.WEB_USER ORDER BY ROLE, USER_ID", USER_MAPPER);
    }

    public boolean exists(String userId) {
        Integer cnt = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM dbo.WEB_USER WHERE USER_ID = ?", Integer.class, userId);
        return cnt != null && cnt > 0;
    }

    public void insert(String userId, String userName, String passwordHash, String role, String createdBy) {
        jdbcTemplate.update("""
                INSERT INTO dbo.WEB_USER (USER_ID, USER_NAME, PASSWORD_HASH, ROLE, USE_YN, PW_CHANGE_YN, FAIL_COUNT, CREATED_BY)
                VALUES (?, ?, ?, ?, 'Y', 'Y', 0, ?)
                """, userId, userName, passwordHash, role, createdBy);
    }

    public void onLoginSuccess(String userId) {
        jdbcTemplate.update("UPDATE dbo.WEB_USER SET FAIL_COUNT = 0, LAST_LOGIN_AT = SYSDATETIME() WHERE USER_ID = ?", userId);
    }

    /** 실패 횟수 +1 후 현재 값 반환 */
    public int increaseFailCount(String userId) {
        jdbcTemplate.update("UPDATE dbo.WEB_USER SET FAIL_COUNT = FAIL_COUNT + 1 WHERE USER_ID = ?", userId);
        Integer cnt = jdbcTemplate.queryForObject("SELECT FAIL_COUNT FROM dbo.WEB_USER WHERE USER_ID = ?", Integer.class, userId);
        return cnt == null ? 0 : cnt;
    }

    /** 본인 비밀번호 변경 (변경 강제 해제) */
    public void changePassword(String userId, String passwordHash) {
        jdbcTemplate.update("""
                UPDATE dbo.WEB_USER
                   SET PASSWORD_HASH = ?, PW_CHANGE_YN = 'N', PW_CHANGED_AT = SYSDATETIME(), UPDATED_AT = SYSDATETIME()
                 WHERE USER_ID = ?
                """, passwordHash, userId);
    }

    /** 관리자 초기화 (임시 비밀번호 + 다음 로그인 때 변경 강제 + 잠금 해제) */
    public void resetPassword(String userId, String passwordHash) {
        jdbcTemplate.update("""
                UPDATE dbo.WEB_USER
                   SET PASSWORD_HASH = ?, PW_CHANGE_YN = 'Y', FAIL_COUNT = 0, UPDATED_AT = SYSDATETIME()
                 WHERE USER_ID = ?
                """, passwordHash, userId);
    }

    public void updateUse(String userId, boolean use) {
        jdbcTemplate.update("UPDATE dbo.WEB_USER SET USE_YN = ?, UPDATED_AT = SYSDATETIME() WHERE USER_ID = ?",
                use ? "Y" : "N", userId);
    }

    public void updateRole(String userId, String role) {
        jdbcTemplate.update("UPDATE dbo.WEB_USER SET ROLE = ?, UPDATED_AT = SYSDATETIME() WHERE USER_ID = ?", role, userId);
    }

    public void unlock(String userId) {
        jdbcTemplate.update("UPDATE dbo.WEB_USER SET FAIL_COUNT = 0, UPDATED_AT = SYSDATETIME() WHERE USER_ID = ?", userId);
    }

    public void insertLog(String userId, String clientIp, String result) {
        String id = userId == null ? "" : (userId.length() > 50 ? userId.substring(0, 50) : userId);
        jdbcTemplate.update("INSERT INTO dbo.WEB_USER_LOGIN_LOG (USER_ID, CLIENT_IP, RESULT) VALUES (?, ?, ?)",
                id, clientIp, result);
    }

    public List<Map<String, Object>> recentLogs(int limit) {
        return jdbcTemplate.queryForList("""
                SELECT TOP (?) CONVERT(VARCHAR(19), L.LOGIN_AT, 120) AS LOGIN_AT, L.USER_ID, U.USER_NAME, L.CLIENT_IP, L.RESULT
                  FROM dbo.WEB_USER_LOGIN_LOG L
                  LEFT JOIN dbo.WEB_USER U ON U.USER_ID = L.USER_ID
                 ORDER BY L.LOG_SEQ DESC
                """, limit);
    }
}
