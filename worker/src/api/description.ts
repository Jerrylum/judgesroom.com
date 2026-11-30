/** Overview shown at the top of the generated API reference. */
export const ROOM_API_DESCRIPTION = [
	"Build displays, reports, and event tools using live data from one Judges' Room.",
	'## Authentication',
	'A Judge Advisor creates an API key inside the room and gives the secret to the tool. Select only the scopes the tool needs. Send the key on every request:\n\n`Authorization: Bearer jr_...`\n\nThe key is shown only once. It is not a join link and does not contain the room id. Treat it like a password and revoke it from the room when it is no longer needed.',
	'## Judges',
	'`judges:read` lists judges. `judges:write` creates, updates, removes, and replaces judges. A write key does not grant the read call. Judge access tokens are never returned. A judge group must already exist; these calls do not create groups.',
	'## Judge groups',
	'`judge_groups:read` lists judge groups, the judges in each group, and the teams assigned to them. `judge_groups:write` adds a group, removes a group, and reassigns teams to groups that already exist. A write key does not grant the read call. Removing a group removes its judges and disconnects them. Rubrics scored by those judges are deleted with the judge. The room keeps at least one judge group and at most 20.',
	'## Award publication',
	'`event:read` and `teams:read` work throughout judging. `award_winners:read` returns `awards: []` until a Judge Advisor publishes the winners. Unpublishing makes the list empty again. Check `judgingStep` to distinguish these states.',
	'## Errors and limits',
	'`401` intentionally covers a missing, invalid, revoked, or out-of-scope key and an unknown room. Each room allows 500 reads and 500 writes per 60 seconds; excess requests receive `429`. Judge writes return `400` with `invalid_request`, `unknown_judge_group`, or `too_many_judges`. Judge group writes return `400` with `invalid_request`, `unknown_judge_group`, `unknown_team`, `judge_group_exists`, `last_judge_group`, or `too_many_judge_groups`. Use a modest polling interval and back off after `429`.'
].join('\n\n');
