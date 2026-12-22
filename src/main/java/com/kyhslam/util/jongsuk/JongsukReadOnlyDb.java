package com.kyhslam.util.jongsuk;

import com.kyhslam.util.PLMDBConnection;
import com.kyhslam.util.pidSimulatorUp.SimDb;

import java.sql.Connection;
import java.sql.SQLException;

/**
 * 종속사양산출 전용 PLM DB 연결 (조회 전용).
 * PID 엔진(SimVariant 등)이 실수로라도 쓰기를 하지 못하도록 update() 를 막는다.
 * 접속 : PLMDBConnection.getConnection()
 */
public class JongsukReadOnlyDb extends SimDb {

	private JongsukReadOnlyDb(Connection con) throws SQLException {
		super(con);
	}

	public static JongsukReadOnlyDb open() throws SQLException {
		Connection con = PLMDBConnection.getConnection();
		if (con == null)
			throw new SQLException("PLM DB 접속 실패 (PLMDBConnection.getConnection)");
		return new JongsukReadOnlyDb(con);
	}

	/** 통합 사양 시뮬레이터 전용 커넥션 풀(JongsukDbPool)에서 받는다. close() 하면 풀로 반납된다. */
	public static JongsukReadOnlyDb openPooled() throws SQLException {
		return new JongsukReadOnlyDb(JongsukDbPool.getConnection());
	}

	/** 종속사양산출은 조회만 한다. */
	@Override
	public int update(String sql, Object... params) {
		throw new UnsupportedOperationException("종속사양산출은 조회 전용입니다. DB 변경은 허용하지 않습니다.");
	}
}
