# Judges' Room API (v1)

Build displays, reports, and event tools using live data from one Judges' Room.

- Human-readable interactive reference: `GET /api/docs`
- OpenAPI document for code generators and AI agents: `GET /api/v1/openapi.json`
- Hosted base URL: `https://judgesroom.com`

Both documentation endpoints are public. Room data requires a room API key.

## Get an API key

1. Join the room as its Judge Advisor.
2. Open the user menu and select **API Keys**.
3. Create a key, give it a descriptive name, and select only the scopes the tool needs.
4. Copy the key immediately. It is shown only once.

The key is not a room join link and does not contain the room id. Treat it like a password: do not place it in a URL, source control, screenshots, or browser-side code available to untrusted users. Revoke it from the room when the integration is no longer needed.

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

- `GET /api/v1/event` requires `event:read`. It returns event identity, judging configuration, RobotEvents references, and `judgingStep`.
- `GET /api/v1/teams` requires `teams:read`. It returns the public team directory in team-number order. It omits internal ids and notebook information.
- `GET /api/v1/judges` requires `judges:read`. It returns the judge roster. Access tokens are omitted.
- `POST /api/v1/judges` requires `judges:write`. The body is one judge. A new id creates a judge. An existing id updates the name and judge group and keeps that judge's access token.
- `DELETE /api/v1/judges` requires `judges:write`. The body is `{ "judgeId": "..." }`. The judge is removed, their devices are disconnected, and rubrics they scored are deleted.
- `PUT /api/v1/judges` requires `judges:write`. The body is the complete roster. Judges missing from the list are removed and disconnected. Rubrics scored by the judge are deleted with the judge.
- `GET /api/v1/award-winners` requires `award_winners:read`. It returns the current award winners in room display order.

A key may have more than one scope. `judges:write` does not include `judges:read`. A judge group must already exist in the room.

## Award publication

Event and team reads work throughout judging. Award results are deliberately publication-controlled:

- Before publication, `judgingStep` is `beginning` or `award_deliberations` and `awards` is `[]`.
- After the Judge Advisor publishes results, `judgingStep` is `winners_released` and `awards` contains the current winners.
- If the Judge Advisor unpublishes results, `judgingStep` returns to `award_deliberations` and `awards` becomes `[]` again.

An empty `awards` array is a successful response, not an authentication error.

## Errors and limits

- `401 Unauthorized`: the key is missing, invalid, revoked, or missing the required scope; or the room no longer exists. The response intentionally does not reveal which condition failed.
- `400 Bad Request`: a judge write was rejected. The JSON `error` is `invalid_request`, `unknown_judge_group`, or `too_many_judges`. A room holds at most 100 judges.
- `405 Method Not Allowed`: the method is not one of the methods documented for that path.
- `429 Too Many Requests`: the room exceeded 500 API reads or 500 API writes in the current 60-second window.

Use a modest polling interval for live displays and back off after `429`. Do not retry `401` automatically; check the key, its scopes, and whether it was revoked.

## Using the API with an AI agent

Give the agent the URL `https://judgesroom.com/api/v1/openapi.json` and provide the API key through its secret-management feature. Ask it to send the key as bearer authentication. Do not paste a production key into a prompt or commit it to generated code.

The OpenAPI document is the source of truth for endpoint paths, schemas, examples, authentication, and operation ids.
