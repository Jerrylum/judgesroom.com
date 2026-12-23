# Connecting to VEX Events

A Judges' Room uses the VEX Events API for two jobs. Setup copies the event, its teams, its awards, and its division into the room. During judging, the room keeps a short-lived copy of the resources judges open together: qualification rankings, the team list, skills, and the match schedule.

The room stores the VEX Events event id and division when it is linked. Later downloads use those stored values. A browser does not choose a different event for a live download.

Event `59999` is the bundled demo room. The shared download helper returns that data locally and does not call VEX Events.

## What each connection does

| When | Who calls VEX Events | What is read | Where the result lives |
| --- | --- | --- | --- |
| Create or link an event | The browser doing setup | Event by SKU, joined teams, awards, divisions | Saved into the room as event setup |
| Team Attendance, Excellence, Final Ranking, Match Schedule | The Worker, or one selected browser | `teams`, `rankings`, `skills`, `matches` | The room cache, then a broadcast |
| Fill performance awards | The browser on that tab | Elimination matches or finalist rankings, plus skills | Used for that fill. Not stored in the cache |

Setup and award fill always run in the browser. The Judge Advisor can type a token for that import. A blank field uses the client public token pool. A token already saved on the room is not used for that dialog.

Live resources go through the cache described below. Team Attendance asks for `rankings`. Excellence and Final Ranking ask for `teams`, `rankings`, and `skills`. Match Schedule asks for `matches`. If Attendance has already stored `rankings`, Excellence downloads only the missing resources.

## API tokens

A VEX Events API Token authenticates those downloads. A pool is a set of tokens shared by many rooms or browsers, so one token is not used by every request.

Live downloads use the first source that is configured:

1. **Room private token.** Saved on this room with `PUT /api/v1/robotevents/token`, or from the room settings. `GET /api/v1/robotevents/token` reports whether one is saved. The token itself is never returned. Pages count toward this room's limit of 50 per minute.
2. **Server private token pool.** `PRIVATE_ROBOTEVENTS_TOKENS` on the Worker, comma-separated. A room without its own token uses one token from this pool. The same room id always selects the same token. Those pages count toward both the room limit (50 per minute) and a shared pool limit (300 per minute).
3. **Client public token pool.** Tokens built into the Judges' Room client. When neither the room nor the server has a token, the browser fetches VEX Events itself. The same room id keeps the same public token.

A room token or a server pool means the room downloads. The browser does not call VEX Events for those cached resources, and the room rejects a client cache write.

How to apply for a token and save it on a room is in [docs/skills/setup-vex-events-token.md](docs/skills/setup-vex-events-token.md).

## Who performs a live download

The room claims a fetch lease, then starts the download. The Durable Object does not wait on VEX Events.

When a room token or the server pool is configured, the room calls the Worker entrypoint `RobotEventsFetch.startDownload` and returns immediately. The Worker uses `waitUntil`, downloads the claimed resources for the room's event and division, and writes the result back with `acceptRobotEventsServerFetch`. The write is kept only when `fetchingStarted` still matches the lease that was claimed. The payload is checked with the same Zod schema as a client provide. An invalid payload clears the lease.

When neither token source is configured, the room tells one browser to download with `refetch: { method: 'client' }`. That browser calls VEX Events with its public-pool client and reports the result with `provideRobotEventsCache`. Other browsers wait for the broadcast.

If the Worker download cannot start, the room clears the lease and tells the browser the fetch failed.

```mermaid
sequenceDiagram
    participant A as Browser A
    participant R as Room
    participant W as Worker download
    participant V as VEX Events
    participant B as Browser B

    A->>R: subscribeRobotEventsCache
    R->>R: Claim a lease for each missing or stale resource
    alt Room token or server pool
        R->>W: startDownload, then return
        W->>V: Download the claimed resources
        V-->>W: Resources
        W->>R: acceptRobotEventsServerFetch
    else Client public pool
        R-->>A: requireRefetch, refetch client
        A->>V: Download each claimed resource
        V-->>A: Resources
        A->>R: provideRobotEventsCache
    end
    R-->>A: RESULT or FETCH_FAILED
    R-->>B: RESULT or FETCH_FAILED
```

The Worker download is all-or-nothing: the first failed resource fails the whole job. A browser download still reports the resources that succeeded and clears the leases of the ones that did not.

## Caching

Several judges can open Team Attendance, Excellence, or Match Schedule at nearly the same time. The cache keeps them from each downloading the same resources. It is a per-room, stale-while-revalidate cache with a short fetch lease. The room stamps `fetchedAt` with its own clock. Clients do not send a cache time.

Each room's Durable Object stores up to one row per resource in `RobotEventsCache`:

| Column | Meaning |
| --- | --- |
| `resource` | Primary key: `teams`, `rankings`, `skills`, or `matches` |
| `payload` | The last validated JSON for that resource, or `NULL` before the first result |
| `fetchedAt` | Server time the stored result was written, or `NULL` before the first result |
| `fetchingStarted` | Start time of the active lease, or `0` when idle |

Separate rooms do not share rows. Two rooms for the same event can each download once.

- A stored resource is fresh for 60 seconds. Opening a tab reuses it.
- A manual refresh ignores freshness and requests a new result when the lease is free.
- A lease lasts 30 seconds. While it is active, other browsers keep the current value, if one exists, and wait.
- If the download never reports back, the lease is idle again after 30 seconds. The next subscribe or refresh may take it. A waiting browser treats that expiry as a failure, so a refresh does not report success from the stale copy.
- The database row is the lease. Broadcasts tell the UI. They are not the lock.

```mermaid
flowchart TD
    S[Subscribe to resources] --> C{Stored payload?}
    C -- No --> L{Lease available?}
    C -- Yes --> F{Fresh and not a manual refresh?}
    F -- Yes --> H[Return HIT]
    F -- No --> L
    L -- No --> W[Return HIT or MISSED and wait]
    L -- Yes --> T[Claim a 30 second lease]
    T --> D{Room token or server pool?}
    D -- Yes --> K[Start the Worker download]
    D -- No --> R[One browser downloads]
    K --> P{Download succeeded?}
    R --> P
    P -- Yes --> O[Store and broadcast RESULT]
    P -- No --> X[Clear the lease and broadcast FETCH_FAILED]
```

### Protocol

`subscribeRobotEventsCache` subscribes the browser and may claim leases. The input is the resource list and `refresh`. Each status is `HIT` or `MISSED`, with `payload` and `fetchedAt` when a valid copy exists, `fetchingStarted` while a lease is active, `fetchingRemainingMs` for how much of that lease is left on the room clock, and `requireRefetch` when this browser must download. `fetchFailed` is set when the room claimed a lease and then could not start the Worker download. A waiting browser uses `fetchingRemainingMs` as a local duration, so a wrong browser clock does not end the wait early or keep it open too long.

`provideRobotEventsCache` accepts `RESULT` or `FETCH_FAILED`. The room stamps `fetchedAt` on a result. A later write replaces an earlier one by arrival at the room. The room rejects this call when it downloads on the server.

Each resource has its own topic, `robotEventsCache:teams`, `robotEventsCache:rankings`, `robotEventsCache:skills`, and `robotEventsCache:matches`. Subscribers receive `FETCHING`, `RESULT`, or `FETCH_FAILED`. The room commits the row before it notifies clients, and it does not wait for every client to handle the notice.

`RobotEventsCacheStore` keeps one slot per resource. A tab retains the resources it shows and releases them when it closes. On the client-pool path it downloads in order: `teams`, `rankings`, `skills`, `matches`. On the server path it waits for the broadcast. One browser does not download the same resource twice for overlapping tabs.

When the room downloads, browsers cannot write cache values. When the client pool is in use, the room trusts the selected browser and does not download the data again to check it.

### Limits

- Rows are per room, not shared across rooms at the same venue.
- A row is keyed only by resource. The room is assumed to stay on the same event and division. Changing either should clear the rows.
- Nothing elects a new fetcher when a lease expires. The next subscribe or refresh notices the expiry and claims it.
- `FETCH_FAILED` does not make every waiting browser retry. A later subscribe or refresh starts the next attempt.

## Main files

- `robotevents/src/download.ts`: shared download of teams, rankings, skills, and matches, including the demo event
- `web/src/lib/robotevents-source.ts`: setup import, award-fill reads, and the client public token pool
- `protocol/src/robotevents-cache.ts`: resource types, timings, and cache protocol
- `worker/src/db/schema.ts`: `RobotEventsCache`
- `worker/src/routes/robotevents.ts`: subscriptions, leases, storage, and broadcasts
- `worker/src/api/robotevents-fetch.ts`: token selection and the Worker download
- `worker/src/api/robotevents-fetch-entrypoint.ts`: download that does not hold the Durable Object awake
- `web/src/lib/robotevents-cache.svelte.ts`: the browser cache and client-pool download
