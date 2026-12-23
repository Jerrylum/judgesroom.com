# Judges' Room API (v1)

Build displays, reports, and event tools using live data from one Judges' Room.

- API overview & AI agent workflow showcase: `GET /api`
- Human-readable interactive reference: `GET /api/docs`
- OpenAPI document for code generators and AI agents: `GET /api/v1/openapi.json`
- AI agent skill guides:
  - `GET /api/skills/initialize-judges-room.md` ([source](https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/initialize-judges-room.md)) — set up judge groups, judges, and conflict-free team assignments
  - `GET /api/skills/invite-judges.md` ([source](https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/invite-judges.md)) — create judge accounts, fetch personal join links, and send invite emails
  - `GET /api/skills/setup-vex-events-token.md` ([source](https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/setup-vex-events-token.md)) — apply for and save a private VEX Events API Token on the room
  - `GET /api/skills/award-ceremony-script.md` ([source](https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/award-ceremony-script.md)) — fill an award ceremony script from published winners
  - `GET /api/skills/manage-awards.md` ([source](https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/manage-awards.md)) — add, edit, reorder, or remove official and custom awards
- Hosted base URL: `https://judgesroom.com`

All documentation and skill endpoints are public. Room data requires a room API key.

## Get an API key

1. Join the room as its Judge Advisor.
2. Open the user menu and select **API Keys**.
3. Create a key, give it a descriptive name, and select only the scopes the tool needs.
4. Copy the key immediately. It is shown only once.

The key is not a room join link and does not contain the room id. Treat it like a password: do not place it in a URL, source control, screenshots, or browser-side code available to untrusted users. Revoke it from the room when the integration is no longer needed. A room holds at most 10 API keys. Revoking a key frees a slot.

## Create a key from a join link

`POST /api/v1/rooms/{roomId}/api-keys` creates a key without opening the room. `{roomId}` is the `roomId` query on the join link (`/join?roomId=...`). The body is JSON:

```json
{
  "name": "Roster setup",
  "scopes": [
    "event:read",
    "teams:read",
    "judges:read",
    "judges:write",
    "judge_groups:read",
    "judge_groups:write"
  ],
  "auth": "paste-the-auth-query-here"
}
```

`name` is 1–40 characters. `scopes` lists at least one scope. A write scope does not include its read scope.

When access control is off, omit `auth`. The room id is enough. When access control is on, `auth` must be the Judge Advisor token from that same link. A judge's link is rejected with `401`. An unknown room is also `401`. The 11th key returns `400` with `too_many_api_keys`.

The response contains `token`, shown only this once. Send it as `Authorization: Bearer` on later calls. A body that fails validation does not run the write. This endpoint does not itself accept a room API key. It uses the same room credit budget as the other endpoints.

## Make a request

Send the key as a bearer token:

```http
Authorization: Bearer jr_...
```

For example:

```sh
curl https://judgesroom.com/api/v1/event \
  --header "Authorization: Bearer $JUDGESROOM_API_KEY"
```

The JSON response contains the event identity and current judging step. The key itself identifies the room; no room id or query parameter is needed.

## Endpoints and scopes

- `GET /api/v1/event` requires `event:read`. It returns event identity, judging configuration, `notebookSubmissionMethod` (`digital` or `physical`), `notebookRubricScoreStep`, `interviewRubricScoreStep`, RobotEvents references, and `judgingStep`.
- `PATCH /api/v1/event` requires `event:write`. The body may include `eventName`, `judgingMethod`, `notebookSubmissionMethod`, `notebookRubricScoreStep`, and `interviewRubricScoreStep`. Every field is optional, and at least one is required. Omitted fields stay unchanged. Changing `judgingMethod` does not move or unassign teams. Changing `notebookSubmissionMethod` updates notebook review statuses. Changing a score step does not rewrite existing rubric scores. This call cannot change `judgingStep`, program, grade level, or the VEX Events link. Success returns the same body as `GET /api/v1/event`.
- `GET /api/v1/teams` requires `teams:read`. It returns the public team directory in team-number order. It omits internal ids and notebook information. Each team includes its event-defined `group`.
- `POST /api/v1/teams/groups` requires `teams:write`. The body is a list of `{ "teamNumber": "...", "group": "..." }`. One request can place many teams into different team groups. These groups are not judge groups. A new group name creates that group by placing a team in it. Teams omitted from the list keep their current group. Success returns the same body as `GET /api/v1/teams`.
- `GET /api/v1/awards` requires `awards:read`. It returns the configured awards in three arrays: `performance_awards`, `judged_awards`, and `volunteer_nominated_awards`. Excellence Award and Design Award always appear under those names; on a blended event, `winnersCount: 2` indicates separate grade-level awards.
- `POST /api/v1/awards` requires `awards:write`. The body uses the same three arrays, and item order within each array sets display order in that category. For official awards, provide only `name` and `winnersCount`. For custom awards, provide `name`, `acceptedGrades`, `winnersCount`, `requireNotebook`, and `requireTeamInterview`. Excellence Award and Design Award must be the first two judged awards. Any award omitted from the list is removed along with its rankings, final nominations, and no-winner marks. Success returns the same body as `GET /api/v1/awards`.
- `GET /api/v1/award-winners` requires `award_winners:read`. It returns the current award winners in room display order.
- `GET /api/v1/access` requires `access:read`. It returns `roomId`, `accessControlEnabled`, the Judge Advisor token, and each judge's id, name, and token. Tokens are `null` while access control is off. Clients build `/join?roomId=...` and add `&auth=...` only when a token is present. Holding `access:read` is equivalent to holding every current join link. `GET /api/v1/judges` still omits tokens.
- `PATCH /api/v1/access` requires `access:write`. The body is `{ "accessControlEnabled": true }` or `{ "accessControlEnabled": false }`. Turning access control on issues a new Judge Advisor token and disconnects every connected client. Turning it off disconnects every connected client and hides tokens. A request that leaves the current setting unchanged does not rotate tokens or disconnect anyone. Success returns the same body as `GET /api/v1/access`.
- `POST /api/v1/access/rotate` requires `access:write`. The body is `{ "target": "judge_advisor" }` or `{ "judgeId": "..." }`. Rotation replaces that join-link token and disconnects devices that were using the previous token. Rotation is rejected with `access_control_disabled` while access control is off. An unknown judge is rejected with `unknown_judge`. Success returns the same body as `GET /api/v1/access`.
- `GET /api/v1/judges` requires `judges:read`. It returns the judge roster. Access tokens are omitted.
- `POST /api/v1/judges` requires `judges:write`. The body is one judge. A new id creates a judge. An existing id updates the name and judge group and keeps that judge's access token.
- `DELETE /api/v1/judges` requires `judges:write`. The body is `{ "judgeId": "..." }`. The judge is removed, their devices are disconnected, and rubrics they scored are deleted.
- `PUT /api/v1/judges` requires `judges:write`. The body is the complete roster. Judges missing from the list are removed and disconnected. Rubrics scored by the judge are deleted with the judge.
- `GET /api/v1/judge-groups` requires `judge_groups:read`. It returns every judge group, the judges in each group, the teams assigned to them, and teams that are not in a group. Access tokens are omitted. Team ids in this response are the ids used to reassign teams.
- `POST /api/v1/judge-groups` requires `judge_groups:write`. The body is `{ "id": "...", "name": "..." }`. A new id creates an empty group. An existing id updates that group's name and keeps its judges, team assignments, rankings, and final nominations. A new group counts toward the room limit of 20.
- `DELETE /api/v1/judge-groups` requires `judge_groups:write`. The body is `{ "judgeGroupId": "..." }`. Judges in the group are removed and disconnected, and rubrics they scored are deleted with them. Teams assigned to the group become unassigned. Rankings and final nominations stored for that group are deleted with it. The room must keep at least one judge group.
- `POST /api/v1/judge-groups/assignments` requires `judge_groups:write`. The body is a list of `{ "teamId": "...", "toJudgeGroupId": "..." }`. One request can move many teams, including to different groups. The groups must already exist. Reviewed teams, award rankings, and final nominations stay with the previous group.
- `GET /api/v1/robotevents/token` requires `robotevents:read`. It returns `{ "configured": true }` when this room has its own VEX Events API Token, and `{ "configured": false }` when it does not. The token itself is never returned.
- `PUT /api/v1/robotevents/token` requires `robotevents:write`. The body is `{ "token": "..." }`. It saves this room's private VEX Events API Token. An empty `token` clears it. The response is `{ "configured": true }` or `{ "configured": false }`. The token itself is never returned.

A key may have more than one scope. `event:write` does not include `event:read`. `teams:write` does not include `teams:read`. `awards:write` does not include `awards:read`. `access:write` does not include `access:read`. `judges:write` does not include `judges:read`. `judge_groups:write` does not include `judge_groups:read`. `robotevents:write` does not include `robotevents:read`. Creating a judge still requires a group that already exists.

## VEX Events API token pools

A VEX Events API Token authenticates downloads of teams, rankings, skills, and matches. An API token pool is a set of those tokens shared by many clients or rooms, so one token is not used by every request.

The room uses tokens in this order:

1. **Room private token.** A token saved on this room, including with `PUT /api/v1/robotevents/token`. `GET /api/v1/robotevents/token` reports whether one is saved. Downloads use this token. Those pages count toward the room limit of 50 per minute.
2. **Server private token pool.** Tokens configured on the Judges' Room server. A room without its own token uses one token from this pool. The same room always receives the same pool token. Those pages count toward both the room limit (50 per minute) and a shared pool limit (300 per minute).
3. **Client public token pool.** Tokens built into the Judges' Room client. When neither the room nor the server has a token, the browser fetches VEX Events itself with this pool.

`POST /api/v1/robotevents/fetch` performs the download on the server when the room private token or the server private token pool is available. That endpoint does not use a room API key.

## Award publication

Event and team reads work throughout judging. Award results are deliberately publication-controlled:

- Before publication, `judgingStep` is `beginning` or `award_deliberations` and `awards` is `[]`.
- After the Judge Advisor publishes results, `judgingStep` is `winners_released` and `awards` contains the current winners.
- If the Judge Advisor unpublishes results, `judgingStep` returns to `award_deliberations` and `awards` becomes `[]` again.

An empty `awards` array is a successful response, not an authentication error.

## Errors and limits

- `401 Unauthorized`: the key is missing, invalid, revoked, or missing the required scope; or the room no longer exists. The response intentionally does not reveal which condition failed.
- `400 Bad Request`: a write was rejected. An event write uses `invalid_request`. A team-group write uses `invalid_request` or `unknown_team`. An awards write uses `invalid_request`, `award_not_available`, `required_award`, or `award_type_locked`. A judge write uses `invalid_request`, `unknown_judge_group`, or `too_many_judges`. A room holds at most 100 judges. A judge group write uses `invalid_request`, `unknown_judge_group`, `unknown_team`, `last_judge_group`, or `too_many_judge_groups`. A room holds at most 20 judge groups. Setting the room VEX Events API Token uses `invalid_request` when the body does not match the schema.
- `405 Method Not Allowed`: the method is not one of the methods documented for that path.
- `429 Too Many Requests`: the room's credit balance was already empty when the request started. One row read costs 1 credit, one row written costs 1,000 credits, and one room API request costs 200 credits. The room holds 1,800,000 credits and refills 300,000 every 10 seconds. Indexes count as extra rows written, so a write still costs about 1,000 credits per billed write row plus the request charge. The request that spends the last of the balance still succeeds. A large create leaves whatever balance remains, so later small requests still run.

Use a modest polling interval for live displays and back off after `429`. Do not retry `401` automatically; check the key, its scopes, and whether it was revoked.

## Using the API with an AI agent

Give the agent the URL `https://judgesroom.com/api/v1/openapi.json` and provide the API key through its secret-management feature. Ask it to send the key as bearer authentication. Do not paste a production key into a prompt or commit it to generated code.

The OpenAPI document is the source of truth for endpoint paths, schemas, examples, authentication, and operation ids.
