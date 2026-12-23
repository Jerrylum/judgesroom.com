# Development

This is the local setup for changing judgesroom.com. Running a room at an event is [Self-Hosting](README.md#self-hosting) in the README. The production-mode Worker command in that section serves a built site. The commands here use the development environment.

Prerequisites are Bun and Node.js. Node is what Wrangler runs on.

## Run the app

From the repository root:

```bash
bun install
```

Start the site and the room Worker in two terminals:

```bash
cd web && bun run dev
cd worker && bun run dev
```

`bun run dev` in `worker/` is `wrangler dev --env development`. The Worker listens on port 8787. The web app calls that port, so leave it there. Open the URL Vite prints for `web/`. Vite uses port 5173 when it is free.

Rooms, their Durable Object databases, the room directory, and interview photos stay on this machine. Apply the directory migration below when you want new rooms to show up in the Control Room. A missing directory table is logged, and the room is still created.

## Room directory

Apply this once, and again after `bun run db:generate:directory` adds a new SQL file. From `worker/`:

```bash
bunx wrangler d1 migrations apply judgesroom-directory-development --env development --local
```

`--local` keeps the `rooms` table in the local D1 database. The `database_id` in `worker/wrangler.jsonc` is the hosted development database, and this command leaves it alone. The command does not migrate a room's Durable Object database. Those migrations live in `worker/drizzle/` and run inside the Durable Object when a room opens.

## Optional Worker secrets

Copy `worker/.dev.vars.example` to `worker/.dev.vars` when you want the local Worker to behave like a hosted one. Wrangler loads that file for `wrangler dev`. Do not commit it.

Each name can stay blank:

- `TURNSTILE_SECRET_KEY` blank skips the Turnstile check on room creation.
- `ROOM_API_TOKEN_SEAL_KEY` blank means this process does not mint room API token seals. Generate one with `bun run room-api-token-seal-key` from the repository root, then put the printed value in `.dev.vars`.
- `PRIVATE_ROBOTEVENTS_TOKENS` blank means the browser fetches VEX Events itself.

`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `ROOM_NAMESPACE_ID` are also read from this file. Leave them unset. They list Durable Objects that already exist on a hosted Worker, which is the Backfill button. New local rooms appear in the Control Room without them. With them unset, Backfill says it is not configured.

## Optional Control Room

Skip this when you are only working on a Judges' Room. To list local rooms, leave the room Worker running and start the Control Room from `control/`:

```bash
bun run dev
```

Open the URL Vite prints. That port is the Control Room. The public site is the `web/` URL. Local development leaves `CONTROL_ACCESS` unset, so the page does not require Cloudflare Access. Hosted setup, Access, and beta backfill are in [control/README.md](control/README.md).

## Optional usage history

The development binding `ROOM_ACTIVITY` has `"remote": true` and writes to `judgesroom-activity-development` in the Cloudflare account that Wrangler is logged into. Log in from `worker/` with `bunx wrangler login` before you care about those samples. The dataset is created on the first write. Samples stay for about three months. Each point carries a durable object id and credit, row, request, or photo counters. It does not carry the public room id, the event name, a judge name, or a token. Beta and production do not set `remote`, so a local development session does not write into those datasets.

A room still runs when the write cannot reach Cloudflare. The Worker records the failure and continues.

The Control Room reads that dataset only when `control/.dev.vars` has both of these. Copy `control/.dev.vars.example` and fill them in. Do not commit `.dev.vars`.

- `CLOUDFLARE_ACCOUNT_ID` is the 32-character account id from `bunx wrangler whoami`, with no dashes.
- `ANALYTICS_READ_TOKEN` is an API token with Account Analytics Read for that account. The browser never receives it.

Restart the Control Room after saving the file. Vite reads `.dev.vars` when it starts. With either value missing, or when the query fails, the pages still list rooms and say that usage history is unavailable.

A sample is written about 10 seconds after the activity. The chart can take another minute to show it. Reload the Control Room. A successful query with no rows yet shows zeros and the sampling sentence.

## Checks

From the repository root:

```bash
bun run check
bun run test
```

Package tests also run from that package, for example `bun run test` in `worker/`, `web/`, or `control/`.

## Database changes

Generate migrations from the schema. Do not write the SQL by hand.

From `worker/`:

```bash
bun run db:generate
bun run db:generate:directory
```

`db:generate` updates a room's Durable Object database. `db:generate:directory` updates the room directory. After a new directory file exists, apply it locally with the command in [Room directory](#room-directory).

## Pack a standalone build

```bash
bun run pack:standalone -- --target windows-x64
bun run pack:standalone -- --target macos-arm64
```
