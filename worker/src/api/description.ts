/** Overview shown at the top of the generated API reference. `{base}` is filled with the request origin when the document is served. */
export const ROOM_API_DESCRIPTION = [
	"Build displays, reports, and event tools using live data from a Judges' Room.",
	'Using an AI agent to set up judges, judge groups, and team assignments from a volunteer roster? Follow the setup guide at {base}/api/skills/initialize-judges-room.md.',
	'## Authentication',
	'Most endpoints authenticate with a **room API key**. A Judge Advisor can create one inside the room, or you can generate one from a join link with `POST /api/v1/rooms/{roomId}/api-keys`. Send the key in the `Authorization` header:\n\n`Authorization: Bearer jr_...`',
	[
		'- **Least privilege:** select only the scopes your tool needs (`event:read`, `teams:read`, `award_winners:read`, `judges:read`, `judges:write`, `judge_groups:read`, `judge_groups:write`). Write scopes do not imply read scopes.',
		'- **Shown once:** each key is displayed only when created and is bound to one room. It is not a join link and does not expose the room ID.',
		'- **Key management:** treat keys like passwords and revoke them in the room when no longer needed. A room can hold up to **10 API keys**.',
		'- **Endpoints without a room API key:** `POST /api/v1/rooms/{roomId}/api-keys` (uses a join link) and `POST /api/v1/robotevents/fetch` (uses a server-issued seal or room credentials).'
	].join('\n'),
	'## Judges & judge groups',
	[
		'- **Judges (`judges:read`, `judges:write`):** list, create, update, remove, or replace judges (up to **100 judges** per room). Judge access tokens are never returned. Every judge must belong to an existing judge group—judge endpoints do not create groups.',
		"- **Judge groups (`judge_groups:read`, `judge_groups:write`):** inspect groups, their judges, and team assignments, create or update a group's name, remove groups, and reassign teams between existing groups. Updating a name keeps that group's judges, team assignments, rankings, and final nominations. Removing a group also removes and disconnects its judges (deleting rubrics they scored), unassigns its teams, and deletes that group's rankings and final nominations. A room keeps at least **1** and at most **20** judge groups."
	].join('\n'),
	'## Award publication',
	'`event:read` and `teams:read` are available throughout judging. `award_winners:read` returns an empty `awards: []` list until a Judge Advisor publishes the winners, and returns `awards: []` again if they are unpublished. Check `judgingStep` to distinguish between these states.',
	'## VEX Events',
	"Use `POST /api/v1/robotevents/fetch` to fetch public VEX Events resources (`teams`, `rankings`, `skills`, `matches`) on behalf of a room without a room API key. When a room asks a browser to refetch, it tells the browser how to proceed: call this endpoint when the room has its own VEX Events API Token (BYOT) or the server has a private token pool (using a short-lived **seal** on deployments with a seal key, or room credentials on deployments without one), or fetch directly with the browser's public token pool when neither is available. See the **VEX Events** section below for full details.",
	'## Rate limits & errors',
	'Each room allows **500 reads** and **500 writes** per 60-second window. Fixed charges on room API endpoints are deducted before the key and body are checked; bulk per-item charges apply only after the request body passes validation. Exceeding a limit returns `429 Too Many Requests`—use a modest polling interval and back off after `429`.',
	[
		'- **Reads (2 reads each):** `GET /api/v1/event`, `GET /api/v1/teams`, `GET /api/v1/judges`, `GET /api/v1/judge-groups`, and `GET /api/v1/award-winners`.',
		'- **Single writes:** `POST /api/v1/judges` (2 writes), `DELETE /api/v1/judges` (4 writes), `POST /api/v1/judge-groups` (2 writes), and `DELETE /api/v1/judge-groups` (4 writes).',
		'- **Bulk writes:** `PUT /api/v1/judges` (1 write up front + 2 writes per judge after validation) and `POST /api/v1/judge-groups/assignments` (1 write up front + 4 writes per team after validation).',
		'- **API key creation:** `POST /api/v1/rooms/{roomId}/api-keys` (2 writes after body validation, before checking auth or the 10-key limit; invalid bodies are not charged).',
		'- **VEX Events fetch:** 50 upstream pages per minute per room (with or without BYOT), plus 300 upstream pages per minute shared across the server private token pool.'
	].join('\n'),
	[
		'- **`401 Unauthorized`:** intentionally covers a missing, invalid, revoked, or out-of-scope key, as well as an unknown room.',
		'- **`400 Bad Request` (judges):** returns an `error` code of `invalid_request`, `unknown_judge_group`, or `too_many_judges`.',
		'- **`400 Bad Request` (judge groups):** returns an `error` code of `invalid_request`, `unknown_judge_group`, `unknown_team`, `last_judge_group`, or `too_many_judge_groups`.'
	].join('\n')
].join('\n\n');

/** Replace `{base}` with the origin that served this response, such as `https://beta.judgesroom.com`. */
export function withRequestOrigin(text: string, requestUrl: string): string {
	return text.replaceAll('{base}', new URL(requestUrl).origin);
}
