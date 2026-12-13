package com.kyhslam.auth;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    /** 연속 실패 허용 횟수 — 이 횟수에 도달하면 관리자가 잠금 해제/초기화해야 한다 */
    public static final int MAX_FAIL_COUNT = 5;
    public static final int MIN_PASSWORD_LENGTH = 8;

    private static final Pattern USER_ID_PATTERN = Pattern.compile("^[A-Za-z0-9._-]{2,50}$");

    /** 없는 ID 로 로그인할 때도 해시 계산을 해서 응답 시간으로 ID 존재 여부가 드러나지 않게 한다 */
    private static final String DUMMY_HASH = PasswordHasher.hash("dummy-password-for-timing");

    private final AuthRepository authRepository;

    public enum Result {
        SUCCESS, BAD_CREDENTIALS, LOCKED, DISABLED
    }

    public record LoginResult(Result result, LoginUser user, int remainingTries) {}

    public LoginResult login(String userId, String rawPassword, String clientIp) {
        String id = userId == null ? "" : userId.trim();
        Optional<WebUser> found = id.isEmpty() ? Optional.empty() : authRepository.findById(id);

        if (found.isEmpty()) {
            PasswordHasher.matches(rawPassword, DUMMY_HASH);
            authRepository.insertLog(id, clientIp, "NO_USER");
            return new LoginResult(Result.BAD_CREDENTIALS, null, -1);
        }

        WebUser u = found.get();
        if (!u.isEnabled()) {
            authRepository.insertLog(id, clientIp, "DISABLED");
            return new LoginResult(Result.DISABLED, null, 0);
        }
        if (u.isLocked()) {
            authRepository.insertLog(id, clientIp, "LOCKED");
            return new LoginResult(Result.LOCKED, null, 0);
        }
        if (!PasswordHasher.matches(rawPassword, u.getPasswordHash())) {
            int fails = authRepository.increaseFailCount(id);
            authRepository.insertLog(id, clientIp, "BAD_PASSWORD");
            if (fails >= MAX_FAIL_COUNT) return new LoginResult(Result.LOCKED, null, 0);
            return new LoginResult(Result.BAD_CREDENTIALS, null, MAX_FAIL_COUNT - fails);
        }

        authRepository.onLoginSuccess(id);
        authRepository.insertLog(id, clientIp, "SUCCESS");
        LoginUser user = new LoginUser(u.getUserId(), u.getUserName(), u.getRole(), "Y".equals(u.getPwChangeYn()));
        return new LoginResult(Result.SUCCESS, user, MAX_FAIL_COUNT);
    }

    public void logout(LoginUser user, String clientIp) {
        if (user != null) authRepository.insertLog(user.getUserId(), clientIp, "LOGOUT");
    }

    /**
     * 본인 비밀번호 변경
     * @return 오류 메시지 (성공이면 null)
     */
    public String changePassword(String userId, String currentPw, String newPw, String newPwConfirm) {
        WebUser u = authRepository.findById(userId).orElse(null);
        if (u == null) return "사용자 정보를 찾을 수 없습니다.";
        if (!PasswordHasher.matches(currentPw, u.getPasswordHash())) return "현재 비밀번호가 올바르지 않습니다.";
        if (newPw == null || !newPw.equals(newPwConfirm)) return "새 비밀번호와 확인 값이 서로 다릅니다.";
        String policy = checkPolicy(userId, newPw);
        if (policy != null) return policy;
        if (PasswordHasher.matches(newPw, u.getPasswordHash())) return "현재 비밀번호와 다른 비밀번호를 사용해 주세요.";

        authRepository.changePassword(userId, PasswordHasher.hash(newPw));
        return null;
    }

    /** 비밀번호 규칙: 8자 이상, 영문+숫자 포함, ID 와 같으면 안 됨 */
    public String checkPolicy(String userId, String pw) {
        if (pw == null || pw.length() < MIN_PASSWORD_LENGTH) return "비밀번호는 " + MIN_PASSWORD_LENGTH + "자 이상이어야 합니다.";
        if (pw.length() > 100) return "비밀번호가 너무 깁니다.";
        if (!pw.matches(".*[A-Za-z].*") || !pw.matches(".*[0-9].*")) return "비밀번호에는 영문과 숫자가 모두 들어가야 합니다.";
        if (pw.equalsIgnoreCase(userId)) return "사번과 같은 비밀번호는 사용할 수 없습니다.";
        return null;
    }

    // ───────────── 관리자 기능 ─────────────

    public List<WebUser> users() {
        return authRepository.findAll();
    }

    public List<Map<String, Object>> recentLogs() {
        return authRepository.recentLogs(100);
    }

    /** 사용자 등록 — 임시 비밀번호를 만들어 돌려준다 (화면에 한 번만 보여줌) */
    public String createUser(String userId, String userName, String role, String adminId) {
        String id = userId == null ? "" : userId.trim();
        String name = userName == null ? "" : userName.trim();
        if (!USER_ID_PATTERN.matcher(id).matches()) throw new IllegalArgumentException("ID 는 영문/숫자/._- 2~50자로 입력하세요.");
        if (name.isEmpty() || name.length() > 100) throw new IllegalArgumentException("이름을 입력하세요.");
        if (authRepository.exists(id)) throw new IllegalArgumentException("이미 등록된 ID 입니다: " + id);

        String tempPw = PasswordHasher.randomPassword(10);
        authRepository.insert(id, name, PasswordHasher.hash(tempPw), normalizeRole(role), adminId);
        log.info("[AUTH] 사용자 등록 {} ({}) by {}", id, name, adminId);
        return tempPw;
    }

    public String resetPassword(String userId, String adminId) {
        requireUser(userId);
        String tempPw = PasswordHasher.randomPassword(10);
        authRepository.resetPassword(userId, PasswordHasher.hash(tempPw));
        log.info("[AUTH] 비밀번호 초기화 {} by {}", userId, adminId);
        return tempPw;
    }

    public void setUse(String userId, boolean use, String adminId) {
        requireUser(userId);
        if (!use && userId.equals(adminId)) throw new IllegalArgumentException("본인 계정은 사용 중지할 수 없습니다.");
        authRepository.updateUse(userId, use);
        log.info("[AUTH] 사용여부 {} -> {} by {}", userId, use, adminId);
    }

    public void setRole(String userId, String role, String adminId) {
        requireUser(userId);
        if (userId.equals(adminId)) throw new IllegalArgumentException("본인 권한은 변경할 수 없습니다.");
        authRepository.updateRole(userId, normalizeRole(role));
        log.info("[AUTH] 권한 {} -> {} by {}", userId, role, adminId);
    }

    public void unlock(String userId, String adminId) {
        requireUser(userId);
        authRepository.unlock(userId);
        log.info("[AUTH] 잠금 해제 {} by {}", userId, adminId);
    }

    private void requireUser(String userId) {
        if (userId == null || !authRepository.exists(userId)) throw new IllegalArgumentException("없는 사용자입니다.");
    }

    private static String normalizeRole(String role) {
        return "ADMIN".equals(role) ? "ADMIN" : "USER";
    }
}
