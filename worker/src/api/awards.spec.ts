import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { AwardsResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { apiKeys, awardRankings, awards, metadata } from '../db/schema';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { readAwards, replaceAwardsForApi } from './awards';
import { eq } from 'drizzle-orm';

const excellence = {
	name: 'Excellence Award',
	type: 'judged' as const,
	acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
	winnersCount: 1,
	requireNotebook: true,
	requireTeamInterview: true
};

const design = {
	name: 'Design Award',
	type: 'judged' as const,
	acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
	winnersCount: 1,
	requireNotebook: true,
	requireTeamInterview: true
};

const innovate = {
	name: 'Innovate Award',
	type: 'judged' as const,
	acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
	winnersCount: 1,
	requireNotebook: true,
	requireTeamInterview: true
};

const custom = {
	name: 'Community Choice Award',
	acceptedGrades: ['Middle School'] as ('Middle School')[],
	winnersCount: 1,
	requireNotebook: false,
	requireTeamInterview: true
};

const teamwork = {
	name: 'Teamwork Champion Award',
	winnersCount: 2
};

function writeBody(overrides?: {
	performance?: unknown[];
	judged?: unknown[];
	volunteer?: unknown[];
}) {
	return {
		performance_awards: overrides?.performance ?? [teamwork],
		judged_awards: overrides?.judged ?? [
			{ name: 'Excellence Award', winnersCount: 1 },
			{ name: 'Design Award', winnersCount: 1 },
			{ name: 'Innovate Award', winnersCount: 1 },
			custom
		],
		volunteer_nominated_awards: overrides?.volunteer ?? []
	};
}

describe('awards API', () => {
	let context: ServerContext & { cleanup: () => void };
	let notifications: { path: string }[];

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		await context.db.delete(awards);
		await context.db.insert(awards).values([
			{ ...teamworkAward(), position: 0 },
			{ ...excellence, position: 1 },
			{ ...design, position: 2 },
			{ ...innovate, position: 3 },
			{
				name: custom.name,
				type: 'judged',
				acceptedGrades: custom.acceptedGrades,
				winnersCount: custom.winnersCount,
				requireNotebook: custom.requireNotebook,
				requireTeamInterview: custom.requireTeamInterview,
				position: 4
			}
		]);
		notifications = [];
		context.network.broadcastNotification = (notification) => {
			notifications.push({ path: notification.path });
		};
	});

	afterEach(() => {
		context.cleanup();
	});

	function teamworkAward() {
		return {
			name: 'Teamwork Champion Award',
			type: 'performance' as const,
			acceptedGrades: ['Elementary School', 'Middle School'],
			winnersCount: 2,
			requireNotebook: false,
			requireTeamInterview: false
		};
	}

	async function insertKey(keyIdHex: string, scopes: string[]) {
		const id = await hashApiKeyIdHex(keyIdHex);
		await context.db.insert(apiKeys).values({
			id: id ?? keyIdHex,
			name: 'Awards',
			scopes,
			createdAt: new Date('2026-11-29T00:00:00Z')
		});
	}

	it('returns categorized awards for a key with awards:read', async () => {
		await insertKey('ab'.repeat(16), ['awards:read']);
		const listed = AwardsResponseSchema.parse(await readAwards(context.db, 'ab'.repeat(16)));
		expect(listed.performance_awards.map((award) => award.name)).toEqual(['Teamwork Champion Award']);
		expect(listed.judged_awards.map((award) => award.name)).toEqual([
			'Excellence Award',
			'Design Award',
			'Innovate Award',
			'Community Choice Award'
		]);
		expect(listed.judged_awards[0]?.winnersCount).toBe(1);
	});

	it('collapses stored grade-specific Excellence and Design into winnersCount 2', async () => {
		await insertKey('ab'.repeat(16), ['awards:read']);
		await context.db.update(metadata).set({ program: 'V5RC', eventGradeLevel: 'Blended' });
		await context.db.delete(awards);
		await context.db.insert(awards).values([
			{
				name: 'Excellence Award - High School',
				type: 'judged',
				acceptedGrades: ['High School'],
				winnersCount: 1,
				requireNotebook: true,
				requireTeamInterview: true,
				position: 0
			},
			{
				name: 'Excellence Award - Middle School',
				type: 'judged',
				acceptedGrades: ['Middle School'],
				winnersCount: 1,
				requireNotebook: true,
				requireTeamInterview: true,
				position: 1
			},
			{
				name: 'Design Award - High School',
				type: 'judged',
				acceptedGrades: ['High School'],
				winnersCount: 1,
				requireNotebook: true,
				requireTeamInterview: true,
				position: 2
			},
			{
				name: 'Design Award - Middle School',
				type: 'judged',
				acceptedGrades: ['Middle School'],
				winnersCount: 1,
				requireNotebook: true,
				requireTeamInterview: true,
				position: 3
			}
		]);

		const listed = AwardsResponseSchema.parse(await readAwards(context.db, 'ab'.repeat(16)));
		expect(listed.judged_awards).toEqual([
			{
				name: 'Excellence Award',
				type: 'judged',
				acceptedGrades: ['Middle School', 'High School'],
				winnersCount: 2,
				requireNotebook: true,
				requireTeamInterview: true
			},
			{
				name: 'Design Award',
				type: 'judged',
				acceptedGrades: ['Middle School', 'High School'],
				winnersCount: 2,
				requireNotebook: true,
				requireTeamInterview: true
			}
		]);
	});

	it('rejects a key without awards:read or awards:write', async () => {
		await insertKey('ef'.repeat(16), ['award_winners:read']);
		expect(await readAwards(context.db, 'ef'.repeat(16))).toBeNull();
		await insertKey('cd'.repeat(16), ['awards:read']);
		expect((await replaceAwardsForApi(context, 'cd'.repeat(16), writeBody())).status).toBe(401);
	});

	it('stores blended Excellence winnersCount 2 as grade-specific rows', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		await context.db.update(metadata).set({ program: 'V5RC', eventGradeLevel: 'Blended' });

		const replaced = await replaceAwardsForApi(context, 'ab'.repeat(16), {
			performance_awards: [],
			judged_awards: [
				{ name: 'Excellence Award', winnersCount: 2 },
				{ name: 'Design Award', winnersCount: 2 }
			],
			volunteer_nominated_awards: []
		});
		expect(replaced.status).toBe(200);
		const stored = await context.db.select({ name: awards.name, winnersCount: awards.winnersCount }).from(awards);
		expect(stored).toEqual([
			{ name: 'Excellence Award - High School', winnersCount: 1 },
			{ name: 'Excellence Award - Middle School', winnersCount: 1 },
			{ name: 'Design Award - High School', winnersCount: 1 },
			{ name: 'Design Award - Middle School', winnersCount: 1 }
		]);
		expect(AwardsResponseSchema.parse(await replaced.json()).judged_awards.map((award) => award.winnersCount)).toEqual([2, 2]);
	});

	it('stores Excellence winnersCount 1 as the generic row', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		const replaced = await replaceAwardsForApi(context, 'ab'.repeat(16), writeBody());
		expect(replaced.status).toBe(200);
		expect((await context.db.select().from(awards).where(eq(awards.name, 'Excellence Award')))[0]?.winnersCount).toBe(1);
	});

	it('rejects Excellence winnersCount 2 on a single-grade event', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		const replaced = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				judged: [
					{ name: 'Excellence Award', winnersCount: 2 },
					{ name: 'Design Award', winnersCount: 1 }
				]
			})
		);
		expect(replaced.status).toBe(400);
		expect(await replaced.json()).toEqual({ error: 'invalid_request' });
	});

	it('rejects judged awards that do not start with Excellence then Design', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		const replaced = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				judged: [
					{ name: 'Design Award', winnersCount: 1 },
					{ name: 'Excellence Award', winnersCount: 1 }
				]
			})
		);
		expect(replaced.status).toBe(400);
		expect(await replaced.json()).toEqual({ error: 'required_award' });
	});

	it('rejects a write that omits Excellence or Design', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		const replaced = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				judged: [{ name: 'Excellence Award', winnersCount: 1 }]
			})
		);
		expect(replaced.status).toBe(400);
		expect(await replaced.json()).toEqual({ error: 'required_award' });
	});

	it('fills official catalog fields and rejects extra official keys', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		const replaced = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				performance: [{ name: 'Teamwork Champion Award', winnersCount: 3 }]
			})
		);
		expect(replaced.status).toBe(200);
		expect(AwardsResponseSchema.parse(await replaced.json()).performance_awards[0]).toMatchObject({
			name: 'Teamwork Champion Award',
			type: 'performance',
			winnersCount: 3,
			requireNotebook: false
		});

		const extra = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				performance: [{ name: 'Teamwork Champion Award', winnersCount: 2, type: 'performance' }]
			})
		);
		expect(extra.status).toBe(400);
		expect(await extra.json()).toEqual({ error: 'invalid_request' });
	});

	it('creates a custom award and rejects a custom name that matches an official award', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		const created = await replaceAwardsForApi(context, 'ab'.repeat(16), writeBody());
		expect(created.status).toBe(200);

		const officialName = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				judged: [
					{ name: 'Excellence Award', winnersCount: 1 },
					{ name: 'Design Award', winnersCount: 1 },
					{
						name: 'Think Award',
						acceptedGrades: ['Middle School'],
						winnersCount: 1,
						requireNotebook: false,
						requireTeamInterview: false
					}
				]
			})
		);
		expect(officialName.status).toBe(400);
		expect(await officialName.json()).toEqual({ error: 'invalid_request' });
	});

	it('updates custom grades and requirements without deleting rankings', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		await context.db.insert(awardRankings).values({
			judgeGroupId: 'group-1',
			awardName: 'Community Choice Award',
			teamId: '550e8400-e29b-41d4-a716-446655440001',
			ranking: 1
		});

		const updated = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				judged: [
					{ name: 'Excellence Award', winnersCount: 1 },
					{ name: 'Design Award', winnersCount: 1 },
					{ name: 'Innovate Award', winnersCount: 1 },
					{
						name: 'Community Choice Award',
						acceptedGrades: ['Middle School'],
						winnersCount: 2,
						requireNotebook: true,
						requireTeamInterview: false
					}
				]
			})
		);
		expect(updated.status).toBe(200);
		expect(AwardsResponseSchema.parse(await updated.json()).judged_awards.at(-1)).toMatchObject({
			winnersCount: 2,
			requireNotebook: true,
			requireTeamInterview: false
		});
		expect(await context.db.select().from(awardRankings)).toHaveLength(1);
	});

	it('rejects moving an existing award to another category and keeps rankings', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		await context.db.insert(awardRankings).values({
			judgeGroupId: 'group-1',
			awardName: 'Community Choice Award',
			teamId: '550e8400-e29b-41d4-a716-446655440001',
			ranking: 1
		});

		const moved = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				performance: [teamwork, custom],
				judged: [
					{ name: 'Excellence Award', winnersCount: 1 },
					{ name: 'Design Award', winnersCount: 1 },
					{ name: 'Innovate Award', winnersCount: 1 }
				]
			})
		);
		expect(moved.status).toBe(400);
		expect(await moved.json()).toEqual({ error: 'award_type_locked' });
		expect(await context.db.select().from(awardRankings)).toHaveLength(1);
	});

	it('deletes an omitted award and cascades rankings', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		await context.db.insert(awardRankings).values({
			judgeGroupId: 'group-1',
			awardName: 'Innovate Award',
			teamId: '550e8400-e29b-41d4-a716-446655440001',
			ranking: 1
		});

		const replaced = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				judged: [
					{ name: 'Excellence Award', winnersCount: 1 },
					{ name: 'Design Award', winnersCount: 1 },
					custom
				]
			})
		);
		expect(replaced.status).toBe(200);
		expect(await context.db.select().from(awards).where(eq(awards.name, 'Innovate Award'))).toEqual([]);
		expect(await context.db.select().from(awardRankings)).toEqual([]);
		expect(notifications.map((item) => item.path)).toEqual(['onEventSetupUpdate']);
	});

	it('fills official notebook flags from a 2.0 room pin', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		await context.db.update(metadata).set({ program: 'V5RC', eventGradeLevel: 'HS Only', judgeGuideVersion: '2.0' });
		const replaced = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				performance: [],
				judged: [
					{ name: 'Excellence Award', winnersCount: 1 },
					{ name: 'Design Award', winnersCount: 1 },
					{ name: 'Think Award', winnersCount: 1 }
				]
			})
		);
		expect(replaced.status).toBe(200);
		expect((await context.db.select().from(awards).where(eq(awards.name, 'Think Award')))[0]?.requireNotebook).toBe(true);
	});

	it('fills official notebook flags from a 2026.12.16 room pin', async () => {
		await insertKey('ab'.repeat(16), ['awards:write']);
		await context.db.update(metadata).set({ program: 'V5RC', eventGradeLevel: 'HS Only', judgeGuideVersion: '2026.12.16' });
		const replaced = await replaceAwardsForApi(
			context,
			'ab'.repeat(16),
			writeBody({
				performance: [],
				judged: [
					{ name: 'Excellence Award', winnersCount: 1 },
					{ name: 'Design Award', winnersCount: 1 },
					{ name: 'Think Award', winnersCount: 1 }
				]
			})
		);
		expect(replaced.status).toBe(200);
		expect((await context.db.select().from(awards).where(eq(awards.name, 'Think Award')))[0]?.requireNotebook).toBe(false);
		expect((await context.db.select().from(awards).where(eq(awards.name, 'Excellence Award')))[0]?.requireNotebook).toBe(true);
	});
});
