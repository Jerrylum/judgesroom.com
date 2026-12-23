interface Env {
	TURNSTILE_SECRET_KEY?: string;
	/** Comma-separated private VEX Events API Tokens. A room without BYOT uses one of them. Blank tells the client to fetch itself. */
	PRIVATE_ROBOTEVENTS_TOKENS?: string;
	/** Absent when the packaged self-host config strips the directory binding. */
	ROOM_DIRECTORY?: D1Database;
	/** Absent for self-host. A missing binding writes no activity samples. */
	ROOM_ACTIVITY?: AnalyticsEngineDataset;
}
