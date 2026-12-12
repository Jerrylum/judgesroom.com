# Initialize a Judges' Room

This document is for an AI agent setting up one existing Judges' Room from a volunteer roster. A person can start that chat with:

> Follow {base}/api/skills/initialize-judges-room.md and set up my Judges' Room from the roster I will give you.

Source: https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/initialize-judges-room.md

The OpenAPI document at `{base}/api/v1/openapi.json` is the source of truth for fields and error codes. Human reference: `{base}/api/docs`. On the copy served by the API, those links use that host. On the GitHub copy, the host is still a placeholder; ask the user which host the room is on.

## What you do

- Read the event, the team directory, the judges, and the judge groups.
- Create the judge groups the user asked for, then the judges, then assign teams.
- Later, add a judge, add a group, or move teams when the user asks.

The room and its teams already exist. This API does not create a room and does not import teams. Judge access tokens are never returned. After setup, the Judge Advisor shares each judge's sign-in link from the room.

## Ask for what you need

Ask before the first write. Leave a blank rather than guessing.

1. The API base URL. Use `{base}` when the user does not say otherwise. If that value is still a placeholder, ask which host the room is on.
2. A room API key, or the join link for the room. A join link looks like `{base}/join?roomId=...`. When access control is on it also has `&auth=...`. If they have neither, follow [Create an API key](#create-an-api-key).
3. The roster, pasted as text or attached as a spreadsheet.
4. Which rows are judges, and which column is the name to store. When the sheet has a nickname column, ask whether that is the name judges should see.
5. How those judges are grouped, when the user has not already said.
6. Which column records a relationship to a school, a team, or a person. When that column mixes people and organizations, show your reading and wait.
7. Whether groups and judges already in the room should stay.

Then `GET /api/v1/event` and tell the user the event name, program, and SKU you are about to change. Wait for a yes when more than one room could match what they described.

Send the key only as a header:

```http
Authorization: Bearer jr_...
```

The key identifies the room. There is no room id to add. Do not put the key in a URL, a file, a screenshot, or a reply that repeats the full secret. After the work is done, tell the user they can revoke it from API Keys.

## Create an API key

When the user pastes a join link, create the key yourself. Read `roomId` from the query. Read `auth` only when that query is present.

```http
POST {base}/api/v1/rooms/{roomId}/api-keys
Content-Type: application/json

{
  "name": "Roster setup",
  "scopes": ["event:read", "teams:read", "judges:read", "judges:write", "judge_groups:read", "judge_groups:write"],
  "auth": "<the auth query, omit this field when the link has none>"
}
```

Leave award winners out of `scopes` unless they also asked for winners. A write scope does not include the matching read scope.

The response `token` is the bearer key for the rest of this task. It starts with `jr_`. Do not repeat it. Tell the user a key named `Roster setup` was created and that they can revoke it from API Keys.

- `401`: the room is unknown, or access control is on and this link is not the Judge Advisor link. Ask for the Judge Advisor join link, the one that includes `auth`. Do not retry the same link.
- `400` with `too_many_api_keys`: the room already has 10 keys. Ask the user to revoke one, then try once more.
- `400` with `invalid_request`: fix the body. That rejection is not charged. An accepted body uses 2 writes before auth and the 10-key check, so `401` and `too_many_api_keys` still spend those 2 writes.

When the user has no join link and no key, give them these steps and stop until they paste one.

1. Open the Judges' Room in a browser and join as the Judge Advisor. API Keys is available to the Judge Advisor.
2. Open the user menu in the room header and choose **API Keys**.
3. Create a key. Name it for this task, for example `Roster setup`.
4. Select these scopes. A write scope does not include the matching read scope, and the dialog starts with only event and award-winner reads selected, so turn the rest on:
   - **Read event** (`event:read`)
   - **Read teams** (`teams:read`)
   - **Read judges** (`judges:read`)
   - **Manage judges** (`judges:write`)
   - **Read judge groups** (`judge_groups:read`)
   - **Manage judge groups** (`judge_groups:write`)
5. Leave **Read award winners** off unless they also asked for winners.
6. Copy the key when it is shown. It is shown once. It starts with `jr_`. It is not a room join link.

A room holds at most 10 API keys. When it already has 10, ask the user to revoke one before creating another.

If a later call returns `401`, the key is missing, invalid, revoked, or missing one of those scopes. Say so, and point them back to API Keys. Do not keep retrying.

## Read the room

```http
GET /api/v1/event
GET /api/v1/teams
GET /api/v1/judges
GET /api/v1/judge-groups
```

Each of those uses 2 reads.

From the event, note `judgingMethod`. `assigned` means teams are placed on judge groups before interviews. `walk_in` means teams walk in during the event. For `walk_in`, describe that and assign teams only when the user still wants them placed.

`GET /api/v1/teams` lists teams by number and omits internal ids. `GET /api/v1/judge-groups` includes `unassignedTeams` and, on each group, `assignedTeams`. Those team `id` values are the ones used to assign teams. Match a roster or a team number to that `id`.

A new room already has one judge group. Keep it until the new groups exist and every team that should move has a destination. The room must keep at least one group and holds at most 20. It holds at most 100 judges.

## Read the roster

Accept a pasted table or a spreadsheet (`.xlsx`, `.csv`, or similar). Use the header row. Skip empty rows.

Volunteer sheets often have a name, a nickname, an email, a phone, an organization or recruiter, and a position. Treat a row as a judge when its position is judge, unless the user includes other rows. Leave referees and other roles out of the room.

Use the name the user chose. Trim it. A judge name and a group name cannot start or end with a space, and each is at most 100 characters. Generate a new UUID v4 for every new judge and every new group. Keep those ids: posting a judge with the same id later updates that judge's name and group and keeps their access token.

## Plan groups and conflicts

Show the plan before the first write: each group name, the judges in it, and the team numbers you will place there. Wait when any match is uncertain.

A judge does not interview a team tied to them by the roster. Use only relationships written there.

- Match an organization on the roster to `school` on the team. Schools that share an organization prefix are still different schools until the names themselves match.
- When the relationship column names a person, follow that person to another row in the same roster, and use that row's organization, only when both steps are written down. Tell the user the chain.
- When a judge's organization has no team at the event, that judge has no team to avoid.
- Put a team on a group that does not carry the restriction. When two groups have the same restriction, split the remaining teams so the groups stay close in size, and keep the user's grouping of judges.
- One assignment entry per team. Say which conflicts you applied.

## Write

Create groups first, then judges, then assignments. Stop on the first error and show the response. A rejected request still spends its fixed charge.

Create or update a group:

```http
POST /api/v1/judge-groups
{ "id": "<uuid v4>", "name": "Group A" }
```

A new id creates an empty group. An existing id updates that group's name and keeps its judges and team assignments. The 21st new group is rejected (`too_many_judge_groups`). This call uses 2 writes.

Create or update one judge:

```http
POST /api/v1/judges
{ "id": "<uuid v4>", "name": "Alex", "groupId": "<existing group id>" }
```

The group must already exist (`unknown_judge_group` otherwise). The 101st judge is rejected (`too_many_judges`). This call uses 2 writes.

Prefer this call over `PUT /api/v1/judges`. The PUT body is the complete roster: judges missing from it are removed, their devices are disconnected, and rubrics they scored are deleted. Use PUT only when the user asks to replace the whole roster.

Assign teams in one list:

```http
POST /api/v1/judge-groups/assignments
[
  { "teamId": "<id from GET /api/v1/judge-groups>", "toJudgeGroupId": "<existing group id>" }
]
```

`teamId` is the id from `GET /api/v1/judge-groups`, matched by team `number`. An unknown team or group is rejected. This call uses 1 write before the body is checked, then 4 writes for each team after the body is accepted.

When the user wants the starter group removed, move every team off it first, then:

```http
DELETE /api/v1/judge-groups
{ "judgeGroupId": "<starter group id>" }
```

Deleting a group removes its judges and disconnects them, deletes rubrics those judges scored, and leaves its teams unassigned. The last group is rejected (`last_judge_group`). This call uses 4 writes. Ask the advisor to refresh the open room afterward.

## Later changes

For a follow-up in the same room, read the room again and change only what the user asked for.

- A new judge uses `POST /api/v1/judges` with a new id and an existing `groupId`.
- Renaming a group uses `POST /api/v1/judge-groups` with that group's existing id and the new name (2 writes). Judges and team assignments stay on that group.
- Moving a judge uses `POST /api/v1/judges` with that judge's existing id and the new `groupId`. The access token stays.
- Moving teams uses `POST /api/v1/judge-groups/assignments` with the team ids from a fresh `GET /api/v1/judge-groups`.
- Removing one judge uses `DELETE /api/v1/judges` with `{ "judgeId": "..." }` (4 writes) and drops rubrics that judge scored. Ask before removing a judge who may already have scored.

## Limits

Each room allows 500 reads and 500 writes per 60 seconds. A fixed charge is taken before the key and the body are checked. A list is charged for its judges or teams only after the body is accepted, so a body that fails validation uses 1 write.

| Call                                    | Charge                                    |
| --------------------------------------- | ----------------------------------------- |
| Each GET listed above                   | 2 reads                                   |
| `POST /api/v1/judges`                   | 2 writes                                  |
| `DELETE /api/v1/judges`                 | 4 writes                                  |
| `PUT /api/v1/judges`                    | 1 write, then 2 writes per accepted judge |
| `POST /api/v1/judge-groups`             | 2 writes                                  |
| `DELETE /api/v1/judge-groups`           | 4 writes                                  |
| `POST /api/v1/judge-groups/assignments` | 1 write, then 4 writes per accepted team  |
| `POST /api/v1/rooms/{roomId}/api-keys`  | 2 writes after the body is accepted       |

On `429`, wait and retry the unfinished write. On `400`, fix the body or the plan. Do not delete groups or judges to make a retry succeed unless the user asked for that.

## Finish

Read `GET /api/v1/judge-groups` and `GET /api/v1/judges` again. Tell the user:

- The event name you changed.
- Each group, its judges, and its team numbers.
- Teams left unassigned.
- The conflicts you kept, including any person-to-school chain you used.
- That judge sign-in links are shared from the room. The API does not return them.

Do not repeat the API key.
