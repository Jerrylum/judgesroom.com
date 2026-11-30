/** Overview shown at the top of the generated API reference. `{base}` is filled with the request origin when the document is served. */
export const ROOM_API_DESCRIPTION = [
	"Build displays, reports, and event tools using live data from one Judges' Room.",
	'An agent setting up judges, groups, and team assignments from a volunteer roster should follow {base}/api/skills/initialize-judges-room.md',
	'## Authentication',
	'A Judge Advisor creates an API key inside the room, or `POST /api/v1/rooms/{roomId}/api-keys` creates one from a join link. Select only the scopes the tool needs. Send the key on later requests:\n\n`Authorization: Bearer jr_...`\n\nThe key is shown only once. It is not a join link and does not contain the room id. Treat it like a password and revoke it from the room when it is no longer needed. A room holds at most 10 keys.',
	'## Judges',
	'`judges:read` lists judges. `judges:write` creates, updates, removes, and replaces judges. A write key does not grant the read call. Judge access tokens are never returned. A judge group must already exist; these calls do not create groups.',
	'## Judge groups',
	'`judge_groups:read` lists judge groups, the judges in each group, and the teams assigned to them. `judge_groups:write` adds a group, removes a group, and reassigns teams to groups that already exist. A write key does not grant the read call. Removing a group removes its judges and disconnects them. Rubrics scored by those judges are deleted with the judge. The room keeps at least one judge group and at most 20.',
	'## Award publication',
	'`event:read` and `teams:read` work throughout judging. `award_winners:read` returns `awards: []` until a Judge Advisor publishes the winners. Unpublishing makes the list empty again. Check `judgingStep` to distinguish these states.',
	'## Errors and limits',
	'Each room allows 500 reads and 500 writes per 60 seconds. A fixed charge is taken before the key and the body are checked. A list is charged for its judges or teams only after the body is accepted. Excess requests receive `429`.',
	'Every read uses 2 reads: `GET /api/v1/event`, `GET /api/v1/teams`, `GET /api/v1/judges`, `GET /api/v1/judge-groups`, and `GET /api/v1/award-winners`.',
	'`POST /api/v1/judges` uses 2 writes. `DELETE /api/v1/judges` uses 4 writes. `PUT /api/v1/judges` uses 1 write before the body is checked, then 2 writes for each judge after the body is accepted.',
	'`POST /api/v1/judge-groups` uses 2 writes. `DELETE /api/v1/judge-groups` uses 4 writes. `POST /api/v1/judge-groups/assignments` uses 1 write before the body is checked, then 4 writes for each team after the body is accepted.',
	'`POST /api/v1/rooms/{roomId}/api-keys` uses 2 writes after the body is accepted, before auth and the key limit are checked. A body that fails validation is not charged. When access control is on, `auth` must be the Judge Advisor token from the join link.',
	'`401` intentionally covers a missing, invalid, revoked, or out-of-scope key and an unknown room. Judge writes return `400` with `invalid_request`, `unknown_judge_group`, or `too_many_judges`. Judge group writes return `400` with `invalid_request`, `unknown_judge_group`, `unknown_team`, `judge_group_exists`, `last_judge_group`, or `too_many_judge_groups`. Use a modest polling interval and back off after `429`.'
].join('\n\n');

/** Replace `{base}` with the origin that served this response, such as `https://beta.judgesroom.com`. */
export function withRequestOrigin(text: string, requestUrl: string): string {
	return text.replaceAll('{base}', new URL(requestUrl).origin);
}
