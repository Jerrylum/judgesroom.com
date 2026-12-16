interface Env {
	TURNSTILE_SECRET_KEY?: string;
	/** 32-byte AES key, base64. Blank means this process does not mint room API token seals. */
	ROOM_API_TOKEN_SEAL_KEY?: string;
	/** Comma-separated private VEX Events API Tokens. A room without BYOT uses one of them. Blank tells the client to fetch itself. */
	PRIVATE_ROBOTEVENTS_TOKENS?: string;
	/** Absent when the packaged self-host config strips the directory binding. */
	ROOM_DIRECTORY?: D1Database;
}
