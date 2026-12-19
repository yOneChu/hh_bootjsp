-- =====================================================================
-- 로그인 관리 테이블 (PLMPRDIF, SQL Server)
--   실행: sqlcmd -S 10.225.80.35,1433 -U SA -d PLMPRDIF -i auth_schema.sql
--   여러 번 실행해도 안전하도록 존재 여부를 확인한다.
-- =====================================================================

-- 사용자 계정
IF OBJECT_ID('dbo.WEB_USER', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.WEB_USER (
        USER_ID          NVARCHAR(50)  NOT NULL,              -- 로그인 ID (사번)
        USER_NAME        NVARCHAR(100) NOT NULL,              -- 이름
        PASSWORD_HASH    VARCHAR(200)  NOT NULL,              -- pbkdf2$반복횟수$salt$hash (평문 저장 금지)
        ROLE             VARCHAR(20)   NOT NULL CONSTRAINT DF_WEB_USER_ROLE DEFAULT 'USER',   -- USER / ADMIN
        USE_YN           CHAR(1)       NOT NULL CONSTRAINT DF_WEB_USER_USE  DEFAULT 'Y',      -- N 이면 로그인 불가
        PW_CHANGE_YN     CHAR(1)       NOT NULL CONSTRAINT DF_WEB_USER_PWCH DEFAULT 'Y',      -- Y 이면 로그인 직후 비밀번호 변경 강제
        FAIL_COUNT       INT           NOT NULL CONSTRAINT DF_WEB_USER_FAIL DEFAULT 0,        -- 연속 실패 횟수 (5회 이상이면 잠금)
        LAST_LOGIN_AT    DATETIME2(0)  NULL,
        PW_CHANGED_AT    DATETIME2(0)  NULL,
        CREATED_AT       DATETIME2(0)  NOT NULL CONSTRAINT DF_WEB_USER_CRT  DEFAULT SYSDATETIME(),
        CREATED_BY       NVARCHAR(50)  NULL,
        UPDATED_AT       DATETIME2(0)  NULL,
        CONSTRAINT PK_WEB_USER PRIMARY KEY (USER_ID),
        CONSTRAINT CK_WEB_USER_ROLE CHECK (ROLE IN ('USER', 'ADMIN')),
        CONSTRAINT CK_WEB_USER_USE  CHECK (USE_YN IN ('Y', 'N')),
        CONSTRAINT CK_WEB_USER_PWCH CHECK (PW_CHANGE_YN IN ('Y', 'N'))
    );
END
GO

-- 로그인 이력
IF OBJECT_ID('dbo.WEB_USER_LOGIN_LOG', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.WEB_USER_LOGIN_LOG (
        LOG_SEQ     BIGINT IDENTITY(1,1) NOT NULL,
        USER_ID     NVARCHAR(50)  NOT NULL,                   -- 입력한 ID (없는 ID 도 기록)
        LOGIN_AT    DATETIME2(0)  NOT NULL CONSTRAINT DF_WEB_USER_LOG_AT DEFAULT SYSDATETIME(),
        CLIENT_IP   VARCHAR(45)   NULL,
        RESULT      VARCHAR(20)   NOT NULL,                   -- SUCCESS / BAD_PASSWORD / NO_USER / LOCKED / DISABLED / LOGOUT
        CONSTRAINT PK_WEB_USER_LOGIN_LOG PRIMARY KEY (LOG_SEQ)
    );
    CREATE INDEX IX_WEB_USER_LOGIN_LOG_USER ON dbo.WEB_USER_LOGIN_LOG (USER_ID, LOGIN_AT DESC);
END
GO

-- =====================================================================
-- 메뉴 권한 (사용자 한 명씩 부여)
--   WEB_MENU_LOCK 에 등록된 URL 만 잠긴다 (등록 안 된 메뉴는 지금처럼 누구나 사용)
--   잠긴 URL 은 그 하위 경로까지 막는다: /extract/gongsa -> /extract/gongsa/search 등
--   ADMIN 권한은 모든 메뉴 사용 가능
-- =====================================================================
IF OBJECT_ID('dbo.WEB_MENU_LOCK', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.WEB_MENU_LOCK (
        URL         NVARCHAR(300) NOT NULL,                   -- 잠글 경로 (쿼리스트링 제외)
        MENU_NAME   NVARCHAR(200) NULL,                       -- 화면 표시용 (사이드바 메뉴명)
        CREATED_AT  DATETIME2(0)  NOT NULL CONSTRAINT DF_WEB_MENU_LOCK_CRT DEFAULT SYSDATETIME(),
        CREATED_BY  NVARCHAR(50)  NULL,
        CONSTRAINT PK_WEB_MENU_LOCK PRIMARY KEY (URL)
    );
END
GO

-- 사용자별 허용 메뉴 (잠금을 풀었다가 다시 잠가도 부여 내역은 남도록 WEB_MENU_LOCK 과 FK 를 걸지 않음)
IF OBJECT_ID('dbo.WEB_USER_MENU', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.WEB_USER_MENU (
        USER_ID     NVARCHAR(50)  NOT NULL,
        URL         NVARCHAR(300) NOT NULL,
        GRANTED_AT  DATETIME2(0)  NOT NULL CONSTRAINT DF_WEB_USER_MENU_AT DEFAULT SYSDATETIME(),
        GRANTED_BY  NVARCHAR(50)  NULL,
        CONSTRAINT PK_WEB_USER_MENU PRIMARY KEY (USER_ID, URL),
        CONSTRAINT FK_WEB_USER_MENU_USER FOREIGN KEY (USER_ID) REFERENCES dbo.WEB_USER (USER_ID) ON DELETE CASCADE
    );
END
GO

-- 잠긴 메뉴의 첫 화면 미리보기 (Y: 권한이 없어도 화면만 열림, 하위 경로·API 는 계속 차단)
IF COL_LENGTH('dbo.WEB_MENU_LOCK', 'PREVIEW_YN') IS NULL
BEGIN
    ALTER TABLE dbo.WEB_MENU_LOCK ADD
        PREVIEW_YN CHAR(1) NOT NULL
            CONSTRAINT DF_WEB_MENU_LOCK_PREVIEW DEFAULT 'N'
            CONSTRAINT CK_WEB_MENU_LOCK_PREVIEW CHECK (PREVIEW_YN IN ('Y', 'N'));
END
GO
