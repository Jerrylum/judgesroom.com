# Limits (v2.1.0)

Operational caps for Judge Advisors and Event Partners. They apply to the hosted app and to a default self-host.

## Access and devices

| Limit                                                              | Value             | Notes                                                                                       |
| ------------------------------------------------------------------ | ----------------- | ------------------------------------------------------------------------------------------- |
| Live connections per **judge** access link (access control **on**) | **100**           | Extra browser tabs and devices on the same judge link count. A 101st connection is refused. |
| Live connections for the **Judge Advisor** link                    | No cap            | Only judge links are capped.                                                                |
| Live connections when access control is **off**                    | No per-person cap | Anyone with the room link can join.                                                         |
| Judges per Judges' Room                                            | **100**           | Adding another judge is refused. Renaming or moving an existing judge is still allowed.     |
| Judge groups per Judges' Room                                      | **20**            | Adding another group is refused. Renaming a group or reassigning teams is still allowed.    |
| API keys per Judges' Room                                          | **10**            | Creating another key is refused. Revoking a key frees a slot.                               |
| Device name on the connection                                      | **20** characters | Longer names are rejected when the device connects.                                         |

Rotating a judge’s access link does not raise the cap. It invalidates the old link; new connections use the new link and start a new count.

## Photos

| Limit                          | Value           | Notes                                                               |
| ------------------------------ | --------------- | ------------------------------------------------------------------- |
| Photos per team                | **10**          | Includes photos that are still uploading.                           |
| Photos per Judges' Room        | **500**         | Across all teams.                                                   |
| File size after compression    | **3 MB**        | Larger files are rejected.                                          |
| Longest edge after compression | **1600** pixels | The browser shrinks the image before upload.                        |
| Allowed types                  | JPEG, WebP, PNG | SVG and other types are rejected.                                   |
| Upload token lifetime          | **10 minutes**  | Start the upload again if it expires.                               |
| Cached photo URL               | **24 hours**    | Browsers and the edge may keep a copy after delete for up to a day. |
| Photo auto-delete              | **7 days**      | On judgesroom.com only.                                             |

On judgesroom.com, leftover photos are deleted after **7 days** even if nobody destroys the room. If you host the app yourself, photos stay until you destroy the room — unless you set up the same auto-delete (see the README). Destroying the room always deletes that room’s photos.

## Room lifetime

| Limit                                 | Value       | Notes                                                                                                       |
| ------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------- |
| Unused / empty room (never set up)    | **1 hour**  | Probes and abandoned creates are removed.                                                                   |
| Idle room after last Event Setup save | **90 days** | Maximum retention: a set-up room is deleted automatically if Event Setup is not saved again within 90 days. |

Destroy the room at the end of the event. Do not rely on the 90-day idle timer for confidentiality.

## Names and text

| Field                                                     | Limit                       |
| --------------------------------------------------------- | --------------------------- |
| Event name                                                | 200 characters              |
| Judge name, judge group name, award name, team group name | 100 characters              |
| Team name, city, state, country, short name, school       | 100 characters              |
| Team number                                               | 10 characters (A–Z and 0–9) |
| Access token                                              | 12 characters               |
| Device id, photo id, upload token                         | UUID                        |
| Photo upload URL                                          | 200 characters              |
| VEX Events SKU                                            | 12–20 characters            |
| Award winners count                                       | 1–10,000                    |
| Judge groups                                              | At least 1, at most 20      |
| Interview rubric notes (guide 2.0)                        | 5,000 characters            |
| Notebook rubric notes                                     | 5,000 characters            |
| Notebook link                                             | 200 characters              |

## Networking

| Limit                      | Value         | Notes                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Incoming WebSocket message | **1 MB**      | Oversized frames are dropped before JSON parse.                                                                                                                                                                                                                                                                                         |
| Room credit budget         | **1,800,000** | Refills by **300,000** every 10 seconds. Shared by the open room, the room API, and photo uploads. 1 row read = 1 credit. 1 row written = 1,000 credits. 1 room API request, media request, or WebSocket upgrade = 200 credits. 1 incoming WebSocket message = 50 credits. A request is refused only when the balance is already empty. |
