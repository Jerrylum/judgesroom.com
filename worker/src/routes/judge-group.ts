import {
	LAST_JUDGE_GROUP,
	MAX_JUDGE_GROUPS_PER_ROOM,
	RandomlyAssignTeamsInputSchema,
	ReassignTeamInputSchema,
	RemoveJudgeGroupInputSchema,
	RenameJudgeGroupInputSchema,
	TOO_MANY_JUDGE_GROUPS,
	type JudgeGroup
} from '@judgesroom.com/protocol/src/judging';
import { WRPCError, type WRPCRootObject } from '@jerrylum/wrpc/server';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { assertAuthenticatedJudgeAdvisor } from '../access/tokens';
import type { ClientRouter } from '../client-router';
import { judgeGroups, judgeGroupsAssignedTeams, judgeGroupsSubmissionsCache, judges, teams } from '../db/schema';
import type { SubmissionCache } from '@judgesroom.com/protocol/src/rubric';
import type { DatabaseOrTransaction, ServerContext, Transaction } from '../server-router';
import { transaction } from '../utils';
import { broadcastDeviceListUpdate } from './device';
import { getRoomState } from './essential';
import { broadcastTopic, type ClientSource } from './subscriptions';

/**
 * Result of moving a team between judge groups.
 * Reviewed teams, award rankings, and final nomination judgeGroupId are intentionally
 * left on the old group — the team may still appear on that group's reviewed∪ranking boards.
 */
export type ReassignTeamResult = {
	movedCaches: SubmissionCache[];
	didReassign: boolean;
};

/** Procedure session: room broadcast + ClientSource for topic fanout. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ReassignBroadcastSession = ClientSource & { broadcast: any };

const emptyReassignResult: ReassignTeamResult = {
	movedCaches: [],
	didReassign: false
};

export type RemoveJudgeGroupOutcome = { status: 'removed'; removedJudgeIds: string[] } | { status: 'missing' } | { status: 'last' };

export async function getJudgeGroups(db: DatabaseOrTransaction): Promise<JudgeGroup[]> {
	const rows = await db
		.select({ id: judgeGroups.id, name: judgeGroups.name, teamId: teams.id, order: judgeGroupsAssignedTeams.order })
		.from(judgeGroups)
		.leftJoin(judgeGroupsAssignedTeams, eq(judgeGroupsAssignedTeams.judgeGroupId, judgeGroups.id))
		.leftJoin(teams, eq(teams.id, judgeGroupsAssignedTeams.teamId))
		.orderBy(asc(sql`${judgeGroups}.rowid`), asc(judgeGroupsAssignedTeams.order));

	const groupsMap = new Map<string, JudgeGroup>();
	for (const row of rows) {
		let group = groupsMap.get(row.id);
		if (!group) {
			group = { id: row.id, name: row.name, assignedTeams: [] };
			groupsMap.set(row.id, group);
		}
		if (row.teamId) {
			group.assignedTeams.push(row.teamId);
		}
	}
	return Array.from(groupsMap.values());
}

/** Reject a judge-group list larger than MAX_JUDGE_GROUPS_PER_ROOM. */
export function assertJudgeGroupCount(size: number): void {
	if (size > MAX_JUDGE_GROUPS_PER_ROOM) {
		throw new WRPCError(`A Judges' Room can have at most ${MAX_JUDGE_GROUPS_PER_ROOM} judge groups`, TOO_MANY_JUDGE_GROUPS);
	}
}

export async function reassignTeamInTx(tx: Transaction, teamId: string, toJudgeGroupId: string): Promise<ReassignTeamResult> {
	const [maxOrderRow] = await tx
		.select({ order: judgeGroupsAssignedTeams.order })
		.from(judgeGroupsAssignedTeams)
		.orderBy(desc(judgeGroupsAssignedTeams.order))
		.limit(1);
	const nextOrder = (maxOrderRow?.order ?? -1) + 1;

	// Upsert assignment. setWhere skips the update when already in the target group
	// (RETURNING empty ⇒ no-op). Invalid team/group ids fail via FK.
	const upserted = await tx
		.insert(judgeGroupsAssignedTeams)
		.values({
			teamId,
			judgeGroupId: toJudgeGroupId,
			order: nextOrder
		})
		.onConflictDoUpdate({
			target: [judgeGroupsAssignedTeams.teamId],
			set: {
				judgeGroupId: toJudgeGroupId,
				order: nextOrder
			},
			setWhere: ne(judgeGroupsAssignedTeams.judgeGroupId, toJudgeGroupId)
		})
		.returning({ teamId: judgeGroupsAssignedTeams.teamId });

	if (upserted.length === 0) {
		return emptyReassignResult;
	}

	const movedCaches = (await tx
		.update(judgeGroupsSubmissionsCache)
		.set({ judgeGroupId: toJudgeGroupId })
		.where(eq(judgeGroupsSubmissionsCache.teamId, teamId))
		.returning()) satisfies SubmissionCache[];

	return {
		movedCaches,
		didReassign: true
	};
}

export async function reassignTeam(db: DatabaseOrTransaction, teamId: string, toJudgeGroupId: string): Promise<ReassignTeamResult> {
	return transaction(db, async (tx) => reassignTeamInTx(tx, teamId, toJudgeGroupId));
}

/**
 * Place every listed team that exists in the room, absent or present.
 * A team id that is not in the room is left untouched.
 * Each team uses the same upsert and submission-cache move as a single reassignment.
 */
export async function randomlyAssignTeams(
	db: DatabaseOrTransaction,
	assignments: { teamId: string; toJudgeGroupId: string }[]
): Promise<ReassignTeamResult> {
	return transaction(db, async (tx) => {
		const rows = await tx.select({ id: teams.id }).from(teams);
		const known = new Set(rows.map((row) => row.id));
		const movedCaches: SubmissionCache[] = [];
		let didReassign = false;
		for (const assignment of assignments) {
			if (!known.has(assignment.teamId)) continue;
			const result = await reassignTeamInTx(tx, assignment.teamId, assignment.toJudgeGroupId);
			if (!result.didReassign) continue;
			didReassign = true;
			movedCaches.push(...result.movedCaches);
		}
		return { movedCaches, didReassign };
	});
}

/**
 * Reject a new judge group that would exceed MAX_JUDGE_GROUPS_PER_ROOM.
 * Returns the current name when the id already exists. A new id returns null.
 */
export async function assertJudgeGroupCanBeSaved(db: DatabaseOrTransaction, id: string): Promise<string | null> {
	const groups = await db.select({ id: judgeGroups.id, name: judgeGroups.name }).from(judgeGroups);
	const existing = groups.find((group) => group.id === id);
	if (!existing) {
		assertJudgeGroupCount(groups.length + 1);
		return null;
	}
	return existing.name;
}

/** Insert a judge group, or set the name when the id already exists. Other tables stay untouched. */
export async function upsertJudgeGroup(db: DatabaseOrTransaction, id: string, name: string): Promise<void> {
	await db
		.insert(judgeGroups)
		.values({ id, name })
		.onConflictDoUpdate({
			target: [judgeGroups.id],
			set: { name }
		});
}

/**
 * Remove one judge group. The room must keep at least one group.
 * Judges, assignments, rubrics, rankings, and nominations for the group are deleted by foreign keys.
 * Assigned teams become unassigned.
 */
export async function removeJudgeGroup(db: DatabaseOrTransaction, judgeGroupId: string): Promise<RemoveJudgeGroupOutcome> {
	return transaction(db, async (tx) => {
		const existing = await tx.select({ id: judgeGroups.id }).from(judgeGroups);
		if (!existing.some((group) => group.id === judgeGroupId)) {
			return { status: 'missing' };
		}
		if (existing.length <= 1) {
			return { status: 'last' };
		}

		const removedJudges = await tx.select({ id: judges.id }).from(judges).where(eq(judges.groupId, judgeGroupId));
		await tx.delete(judgeGroups).where(eq(judgeGroups.id, judgeGroupId));
		return { status: 'removed', removedJudgeIds: removedJudges.map((judge) => judge.id) };
	});
}

/** Rename one judge group. Does not create a group. */
export async function renameJudgeGroup(db: DatabaseOrTransaction, id: string, name: string): Promise<'updated' | 'unchanged' | 'missing'> {
	const updated = await db
		.update(judgeGroups)
		.set({ name })
		.where(and(eq(judgeGroups.id, id), ne(judgeGroups.name, name)))
		.returning({ id: judgeGroups.id });
	if (updated.length > 0) {
		return 'updated';
	}

	const [existing] = await db.select({ id: judgeGroups.id }).from(judgeGroups).where(eq(judgeGroups.id, id)).limit(1);
	return existing ? 'unchanged' : 'missing';
}

export function broadcastReassignUpdate(db: DatabaseOrTransaction, session: ReassignBroadcastSession, result: ReassignTeamResult): void {
	if (!result.didReassign) return;

	void getJudgeGroups(db).then((groups) => {
		const assignments = Object.fromEntries(groups.map((group) => [group.id, group.assignedTeams]));
		session.broadcast().onReassignTeams.notify(assignments);
	});

	if (result.movedCaches.length > 0) {
		void broadcastTopic(db, 'submissions', session, async (client) => client.onSubmissionCacheUpdate.notify(result.movedCaches));
	}
}

export function buildJudgeGroupRoute(w: WRPCRootObject<object, ServerContext, Record<string, never>>) {
	return {
		reassignTeam: w.procedure.input(ReassignTeamInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			await ctx.limits.consumeWriteBudget(2);
			const result = await reassignTeam(ctx.db, input.teamId, input.toJudgeGroupId);
			broadcastReassignUpdate(ctx.db, session, result);
		}),
		randomlyAssignTeams: w.procedure.input(RandomlyAssignTeamsInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			const seen = new Set<string>();
			for (const assignment of input.assignments) {
				if (seen.has(assignment.teamId)) {
					throw new WRPCError('Each team can be assigned once');
				}
				seen.add(assignment.teamId);
			}
			if (input.assignments.length === 0) return;

			await ctx.limits.consumeWriteBudget(Math.max(2, input.assignments.length));
			const result = await randomlyAssignTeams(ctx.db, input.assignments);
			broadcastReassignUpdate(ctx.db, session, result);
		}),
		updateJudgeGroup: w.procedure.input(RenameJudgeGroupInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			await ctx.limits.consumeWriteBudget(1);
			const result = await renameJudgeGroup(ctx.db, input.id, input.name);
			if (result === 'missing') {
				throw new WRPCError('Judge group not found');
			}
			if (result !== 'updated') {
				return;
			}

			getRoomState(ctx.db).then((message) => {
				session.broadcast<ClientRouter>().onEventSetupUpdate.notify(message);
			});
		}),
		createJudgeGroup: w.procedure.input(RenameJudgeGroupInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			await ctx.limits.consumeWriteBudget(2);
			await assertJudgeGroupCanBeSaved(ctx.db, input.id);
			await upsertJudgeGroup(ctx.db, input.id, input.name);

			getRoomState(ctx.db).then((message) => {
				session.broadcast<ClientRouter>().onEventSetupUpdate.notify(message);
			});
		}),
		removeJudgeGroup: w.procedure.input(RemoveJudgeGroupInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			const existing = await ctx.db.select({ id: judgeGroups.id }).from(judgeGroups);
			if (!existing.some((group) => group.id === input.judgeGroupId)) {
				throw new WRPCError('Judge group not found');
			}
			if (existing.length <= 1) {
				throw new WRPCError("A Judges' Room keeps at least one judge group", LAST_JUDGE_GROUP);
			}

			await ctx.limits.consumeWriteBudget(4);
			const result = await removeJudgeGroup(ctx.db, input.judgeGroupId);
			if (result.status !== 'removed') {
				throw new WRPCError(
					result.status === 'last' ? "A Judges' Room keeps at least one judge group" : 'Judge group not found',
					result.status === 'last' ? LAST_JUDGE_GROUP : undefined
				);
			}

			if (result.removedJudgeIds.length > 0) {
				await Promise.all(result.removedJudgeIds.map((judgeId) => ctx.network.kickJudge(judgeId)));
				broadcastDeviceListUpdate(ctx, session);
			}
			getRoomState(ctx.db).then((message) => {
				session.broadcast<ClientRouter>().onEventSetupUpdate.notify(message);
			});
		})
	};
}
