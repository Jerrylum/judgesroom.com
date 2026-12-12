import { WRPCError } from '@jerrylum/wrpc/server';
import { TOO_MANY_JUDGE_GROUPS } from '@judgesroom.com/protocol/src/judging';
import { JUDGE_GROUPS_READ_SCOPE, JUDGE_GROUPS_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import type { SubmissionCache } from '@judgesroom.com/protocol/src/rubric';
import {
	AddJudgeGroupRequestSchema,
	RemoveJudgeGroupRequestSchema,
	ReassignJudgeGroupTeamsRequestSchema,
	type ApiJudgeGroup,
	type JudgeGroupApiError,
	type JudgeGroupsResponse
} from '@judgesroom.com/protocol/src/room-api';
import { asc, eq } from 'drizzle-orm';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { judgeGroups, judges, teams } from '../db/schema';
import { TOO_MANY_REQUESTS } from '../rate-limit';
import { broadcastDeviceListUpdate } from '../routes/device';
import { assertJudgeGroupCanBeSaved, getJudgeGroups, getRoomState, reassignTeamInTx, upsertJudgeGroup } from '../routes/essential';
import { getJudges } from '../routes/judge';
import { broadcastTopic, notificationClientSource } from '../routes/subscriptions';
import type { DatabaseOrTransaction, ServerContext } from '../server-router';
import { transaction } from '../utils';

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

function invalid(error: JudgeGroupApiError['error']): Response {
	return Response.json({ error } satisfies JudgeGroupApiError, { status: 400 });
}

async function requireScope(
	db: DatabaseOrTransaction,
	keyIdHex: string,
	scope: typeof JUDGE_GROUPS_READ_SCOPE | typeof JUDGE_GROUPS_WRITE_SCOPE
) {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(scope)) {
		return null;
	}
	return key;
}

async function charge(ctx: ServerContext, weight: number): Promise<Response | null> {
	try {
		await ctx.limits.consumeWriteBudget(weight);
		return null;
	} catch (error) {
		if (error instanceof WRPCError && error.code === TOO_MANY_REQUESTS) {
			return new Response('Too Many Requests', { status: 429 });
		}
		throw error;
	}
}

/** Groups, the judges inside each one, and teams that still need a group. */
async function loadJudgeGroups(db: DatabaseOrTransaction): Promise<JudgeGroupsResponse> {
	const groups = await getJudgeGroups(db);
	const roomJudges = await getJudges(db);
	const teamRows = await db.select({ id: teams.id, number: teams.number }).from(teams).orderBy(asc(teams.number));
	const numbers = new Map(teamRows.map((team) => [team.id, team.number]));
	const assigned = new Set(groups.flatMap((group) => group.assignedTeams));

	return {
		judgeGroups: groups.map((group) => ({
			id: group.id,
			name: group.name,
			assignedTeams: group.assignedTeams.flatMap((id) => {
				const number = numbers.get(id);
				return number ? [{ id, number }] : [];
			}),
			judges: roomJudges.filter((judge) => judge.groupId === group.id)
		})),
		unassignedTeams: teamRows.filter((team) => !assigned.has(team.id))
	};
}

async function broadcastRoomState(ctx: ServerContext): Promise<void> {
	const message = await getRoomState(ctx.db);
	ctx.network.broadcastNotification({ kind: 'notification', path: 'onEventSetupUpdate', input: message });
}

async function broadcastAssignments(ctx: ServerContext, movedCaches: SubmissionCache[], changed: boolean): Promise<void> {
	if (changed) {
		const groups = await getJudgeGroups(ctx.db);
		const assignments: Record<string, string[]> = {};
		for (const group of groups) {
			assignments[group.id] = group.assignedTeams;
		}
		ctx.network.broadcastNotification({ kind: 'notification', path: 'onReassignTeams', input: assignments });
	}
	if (movedCaches.length > 0) {
		await broadcastTopic(ctx.db, 'submissions', notificationClientSource(ctx.network), (client) => {
			void client.onSubmissionCacheUpdate.notify(movedCaches);
		});
	}
}

/** Look up the key, require judge_groups:read, and return groups with their judges and teams. */
export async function readJudgeGroups(db: DatabaseOrTransaction, keyIdHex: string): Promise<JudgeGroupsResponse | null> {
	const key = await requireScope(db, keyIdHex, JUDGE_GROUPS_READ_SCOPE);
	if (!key) {
		return null;
	}
	const body = await loadJudgeGroups(db);
	await markApiKeyUsed(db, key.id);
	return body;
}

/**
 * Create an empty judge group, or update the name of an existing one.
 * An existing id keeps its judges and team assignments and does not count toward the room limit.
 */
export async function updateJudgeGroupForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const limited = await charge(ctx, 2);
	if (limited) {
		return limited;
	}

	const key = await requireScope(ctx.db, keyIdHex, JUDGE_GROUPS_WRITE_SCOPE);
	if (!key) {
		return unauthorized();
	}
	const parsed = AddJudgeGroupRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	let previousName: string | null;
	try {
		previousName = await assertJudgeGroupCanBeSaved(ctx.db, parsed.data.id);
	} catch (error) {
		if (error instanceof WRPCError && error.code === TOO_MANY_JUDGE_GROUPS) {
			return invalid('too_many_judge_groups');
		}
		throw error;
	}

	await upsertJudgeGroup(ctx.db, parsed.data.id, parsed.data.name);
	if (previousName !== parsed.data.name) {
		await broadcastRoomState(ctx);
	}
	await markApiKeyUsed(ctx.db, key.id);

	if (previousName === null) {
		const created = {
			id: parsed.data.id,
			name: parsed.data.name,
			assignedTeams: [],
			judges: []
		} satisfies ApiJudgeGroup;
		return Response.json(created);
	}

	const groups = await loadJudgeGroups(ctx.db);
	const saved = groups.judgeGroups.find((group) => group.id === parsed.data.id);
	if (!saved) {
		return invalid('unknown_judge_group');
	}
	return Response.json(saved);
}

/**
 * Remove one judge group. The room must keep at least one group.
 * Judges in the group, and rubrics scored by those judges, are deleted by the group foreign keys.
 */
export async function removeJudgeGroupForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const limited = await charge(ctx, 4);
	if (limited) {
		return limited;
	}

	const key = await requireScope(ctx.db, keyIdHex, JUDGE_GROUPS_WRITE_SCOPE);
	if (!key) {
		return unauthorized();
	}
	const parsed = RemoveJudgeGroupRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	const existing = await ctx.db.select({ id: judgeGroups.id }).from(judgeGroups);
	const targetExists = existing.some((group) => group.id === parsed.data.judgeGroupId);
	if (!targetExists) {
		await markApiKeyUsed(ctx.db, key.id);
		return new Response(null, { status: 204 });
	}
	if (existing.length <= 1) {
		return invalid('last_judge_group');
	}

	const removedJudges = await ctx.db.select({ id: judges.id }).from(judges).where(eq(judges.groupId, parsed.data.judgeGroupId));
	await ctx.db.delete(judgeGroups).where(eq(judgeGroups.id, parsed.data.judgeGroupId));

	if (removedJudges.length > 0) {
		await Promise.all(removedJudges.map((judge) => ctx.network.kickJudge(judge.id)));
		await broadcastDeviceListUpdate(ctx, notificationClientSource(ctx.network));
	}
	await broadcastRoomState(ctx);
	await markApiKeyUsed(ctx.db, key.id);
	return new Response(null, { status: 204 });
}

/** Move one or many teams onto judge groups that already exist. */
export async function reassignJudgeGroupTeamsForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const limited = await charge(ctx, 1);
	if (limited) {
		return limited;
	}

	const key = await requireScope(ctx.db, keyIdHex, JUDGE_GROUPS_WRITE_SCOPE);
	if (!key) {
		return unauthorized();
	}
	const parsed = ReassignJudgeGroupTeamsRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	if (parsed.data.length > 0) {
		const limitedItems = await charge(ctx, parsed.data.length * 4);
		if (limitedItems) {
			return limitedItems;
		}
	}

	const seen = new Set<string>();
	for (const item of parsed.data) {
		if (seen.has(item.teamId)) {
			return invalid('invalid_request');
		}
		seen.add(item.teamId);
	}

	const groupIds = new Set((await ctx.db.select({ id: judgeGroups.id }).from(judgeGroups)).map((group) => group.id));
	const teamIds = new Set((await ctx.db.select({ id: teams.id }).from(teams)).map((team) => team.id));
	for (const item of parsed.data) {
		if (!groupIds.has(item.toJudgeGroupId)) {
			return invalid('unknown_judge_group');
		}
		if (!teamIds.has(item.teamId)) {
			return invalid('unknown_team');
		}
	}

	const { movedCaches, changed } = await transaction(ctx.db, async (tx) => {
		const moved: SubmissionCache[] = [];
		let didChange = false;
		for (const item of parsed.data) {
			const result = await reassignTeamInTx(tx, item.teamId, item.toJudgeGroupId);
			if (result.didReassign) {
				didChange = true;
			}
			moved.push(...result.movedCaches);
		}
		return { movedCaches: moved, changed: didChange };
	});

	await broadcastAssignments(ctx, movedCaches, changed);
	await markApiKeyUsed(ctx.db, key.id);
	return Response.json(await loadJudgeGroups(ctx.db));
}
