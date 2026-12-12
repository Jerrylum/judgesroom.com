import { readEvent } from './event';
import { readTeams } from './teams';
import { readAwardWinners } from './award-winners';
import { readJudges, removeJudgeForApi, replaceJudgesForApi, updateJudgeForApi } from './judges';
import { readJudgeGroups, reassignJudgeGroupTeamsForApi, removeJudgeGroupForApi, updateJudgeGroupForApi } from './judge-groups';
import { createApiKeyFromJoin } from './issue-api-key';
import type { ServerContext } from '../server-router';

/** One Durable Object call for a bearer `/api/v1` route. Add an operation here when a bearer route is added. */
export type RoomApiCall =
	| { operation: 'getEvent'; keyIdHex: string }
	| { operation: 'getTeams'; keyIdHex: string }
	| { operation: 'getAwardWinners'; keyIdHex: string }
	| { operation: 'getJudges'; keyIdHex: string }
	| { operation: 'updateJudge'; keyIdHex: string; body: unknown }
	| { operation: 'removeJudge'; keyIdHex: string; body: unknown }
	| { operation: 'replaceJudges'; keyIdHex: string; body: unknown }
	| { operation: 'getJudgeGroups'; keyIdHex: string }
	| { operation: 'updateJudgeGroup'; keyIdHex: string; body: unknown }
	| { operation: 'removeJudgeGroup'; keyIdHex: string; body: unknown }
	| { operation: 'reassignJudgeGroupTeams'; keyIdHex: string; body: unknown }
	| { operation: 'createApiKeyFromJoin'; body: unknown };

export type RoomApiStub = {
	handleApiRequest(call: RoomApiCall): Promise<Response>;
};

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

/** Charge two reads before the key is checked. Runs before every public read. */
async function withReadBudget(ctx: ServerContext, read: () => Promise<unknown | null>): Promise<Response> {
	try {
		await ctx.limits.consumeReadBudget(2);
	} catch {
		return new Response('Too Many Requests', { status: 429 });
	}

	const body = await read();
	if (!body) {
		return unauthorized();
	}
	return Response.json(body);
}

/** Run one room API call. The Durable Object supplies the same context a wrpc call receives. */
export async function dispatchRoomApi(ctx: ServerContext, call: RoomApiCall): Promise<Response> {
	switch (call.operation) {
		case 'getEvent':
			return withReadBudget(ctx, () => readEvent(ctx.db, call.keyIdHex));
		case 'getTeams':
			return withReadBudget(ctx, () => readTeams(ctx.db, call.keyIdHex));
		case 'getAwardWinners':
			return withReadBudget(ctx, () => readAwardWinners(ctx.db, call.keyIdHex));
		case 'getJudges':
			return withReadBudget(ctx, () => readJudges(ctx.db, call.keyIdHex));
		case 'getJudgeGroups':
			return withReadBudget(ctx, () => readJudgeGroups(ctx.db, call.keyIdHex));
		case 'updateJudge':
			return updateJudgeForApi(ctx, call.keyIdHex, call.body);
		case 'removeJudge':
			return removeJudgeForApi(ctx, call.keyIdHex, call.body);
		case 'replaceJudges':
			return replaceJudgesForApi(ctx, call.keyIdHex, call.body);
		case 'updateJudgeGroup':
			return updateJudgeGroupForApi(ctx, call.keyIdHex, call.body);
		case 'removeJudgeGroup':
			return removeJudgeGroupForApi(ctx, call.keyIdHex, call.body);
		case 'reassignJudgeGroupTeams':
			return reassignJudgeGroupTeamsForApi(ctx, call.keyIdHex, call.body);
		case 'createApiKeyFromJoin':
			return createApiKeyFromJoin(ctx, call.body);
		default: {
			const unexpected: never = call;
			void unexpected;
			return new Response('Method not allowed', { status: 405 });
		}
	}
}
