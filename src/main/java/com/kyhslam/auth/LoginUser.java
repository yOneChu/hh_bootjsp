package com.kyhslam.auth;

import lombok.Value;

import java.io.Serializable;

/**
 * 세션에 담는 로그인 사용자 정보 (session 속성명: {@link #SESSION_KEY})
 * 비밀번호 해시 등 민감 정보는 넣지 않는다.
 * 템플릿에서는 ${session.loginUser.userName} 처럼 쓴다.
 */
@Value
public class LoginUser implements Serializable {

    public static final String SESSION_KEY = "loginUser";

    String userId;
    String userName;
    String role;
    boolean pwChangeRequired;

    public boolean isAdmin() {
        return "ADMIN".equals(role);
    }

    public LoginUser withPwChanged() {
        return new LoginUser(userId, userName, role, false);
    }
}
