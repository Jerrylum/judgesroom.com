import {
	ATTENDANCE_ROBOT_EVENTS_RESOURCES,
	EXCELLENCE_ROBOT_EVENTS_RESOURCES,
	TEAM_SCHEDULE_ROBOT_EVENTS_RESOURCES,
	ROBOT_EVENTS_CACHE_FETCH_MS,
	parseRobotEventsResourcePayload,
	type RobotEventsCachePayload,
	type RobotEventsCacheUpdate,
	type RobotEventsRefetchInstruction,
	type RobotEventsResource
} from '@judgesroom.com/protocol/src/robotevents-cache';
import { downloadRobotEventsResources } from '@judgesroom.com/robotevents/src/download';
import { getRobotEventsClient } from './robotevents-source';
import { app } from './index.svelte';
import { errorToString } from './utils.svelte';

export type RobotEventsCacheSyncStatus = 'fetched' | 'cached' | 'waiting' | 'failed';

type Slot<T> = {
	payload: T | null;
	fetchedAt: number;
	fetchingStarted: number;
	phase: 'idle' | 'fetching' | 'failed';
};

function blank<T>(): Slot<T> {
	return { payload: null, fetchedAt: 0, fetchingStarted: 0, phase: 'idle' };
}

const RESOURCE_ORDER = ['teams', 'rankings', 'skills', 'matches'] as const;

function resourceOrder(resources: readonly RobotEventsResource[]): RobotEventsResource[] {
	return RESOURCE_ORDER.filter((resource) => resources.includes(resource));
}

function acceptResource(
	fetched: Partial<RobotEventsCachePayload>,
	resource: RobotEventsResource,
	part: Partial<RobotEventsCachePayload>
): void {
	if (resource === 'teams') {
		if (!part.teams) throw new Error('Missing teams');
		fetched.teams = part.teams;
	} else if (resource === 'rankings') {
		if (!part.rankings) throw new Error('Missing rankings');
		fetched.rankings = part.rankings;
	} else if (resource === 'skills') {
		if (!part.skills) throw new Error('Missing skills');
		fetched.skills = part.skills;
	} else {
		if (!part.matches) throw new Error('Missing matches');
		fetched.matches = part.matches;
	}
}

export class RobotEventsCacheStore {
	teams = $state<Slot<RobotEventsCachePayload['teams']>>(blank());
	rankings = $state<Slot<RobotEventsCachePayload['rankings']>>(blank());
	skills = $state<Slot<RobotEventsCachePayload['skills']>>(blank());
	matches = $state<Slot<RobotEventsCachePayload['matches']>>(blank());
	lastError = $state('');

	private holders: Record<RobotEventsResource, number> = { teams: 0, rankings: 0, skills: 0, matches: 0 };
	private eventId: number | null = null;
	private divisionId: number | null = null;
	private wanted = new Set<RobotEventsResource>();
	private refetch: RobotEventsRefetchInstruction | null = null;
	private fetchPromise: Promise<boolean> | null = null;
	private expiryTimers: Partial<Record<RobotEventsResource, ReturnType<typeof setTimeout>>> = {};
	private waiters: Array<() => void> = [];

	get excellencePayload(): RobotEventsCachePayload | null {
		if (!this.teams.payload || !this.rankings.payload || !this.skills.payload) return null;
		return {
			teams: this.teams.payload,
			rankings: this.rankings.payload,
			skills: this.skills.payload,
			matches: this.matches.payload ?? []
		};
	}

	isFetching(resources: readonly RobotEventsResource[]): boolean {
		return resources.some((resource) => this.read(resource).phase === 'fetching');
	}

	applyUpdate(update: RobotEventsCacheUpdate): void {
		const current = this.read(update.resource);
		if (update.state === 'FETCHING') {
			const parsed = update.payload === undefined ? null : parseRobotEventsResourcePayload(update.resource, update.payload);
			this.write(update.resource, {
				payload: parsed?.success ? parsed.data : current.payload,
				fetchedAt: update.fetchedAt ?? current.fetchedAt,
				fetchingStarted: update.fetchingStarted,
				phase: 'fetching'
			});
			this.armExpiry(update.resource, update.fetchingStarted, update.fetchingRemainingMs);
			return;
		}

		if (update.state === 'RESULT') {
			const parsed = parseRobotEventsResourcePayload(update.resource, update.payload);
			if (!parsed.success) return;
			this.write(update.resource, {
				payload: parsed.data,
				fetchedAt: update.fetchedAt,
				fetchingStarted: 0,
				phase: 'idle'
			});
			this.clearExpiry(update.resource);
			this.notifyWaiters();
			return;
		}

		this.write(update.resource, { ...current, fetchingStarted: 0, phase: 'failed' });
		this.clearExpiry(update.resource);
		this.notifyWaiters();
	}

	async retain(eventId: number, divisionId: number, resources: readonly RobotEventsResource[]): Promise<RobotEventsCacheSyncStatus> {
		this.rememberEvent(eventId, divisionId);
		for (const resource of resources) this.holders[resource] += 1;
		return this.sync(resources, false);
	}

	release(resources: readonly RobotEventsResource[]): void {
		const released: RobotEventsResource[] = [];
		for (const resource of resources) {
			this.holders[resource] = Math.max(0, this.holders[resource] - 1);
			if (this.holders[resource] === 0) released.push(resource);
		}
		if (released.length > 0) {
			app.wrpcClient.robotevents.unsubscribeRobotEventsCache.notify({ resources: released });
		}
	}

	async refresh(resources: readonly RobotEventsResource[]): Promise<RobotEventsCacheSyncStatus> {
		if (this.eventId == null || this.divisionId == null) return 'failed';
		return this.sync(resources, true);
	}

	private rememberEvent(eventId: number, divisionId: number): void {
		if (this.eventId === eventId && this.divisionId === divisionId) return;
		this.eventId = eventId;
		this.divisionId = divisionId;
		this.teams = blank();
		this.rankings = blank();
		this.skills = blank();
		this.matches = blank();
	}

	private async sync(resources: readonly RobotEventsResource[], refresh: boolean): Promise<RobotEventsCacheSyncStatus> {
		let result;
		try {
			result = await app.wrpcClient.robotevents.subscribeRobotEventsCache.mutation({
				resources: [...resources],
				refresh
			});
		} catch (error) {
			this.lastError = errorToString(error);
			console.error('Failed to subscribe to VEX Events cache:', error);
			return 'failed';
		}
		for (const status of result.resources) this.applyStatus(status);

		const needed = result.resources.filter((status) => status.requireRefetch).map((status) => status.resource);
		if (needed.length > 0) {
			if (!result.refetch) {
				this.lastError = 'Missing VEX Events refetch instruction';
				return 'failed';
			}
			this.refetch = result.refetch;
			const downloaded = await this.fetchResources(needed);
			if (!downloaded) return 'failed';
			return 'fetched';
		}

		if (result.resources.some((status) => status.fetchFailed)) {
			this.lastError = this.lastError || 'VEX Events download failed';
			return 'failed';
		}

		const roomFetch =
			result.resources.some((status) => (status.fetchingStarted ?? 0) > 0) ||
			resources.some((resource) => this.read(resource).phase === 'fetching');
		if (resources.some((resource) => this.read(resource).phase === 'fetching')) {
			await this.waitUntilIdle(resources);
		}
		if (resources.some((resource) => this.read(resource).phase === 'failed')) {
			this.lastError = this.lastError || 'VEX Events download failed';
			return 'failed';
		}
		if (resources.some((resource) => this.read(resource).payload == null)) return 'failed';
		return roomFetch ? 'fetched' : 'cached';
	}

	private applyStatus(status: {
		resource: RobotEventsResource;
		state: 'HIT' | 'MISSED';
		payload?: unknown;
		fetchedAt?: number;
		fetchingStarted?: number;
		fetchingRemainingMs?: number;
		requireRefetch: boolean;
		fetchFailed?: boolean;
	}): void {
		const current = this.read(status.resource);
		if (status.fetchFailed) {
			if (status.state === 'HIT' && status.payload !== undefined && status.fetchedAt !== undefined) {
				const parsed = parseRobotEventsResourcePayload(status.resource, status.payload);
				if (parsed.success) {
					this.write(status.resource, {
						payload: parsed.data,
						fetchedAt: status.fetchedAt,
						fetchingStarted: 0,
						phase: 'failed'
					});
				} else {
					this.write(status.resource, { ...current, fetchingStarted: 0, phase: 'failed' });
				}
			} else {
				this.write(status.resource, { ...current, fetchingStarted: 0, phase: 'failed' });
			}
			this.clearExpiry(status.resource);
			this.notifyWaiters();
			return;
		}

		const started = status.fetchingStarted ?? 0;
		const fetching = status.requireRefetch || started > 0;
		if (status.state === 'HIT' && status.payload !== undefined && status.fetchedAt !== undefined) {
			const parsed = parseRobotEventsResourcePayload(status.resource, status.payload);
			if (parsed.success) {
				const alreadyHaveResult = current.phase === 'idle' && current.payload != null && started > 0 && current.fetchedAt >= started;
				const staleFailureSnapshot = !fetching && current.phase === 'fetching' && status.fetchedAt <= current.fetchedAt;
				if (alreadyHaveResult) {
					this.write(status.resource, {
						payload: parsed.data,
						fetchedAt: Math.max(current.fetchedAt, status.fetchedAt),
						fetchingStarted: 0,
						phase: 'idle'
					});
				} else if (staleFailureSnapshot) {
					this.write(status.resource, {
						payload: parsed.data,
						fetchedAt: current.fetchedAt,
						fetchingStarted: current.fetchingStarted,
						phase: current.phase
					});
				} else {
					this.write(status.resource, {
						payload: parsed.data,
						fetchedAt: status.fetchedAt,
						fetchingStarted: started,
						phase: fetching ? 'fetching' : 'idle'
					});
				}
			}
		} else if (fetching) {
			this.write(status.resource, {
				...current,
				fetchingStarted: started || Date.now(),
				phase: 'fetching'
			});
		}

		const lease = this.read(status.resource).fetchingStarted;
		if (lease > 0) this.armExpiry(status.resource, lease, status.fetchingRemainingMs);
		else this.clearExpiry(status.resource);
	}

	private async fetchResources(resources: RobotEventsResource[]): Promise<boolean> {
		for (const resource of resources) this.wanted.add(resource);
		if (this.fetchPromise) return this.fetchPromise;
		this.fetchPromise = this.drain().finally(() => {
			this.fetchPromise = null;
		});
		return this.fetchPromise;
	}

	private async drain(): Promise<boolean> {
		const batch = [...this.wanted];
		this.wanted.clear();
		const downloaded = await this.download(batch);
		if (this.wanted.size === 0) return downloaded;
		return (await this.drain()) && downloaded;
	}

	private async download(resources: RobotEventsResource[]): Promise<boolean> {
		if (this.eventId == null || this.divisionId == null || !this.refetch) return false;
		return this.downloadFromClient(resources);
	}

	private async downloadFromClient(resources: RobotEventsResource[]): Promise<boolean> {
		if (this.eventId == null || this.divisionId == null) return false;
		const client = getRobotEventsClient(app.getPermit()?.roomId ?? '');
		const order = resourceOrder(resources);
		const fetched: Partial<RobotEventsCachePayload> = {};
		const failed: RobotEventsResource[] = [];

		for (let index = 0; index < order.length; index += 1) {
			const resource = order[index];
			try {
				const part = await downloadRobotEventsResources(client, this.eventId, this.divisionId, [resource]);
				acceptResource(fetched, resource, part);
			} catch (error) {
				this.lastError = error instanceof Error ? error.message : 'Unknown error';
				console.error('Failed to get event from RobotEvents', error);
				failed.push(...order.slice(index));
				break;
			}
		}

		return this.report(fetched, failed);
	}

	private async report(fetched: Partial<RobotEventsCachePayload>, failed: RobotEventsResource[]): Promise<boolean> {
		try {
			const robotevents = app.wrpcClient.robotevents;
			if (fetched.teams || fetched.rankings || fetched.skills || fetched.matches) {
				const fetchedAt = Date.now();
				await robotevents.provideRobotEventsCache.mutation({ state: 'RESULT', ...fetched });
				if (fetched.teams) {
					this.write('teams', { payload: fetched.teams, fetchedAt, fetchingStarted: 0, phase: 'idle' });
					this.clearExpiry('teams');
				}
				if (fetched.rankings) {
					this.write('rankings', { payload: fetched.rankings, fetchedAt, fetchingStarted: 0, phase: 'idle' });
					this.clearExpiry('rankings');
				}
				if (fetched.skills) {
					this.write('skills', { payload: fetched.skills, fetchedAt, fetchingStarted: 0, phase: 'idle' });
					this.clearExpiry('skills');
				}
				if (fetched.matches) {
					this.write('matches', { payload: fetched.matches, fetchedAt, fetchingStarted: 0, phase: 'idle' });
					this.clearExpiry('matches');
				}
				this.notifyWaiters();
			}
			if (failed.length > 0) {
				await robotevents.provideRobotEventsCache.mutation({ state: 'FETCH_FAILED', resources: failed });
				for (const resource of failed) {
					const current = this.read(resource);
					this.write(resource, { ...current, fetchingStarted: 0, phase: 'failed' });
					this.clearExpiry(resource);
				}
				this.notifyWaiters();
			}
		} catch (error) {
			this.lastError = errorToString(error);
			console.error('Failed to report VEX Events fetch', error);
			return false;
		}

		return failed.length === 0;
	}

	private read(resource: RobotEventsResource): Slot<RobotEventsCachePayload[RobotEventsResource]> {
		return this[resource];
	}

	private write(resource: RobotEventsResource, slot: Slot<RobotEventsCachePayload[RobotEventsResource]>): void {
		if (resource === 'teams') this.teams = slot as Slot<RobotEventsCachePayload['teams']>;
		else if (resource === 'rankings') this.rankings = slot as Slot<RobotEventsCachePayload['rankings']>;
		else if (resource === 'skills') this.skills = slot as Slot<RobotEventsCachePayload['skills']>;
		else this.matches = slot as Slot<RobotEventsCachePayload['matches']>;
	}

	private armExpiry(resource: RobotEventsResource, started: number, remainingMs?: number): void {
		this.clearExpiry(resource);
		const remaining = Math.max(0, remainingMs ?? ROBOT_EVENTS_CACHE_FETCH_MS);
		this.expiryTimers[resource] = setTimeout(() => {
			if (this.read(resource).fetchingStarted !== started) return;
			const current = this.read(resource);
			this.write(resource, { ...current, fetchingStarted: 0, phase: current.phase === 'fetching' ? 'failed' : current.phase });
			this.notifyWaiters();
		}, remaining);
	}

	private async waitUntilIdle(resources: readonly RobotEventsResource[]): Promise<void> {
		while (resources.some((resource) => this.read(resource).phase === 'fetching')) {
			await new Promise<void>((resolve) => {
				this.waiters.push(resolve);
				if (!resources.some((resource) => this.read(resource).phase === 'fetching')) this.notifyWaiters();
			});
		}
	}

	private notifyWaiters(): void {
		const waiters = this.waiters;
		this.waiters = [];
		for (const waiter of waiters) waiter();
	}

	private clearExpiry(resource: RobotEventsResource): void {
		const timer = this.expiryTimers[resource];
		if (timer !== undefined) clearTimeout(timer);
		delete this.expiryTimers[resource];
	}
}

export const robotEventsCache = new RobotEventsCacheStore();

export { ATTENDANCE_ROBOT_EVENTS_RESOURCES, EXCELLENCE_ROBOT_EVENTS_RESOURCES, TEAM_SCHEDULE_ROBOT_EVENTS_RESOURCES };
