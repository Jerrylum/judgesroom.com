import { describe, expect, it, vi } from 'vitest';
import {
	activityChart,
	binActivityMinutes,
	globalActivityQuery,
	readRoomActivity,
	roomActivityQuery,
	summarizeActivityGroups,
	type ActivitySampleRow
} from './activity';

const roomKey = 'a'.repeat(64);
const dataset = 'judgesroom-activity-beta';
const accountId = 'b'.repeat(32);

function sample(overrides: Partial<ActivitySampleRow> = {}): ActivitySampleRow {
	return {
		timestamp: 0,
		credits: 10,
		rowsRead: 2,
		rowsWritten: 1,
		requests: 0,
		websocketMessages: 0,
		lowBalance: 40,
		lastBalance: 30,
		cap: 100,
		refusals: 0,
		sampleInterval: 1,
		...overrides
	};
}

describe('activity history', () => {
	it('leaves the earliest gap empty and uses the latest sample in an occupied minute', () => {
		const minutes = binActivityMinutes([
			sample({ timestamp: 60_000, lowBalance: 50, lastBalance: 40, credits: 5 }),
			sample({ timestamp: 90_000, lowBalance: 20, lastBalance: 15, cap: 80, credits: 7, refusals: 1 }),
			sample({ timestamp: 180_000, lowBalance: 12, lastBalance: 11, credits: 3 })
		]);
		expect(minutes.map((minute) => minute.minute)).toEqual([60_000, 180_000]);
		expect(minutes[0]).toMatchObject({ lowBalance: 20, lastBalance: 15, cap: 80, credits: 12, refusals: 1 });
		expect(minutes[1]).toMatchObject({ credits: 3 });
	});

	it('multiplies sampled sums by the sample interval', () => {
		const [minute] = binActivityMinutes([
			sample({ sampleInterval: 2, credits: 4, rowsRead: 3, rowsWritten: 1, requests: 2, websocketMessages: 3, refusals: 5 })
		]);
		expect(minute).toMatchObject({ credits: 8, rowsRead: 6, rowsWritten: 2, requests: 4, websocketMessages: 6, refusals: 10 });
	});

	it('breaks a chart line across a missing minute', () => {
		const chart = activityChart(
			[
				{
					minute: 0,
					lowBalance: 10,
					lastBalance: 12,
					cap: 100,
					credits: 1,
					refusals: 0,
					rowsRead: 1,
					rowsWritten: 0,
					requests: 0,
					websocketMessages: 0
				},
				{
					minute: 120_000,
					lowBalance: 8,
					lastBalance: 9,
					cap: 100,
					credits: 1,
					refusals: 0,
					rowsRead: 1,
					rowsWritten: 0,
					requests: 0,
					websocketMessages: 0
				}
			],
			24 * 60 * 60 * 1000
		);
		expect(chart.low).toHaveLength(2);
		expect(chart.cap).toHaveLength(2);
	});

	it('rejects a non-hex room key before building a query', async () => {
		expect(roomActivityQuery(dataset, 'abc')).toBeNull();
		expect(roomActivityQuery('bad name', roomKey)).toBeNull();
		const query = roomActivityQuery(dataset, roomKey);
		expect(query).toContain(`"${dataset}"`);
		expect(query).toContain(roomKey);
		expect(query).toContain('LIMIT 10000');
		expect(query).toContain('double10 AS requests');
		expect(query).toContain('double11 AS websocket_messages');
		expect(query).not.toContain('eventName');
		expect(globalActivityQuery(dataset)).toContain(`"${dataset}"`);

		const fetchImpl = vi.fn();
		const history = await readRoomActivity(
			{ ANALYTICS_DATASET: dataset, ANALYTICS_READ_TOKEN: 'token', CLOUDFLARE_ACCOUNT_ID: accountId },
			'not-a-room',
			fetchImpl
		);
		expect(history).toBeNull();
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it('counts rooms that crossed empty more than once', () => {
		const summary = summarizeActivityGroups([
			{ kind: 'activity', index: roomKey, primary: 100, refusals: 2, crossings: 2 },
			{ kind: 'activity', index: 'c'.repeat(64), primary: 40, refusals: 1, crossings: 1 },
			{ kind: 'create', index: roomKey, primary: 1, refusals: 0, crossings: 0 },
			{ kind: 'photo', index: 'd'.repeat(64), primary: 500, refusals: 0, crossings: 0 },
			{ kind: 'activity', index: 'global', primary: 9, refusals: 4, crossings: 3 }
		]);
		expect(summary).toEqual({
			credits: 140,
			rooms: 3,
			creates: 1,
			repeatedExhaustion: 1,
			refusals: 3,
			uploadBytes: 500
		});
	});
});
