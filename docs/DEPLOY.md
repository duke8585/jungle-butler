# Deploying jungle-butler to Cloudflare

This guide takes a fresh Cloudflare account to a running deployment on workers.dev, with an optional staging copy and custom domain. All commands run from the repository root.

What you end up with:

```text
Cloudflare account
├── Worker jungle-butler        https://jungle-butler.<your-subdomain>.workers.dev (or your domain)
│   ├── D1  DB        -> jungle-butler            rooms, plants, tasks, events, photos metadata
│   ├── R2  PHOTOS    -> jungle-butler-photos     icons/<plant>/<v>.jpg, timeline photos
│   ├── KV  OAUTH_KV  -> jungle-butler-oauth      MCP clients, grants, tokens
│   ├── AI  AI                                    plant icons (optional)
│   ├── vars          LOGINS, MCP_RESOURCE, REPO_URL  in wrangler.jsonc (gitignored)
│   └── secrets       SESSION_SECRET, GOOGLE_*, GITHUB_*   via wrangler secret put
└── Worker jungle-butler-stg    optional staging copy with its own D1, R2, KV (env.stg)

Google Cloud / GitHub
└── OAuth app(s) whose callback is https://<host>/auth/<provider>/callback
```

The order matters, because each step needs ids or URLs from the previous one:

```text
1 storage      wrangler d1/r2/kv create         -> ids
2 config       wrangler.jsonc                   <- ids
3 logins       LOGINS in wrangler.jsonc         who may enter
4 oauth apps   Google / GitHub                  <- your URL  -> client id + secret
5 secrets      wrangler secret put              <- client id + secret
6 migrations   npm run db:migrate:remote
7 deploy       npm run deploy
8 MCP          add https://<host>/mcp to your AI client
9 phone        Add to Home Screen
```

## 0. Prerequisites

- A Cloudflare account. The Workers free plan is enough for D1, KV and workers.dev; R2 needs to be enabled once in the dashboard (it has a free tier, but asks for a payment method).
- Node 22 or newer and npm. Wrangler comes with `npm ci`, so no global install is needed.
- At least one login provider: a Google Cloud project or a GitHub account for the OAuth app.

Try it locally first: `npm run dev` copies `wrangler.example.jsonc` and `.dev.vars.example`, and with `DEV_LOGIN=true` the login page offers one "log in as" button per household member, so local dev needs no OAuth app.

`wrangler.jsonc` holds your account's ids and `LOGINS` and is gitignored. You create it from `wrangler.example.jsonc` in step 2. The top level of that file is production, `env.stg` is staging. Wrangler does not inherit vars or bindings into an env, so `env.stg` repeats all of them.

Each deployment serves one household. Anyone who wants their own jungle-butler deploys their own Worker.

## 1. Create the storage

```sh
npm ci
npx wrangler login

npx wrangler d1 create jungle-butler                 # prints the database_id
npx wrangler r2 bucket create jungle-butler-photos
npx wrangler kv namespace create jungle-butler-oauth  # prints the KV id
```

R2 must be enabled on the account once (dashboard, R2) before the bucket can be created. The bucket holds the plant icons and the timeline photos, and the Worker config binds it, so it must exist before the first deploy.

For staging, create a second set:

```sh
npx wrangler d1 create jungle-butler-stg
npx wrangler r2 bucket create jungle-butler-stg-photos
npx wrangler kv namespace create jungle-butler-stg-oauth
```

## 2. Fill in wrangler.jsonc

```sh
cp wrangler.example.jsonc wrangler.jsonc
```

Replace every `<...>` value:

| key                           | value                                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| `vars.LOGINS`                 | the household members, see step 3                                                                    |
| `vars.MCP_RESOURCE`           | `https://jungle-butler.<your-subdomain>.workers.dev/mcp`. MCP tokens are bound to this exact URL     |
| `vars.REPO_URL`               | optional: the source repository, linked by a GitHub icon at the right of the top bar                 |
| `kv_namespaces[0].id`         | the KV id from step 1                                                                                |
| `d1_databases[0].database_id` | the D1 id from step 1                                                                                |
| `r2_buckets[0].bucket_name`   | the bucket name, if you chose another one                                                            |
| `ai`                          | keep `{ "binding": "AI" }` to get generated plant icons, see "Plant icons" below                     |
| `env.stg.*`                   | the same for staging; `MCP_RESOURCE` is `https://jungle-butler-stg.<your-subdomain>.workers.dev/mcp` |

Your workers.dev subdomain is shown in the dashboard under Workers & Pages.

Keep `compatibility_flags` as they are. `nodejs_compat` is needed by the MCP handler, and `global_fetch_strictly_public` keeps the Worker's `fetch()` on the public internet.

## 3. Logins

The `LOGINS` var in `wrangler.jsonc` lists the household members and how each logs in, per environment, with one entry per person. The keys are the user ids: lowercase letters, digits and `-`, starting with a letter, up to 32 characters. They are stored on timeline events later, so pick them before you have data.

```jsonc
"LOGINS": {
  "alex": { "google": "alex@example.com", "github": "1234567" },
  "sam": { "google": "sam@example.com" }
}
```

- `google` is an email address. It compares lowercased, with Google's legacy alias domain for gmail treated as `gmail.com` and dots in gmail local parts ignored.
- `github` is the numeric user id as a string, not the login (logins can be renamed). A rejected GitHub login shows "GitHub user <login> (id <n>) is not allowed", which is a quick way to find the id.
- Either login may be left out. An invalid user id or an unknown field invalidates all of `LOGINS`: nobody can log in, and existing sessions and MCP connections stop working. A malformed key or the same login under two people turns that provider off.
- These are plain vars, not secrets. Removing someone from `LOGINS` ends their sessions and their MCP connections on the next request.

## 4. OAuth apps

Login needs at least one provider. The redirect URI is built from the request origin: `https://<host>/auth/google/callback` and `https://<host>/auth/github/callback`.

**Google.** In Google Cloud Console, configure the OAuth consent screen, then create an OAuth client ID of type "Web application". Add an authorized redirect URI for every environment:

```
https://jungle-butler.<your-subdomain>.workers.dev/auth/google/callback
https://jungle-butler-stg.<your-subdomain>.workers.dev/auth/google/callback
```

The app asks for the scopes `openid email` and requires a verified email. It uses the Google answer once to learn who is logging in and keeps no Google token, so the consent screen's publishing status ("Testing" or "In production") does not shorten sessions. In "Testing", only the listed test users can log in.

**GitHub.** In GitHub, Settings, Developer settings, OAuth Apps, create a new OAuth App with:

- Homepage URL: `https://jungle-butler.<your-subdomain>.workers.dev`
- Authorization callback URL: `https://jungle-butler.<your-subdomain>.workers.dev/auth/github/callback`

A GitHub OAuth App has a single callback URL, so create a second app for staging with `https://jungle-butler-stg.<your-subdomain>.workers.dev/auth/github/callback`. The app asks for the `read:user` scope and uses the token once to read the numeric user id.

## 5. Secrets

Secrets are set per environment and never live in the repository.

| secret                                     | needed           | what                                                                            |
| ------------------------------------------ | ---------------- | ------------------------------------------------------------------------------- |
| `SESSION_SECRET`                           | yes              | HMAC key for the session and OAuth state cookies. Rotating it logs everyone out |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | for Google login | from step 4                                                                     |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | for GitHub login | from step 4                                                                     |

Production:

```sh
openssl rand -base64 32 | tr -d '\n' | npx wrangler secret put SESSION_SECRET -c wrangler.jsonc
npx wrangler secret put GOOGLE_CLIENT_ID -c wrangler.jsonc
npx wrangler secret put GOOGLE_CLIENT_SECRET -c wrangler.jsonc
npx wrangler secret put GITHUB_CLIENT_ID -c wrangler.jsonc
npx wrangler secret put GITHUB_CLIENT_SECRET -c wrangler.jsonc
```

`wrangler secret put` prompts for the value, or reads it from stdin (`< file`).

Staging: the same commands with `--env stg`, e.g. `npx wrangler secret put GOOGLE_CLIENT_ID --env stg -c wrangler.jsonc`.

## 6. Migrations

```sh
npm run db:migrate:remote   # production
npm run db:migrate:stg      # staging
```

`migrations/0001_init.sql` creates the household's tables and one `settings` row with timezone `UTC`. `migrations/0002_plant_icon.sql` adds the column that points a plant at its icon. `migrations/0003_task_schedule.sql` adds task `start_date` and the `fixed` flag for fixed-rhythm schedules. `migrations/0004_photos.sql` adds the `photos` table for private timeline photos stored in R2. `migrations/0005_plant_tags.sql` adds the plant `tags` column (empty for existing plants). `migrations/0006_plant_appearance.sql` adds the plant `appearance` column (empty for existing plants until their icon is redrawn, see "Plant icons"). `migrations/0007_plant_care.sql` adds the plant `care` column, a JSON object of care remarks keyed by task kind (`{}` for existing plants). Winter months and season factors start as October to March at 1.5× and are changed in the app under Settings → Seasons. Set the household's timezone before relying on due dates, because "today" is computed in it: `npx wrangler d1 execute DB --remote -c wrangler.jsonc --command "UPDATE settings SET timezone = 'Europe/Berlin'"`. `seed/seed.sql` is a demo household for local development (`npm run db:seed`); run `npm run db:seed:remote` only on a deployment that should start with that demo data, since it also sets the timezone to Europe/Berlin. D1 records applied migrations by file name, so rerunning only applies new ones.

## 7. Deploy

```sh
npm run deploy              # production
npm run deploy:stg          # staging
```

The Vite build picks the environment (`CLOUDFLARE_ENV=stg` for staging) and writes the resolved config to `.wrangler/deploy/config.json`, which `wrangler deploy` then uses. The `db:*` scripts pass `-c wrangler.jsonc` and do not depend on a build.

Check it: open the site and log in; the page says who you are. Without a session, `/api/*` answers 401, page loads redirect to `/login`, and only the manifest and icons are public.

## Custom domain (optional)

If your domain's DNS is on Cloudflare, the Worker can serve it instead of (or next to) workers.dev. Add a route to the top level of `wrangler.jsonc`:

```jsonc
"routes": [{ "pattern": "plants.example.com", "custom_domain": true }],
"workers_dev": false,   // or keep true to serve both
```

`npm run deploy` creates the DNS record and certificate. Then switch every place that names the host:

| where                        | new value                                                             |
| ---------------------------- | --------------------------------------------------------------------- |
| `vars.MCP_RESOURCE`          | `https://plants.example.com/mcp`                                      |
| Google OAuth client          | add `https://plants.example.com/auth/google/callback`                 |
| GitHub OAuth App             | callback `https://plants.example.com/auth/github/callback`            |
| MCP connectors in AI clients | reconnect with the new `/mcp` URL; tokens are bound to `MCP_RESOURCE` |

Sessions are cookies on the host, so everyone logs in once more on the new domain, and phones need the home screen icon re-added from the new URL.

## Plant icons

Each plant gets a picture made in two Workers AI calls through the `AI` binding:

1. `@cf/openai/gpt-oss-120b` describes what the plant looks like in one sentence, from its name, species and notes (leaf shape and colours, growth habit, pot or glass). The sentence is stored in `plants.appearance`. This runs only when the plant has no appearance yet.
2. `@cf/black-forest-labs/flux-2-klein-9b` draws a sticker from the species and the appearance. The JPEG (1024px) is stored in the R2 bucket under `icons/<plant id>/<version>.jpg`.

Workers AI usage is billed to the account: about $0.015 per icon for klein-9b, plus a fraction of a cent for the description. The binding needs no secret; the Worker config only has to declare it.

- A new plant is described and drawn after it is created, so creating stays fast. Until the picture exists, and when drawing fails, the plant shows its task emoji on a coloured tile. If only the description fails, the icon is drawn from the species alone and the appearance stays empty.
- The plant page has a "New icon" button that draws another picture from the stored appearance and deletes the old one. Renaming a plant or changing its species or notes does not redraw or re-describe.
- Edit plant → "Looks like (for the icon)" changes the appearance (MCP: `upsert_plant` `appearance`). Saving does not redraw; tap "New icon". An emptied field is described again at the next "New icon".
- Plants without an icon or without an appearance (plants drawn before migration 0006, or that failed) are filled in by one call while logged in: in the browser console of the app, `await fetch('/api/icons/backfill', { method: 'POST' }).then(r => r.json())`. It describes and draws one plant at a time, replacing the old icon, and answers `{ generated, unavailable, skipped }`; run it again for the `unavailable` ones. It is safe to repeat. After upgrading to 0006, this redraws every existing plant once (about 15 seconds per plant, so keep the tab open).
- Without the `ai` binding (local dev usually cannot reach Workers AI) nothing is generated and nothing breaks.

## 8. Connect an AI client over MCP

The Worker is its own OAuth authorization server for `/mcp` (dynamic client registration, so no client id or secret to copy).

- **claude.ai**: Settings, Connectors, Add custom connector, URL `https://jungle-butler.<your-subdomain>.workers.dev/mcp`.
- **Claude Code**: `claude mcp add --transport http jungle-butler https://jungle-butler.<your-subdomain>.workers.dev/mcp`, then `/mcp` in a session to log in.

The browser opens `/authorize`, goes through the normal login if needed, and shows "<client> wants to read and edit your jungle-butler plants as <user>". The connection acts as the person who approved. To connect as another member, log in as them first. Access tokens last 1 hour, refresh tokens 30 days. There is no revoke UI; deleting the keys in the `OAUTH_KV` namespace cuts every connection off.

The MCP server exposes `whoami`, `list_plants`, `list_due`, `plant_timeline`, `log_event`, `delete_event`, `upsert_room`, `upsert_plant`, `upsert_task`, `get_photo`, `get_plant_icon` and `redraw_plant_icon`. Every write is attributed to the household member who approved the OAuth grant.

Check the endpoint:

```sh
curl -s https://jungle-butler.<your-subdomain>.workers.dev/.well-known/oauth-protected-resource/mcp   # shows MCP_RESOURCE
curl -si -X POST https://jungle-butler.<your-subdomain>.workers.dev/mcp                               # 401 with WWW-Authenticate
```

## 9. Install on a phone

- **iOS**: in Safari, Share, Add to Home Screen. Adding it carries over the Safari login; if it opens on the login page, log in once inside the app. The session then lasts as long as the app is opened at least every 90 days.
- **Android**: Chrome menu, Add to Home screen.

## Updating a deployment

```sh
git pull
npm ci
npm test
npm run db:migrate:stg && npm run deploy:stg    # only with env.stg: try staging first
npm run db:migrate:remote && npm run deploy     # production
```

Staging is optional. Without an `env.stg` block in `wrangler.jsonc`, the `:stg` scripts stop with an error instead of falling back to the production config, which would migrate the production D1 and move the production custom domain to a new `jungle-butler-stg` worker.

Always apply migrations before deploying the Worker that needs them. Before a risky migration, note a D1 restore point with `npx wrangler d1 time-travel info <database> -c wrangler.jsonc`.

Clients update themselves: the service worker fetches the new build and the next page load uses it.
