/** One minute that had at least one activity sample. Missing minutes are omitted. */
export type ActivityMinute = {
	minute: number;
	lowBalance: number;
	lastBalance: number;
	cap: number;
	credits: number;
	refusals: number;
	rowsRead: number;
	rowsWritten: number;
	requests: number;
	websocketMessages: number;
};

export type RoomActivityHistory = {
	minutes: ActivityMinute[];
	credits: number;
	refusals: number;
	rowsRead: number;
	rowsWritten: number;
	requests: number;
	websocketMessages: number;
};

export type GlobalActivitySummary = {
	credits: number;
	rooms: number;
	creates: number;
	repeatedExhaustion: number;
	refusals: number;
	uploadBytes: number;
};

export type ActivitySampleRow = {
	timestamp: number;
	credits: number;
	rowsRead: number;
	rowsWritten: number;
	requests: number;
	websocketMessages: number;
	lowBalance: number;
	lastBalance: number;
	cap: number;
	refusals: number;
	sampleInterval: number;
};

export type ActivityGroupRow = {
	kind: string;
	index: string;
	primary: number;
	refusals: number;
	crossings: number;
};

/** Contiguous minutes. A missing minute starts a new run so the chart does not connect across it. */
export type ActivityChart = {
	low: ActivityMinute[][];
	last: ActivityMinute[][];
	cap: ActivityMinute[][];
};

export type AnalyticsReadEnv = {
	ANALYTICS_DATASET?: string;
	ANALYTICS_READ_TOKEN?: string;
	CLOUDFLARE_ACCOUNT_ID?: string;
};

const DATASET_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const ROOM_KEY = /^[0-9a-f]{64}$/;
const ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;

/** Fixed room query. A non-hex key or an unexpected dataset name returns null and builds nothing. */
export function roomActivityQuery(dataset: string, durableObjectId: string): string | null {
	const table = quoteDataset(dataset);
	if (!table || !ROOM_KEY.test(durableObjectId)) {
		return null;
	}
	return `SELECT timestamp, double1 AS credits, double2 AS rows_read, double3 AS rows_written, double4 AS low_balance, double5 AS last_balance, double6 AS cap, double8 AS refusals, double10 AS requests, double11 AS websocket_messages, _sample_interval AS sample_interval FROM ${table} WHERE index1 = '${durableObjectId}' AND blob1 = 'activity' AND timestamp > NOW() - INTERVAL '1' DAY ORDER BY timestamp ASC LIMIT 10000`;
}

/** Fixed global query. Only the dataset name is inserted, and only when it is a safe identifier. */
export function globalActivityQuery(dataset: string): string | null {
	const table = quoteDataset(dataset);
	if (!table) {
		return null;
	}
	return `SELECT blob1 AS kind, index1 AS index, SUM(_sample_interval * double1) AS primary, SUM(_sample_interval * double8) AS refusals, SUM(_sample_interval * double9) AS crossings FROM ${table} WHERE timestamp > NOW() - INTERVAL '1' DAY AND blob1 IN ('activity', 'create', 'photo') GROUP BY blob1, index1 LIMIT 10000`;
}

export function binActivityMinutes(rows: ActivitySampleRow[]): ActivityMinute[] {
	const byMinute = new Map<number, ActivityMinute & { lastAt: number }>();
	for (const row of rows) {
		const interval = row.sampleInterval > 0 ? row.sampleInterval : 1;
		const minute = Math.floor(row.timestamp / MINUTE_MS) * MINUTE_MS;
		const existing = byMinute.get(minute);
		if (!existing) {
			byMinute.set(minute, {
				minute,
				lowBalance: row.lowBalance,
				lastBalance: row.lastBalance,
				cap: row.cap,
				credits: row.credits * interval,
				refusals: row.refusals * interval,
				rowsRead: row.rowsRead * interval,
				rowsWritten: row.rowsWritten * interval,
				requests: row.requests * interval,
				websocketMessages: row.websocketMessages * interval,
				lastAt: row.timestamp
			});
			continue;
		}
		existing.lowBalance = Math.min(existing.lowBalance, row.lowBalance);
		existing.credits += row.credits * interval;
		existing.refusals += row.refusals * interval;
		existing.rowsRead += row.rowsRead * interval;
		existing.rowsWritten += row.rowsWritten * interval;
		existing.requests += row.requests * interval;
		existing.websocketMessages += row.websocketMessages * interval;
		if (row.timestamp >= existing.lastAt) {
			existing.lastAt = row.timestamp;
			existing.lastBalance = row.lastBalance;
			existing.cap = row.cap;
		}
	}
	return [...byMinute.values()].sort((left, right) => left.minute - right.minute).map(({ lastAt: _lastAt, ...minute }) => minute);
}

export function summarizeActivityGroups(rows: ActivityGroupRow[]): GlobalActivitySummary {
	const rooms = new Set<string>();
	let credits = 0;
	let creates = 0;
	let repeatedExhaustion = 0;
	let refusals = 0;
	let uploadBytes = 0;
	for (const row of rows) {
		if (row.index === 'global') {
			continue;
		}
		if (row.kind === 'activity' || row.kind === 'create' || row.kind === 'photo') {
			rooms.add(row.index);
		}
		if (row.kind === 'activity') {
			credits += row.primary;
			refusals += row.refusals;
			if (row.crossings > 1) {
				repeatedExhaustion += 1;
			}
		} else if (row.kind === 'create') {
			creates += row.primary;
		} else if (row.kind === 'photo') {
			uploadBytes += row.primary;
		}
	}
	return { credits, rooms: rooms.size, creates, repeatedExhaustion, refusals, uploadBytes };
}

/** Split sampled minutes on a 24-hour axis. A gap does not connect the lines on either side. */
export function activityChart(minutes: ActivityMinute[], now: number): ActivityChart {
	const start = now - DAY_MS;
	const visible = minutes.filter((minute) => minute.minute >= start && minute.minute <= now);
	const runs = segments(visible);
	return { low: runs, last: runs, cap: runs };
}

export async function readRoomActivity(
	env: AnalyticsReadEnv,
	durableObjectId: string,
	fetchImpl: typeof fetch = fetch
): Promise<RoomActivityHistory | null> {
	const query = roomActivityQuery(env.ANALYTICS_DATASET ?? '', durableObjectId);
	const rows = await queryAnalytics(env, query, fetchImpl);
	if (!rows) {
		return null;
	}
	const minutes = binActivityMinutes(rows.flatMap((row) => sampleRow(row) ?? []));
	return {
		minutes,
		credits: sum(minutes, (minute) => minute.credits),
		refusals: sum(minutes, (minute) => minute.refusals),
		rowsRead: sum(minutes, (minute) => minute.rowsRead),
		rowsWritten: sum(minutes, (minute) => minute.rowsWritten),
		requests: sum(minutes, (minute) => minute.requests),
		websocketMessages: sum(minutes, (minute) => minute.websocketMessages)
	};
}

export async function readGlobalActivity(env: AnalyticsReadEnv, fetchImpl: typeof fetch = fetch): Promise<GlobalActivitySummary | null> {
	const query = globalActivityQuery(env.ANALYTICS_DATASET ?? '');
	const rows = await queryAnalytics(env, query, fetchImpl);
	if (!rows) {
		return null;
	}
	return summarizeActivityGroups(rows.flatMap((row) => groupRow(row) ?? []));
}

function quoteDataset(dataset: string): string | null {
	if (!DATASET_NAME.test(dataset)) {
		return null;
	}
	// The Analytics Engine SQL API rejects backticks. Hyphenated names need double quotes.
	return `"${dataset}"`;
}

function segments(minutes: ActivityMinute[]): ActivityMinute[][] {
	const runs: ActivityMinute[][] = [];
	let current: ActivityMinute[] = [];
	let previous: number | null = null;
	for (const minute of minutes) {
		if (previous !== null && minute.minute - previous > MINUTE_MS) {
			if (current.length > 0) {
				runs.push(current);
			}
			current = [];
		}
		current.push(minute);
		previous = minute.minute;
	}
	if (current.length > 0) {
		runs.push(current);
	}
	return runs;
}

function sum(minutes: ActivityMinute[], value: (minute: ActivityMinute) => number): number {
	return minutes.reduce((total, minute) => total + value(minute), 0);
}

async function queryAnalytics(
	env: AnalyticsReadEnv,
	query: string | null,
	fetchImpl: typeof fetch
): Promise<Record<string, unknown>[] | null> {
	const token = env.ANALYTICS_READ_TOKEN ?? '';
	const accountId = env.CLOUDFLARE_ACCOUNT_ID ?? '';
	if (!query || !token || !ACCOUNT_ID.test(accountId)) {
		return null;
	}
	try {
		const response = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`, {
			method: 'POST',
			headers: { authorization: `Bearer ${token}`, 'content-type': 'text/plain' },
			body: query
		});
		if (!response.ok) {
			console.error(JSON.stringify({ event: 'activity_query_failed', status: response.status }));
			return null;
		}
		return sqlRows(await response.json());
	} catch (error) {
		console.error(
			JSON.stringify({
				event: 'activity_query_failed',
				message: error instanceof Error ? error.message : 'activity query failed'
			})
		);
		return null;
	}
}

function sqlRows(body: unknown): Record<string, unknown>[] | null {
	if (!body || typeof body !== 'object' || !Array.isArray((body as { data?: unknown }).data)) {
		return null;
	}
	return (body as { data: unknown[] }).data.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object');
}

function sampleRow(row: Record<string, unknown>): ActivitySampleRow | null {
	const timestamp = parseTimestamp(row.timestamp);
	if (timestamp === null) {
		return null;
	}
	return {
		timestamp,
		credits: num(row.credits),
		rowsRead: num(row.rows_read),
		rowsWritten: num(row.rows_written),
		requests: num(row.requests),
		websocketMessages: num(row.websocket_messages),
		lowBalance: num(row.low_balance),
		lastBalance: num(row.last_balance),
		cap: num(row.cap),
		refusals: num(row.refusals),
		sampleInterval: num(row.sample_interval) || 1
	};
}

function groupRow(row: Record<string, unknown>): ActivityGroupRow | null {
	if (typeof row.kind !== 'string' || typeof row.index !== 'string') {
		return null;
	}
	return {
		kind: row.kind,
		index: row.index,
		primary: num(row.primary),
		refusals: num(row.refusals),
		crossings: num(row.crossings)
	};
}

function parseTimestamp(value: unknown): number | null {
	if (typeof value === 'number' && Number.isFinite(value)) {
		return value < 1e12 ? value * 1000 : value;
	}
	if (typeof value !== 'string' || value.length === 0) {
		return null;
	}
	const normalized = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
	const parsed = Date.parse(normalized);
	return Number.isFinite(parsed) ? parsed : null;
}

function num(value: unknown): number {
	const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
	return Number.isFinite(parsed) ? parsed : 0;
}
