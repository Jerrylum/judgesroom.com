interface Env {
	TURNSTILE_SECRET_KEY?: string;
	/** 32-byte AES key, base64. Blank means this process does not mint room API token seals. */
	ROOM_API_TOKEN_SEAL_KEY?: string;
	/** Private VEX Events API Token. A room without BYOT uses this. Blank tells the client to fetch itself. */
	PRIVATE_ROBOTEVENTS_TOKEN?: string;
}
