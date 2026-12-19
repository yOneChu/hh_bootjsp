package com.kyhslam.auth.menu;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** WEB_MENU_LOCK (잠금 메뉴), WEB_USER_MENU (사용자별 허용 메뉴) */
@Repository
@RequiredArgsConstructor
public class MenuAuthRepository {

    private final JdbcTemplate jdbcTemplate;

    /** 잠금 URL -> 메뉴명 */
    public Map<String, String> findLocks() {
        Map<String, String> map = new LinkedHashMap<>();
        jdbcTemplate.query("SELECT URL, MENU_NAME FROM dbo.WEB_MENU_LOCK ORDER BY URL",
                rs -> { map.put(rs.getString("URL"), rs.getString("MENU_NAME")); });
        return map;
    }

    /** 미리보기를 켠 잠금 URL */
    public List<String> findPreviewUrls() {
        return jdbcTemplate.queryForList("SELECT URL FROM dbo.WEB_MENU_LOCK WHERE PREVIEW_YN = 'Y'", String.class);
    }

    /** @return 바뀐 행 수 (잠기지 않은 URL 이면 0) */
    public int updatePreview(String url, boolean preview) {
        return jdbcTemplate.update("UPDATE dbo.WEB_MENU_LOCK SET PREVIEW_YN = ? WHERE URL = ?", preview ? "Y" : "N", url);
    }

    /** 잠금 등록 — 이미 있으면 이름만 변경 */
    public void upsertLock(String url, String menuName, String by) {
        jdbcTemplate.update("""
                IF EXISTS (SELECT 1 FROM dbo.WEB_MENU_LOCK WHERE URL = ?)
                    UPDATE dbo.WEB_MENU_LOCK SET MENU_NAME = ? WHERE URL = ?
                ELSE
                    INSERT INTO dbo.WEB_MENU_LOCK (URL, MENU_NAME, CREATED_BY) VALUES (?, ?, ?)
                """, url, menuName, url, url, menuName, by);
    }

    public void deleteLock(String url) {
        jdbcTemplate.update("DELETE FROM dbo.WEB_MENU_LOCK WHERE URL = ?", url);
    }

    public List<String> findUserUrls(String userId) {
        return jdbcTemplate.queryForList("SELECT URL FROM dbo.WEB_USER_MENU WHERE USER_ID = ?", String.class, userId);
    }

    public void deleteUserUrl(String userId, String url) {
        jdbcTemplate.update("DELETE FROM dbo.WEB_USER_MENU WHERE USER_ID = ? AND URL = ?", userId, url);
    }

    public void insertUserUrl(String userId, String url, String by) {
        jdbcTemplate.update("""
                IF NOT EXISTS (SELECT 1 FROM dbo.WEB_USER_MENU WHERE USER_ID = ? AND URL = ?)
                    INSERT INTO dbo.WEB_USER_MENU (USER_ID, URL, GRANTED_BY) VALUES (?, ?, ?)
                """, userId, url, userId, url, by);
    }

    /** URL 별 허용 사용자 수 */
    public Map<String, Integer> countUsersByUrl() {
        Map<String, Integer> map = new HashMap<>();
        jdbcTemplate.query("SELECT URL, COUNT(*) AS CNT FROM dbo.WEB_USER_MENU GROUP BY URL",
                rs -> { map.put(rs.getString("URL"), rs.getInt("CNT")); });
        return map;
    }
}
