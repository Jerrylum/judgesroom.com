/** Overview shown at the top of the generated API reference. `{base}` is filled with the request origin when the document is served. */
export const ROOM_API_DESCRIPTION = [
	"Build displays, reports, and event tools using live data from a Judges' Room—or connect an AI assistant to help set up and run your event.",
	'New to the API? Visit the **[API Guide & AI Agent Showcase]({base}/api)** for step-by-step workflows, copy-ready AI prompts, and real-world usage examples.',
	'## AI agent skills',
	'Give an AI assistant one of these ready-made skill guides along with your room API key or Judge Advisor join link:',
	[
		'- **Initialize judges, groups & conflict-free assignments:** `{base}/api/skills/initialize-judges-room.md`',
		'- **Create judge accounts & send personal invite emails:** `{base}/api/skills/invite-judges.md`',
		'- **Set up a room VEX Events API Token:** `{base}/api/skills/setup-vex-events-token.md`',
		'- **Generate an Award Ceremony script from winners:** `{base}/api/skills/award-ceremony-script.md`',
		'- **Add, edit, or reorder the award list:** `{base}/api/skills/manage-awards.md`'
	].join('\n'),
	'## Authentication',
	'Most endpoints authenticate with a **room API key**. A Judge Advisor can create one inside the room, or you can generate one from a join link with `POST /api/v1/rooms/{roomId}/api-keys`. Send the key in the `Authorization` header:\n\n`Authorization: Bearer jr_...`',
	[
		'- **Least privilege:** select only the scopes your tool needs (`event:read`, `event:write`, `teams:read`, `teams:write`, `awards:read`, `awards:write`, `award_winners:read`, `access:read`, `access:write`, `judges:read`, `judges:write`, `judge_groups:read`, `judge_groups:write`, `robotevents:read`, `robotevents:write`). Write scopes do not imply read scopes.',
		'- **Shown once:** each key is displayed only when created and is bound to one room. It is not a join link and does not expose the room ID.',
		'- **Key management:** treat keys like passwords and revoke them in the room when no longer needed. A room can hold up to **10 API keys**.',
		'- **Endpoints without a room API key:** `POST /api/v1/rooms/{roomId}/api-keys` (uses a join link) and `POST /api/v1/robotevents/fetch` (uses a server-issued seal or room credentials).'
	].join('\n'),
	'## Event & teams',
	[
		'- **Event (`event:read`, `event:write`):** read public event metadata, including notebook and interview rubric score steps. Write the event name, judging method, notebook submission method, and those score steps. A judging-method change does not move teams. Changing the notebook method updates notebook review statuses. Changing a score step does not rewrite existing scores.',
		'- **Teams (`teams:read`, `teams:write`):** read the public team directory. Write event-defined team groups by team number. These groups are not judge groups. A new group name creates that group by placing a team in it.',
		'- **Awards (`awards:read`, `awards:write`):** read or replace the configured award list. For official awards, provide only `name` and `winnersCount`. For custom awards, you can update `acceptedGrades`, `winnersCount`, `requireNotebook`, and `requireTeamInterview`. Excellence Award and Design Award remain required. Removing an award deletes its rankings, final nominations, and no-winner marks.'
	].join('\n'),
	'## Judges & judge groups',
	[
		'- **Judges (`judges:read`, `judges:write`):** list, create, update, remove, or replace judges (up to **100 judges** per room). Judge access tokens are never returned. Every judge must belong to an existing judge group—judge endpoints do not create groups.',
		"- **Judge groups (`judge_groups:read`, `judge_groups:write`):** inspect groups, their judges, and team assignments, create or update a group's name, remove groups, and reassign teams between existing groups. Updating a name keeps that group's judges, team assignments, rankings, and final nominations. Removing a group also removes and disconnects its judges (deleting rubrics they scored), unassigns its teams, and deletes that group's rankings and final nominations. A room keeps at least **1** and at most **20** judge groups."
	].join('\n'),
	'## Award publication',
	'`event:read` and `teams:read` are available throughout judging. `award_winners:read` returns an empty `awards: []` list until a Judge Advisor publishes the winners, and returns `awards: []` again if they are unpublished. Check `judgingStep` to distinguish between these states.',
	'## Access',
	'- **Access (`access:read`, `access:write`):** read the room id and, while access control is on, the join-link token for the Judge Advisor and each judge. Write access turns access control on or off, and rotates one join-link token. `access:read` is equivalent to holding every current join link. Judge endpoints still omit tokens.',
	'## VEX Events',
	'A VEX Events API Token authenticates downloads of `teams`, `rankings`, `skills`, and `matches`. An **API token pool** is a set of those tokens shared by many clients or rooms, so one token is not used by every request.',
	[
		'- **Room private token:** `GET /api/v1/robotevents/token` reports whether this room has its own token (`robotevents:read`). `PUT /api/v1/robotevents/token` saves it (`robotevents:write`). Downloads then use that token. Send an empty `token` to clear it. The token is never returned.',
		"- **Server private token pool:** tokens configured on the Judges' Room server. A room without its own token uses one token from this pool. The same room always receives the same pool token.",
		"- **Client public token pool:** tokens built into the Judges' Room client. When neither the room nor the server has a token, the browser fetches VEX Events itself with this pool."
	].join('\n'),
	"Use `POST /api/v1/robotevents/fetch` to fetch those resources on behalf of a room without a room API key. When a room asks a browser to refetch, it tells the browser how to proceed: call this endpoint when the room has its own VEX Events API Token or the server has a private token pool, or fetch directly with the browser's public token pool when neither is available. See the **VEX Events** section below for full details.",
	'## Rate limits & errors',
	"Each room holds **1,800,000 credits**, refilled by **300,000** every 10 seconds, shared by the room API, the open Judges' Room, and photo uploads. **1 row read = 1 credit. 1 row written = 1,000 credits. 1 room API request = 200 credits.** Indexes count as extra rows written, so replacing a roster costs about 1,000 credits per billed write row, plus the request charge. A small GET starts at 200 credits, then adds the rows it reads. `429 Too Many Requests` means the balance was already empty when the request started. The request that spends the last of the balance still succeeds. A large create leaves whatever balance remains, so later small requests still run. Credits return at 300,000 every 10 seconds.",
	[
		'- **VEX Events fetch:** 50 upstream pages per minute per room (with or without BYOT), plus 300 upstream pages per minute shared across the server private token pool. That limit is separate from the room credit budget.'
	].join('\n'),
	[
		'- **`401 Unauthorized`:** intentionally covers a missing, invalid, revoked, or out-of-scope key, as well as an unknown room.',
		'- **`400 Bad Request` (event):** returns an `error` code of `invalid_request`.',
		'- **`400 Bad Request` (teams):** returns an `error` code of `invalid_request` or `unknown_team`.',
		'- **`400 Bad Request` (awards):** returns an `error` code of `invalid_request`, `award_not_available`, `required_award`, or `award_type_locked`.',
		'- **`400 Bad Request` (judges):** returns an `error` code of `invalid_request`, `unknown_judge_group`, or `too_many_judges`.',
		'- **`400 Bad Request` (judge groups):** returns an `error` code of `invalid_request`, `unknown_judge_group`, `unknown_team`, `last_judge_group`, or `too_many_judge_groups`.',
		'- **`400 Bad Request` (access):** returns an `error` code of `invalid_request`, `access_control_disabled`, or `unknown_judge`.'
	].join('\n')
].join('\n\n');

/** Replace `{base}` with the origin that served this response, such as `https://beta.judgesroom.com`. */
export function withRequestOrigin(text: string, requestUrl: string): string {
	return text.replaceAll('{base}', new URL(requestUrl).origin);
}
