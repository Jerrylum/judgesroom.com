/** Overview shown at the top of the generated API reference. */
export const ROOM_API_DESCRIPTION = [
	"Build displays, reports, and event tools using live data from one Judges' Room.",
	'## Authentication',
	'A Judge Advisor creates an API key inside the room and gives the secret to the tool. Select only the scopes the tool needs. Send the key on every request:\n\n`Authorization: Bearer jr_...`\n\nThe key is shown only once. It is not a join link and does not contain the room id. Treat it like a password and revoke it from the room when it is no longer needed.',
	'## Award publication',
	'`event:read` and `teams:read` work throughout judging. `award_winners:read` returns `awards: []` until a Judge Advisor publishes the winners. Unpublishing makes the list empty again. Check `judgingStep` to distinguish these states.',
	'## Errors and limits',
	'`401` intentionally covers a missing, invalid, revoked, or out-of-scope key and an unknown room. Each room allows 500 reads per 60 seconds; excess requests receive `429`. Use a modest polling interval and back off after `429`.'
].join('\n\n');
