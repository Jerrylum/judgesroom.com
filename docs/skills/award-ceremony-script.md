# Generate an Award Ceremony Script

This document is for an AI agent fetching published award winners from a Judges' Room and filling an award ceremony script, slide outline, or certificate list from the user's template. A person can start that chat with:

> Follow {base}/api/skills/award-ceremony-script.md to fetch the published award winners from my Judges' Room and fill in my award ceremony script template.

Source: https://github.com/jerrylum/judgesroom.com/blob/main/docs/skills/award-ceremony-script.md

The OpenAPI document at `{base}/api/v1/openapi.json` is the source of truth for fields and error codes. Human reference: `{base}/api/docs`. Visual guide: `{base}/api`. On the copy served by the API, those links use that host. On the GitHub copy, the host is still a placeholder; ask the user which host the room is on.

## What you do

- Read event metadata (`GET /api/v1/event`), published award winners (`GET /api/v1/award-winners`), and optionally the full team directory (`GET /api/v1/teams`) for extra fields such as `shortName`, `state`, or `country`.
- Verify that the Judge Advisor has published winners (`judgingStep === "winners_released"`).
- Populate the user's ceremony template with each winning team's details (team number, team name, school/organization, city, state/country, grade) according to their formatting instructions.

## Ask for what you need

1. The API base URL. Use `{base}` when the user does not say otherwise.
2. A room API key with `award_winners:read` (and `event:read`, plus `teams:read` if the template needs `shortName`, `state`, or `country`), or the Judge Advisor join link (`{base}/join?roomId=...&auth=...`).
3. The user's **award ceremony template** (pasted text, Markdown, document, or outline).
4. Formatting preferences:
   - Which team fields to display (for example: team number + team name + school, or team number + city/state).
   - Award order: keep the Judges' Room display order, reverse order (building up to Excellence Award last), or follow the template's exact order.
   - How to handle multi-winner awards (e.g., Teamwork Champion / Tournament Champion alliance partners) and awards with no winner (`winners: []`).
   - Any extra announcer cues or presenter names.

Send the API key only as a header:

```http
Authorization: Bearer jr_...
```

## Create an API key

When the user pastes a Judge Advisor join link, create a read-only key:

```http
POST {base}/api/v1/rooms/{roomId}/api-keys
Content-Type: application/json

{
  "name": "Award ceremony script",
  "scopes": ["event:read", "teams:read", "award_winners:read"],
  "auth": "<the auth query, omit this field when access control is off>"
}
```

If the user creates the key manually in the room (**User menu → API Keys**), have them select **Read event** (`event:read`), **Read teams** (`teams:read`), and **Read award winners** (`award_winners:read`). Leave all write scopes off.

## Step 1: Fetch event, winners, and teams

```http
GET /api/v1/event
GET /api/v1/award-winners
GET /api/v1/teams
```

`GET /api/v1/award-winners` returns:

```json
{
  "eventName": "Example Robotics Tournament",
  "division": 1,
  "judgingStep": "winners_released",
  "awards": [
    {
      "name": "Excellence Award",
      "type": "judged",
      "winners": [
        {
          "number": "123A",
          "name": "Example Eagles",
          "school": "Example Middle School",
          "city": "Dallas",
          "grade": "Middle School"
        }
      ]
    }
  ]
}
```

### Check publication state first

- If `judgingStep` is **not** `"winners_released"` (for example `"beginning"` or `"award_deliberations"`), `awards` is intentionally `[]`. **Stop and tell the user** that winners have not been published yet—the Judge Advisor must publish them on the **Award Winners** tab before this endpoint returns winners. Do not guess or invent winners.
- If the Judge Advisor unpublishes winners later, `awards` returns to `[]`.

## Step 2: Enrich and format winners

Each winner in `GET /api/v1/award-winners` includes `number`, `name`, `school`, `city`, and `grade`. If the template asks for `shortName`, `state`, or `country`, match `number` against `GET /api/v1/teams`.

Handle edge cases carefully:
- **Awards with `winners: []`:** Flag these clearly to the user (skip or note as "No winner awarded" per their preference—never silently drop them without mentioning it).
- **Multiple winners on one award:** List all winners in ranking/response order (for example, alliance partners on Teamwork Champion / Tournament Champion, or multiple winners on a custom award).
- **Blended events:** Check if grade-specific awards appear (e.g., Middle School vs. High School Excellence/Design) and make sure the announcer line states the grade level clearly.
- **Template mismatches:** If the room has awards not in the template—or the template lists awards not in the room—call out the difference so nothing is missed on stage.

## Step 3: Generate the script

Fill in the user's template cleanly while preserving their tone, stage directions, and structure. Double-check every team number, team name, and school name against the API response character-for-character (watch out for letter suffixes like `123A` vs `123B` and similarly named teams from the same school).

## Errors & limits

- `401 Unauthorized`: invalid, revoked, or missing `award_winners:read` scope. Do not retry automatically.
- `429 Too Many Requests`: room credit budget temporarily empty; wait 10 seconds and retry.

## Finish

Present the completed ceremony script along with a quick verification checklist:
- Event name and division read from the room.
- Total awards filled, any awards with `winners: []`, and any template-vs-room differences.
- Remind the user to keep unpublished/pre-ceremony winner scripts confidential until announced, and to revoke the API key in **API Keys** after the ceremony. Do not repeat the API key.
