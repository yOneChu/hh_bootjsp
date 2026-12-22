package com.kyhslam.util.jongsuk;

import com.kyhslam.util.PLMDBConnection;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;

import javax.sql.DataSource;
import java.io.PrintWriter;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLFeatureNotSupportedException;
import java.util.logging.Logger;

/**
 * 통합 사양 시뮬레이터의 종속사양 산출 / 현재 영업사양 조회용 PLM DB 커넥션 풀 (HikariCP)
 * - 접속은 PLMDBConnection.getConnection() 을 그대로 쓰고, 맺은 커넥션만 재사용한다 (실행마다 새로 접속하던 것).
 * - 블록 시뮬 풀(BlockDbPool)과 따로 둔다 : 시뮬레이터가 산출하는 동안 다른 BOM 화면이 쓸 커넥션이 줄지 않도록.
 * - 종속사양산출 화면(JongsukCalcService)은 이 풀을 쓰지 않는다 (기존대로 JongsukReadOnlyDb.open()).
 * - 첫 사용 시점에 풀을 만든다 (서버 기동시 DB 접속 안 함).
 */
public final class JongsukDbPool {

	/** 동시 세션 상한 = 시뮬레이션 동시 실행 수(2) + 현재 영업사양 조회(1). 넘으면 앞 요청이 끝날 때까지 기다린다 */
	public static final int MAX_POOL_SIZE = 3;

	private JongsukDbPool() {
	}

	private static class Holder {
		static final HikariDataSource DS = create();

		private static HikariDataSource create() {
			HikariConfig config = new HikariConfig();
			config.setPoolName("JongsukSimPool");
			config.setDataSource(new PlmDataSource());
			// 운영 DB(메인 시스템과 공유) 보호 : 세션을 최소로 쓰고 오래 붙잡지 않는다
			config.setMaximumPoolSize(MAX_POOL_SIZE);
			config.setMinimumIdle(0);				// 쓰지 않을 때는 커넥션을 유지하지 않는다
			config.setIdleTimeout(5 * 60 * 1000L);	// 5분 미사용시 닫음 (불러오기 → 실행 → 다시 실행 사이에 재사용)
			config.setMaxLifetime(20 * 60 * 1000L);	// RDS 측 유휴 끊김 대비
			config.setKeepaliveTime(0);				// 유휴 커넥션 핑 안 함
			config.setConnectionTimeout(10 * 60 * 1000L);	// 동시 요청은 실패시키지 않고 앞 요청이 끝날 때까지 대기
			config.setAutoCommit(true);				// DriverManager 기본값과 동일
			config.setInitializationFailTimeout(-1);	// 풀 생성시 접속 실패해도 생성 (getConnection 시점에 오류)
			HikariDataSource ds = new HikariDataSource(config);
			Runtime.getRuntime().addShutdownHook(new Thread(ds::close, "JongsukSimPool-shutdown"));
			return ds;
		}
	}

	/** 풀에서 커넥션을 받는다. close() 하면 풀로 반납된다. */
	public static Connection getConnection() throws SQLException {
		return Holder.DS.getConnection();
	}

	/** PLMDBConnection.getConnection() 을 DataSource 로 감싼다 */
	private static class PlmDataSource implements DataSource {
		@Override
		public Connection getConnection() throws SQLException {
			Connection con = PLMDBConnection.getConnection();
			if (con == null)
				throw new SQLException("PLM DB 접속 실패 (PLMDBConnection.getConnection)");
			return con;
		}

		@Override
		public Connection getConnection(String username, String password) throws SQLException {
			return getConnection();
		}

		@Override
		public PrintWriter getLogWriter() {
			return null;
		}

		@Override
		public void setLogWriter(PrintWriter out) {
		}

		@Override
		public void setLoginTimeout(int seconds) {
		}

		@Override
		public int getLoginTimeout() {
			return 0;
		}

		@Override
		public Logger getParentLogger() throws SQLFeatureNotSupportedException {
			throw new SQLFeatureNotSupportedException();
		}

		@Override
		public <T> T unwrap(Class<T> iface) throws SQLException {
			throw new SQLException("unwrap 미지원");
		}

		@Override
		public boolean isWrapperFor(Class<?> iface) {
			return false;
		}
	}
}
