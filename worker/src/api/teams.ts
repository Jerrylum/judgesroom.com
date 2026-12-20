import { asc, eq } from 'drizzle-orm';
import { TEAMS_READ_SCOPE, TEAMS_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import {
	AssignTeamGroupsRequestSchema,
	type TeamApiError,
	type TeamsResponse
} from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { teams } from '../db/schema';
import { getRoomState } from '../routes/essential';
import type { DatabaseOrTransaction, ServerContext } from '../server-router';
import { transaction } from '../utils';

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

function invalid(error: TeamApiError['error']): Response {
	return Response.json({ error } satisfies TeamApiError, { status: 400 });
}

async function loadPublicTeams(db: DatabaseOrTransaction): Promise<TeamsResponse> {
	const rows = await db
		.select({
			number: teams.number,
			name: teams.name,
			shortName: teams.shortName,
			school: teams.school,
			city: teams.city,
			state: teams.state,
			country: teams.country,
			grade: teams.grade,
			group: teams.group,
			absent: teams.absent
		})
		.from(teams)
		.orderBy(asc(teams.number));
	return { teams: rows };
}

async function broadcastRoomState(ctx: ServerContext): Promise<void> {
	const message = await getRoomState(ctx.db);
	ctx.network.broadcastNotification({ kind: 'notification', path: 'onEventSetupUpdate', input: message });
}

/** Look up the key, require teams:read, and return the public team directory. */
export async function readTeams(db: DatabaseOrTransaction, keyIdHex: string): Promise<TeamsResponse | null> {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(TEAMS_READ_SCOPE)) {
		return null;
	}

	const body = await loadPublicTeams(db);
	await markApiKeyUsed(db, key.id);
	return body;
}

/** Place one or many teams into team groups. Teams omitted from the list keep their current group. */
export async function assignTeamGroupsForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const key = await findApiKeyByKeyId(ctx.db, keyIdHex);
	if (!key || !key.scopes.includes(TEAMS_WRITE_SCOPE)) {
		return unauthorized();
	}

	const parsed = AssignTeamGroupsRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	const seen = new Set<string>();
	for (const item of parsed.data) {
		if (seen.has(item.teamNumber)) {
			return invalid('invalid_request');
		}
		seen.add(item.teamNumber);
	}

	const rows = await ctx.db.select({ number: teams.number, group: teams.group }).from(teams);
	const current = new Map(rows.map((team) => [team.number, team.group]));
	for (const item of parsed.data) {
		if (!current.has(item.teamNumber)) {
			return invalid('unknown_team');
		}
	}

	const changed = await transaction(ctx.db, async (tx) => {
		let didChange = false;
		for (const item of parsed.data) {
			if (current.get(item.teamNumber) === item.group) {
				continue;
			}
			await tx.update(teams).set({ group: item.group }).where(eq(teams.number, item.teamNumber));
			didChange = true;
		}
		return didChange;
	});

	if (changed) {
		await broadcastRoomState(ctx);
	}
	await markApiKeyUsed(ctx.db, key.id);
	return Response.json(await loadPublicTeams(ctx.db));
}
