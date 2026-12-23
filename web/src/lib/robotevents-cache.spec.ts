import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROBOT_EVENTS_CACHE_FETCH_MS } from '@judgesroom.com/protocol/src/robotevents-cache';
import { RobotEventsCacheStore } from './robotevents-cache.svelte';

const mocks = vi.hoisted(() => ({
	subscribe: vi.fn(),
	provide: vi.fn(),
	unsubscribe: vi.fn()
}));

vi.mock('./index.svelte', () => ({
	app: {
		wrpcClient: {
			robotevents: {
				subscribeRobotEventsCache: { mutation: mocks.subscribe },
				provideRobotEventsCache: { mutation: mocks.provide },
				unsubscribeRobotEventsCache: { notify: mocks.unsubscribe }
			}
		},
		getPermit: () => ({ roomId: 'test-room' })
	}
}));

vi.mock('./robotevents-source', () => ({
	getRobotEventsClient: () => ({})
}));

vi.mock('@judgesroom.com/robotevents/src/download', () => ({
	downloadRobotEventsResources: vi.fn()
}));

const rankings = [{ teamNumber: '123A', divisionId: 1, rank: 1 }];

describe('RobotEventsCacheStore', () => {
	let store: RobotEventsCacheStore;

	beforeEach(() => {
		store = new RobotEventsCacheStore();
		mocks.subscribe.mockReset();
		mocks.provide.mockReset();
		mocks.unsubscribe.mockReset();
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('waits for a room download and reports fetched when the result arrives', async () => {
		mocks.subscribe.mockResolvedValue({
			resources: [
				{
					resource: 'rankings',
					state: 'MISSED',
					fetchingStarted: 1_000,
					fetchingRemainingMs: 5_000,
					requireRefetch: false
				}
			]
		});

		const pending = store.retain(58288, 1, ['rankings']);
		await Promise.resolve();
		expect(store.rankings.phase).toBe('fetching');

		store.applyUpdate({ state: 'RESULT', resource: 'rankings', payload: rankings, fetchedAt: 2_000 });
		await expect(pending).resolves.toBe('fetched');
		expect(store.rankings.payload).toEqual(rankings);
	});

	it('fails a refresh when the room reports fetchFailed', async () => {
		mocks.subscribe.mockResolvedValue({
			resources: [
				{
					resource: 'rankings',
					state: 'HIT',
					payload: rankings,
					fetchedAt: 1_000,
					fetchingStarted: 0,
					requireRefetch: false,
					fetchFailed: true
				}
			]
		});

		await store.retain(58288, 1, ['rankings']);
		await expect(store.refresh(['rankings'])).resolves.toBe('failed');
		expect(store.rankings.payload).toEqual(rankings);
	});

	it('fails a waiting refresh after FETCH_FAILED instead of using the stale copy', async () => {
		mocks.subscribe
			.mockResolvedValueOnce({
				resources: [
					{
						resource: 'rankings',
						state: 'HIT',
						payload: rankings,
						fetchedAt: 1_000,
						fetchingStarted: 0,
						requireRefetch: false
					}
				]
			})
			.mockResolvedValueOnce({
				resources: [
					{
						resource: 'rankings',
						state: 'HIT',
						payload: rankings,
						fetchedAt: 1_000,
						fetchingStarted: 2_000,
						fetchingRemainingMs: 5_000,
						requireRefetch: false
					}
				]
			});

		await expect(store.retain(58288, 1, ['rankings'])).resolves.toBe('cached');
		const pending = store.refresh(['rankings']);
		await Promise.resolve();
		store.applyUpdate({ state: 'FETCH_FAILED', resource: 'rankings' });
		await expect(pending).resolves.toBe('failed');
	});

	it('treats lease expiry as failure even when a stale copy is present', async () => {
		mocks.subscribe.mockResolvedValue({
			resources: [
				{
					resource: 'rankings',
					state: 'HIT',
					payload: rankings,
					fetchedAt: 1_000,
					fetchingStarted: 2_000,
					fetchingRemainingMs: 1_000,
					requireRefetch: false
				}
			]
		});

		const pending = store.retain(58288, 1, ['rankings']);
		await Promise.resolve();
		await vi.advanceTimersByTimeAsync(999);
		expect(store.rankings.phase).toBe('fetching');
		await vi.advanceTimersByTimeAsync(1);
		await expect(pending).resolves.toBe('failed');
		expect(store.rankings.payload).toEqual(rankings);
	});

	it('waits the remaining lease duration even when the browser clock is ahead of the room', async () => {
		const roomStarted = 1_000;
		vi.setSystemTime(roomStarted + 60_000);
		mocks.subscribe.mockResolvedValue({
			resources: [
				{
					resource: 'rankings',
					state: 'MISSED',
					fetchingStarted: roomStarted,
					fetchingRemainingMs: 10_000,
					requireRefetch: false
				}
			]
		});

		const pending = store.retain(58288, 1, ['rankings']);
		await Promise.resolve();
		await vi.advanceTimersByTimeAsync(9_999);
		expect(store.rankings.phase).toBe('fetching');
		store.applyUpdate({ state: 'RESULT', resource: 'rankings', payload: rankings, fetchedAt: roomStarted + 1 });
		await expect(pending).resolves.toBe('fetched');
	});

	it('falls back to the full lease duration when remaining time is omitted', async () => {
		mocks.subscribe.mockResolvedValue({
			resources: [
				{
					resource: 'rankings',
					state: 'MISSED',
					fetchingStarted: 1_000,
					requireRefetch: false
				}
			]
		});

		const pending = store.retain(58288, 1, ['rankings']);
		await Promise.resolve();
		await vi.advanceTimersByTimeAsync(ROBOT_EVENTS_CACHE_FETCH_MS - 1);
		expect(store.rankings.phase).toBe('fetching');
		await vi.advanceTimersByTimeAsync(1);
		await expect(pending).resolves.toBe('failed');
	});
});
