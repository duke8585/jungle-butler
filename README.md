# jungle-butler

A plant care journal for one household, self-hosted on a single Cloudflare Worker.
People use an installable web app on their phones; AI assistants (Claude, or any MCP client) read and write the same plants over an OAuth-protected MCP server.
It has no sensors: people say what they did, and the app works out what is due next.

<table>
  <tr>
    <td><img src="docs/screenshots/home.jpg" width="220" alt="Home: greeting, summary sentence and a card per plant that needs care"></td>
    <td><img src="docs/screenshots/later.jpg" width="220" alt="Later sheet: skip, snooze 1, 2 or 7 days, add a note or photo"></td>
    <td><img src="docs/screenshots/plant.jpg" width="220" alt="Plant page: generated icon, tasks with their schedule, timeline"></td>
  </tr>
  <tr>
    <td align="center">Home: what needs care today</td>
    <td align="center">"Later…": skip, snooze, note</td>
    <td align="center">Plant page: tasks and timeline</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/home-dark.jpg" width="220" alt="Home in dark mode"></td>
    <td><img src="docs/screenshots/settings.jpg" width="220" alt="Settings: color schemes and account"></td>
    <td></td>
  </tr>
  <tr>
    <td align="center">Follows the phone's dark mode</td>
    <td align="center">Four color schemes, rooms, account</td>
    <td></td>
  </tr>
</table>

## What it does

1. **Home is a garden journal.** A greeting, one sentence on what needs care, a card for each plant that is due or late, a compact "Coming up" list, and the household's latest notes. The card's main button ("Watered", "Fertilized", ...) logs the task as done; Undo takes it back for a few seconds. "Later…" skips, snoozes by 1, 2 or 7 days, or adds a note.
2. **Tasks repeat in three ways.** Free-text kinds (water, fertilize, mist, repot, treat pests, or anything else), each with one trigger:

   | trigger      | example                                                        |
   | ------------ | -------------------------------------------------------------- |
   | `after_days` | water the monstera 7 days after it was last watered or skipped |
   | `every_days` | mist every 3 days on a fixed rhythm, however late you were     |
   | `every_nth`  | fertilize with every 3rd watering                              |

3. **Each plant has a timeline** of who did what and when. Notes can carry up to 4 photos, picked from the photo library or taken with the camera, resized in the browser and stored privately in R2.
4. **Each plant gets a generated sticker icon** (Workers AI, FLUX schnell). "New icon" on the plant page draws another one.
5. **Shared, not personal.** Everyone in the household sees and edits the same rooms, plants and timeline. Every event records who logged it.
6. **AI clients get the same operations over MCP** at `/mcp`: `whoami`, `list_plants`, `list_due`, `plant_timeline`, `log_event`, `delete_event`, `upsert_room`, `upsert_plant`, `upsert_task`, `get_photo`, `get_plant_icon`, `redraw_plant_icon`. A write made through MCP is attributed to the person who approved the connection. Example: you tell Claude "I watered everything in the kitchen" and it logs those tasks for you.
7. **Two-tap delete.** The red `✕` on tasks and timeline entries arms on the first tap (`Remove?` / `Delete?` for 3 seconds) and acts on the second. Removing a task keeps its history; deleting a timeline entry also deletes its photos and recalculates due dates.

Not built yet: the daily Web Push digest described in [DESIGN.md](DESIGN.md).

## How it works

One Worker serves everything. There is no separate backend, and no server to keep running.

```mermaid
flowchart LR
  phone["Phone (PWA)"] -->|"session cookie"| W
  ai["Claude / MCP client"] -->|"OAuth bearer token"| W
  subgraph W["Cloudflare Worker"]
    oauth["OAuthProvider<br/>/register /token /authorize"]
    app["Hono app<br/>/login /api/*"]
    mcp["MCP server<br/>/mcp"]
    svc["service.ts<br/>(shared by /api and /mcp)"]
    app --> svc
    mcp --> svc
  end
  oauth -.-> mcp
  svc --> D1[("D1<br/>rooms, plants, tasks,<br/>events, photos")]
  svc --> R2[("R2<br/>icons, photos")]
  svc --> AI["Workers AI<br/>plant icons"]
  oauth --> KV[("KV<br/>OAuth grants, tokens")]
  app --> assets["Static assets<br/>(Vite build)"]
```

Who gets in:

```text
request
  /mcp                     -> needs an OAuth token; the grant's user must still be in LOGINS
  /login, /auth/*          -> Google or GitHub sign-in; only emails / ids in LOGINS are let in
  /manifest, icons         -> public
  everything else          -> needs the signed session cookie, otherwise /login (or 401 for /api)
```

Due dates are never stored. The timeline is the source of truth, and one pure function (`shared/care.ts`) computes what is due, for the app and for MCP alike:

```text
nextDue(task, events, settings, today)
  factor = winter ? settings.winter_factor : settings.summer_factor   # e.g. 1.5 Oct-Mar
  after_days: last done or skip + round(days * factor)
  every_days: next slot on the fixed rhythm from start_date
  every_nth:  due once the parent task was done n times since this one
  a later snooze pushes the date out; deleting an event recalculates
```

The full model and the reasoning behind it are in [DESIGN.md](DESIGN.md).

## Repository map

```text
worker/          Cloudflare Worker
├── index.ts     entry: OAuthProvider wraps the app and /mcp
├── auth.ts      Google / GitHub login, LOGINS allowlist, session cookie
├── oauth.ts     MCP consent page (/authorize)
├── app.ts       Hono routes for /api
├── service.ts   household operations, shared by /api and /mcp
├── mcp.ts       MCP tool definitions
├── repo.ts      D1 queries
└── icons.ts     Workers AI icon generation into R2
shared/          types and due-date logic used by both sides
src/             React PWA (pages/, components/, lib/)
sw/              service worker (offline shell, updates)
migrations/      D1 schema, applied in order
seed/            demo household for local dev
test/            vitest: care logic, API, auth, MCP
```

## Run it locally

```sh
npm ci
npm run dev        # http://localhost:8788, demo household, "Dev: log in as ..." buttons
npm test
```

`npm run dev` creates `wrangler.jsonc` and `.dev.vars` from their examples, applies migrations to a local D1 and loads six demo plants (`seed/seed.sql`). Local dev needs no Cloudflare account and no OAuth app. `npm run db:reset` rebuilds the local database.

## Deploy your own

Each deployment serves exactly one household. To use jungle-butler, you deploy your own copy to your own Cloudflare account; the free Workers plan covers it, apart from Workers AI icons (billed per use, small) and R2 (free tier, needs a payment method on file).

```text
Cloudflare account
└── Worker "jungle-butler"            npm run deploy
    ├── D1  jungle-butler             the household's data
    ├── R2  jungle-butler-photos      plant icons and timeline photos
    ├── KV  jungle-butler-oauth       MCP OAuth grants and tokens
    ├── AI  binding                   plant icons (optional)
    ├── vars     LOGINS, MCP_RESOURCE
    └── secrets  SESSION_SECRET, GOOGLE_*, GITHUB_*
```

The short version:

1. Create D1, R2 and KV with `wrangler`.
2. Copy `wrangler.example.jsonc` to `wrangler.jsonc` (gitignored) and fill in the ids, your household's `LOGINS` and your URL.
3. Create a Google and/or GitHub OAuth app, then set the secrets.
4. Run `npm run db:migrate:remote && npm run deploy`.
5. Open the site on your phone, log in, and use Add to Home Screen.
6. Optionally, add `https://<your-host>/mcp` as a custom connector in claude.ai or Claude Code.

[docs/DEPLOY.md](docs/DEPLOY.md) walks through each step, including a staging copy and a custom domain.

## License

MIT, see [LICENSE](LICENSE).
