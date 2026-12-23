import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RobotEventsDownloadJob } from './robotevents-fetch';

const download = vi.hoisted(() => vi.fn());

vi.mock('cloudflare:workers', () => ({
	WorkerEntrypoint: class {
		ctx: { waitUntil: (promise: Promise<unknown>) => void };
		env: unknown;
		constructor(ctx: { waitUntil: (promise: Promise<unknown>) => void }, env: unknown) {
			this.ctx = ctx;
			this.env = env;
		}
	}
}));

vi.mock('./robotevents-fetch', () => ({
	downloadRobotEventsForRoom: download
}));

import { RobotEventsFetch } from './robotevents-fetch-entrypoint';

const job: RobotEventsDownloadJob = {
	roomId: 'test-room',
	fetchingStarted: 5_000,
	resources: ['rankings'],
	eventId: 58288,
	divisionId: 1
};

describe('RobotEventsFetch', () => {
	const pending: Promise<unknown>[] = [];
	const stub = {
		getRoomRobotEventsApiToken: vi.fn(async () => 'room-token'),
		acceptRobotEventsServerFetch: vi.fn(async () => {})
	};

	function entrypoint() {
		return new RobotEventsFetch(
			{
				waitUntil(promise: Promise<unknown>) {
					pending.push(promise);
				}
			} as never,
			{
				WEBSOCKET_HIBERNATION_SERVER: {
					idFromName: (name: string) => name,
					get: () => stub
				}
			} as never
		);
	}

	beforeEach(() => {
		pending.length = 0;
		download.mockReset();
		stub.getRoomRobotEventsApiToken.mockClear();
		stub.acceptRobotEventsServerFetch.mockClear();
	});

	it('returns before the download finishes, then writes the result for the claimed lease', async () => {
		let finish: (payload: { rankings: { teamNumber: string; divisionId: number; rank: number }[] }) => void = () => {};
		download.mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				})
		);

		await entrypoint().startDownload(job);
		expect(stub.acceptRobotEventsServerFetch).not.toHaveBeenCalled();
		expect(pending).toHaveLength(1);

		finish({ rankings: [{ teamNumber: '123A', divisionId: 1, rank: 1 }] });
		await pending[0];
		expect(stub.acceptRobotEventsServerFetch).toHaveBeenCalledWith({
			state: 'RESULT',
			fetchingStarted: 5_000,
			payload: { rankings: [{ teamNumber: '123A', divisionId: 1, rank: 1 }] }
		});
	});

	it('writes FETCH_FAILED for the claimed lease when the download throws', async () => {
		download.mockRejectedValue(new Error('upstream failed'));

		await entrypoint().startDownload(job);
		await pending[0];
		expect(stub.acceptRobotEventsServerFetch).toHaveBeenCalledWith({
			state: 'FETCH_FAILED',
			fetchingStarted: 5_000,
			resources: ['rankings']
		});
	});
});
