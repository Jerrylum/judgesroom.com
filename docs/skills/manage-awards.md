# Add, Edit, or Reorder the Event Award List

This document is for an AI agent managing the configured awards in an existing Judges' Room. A person can start that chat with:

> Follow {base}/api/skills/manage-awards.md to update the award list in my Judges' Room.

Source: https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/manage-awards.md

The OpenAPI document at `{base}/api/v1/openapi.json` is the source of truth for fields and error codes. Human reference: `{base}/api/docs`. Visual guide: `{base}/api`. On the copy served by the API, those links use that host. On the GitHub copy, the host is still a placeholder; ask the user which host the room is on.

## What you do

- Read the event configuration (`GET /api/v1/event`) and current award list (`GET /api/v1/awards`).
- Add official or custom awards, edit custom award properties, change winner counts (including single vs. grade-split Excellence/Design awards on blended events), reorder awards within a category, or remove awards when requested.
- Save the updated award list via `POST /api/v1/awards` after showing the user a clear diff and confirming any destructive change.

## Ask for what you need

1. The API base URL. Use `{base}` when the user does not say otherwise.
2. A room API key, or the Judge Advisor join link (`{base}/join?roomId=...&auth=...`).
3. The desired changes (awards to add, edit, reorder, or remove—or a full award list to apply).

Send the API key only as a header:

```http
Authorization: Bearer jr_...
```

## Create an API key

When the user pastes a Judge Advisor join link, create a scoped key:

```http
POST {base}/api/v1/rooms/{roomId}/api-keys
Content-Type: application/json

{
  "name": "Manage awards",
  "scopes": ["event:read", "awards:read", "awards:write"],
  "auth": "<the auth query, omit this field when access control is off>"
}
```

If the user creates the key manually in the room (**User menu → API Keys**), have them select `event:read`, `awards:read`, and `awards:write`. A write scope does not include its matching read scope.

## Step 1: Read the current event and awards

Always read both before writing—`POST /api/v1/awards` **replaces** the entire award list, so any existing award omitted from your request is deleted:

```http
GET /api/v1/event
GET /api/v1/awards
```

Note `program` and `eventGradeLevel` from `GET /api/v1/event`:
- Single-grade events (e.g., `ES Only`, `MS Only`, `HS Only`, `College Only`) only allow `winnersCount: 1` for Excellence Award and Design Award.
- Blended events (two grade levels) allow `winnersCount: 1` (one combined award) or `winnersCount: 2` (separate awards by grade level) for Excellence Award and Design Award.

`GET /api/v1/awards` returns three arrays in display order:
- `performance_awards`
- `judged_awards`
- `volunteer_nominated_awards`

## Step 2: Build the replacement payload carefully

Follow every rule enforced by `POST /api/v1/awards`:

1. **Preserve untouched awards:** Start from the current `GET /api/v1/awards` list so you do not accidentally drop awards the user did not ask to remove.
2. **Official awards:** Send **only** `name` and `winnersCount`. Do **not** include `type`, `acceptedGrades`, `requireNotebook`, or `requireTeamInterview` on official awards—the server populates those from the official catalog, and extra fields fail strict validation (`invalid_request`).
   ```json
   { "name": "Innovate Award", "winnersCount": 1 }
   ```
3. **Custom awards:** Include **all five** fields (`name`, `acceptedGrades`, `winnersCount`, `requireNotebook`, `requireTeamInterview`), and omit `type` (the array it appears in sets the category). Every grade in `acceptedGrades` must belong to this event's grade level(s).
   ```json
   {
     "name": "Community Choice Award",
     "acceptedGrades": ["Middle School"],
     "winnersCount": 1,
     "requireNotebook": false,
     "requireTeamInterview": true
   }
   ```
4. **Excellence Award and Design Award are required and ordered first:**
   - `judged_awards[0]` must be `"Excellence Award"`.
   - `judged_awards[1]` must be `"Design Award"`.
   - Always use the generic names `"Excellence Award"` and `"Design Award"`—never grade-prefixed names like `"Middle School Excellence Award"`. Use `winnersCount: 2` on a blended event to split them by grade.
5. **Categories cannot change:** An existing award cannot move between `performance_awards`, `judged_awards`, and `volunteer_nominated_awards` (`award_type_locked`).
6. **Display order:** The array order within each category sets the room's display order.

## Step 3: Show the plan and confirm destructive changes

Before calling `POST /api/v1/awards`, show the user:
- Event name, program, and grade level.
- Awards being added, updated, reordered, or removed.

**Require explicit confirmation** before submitting if your change will:
- Remove any existing award (removing an award permanently deletes its rankings, final nominations, and no-winner marks; notebook and interview rubrics are kept).
- Switch `Excellence Award` or `Design Award` between `winnersCount: 1` and `winnersCount: 2` (this resets rankings and final nominations for that award).

## Step 4: Save the award list

```http
POST /api/v1/awards
Content-Type: application/json

{
  "performance_awards": [
    { "name": "Teamwork Champion Award", "winnersCount": 2 }
  ],
  "judged_awards": [
    { "name": "Excellence Award", "winnersCount": 1 },
    { "name": "Design Award", "winnersCount": 1 },
    { "name": "Judges Award", "winnersCount": 1 },
    {
      "name": "Community Choice Award",
      "acceptedGrades": ["Middle School"],
      "winnersCount": 1,
      "requireNotebook": false,
      "requireTeamInterview": true
    }
  ],
  "volunteer_nominated_awards": [
    { "name": "Sportsmanship Award", "winnersCount": 1 }
  ]
}
```

## Errors & limits

- `401 Unauthorized`: missing, invalid, revoked, or out-of-scope key (verify `awards:read` and `awards:write`).
- `400 Bad Request`:
  - `invalid_request`: schema mismatch (e.g., extra `type` field on an award, extra fields on an official award, duplicate award name, grade-specific Excellence/Design name, or invalid `winnersCount`).
  - `award_not_available`: official award is not available for this program and grade level.
  - `required_award`: `Excellence Award` or `Design Award` is missing or not the first two items in `judged_awards`.
  - `award_type_locked`: an existing award was moved into a different category array.
- `429 Too Many Requests`: room credit budget temporarily empty; wait 10 seconds and retry.

## Finish

Verify with the `200` response (or a fresh `GET /api/v1/awards`) and summarize the final awards in each category. Remind the user to revoke the `Manage awards` API key from **API Keys** when done. Do not repeat the API key.
