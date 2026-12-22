# Set Up a Room's VEX Events API Token

This document is for an AI agent helping a Judge Advisor or Event Partner configure a private VEX Events API Token on an existing Judges' Room. A person can start that chat with:

> Follow {base}/api/skills/setup-vex-events-token.md to help me apply for a VEX Events API Token and configure it in my Judges' Room.

Source: https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/setup-vex-events-token.md

The OpenAPI document at `{base}/api/v1/openapi.json` is the source of truth for fields and error codes. Human reference: `{base}/api/docs`. Visual guide: `{base}/api`. On the copy served by the API, those links use that host. On the GitHub copy, the host is still a placeholder; ask the user which host the room is on.

## What you do

- Check whether the room already has its own private VEX Events API Token (`GET /api/v1/robotevents/token`).
- Guide the user (or assist via browser automation if the user asks) through signing in to VEX Events and obtaining a VEX Events API Token at `https://events.vex.com/api/v2/`.
- Save that token on the Judges' Room with `PUT /api/v1/robotevents/token`.
- Optionally clear the saved token after the event by sending `{ "token": "" }`.

## Why configure a room token

A VEX Events API Token authenticates downloads of `teams`, `rankings`, `skills`, and `matches` inside the Judges' Room. Judges' Room resolves tokens in this order:

1. **Room private token (BYOT):** Saved on this room via `PUT /api/v1/robotevents/token`. Requests count only toward this room's limit (50 upstream pages/min) and do not contend with other rooms.
2. **Server private token pool:** Shared across rooms without their own token (300 upstream pages/min across the whole pool, plus 50 pages/min per room).
3. **Client public token pool:** Browser fallback when neither a room token nor a server private pool is configured.

Configuring a private room token avoids shared-pool throttling during busy event days and lets self-hosted or standalone rooms download directly through the server.

## Ask for what you need

1. The API base URL. Use `{base}` when the user does not say otherwise.
2. A room API key, or the Judge Advisor join link (`{base}/join?roomId=...&auth=...`).
3. Whether they already have a VEX Events API Token or need help applying for one at `https://events.vex.com/api/v2/`.

Call `GET /api/v1/event` first (if `event:read` is granted) and confirm the event name and SKU with the user.

Send the room API key only as a header:

```http
Authorization: Bearer jr_...
```

Treat both the Judges' Room API key and the VEX Events API Token as secrets. Never print them back in chat, commit them to files, or include them in URLs.

## Create an API key

When the user pastes a Judge Advisor join link, create a minimal-scope key:

```http
POST {base}/api/v1/rooms/{roomId}/api-keys
Content-Type: application/json

{
  "name": "VEX Events token setup",
  "scopes": ["event:read", "robotevents:read", "robotevents:write"],
  "auth": "<the auth query, omit this field when access control is off>"
}
```

If the user creates the key manually in the room (**User menu → API Keys**), have them select `event:read`, `robotevents:read`, and `robotevents:write`. A write scope does not include its matching read scope.

## Step 1: Check current token status

```http
GET /api/v1/robotevents/token
```

Response:

```json
{ "configured": false }
```

The token itself is never returned by the API. If `configured` is already `true`, ask the user whether they want to keep the existing token, replace it, or clear it.

## Step 2: Obtain a VEX Events API Token

If the user does not yet have a VEX Events API Token:

1. Direct the user to `https://events.vex.com/api/v2/` (or open it in the user's browser if using a browser-capable agent).
2. The user must **sign in to their own VEX Events account** first. Never ask for or store the user's VEX Events password; let the user complete login and any MFA/CAPTCHA steps themselves.
3. Once signed in on the VEX Events API v2 portal (`https://events.vex.com/api/v2/`), follow the portal steps to apply for or generate a VEX Events API Token (a JWT string containing `A-Z`, `a-z`, `0-9`, `.`, `_`, `=`, `-`, up to 2048 characters).
4. Have the user copy the generated token and provide it securely (for example, through an environment variable, secret store, or pasted directly for one-time upload).

## Step 3: Save the token to the Judges' Room

```http
PUT /api/v1/robotevents/token
Content-Type: application/json

{
  "token": "<paste VEX Events API Token here>"
}
```

Expected response:

```json
{ "configured": true }
```

- Leading/trailing whitespace is trimmed automatically.
- Only compact JWT characters (`[A-Za-z0-9._=-]*`, max 2048 chars) are accepted; invalid characters return `400` with `{ "error": "invalid_request" }`.
- To **clear** the room's saved token later, send `{ "token": "" }`, which returns `{ "configured": false }`.

## Errors & limits

- `401 Unauthorized`: missing, invalid, revoked, or out-of-scope API key (verify `robotevents:read` / `robotevents:write`).
- `400 Bad Request` (`invalid_request`): malformed body or characters outside `[A-Za-z0-9._=-]*` (for example, accidentally including `Bearer ` in front of the token—strip `Bearer ` before sending).
- `429 Too Many Requests`: room credit budget temporarily empty; wait 10 seconds and retry.

## Finish

Confirm:
- The event name (if read) and that `GET /api/v1/robotevents/token` now reports `{ "configured": true }`.
- Remind the user that VEX Events downloads in the room will now use this private token (up to 50 upstream pages/min).
- Remind the user to revoke the `VEX Events token setup` API key from **API Keys** once finished. Never echo either secret token in the final message.
