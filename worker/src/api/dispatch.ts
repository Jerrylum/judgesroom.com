import { patchEventForApi, readEvent } from './event';
import { assignTeamGroupsForApi, readTeams } from './teams';
import { readAwards, replaceAwardsForApi } from './awards';
import { readAwardWinners } from './award-winners';
import { patchAccessForApi, readAccess, rotateAccessForApi } from './access';
import { readJudges, removeJudgeForApi, replaceJudgesForApi, updateJudgeForApi } from './judges';
import { readJudgeGroups, reassignJudgeGroupTeamsForApi, removeJudgeGroupForApi, updateJudgeGroupForApi } from './judge-groups';
import { createApiKeyFromJoin } from './issue-api-key';
import { readRobotEventsApiTokenStatus, setRobotEventsApiTokenForApi } from './robotevents-token';
import type { ServerContext } from '../server-router';

/** One Durable Object call for a bearer `/api/v1` route. Add an operation here when a bearer route is added. */
export type RoomApiCall =
	| { operation: 'getEvent'; keyIdHex: string }
	| { operation: 'patchEvent'; keyIdHex: string; body: unknown }
	| { operation: 'getTeams'; keyIdHex: string }
	| { operation: 'assignTeamGroups'; keyIdHex: string; body: unknown }
	| { operation: 'getAwards'; keyIdHex: string }
	| { operation: 'replaceAwards'; keyIdHex: string; body: unknown }
	| { operation: 'getAwardWinners'; keyIdHex: string }
	| { operation: 'getAccess'; keyIdHex: string }
	| { operation: 'patchAccess'; keyIdHex: string; body: unknown }
	| { operation: 'rotateAccess'; keyIdHex: string; body: unknown }
	| { operation: 'getJudges'; keyIdHex: string }
	| { operation: 'updateJudge'; keyIdHex: string; body: unknown }
	| { operation: 'removeJudge'; keyIdHex: string; body: unknown }
	| { operation: 'replaceJudges'; keyIdHex: string; body: unknown }
	| { operation: 'getJudgeGroups'; keyIdHex: string }
	| { operation: 'updateJudgeGroup'; keyIdHex: string; body: unknown }
	| { operation: 'removeJudgeGroup'; keyIdHex: string; body: unknown }
	| { operation: 'reassignJudgeGroupTeams'; keyIdHex: string; body: unknown }
	| { operation: 'getRobotEventsApiTokenStatus'; keyIdHex: string }
	| { operation: 'setRobotEventsApiToken'; keyIdHex: string; body: unknown }
	| { operation: 'createApiKeyFromJoin'; body: unknown };

export type RoomApiStub = {
	handleApiRequest(call: RoomApiCall): Promise<Response>;
};

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

async function jsonOrUnauthorized(read: () => Promise<unknown | null>): Promise<Response> {
	const body = await read();
	if (!body) {
		return unauthorized();
	}
	return Response.json(body);
}

/** Run one room API call. The Durable Object supplies wrpc context plus the public room id for access responses. */
export async function dispatchRoomApi(ctx: ServerContext, call: RoomApiCall, roomId: string | null): Promise<Response> {
	switch (call.operation) {
		case 'getEvent':
			return jsonOrUnauthorized(() => readEvent(ctx.db, call.keyIdHex));
		case 'patchEvent':
			return patchEventForApi(ctx, call.keyIdHex, call.body);
		case 'getTeams':
			return jsonOrUnauthorized(() => readTeams(ctx.db, call.keyIdHex));
		case 'assignTeamGroups':
			return assignTeamGroupsForApi(ctx, call.keyIdHex, call.body);
		case 'getAwards':
			return jsonOrUnauthorized(() => readAwards(ctx.db, call.keyIdHex));
		case 'replaceAwards':
			return replaceAwardsForApi(ctx, call.keyIdHex, call.body);
		case 'getAwardWinners':
			return jsonOrUnauthorized(() => readAwardWinners(ctx.db, call.keyIdHex));
		case 'getAccess':
			return jsonOrUnauthorized(() => readAccess(ctx, call.keyIdHex, roomId));
		case 'patchAccess':
			return patchAccessForApi(ctx, call.keyIdHex, call.body, roomId);
		case 'rotateAccess':
			return rotateAccessForApi(ctx, call.keyIdHex, call.body, roomId);
		case 'getJudges':
			return jsonOrUnauthorized(() => readJudges(ctx.db, call.keyIdHex));
		case 'getJudgeGroups':
			return jsonOrUnauthorized(() => readJudgeGroups(ctx.db, call.keyIdHex));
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
		case 'getRobotEventsApiTokenStatus':
			return jsonOrUnauthorized(() => readRobotEventsApiTokenStatus(ctx.db, call.keyIdHex));
		case 'setRobotEventsApiToken':
			return setRobotEventsApiTokenForApi(ctx, call.keyIdHex, call.body);
		case 'createApiKeyFromJoin':
			return createApiKeyFromJoin(ctx, call.body);
		default: {
			const unexpected: never = call;
			void unexpected;
			return new Response('Method not allowed', { status: 405 });
		}
	}
}
