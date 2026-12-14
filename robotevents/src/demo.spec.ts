import { describe, expect, it, vi } from 'vitest';
import type { VexEventsClient } from 'events.vex';
import { downloadRobotEventsResources } from './download';

describe('demo event download', () => {
	it('returns the bundled lists without calling VEX Events', async () => {
		const paginatedGet = vi.fn();
		const client = { api: { PaginatedGET: paginatedGet } } as unknown as VexEventsClient;
		const payload = await downloadRobotEventsResources(client, 59999, 1, ['teams', 'rankings', 'skills', 'matches']);

		expect(paginatedGet).not.toHaveBeenCalled();
		expect(payload.teams?.[0]).toEqual({ number: '2700A', grade: 'Elementary School' });
		expect(payload.rankings?.[0]?.divisionId).toBe(1);
		expect(payload.rankings?.map((ranking) => ranking.rank)).toEqual(payload.rankings?.map((ranking) => ranking.rank).sort((a, b) => a - b));
		expect(payload.skills?.[0]).toMatchObject({ teamNumber: '4800B', driverScore: 100 });
		expect(payload.matches?.[0]?.name).toBe('TeamWork #1');
		expect(payload.matches?.[0]?.teamNumbers.length).toBeGreaterThan(0);
	});

	it('returns only the requested lists', async () => {
		const client = {} as VexEventsClient;
		const payload = await downloadRobotEventsResources(client, 59999, 1, ['rankings']);
		expect(Object.keys(payload)).toEqual(['rankings']);
	});
});
