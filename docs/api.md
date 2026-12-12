# Judges' Room API (v1)

Build displays, reports, and event tools using live data from one Judges' Room.

- Human-readable interactive reference: `GET /api/docs`
- OpenAPI document for code generators and AI agents: `GET /api/v1/openapi.json`
- Agent instructions for setting up judges, groups, and team assignments from a roster: `GET /api/skills/initialize-judges-room.md` ([source](https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/initialize-judges-room.md))
- Hosted base URL: `https://judgesroom.com`

Both documentation endpoints are public. Room data requires a room API key.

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

The response contains `token`, shown only this once. Send it as `Authorization: Bearer` on later calls. A body that fails validation is not charged. An accepted body uses 2 writes before auth and the key limit are checked. This endpoint does not itself accept a room API key.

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

- `GET /api/v1/event` requires `event:read`. It returns event identity, judging configuration, `notebookSubmissionMethod` (`digital` or `physical`), RobotEvents references, and `judgingStep`. Uses 2 reads.
- `GET /api/v1/teams` requires `teams:read`. It returns the public team directory in team-number order. It omits internal ids and notebook information. Uses 2 reads.
- `GET /api/v1/judges` requires `judges:read`. It returns the judge roster. Access tokens are omitted. Uses 2 reads.
- `POST /api/v1/judges` requires `judges:write`. The body is one judge. A new id creates a judge. An existing id updates the name and judge group and keeps that judge's access token. Uses 2 writes.
- `DELETE /api/v1/judges` requires `judges:write`. The body is `{ "judgeId": "..." }`. The judge is removed, their devices are disconnected, and rubrics they scored are deleted. Uses 4 writes.
- `PUT /api/v1/judges` requires `judges:write`. The body is the complete roster. Judges missing from the list are removed and disconnected. Rubrics scored by the judge are deleted with the judge. Uses 1 write before the body is checked, then 2 writes for each judge after the body is accepted.
- `GET /api/v1/judge-groups` requires `judge_groups:read`. It returns every judge group, the judges in each group, the teams assigned to them, and teams that are not in a group. Access tokens are omitted. Team ids in this response are the ids used to reassign teams. Uses 2 reads.
- `POST /api/v1/judge-groups` requires `judge_groups:write`. The body is `{ "id": "...", "name": "..." }`. A new id creates an empty group. An existing id updates that group's name and keeps its judges, team assignments, rankings, and final nominations. A new group counts toward the room limit of 20. Uses 2 writes.
- `DELETE /api/v1/judge-groups` requires `judge_groups:write`. The body is `{ "judgeGroupId": "..." }`. Judges in the group are removed and disconnected, and rubrics they scored are deleted with them. Teams assigned to the group become unassigned. Rankings and final nominations stored for that group are deleted with it. The room must keep at least one judge group. Uses 4 writes.
- `POST /api/v1/judge-groups/assignments` requires `judge_groups:write`. The body is a list of `{ "teamId": "...", "toJudgeGroupId": "..." }`. One request can move many teams, including to different groups. The groups must already exist. Reviewed teams, award rankings, and final nominations stay with the previous group. Uses 1 write before the body is checked, then 4 writes for each team after the body is accepted.
- `GET /api/v1/award-winners` requires `award_winners:read`. It returns the current award winners in room display order. Uses 2 reads.

A key may have more than one scope. `judges:write` does not include `judges:read`. `judge_groups:write` does not include `judge_groups:read`. Creating a judge still requires a group that already exists.

## Award publication

Event and team reads work throughout judging. Award results are deliberately publication-controlled:

- Before publication, `judgingStep` is `beginning` or `award_deliberations` and `awards` is `[]`.
- After the Judge Advisor publishes results, `judgingStep` is `winners_released` and `awards` contains the current winners.
- If the Judge Advisor unpublishes results, `judgingStep` returns to `award_deliberations` and `awards` becomes `[]` again.

An empty `awards` array is a successful response, not an authentication error.

## Errors and limits

- `401 Unauthorized`: the key is missing, invalid, revoked, or missing the required scope; or the room no longer exists. The response intentionally does not reveal which condition failed.
- `400 Bad Request`: a judge or judge group write was rejected. A judge write uses `invalid_request`, `unknown_judge_group`, or `too_many_judges`. A room holds at most 100 judges. A judge group write uses `invalid_request`, `unknown_judge_group`, `unknown_team`, `last_judge_group`, or `too_many_judge_groups`. A room holds at most 20 judge groups.
- `405 Method Not Allowed`: the method is not one of the methods documented for that path.
- `429 Too Many Requests`: the room exceeded 500 API reads or 500 API writes in the current 60-second window. A fixed charge is taken before the key and the body are checked. A list is charged for its judges or teams only after the body is accepted, so a body that fails validation uses 1 write.

Use a modest polling interval for live displays and back off after `429`. Do not retry `401` automatically; check the key, its scopes, and whether it was revoked.

## Using the API with an AI agent

Give the agent the URL `https://judgesroom.com/api/v1/openapi.json` and provide the API key through its secret-management feature. Ask it to send the key as bearer authentication. Do not paste a production key into a prompt or commit it to generated code.

The OpenAPI document is the source of truth for endpoint paths, schemas, examples, authentication, and operation ids.
