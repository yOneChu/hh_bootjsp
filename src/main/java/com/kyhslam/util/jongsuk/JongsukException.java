package com.kyhslam.util.jongsuk;

/** 종속사양산출 업무 오류 (화면에 그대로 보여줄 메시지) */
public class JongsukException extends RuntimeException {
	private static final long serialVersionUID = 1L;

	public JongsukException(String message) {
		super(message);
	}

	public JongsukException(String message, Throwable cause) {
		super(message, cause);
	}
}
