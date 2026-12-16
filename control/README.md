# Control Room

The Control Room is a separate Worker at `control.judgesroom.com`. It lists rooms created after this release. It does not list older rooms, and it does not suspend, delete, or change a room. The public site has no admin route. `RoomAdmin` is a private service binding from the Control Room to the room Worker.

Self-hosting is unchanged. The standalone package strips the directory binding, and a missing `ROOM_DIRECTORY` binding still returns the new room to its creator.

## Local

From `worker/`, apply the directory migration to the local database, then start the room Worker:

```bash
bunx wrangler d1 migrations apply judgesroom-directory-development --env development --local
bun run dev
```

From this directory, start the Control Room. Leave the room Worker running so the `ROOM_ADMIN` service binding can connect.

```bash
bun run dev
```

Local development leaves `CONTROL_ACCESS` unset, so the page does not require Cloudflare Access. Open the URL Vite prints. The table shows the event name, room id, judge count, team count, and creation time. An empty list says that rooms created before this release are not listed yet.

## Hosted directory

Create these D1 databases yourself, once, from `worker/`. This creates them in the Cloudflare account Wrangler is logged into. Do that only when you intend to provision that account.

```bash
bunx wrangler d1 create judgesroom-directory-development
bunx wrangler d1 create judgesroom-directory-beta
bunx wrangler d1 create judgesroom-directory-production
```

Copy each printed `database_id` into the matching `d1_databases` entry in `worker/wrangler.jsonc`. Commit those ids before the first release that writes the directory.

Apply the migrations before the room Worker that writes them is deployed. The tagged room Worker workflow does this on the next `v*` tag, and it stops before deploy if the database does not exist yet. To apply them by hand:

```bash
bunx wrangler d1 migrations apply judgesroom-directory-beta --env beta --remote
bunx wrangler d1 migrations apply judgesroom-directory-production --env production --remote
```

Release the room Worker first (`v*`), then the Control Room (`control-v*`). `control-v1.0.0-beta.1` deploys beta. `control-v1.0.0` deploys production. Those tags do not match the room Worker workflows.

The Control Room build selects its Wrangler environment with `CLOUDFLARE_ENV`. Deploy the generated config and do not pass `--env` again:

```bash
CLOUDFLARE_ENV=beta bun run build
bunx wrangler deploy --config .svelte-kit/cloudflare/worker/wrangler.json
```

Use `CLOUDFLARE_ENV=production` for production. The workflow does this on a `control-v*` tag or a manual dispatch.

## Cloudflare Access

In the Cloudflare dashboard, add a self-hosted Access application for `control.judgesroom.com`. Use One-time PIN and allow one exact email. The email stays in the Access policy. Do not put it in this repository.

After the application exists, copy its audience tag and the team name. Add both to the `beta` and `production` vars in `wrangler.jsonc`:

```jsonc
"vars": {
  "CONTROL_ACCESS": "required",
  "ACCESS_TEAM_DOMAIN": "<team>",
  "ACCESS_AUD": "<audience tag>"
}
```

`ACCESS_TEAM_DOMAIN` is the team label in `https://<team>.cloudflareaccess.com`, without the scheme or the suffix. Until both values are set, a deployed Control Room rejects every request.

`preview_urls` is already false. Leave `workers.dev` enabled until `control.judgesroom.com` is attached to the Worker. A deploy with `workers_dev` false and no route is rejected. After the custom domain exists, set `"workers_dev": false` on the Control Room.
