package com.kyhslam.util.jongsuk;

import com.kyhslam.util.simulate.BlockDb;
import com.kyhslam.util.simulate.BlockDbPool;

import java.sql.Connection;
import java.sql.SQLException;

/**
 * 통합 사양 시뮬레이터의 BOM 계산용 PLM DB 연결 (조회 전용).
 * 블럭 BOM 엔진(BlockVariant 등)이 쓰기를 하지 못하도록 update() 를 막는다.
 * 접속 : 블록 시뮬 전용 커넥션 풀(BlockDbPool). close() 하면 풀로 반납된다.
 */
public class JongsukReadOnlyBlockDb extends BlockDb {

	private JongsukReadOnlyBlockDb(Connection con) throws SQLException {
		super(con);
	}

	public static JongsukReadOnlyBlockDb openPooled() throws SQLException {
		return new JongsukReadOnlyBlockDb(BlockDbPool.getConnection());
	}

	/** 통합 사양 시뮬레이터는 조회만 한다. */
	@Override
	public int update(String sql, Object... params) {
		throw new UnsupportedOperationException("통합 사양 시뮬레이터는 조회 전용입니다. DB 변경은 허용하지 않습니다.");
	}
}
