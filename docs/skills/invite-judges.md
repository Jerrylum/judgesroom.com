# Invite Judges & Send Personal Join Links

This document is for an AI agent creating judge accounts in an existing Judges' Room, retrieving each judge's personal join-link token, and drafting or sending individualized invitation and event-reminder emails. A person can start that chat with:

> Follow {base}/api/skills/invite-judges.md to create judge accounts from my roster, get each judge's personal join link, and send each judge a personal email with event details.

Source: https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/invite-judges.md

The OpenAPI document at `{base}/api/v1/openapi.json` is the source of truth for fields and error codes. Human reference: `{base}/api/docs`. Visual guide: `{base}/api`. On the copy served by the API, those links use that host. On the GitHub copy, the host is still a placeholder; ask the user which host the room is on.

## What you do

- Read the event, existing judge groups, judges, and access-control state.
- Create judge groups and judge accounts from the user's volunteer roster (if they are not already in the room).
- Ensure access control is enabled when the user wants personal per-judge join links.
- Read each judge's personal `authToken` via `GET /api/v1/access` and assemble each judge's `/join?roomId=...&auth=...` URL.
- Draft or send a dedicated email to each judge with their personal sign-in link and event reminder details.
- Optionally rotate one judge's token (`POST /api/v1/access/rotate`) if a link was leaked or a device was lost.

## Ask for what you need

Ask before the first write or email send. Leave a blank rather than guessing.

1. The API base URL. Use `{base}` when the user does not say otherwise.
2. A room API key, or the Judge Advisor join link (`{base}/join?roomId=...&auth=...`).
3. The judge list with names, email addresses, and judge group assignments (if creating new judges).
4. Event reminder details to include in each email (date, arrival time, venue/room, dress code, schedule, contact person, etc.).
5. Delivery preference: **send emails directly** (if you have an email tool/integration), **create drafts**, or **output a mail-merge CSV / ready-to-send text** for the user to review.
6. Whether to turn access control **on** if it is currently off (warn the user that turning access control on issues a new Judge Advisor token and disconnects all currently connected devices).

Then call `GET /api/v1/event` and confirm the event name, program, and SKU with the user before making changes.

Send the API key only as a header:

```http
Authorization: Bearer jr_...
```

Never repeat the API key, never include the **Judge Advisor** `authToken` in any judge email, and never send one judge's token to another judge.

## Create an API key

When the user pastes a Judge Advisor join link, create a scoped key for this task:

```http
POST {base}/api/v1/rooms/{roomId}/api-keys
Content-Type: application/json

{
  "name": "Judge invites",
  "scopes": [
    "event:read",
    "judges:read",
    "judges:write",
    "judge_groups:read",
    "judge_groups:write",
    "access:read"
  ],
  "auth": "<the auth query, omit this field when access control is off>"
}
```

Include `"access:write"` **only** if the user asks you to turn access control on/off or rotate a join-link token. A write scope does not include its matching read scope.

> **Security warning:** `access:read` returns the join-link tokens for the Judge Advisor and every judge in the room. Treat it like holding every current sign-in link, and remind the user to revoke this API key in **API Keys** once invites are sent.

If the user creates the key manually in the room (**User menu → API Keys**), have them select `event:read`, `judges:read`, `judges:write`, `judge_groups:read`, `judge_groups:write`, `access:read` (and `access:write` only if toggling access control or rotating tokens).

## Step 1: Read the room

```http
GET /api/v1/event
GET /api/v1/judge-groups
GET /api/v1/judges
GET /api/v1/access
```

Check `accessControlEnabled` from `GET /api/v1/access`:
- When `accessControlEnabled` is `true`, each judge has a non-null `authToken`.
- When `accessControlEnabled` is `false`, every `authToken` is `null` and everyone uses `{base}/join?roomId={roomId}`. Ask the user whether they want to turn access control on before sending personal links.

If the user confirms turning access control on (requires `access:write`):

```http
PATCH /api/v1/access
{ "accessControlEnabled": true }
```

This disconnects all connected devices and issues a **new** Judge Advisor token in the response. Give the user their updated Judge Advisor join link privately so they are not locked out.

## Step 2: Create judge groups and judges (if needed)

Create missing judge groups first (up to **20** per room, UUID v4 `id`):

```http
POST /api/v1/judge-groups
{ "id": "<uuid v4>", "name": "Group A" }
```

Then create or update each judge (up to **100** per room, UUID v4 `id`, existing `groupId`). Use `POST /api/v1/judges`—never `PUT /api/v1/judges` unless the user explicitly asked to replace the entire roster:

```http
POST /api/v1/judges
{ "id": "<uuid v4>", "name": "Alex Chen", "groupId": "<existing group id>" }
```

Keep each judge's `id` mapped to their email address so you match tokens accurately in the next step.

## Step 3: Fetch personal join links

Call `GET /api/v1/access` after all judges are created:

```http
GET /api/v1/access
```

Response shape:

```json
{
  "roomId": "Ab3-_xY9QRstuvW012",
  "accessControlEnabled": true,
  "judgeAdvisor": { "authToken": "..." },
  "judges": [
    { "id": "11111111-1111-4111-8111-111111111111", "name": "Alex Chen", "authToken": "JudgeTokenEx" }
  ]
}
```

Build each judge's join link from `roomId` and that judge's own `authToken`:
- When `authToken` is present: `{base}/join?roomId={roomId}&auth={authToken}`
- When `authToken` is `null` (access control off): `{base}/join?roomId={roomId}`

Match judges by `id` (not name alone) so two judges with similar names never receive each other's link.

## Step 4: Preview and send personal emails

Before sending **any** email, show the user a summary table for approval:
- Recipient email, judge name, judge group, subject line, and one sample email body (with the join token redacted in the chat summary if the user prefers, or confirm the exact URL format).
- Verify that every recipient is matched to their own judge `id` and that `judgeAdvisor.authToken` is nowhere in the batch.

Include a brief note in each judge's email reminding them:
- This link signs them in personally as their judge account—do not forward it to other volunteers or teams.
- All judging materials inside the Judges' Room are confidential.

Wait for explicit user confirmation before sending emails via an email tool. If no email tool is available, offer to generate ready-to-send drafts or a CSV file (`email,name,group,join_link`) for mail merge.

## Rotating a leaked or lost judge link

If a judge shares their link by mistake or loses a device (requires `access:write`):

```http
POST /api/v1/access/rotate
{ "judgeId": "<judge id>" }
```

This immediately invalidates the old link, disconnects devices using it, and returns the updated `/api/v1/access` payload with that judge's new `authToken`. Send the replacement link only to that judge.

## Errors & limits

- `401 Unauthorized`: invalid, revoked, or out-of-scope API key (do not retry automatically).
- `400 Bad Request`: `unknown_judge_group`, `too_many_judges` (max 100), `too_many_judge_groups` (max 20), `access_control_disabled` (when rotating while access control is off), or `unknown_judge`.
- `429 Too Many Requests`: room credit budget temporarily empty; wait 10 seconds and retry.

## Finish

Confirm:
- Which judge groups and judge accounts were created or updated.
- Which judges received emails (or where the drafts/CSV were saved).
- Remind the user to revoke the `Judge invites` API key from **API Keys** now that distribution is complete. Do not print the API key or Judge Advisor token.
