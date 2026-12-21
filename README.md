# jungle-butler

A plant care journal for one household, self-hosted on a single Cloudflare Worker.
People use an installable web app on their phones; AI assistants (Claude, or any MCP client) read and write the same plants over an OAuth-protected MCP server.
It has no sensors: people say what they did, and the app works out what is due next.

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/home.jpg" alt="Home: a card per plant that needs care"></td>
    <td width="33%"><img src="docs/screenshots/later.jpg" alt="Later sheet: skip, snooze or add a note"></td>
    <td width="33%"><img src="docs/screenshots/plant.jpg" alt="Plant page: icon, tags, tasks, timeline"></td>
  </tr>
  <tr>
    <td align="center"><sub>Today</sub></td>
    <td align="center"><sub>Later…</sub></td>
    <td align="center"><sub>Plant</sub></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/screenshots/task.jpg" alt="Task form: kind chips and three repeat modes"></td>
    <td width="33%"><img src="docs/screenshots/home-dark.jpg" alt="Home in dark mode"></td>
    <td width="33%"><img src="docs/screenshots/settings.jpg" alt="Settings: winter months and factor, color schemes"></td>
  </tr>
  <tr>
    <td align="center"><sub>Task</sub></td>
    <td align="center"><sub>Dark mode</sub></td>
    <td align="center"><sub>Settings</sub></td>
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

   **Winter stretches the day-based triggers.** Settings → Seasons sets which months are winter (for example November to February) and how much winter stretches `after_days` and `every_days` intervals (1.5× turns water every 10 days into every 15 days). The setting is shared by the whole household. `every_nth` is never stretched itself: fertilizing as every 3rd watering slows down with the watering. A task can carry its own summer/winter factor through MCP (`upsert_task` `seasonOverride`), which replaces the household's for that task.

3. **Plants can carry tags**, picked from a fixed set in the plant form: one care type (Tropical, Succulent, Grows in water) and a placement (Near a radiator). Tags are labels only; they do not change due dates.
4. **Plants can carry care remarks, one per task kind.** Edit plant → "How to care, per task" offers one field for each kind the plant's tasks use (Water, Fertilize, or a custom kind like "top up water"). The remark shows on that task's card on Home, cut to two lines, and as chips on the plant page: tap a chip to read its remark. Remarks belong to the plant, so editing or replacing a task keeps them. A remark whose kind no task uses any more (after a rename or archive) stays, with a dashed chip and "no task uses this kind"; empty its field to drop it.
5. **Each plant has a timeline** of who did what and when. Notes can carry up to 4 photos, picked from the photo library or taken with the camera, resized in the browser and stored privately in R2.
6. **Each plant gets a generated sticker icon.** A text model (Workers AI, gpt-oss-120b) first writes one sentence about what the plant looks like, from its name, species and notes, for example "trailing thin reddish stems with small heart-shaped leaves, in a white hanging pot". That sentence is stored with the plant, and FLUX.2 klein draws the icon from the species plus the sentence. Edit plant → "Looks like (for the icon)" corrects the sentence; saving does not redraw, "New icon" on the plant page does, and it keeps your sentence. Empty the field to have the plant described again.
7. **Shared, not personal.** Everyone in the household sees and edits the same rooms, plants and timeline. Every event records who logged it.
8. **AI clients get the same operations over MCP** at `/mcp`: `whoami`, `list_plants`, `list_due`, `plant_timeline`, `log_event`, `delete_event`, `upsert_room`, `upsert_plant` (including `tags`, `care` and `appearance`), `upsert_task` (including `seasonOverride`), `get_settings`, `update_settings` (winter months and season factors), `get_photo`, `get_plant_icon`, `redraw_plant_icon`. A write made through MCP is attributed to the person who approved the connection. Example: you tell Claude "I watered everything in the kitchen" and it logs those tasks for you.
9. **Two-tap delete.** The red `✕` on tasks and timeline entries arms on the first tap (`Remove?` / `Delete?` for 3 seconds) and acts on the second. Removing a task keeps its history; deleting a timeline entry also deletes its photos and recalculates due dates.

Not built yet: the daily Web Push digest described in [DESIGN.md](DESIGN.md).

## How it works

One Worker serves everything. There is no separate backend, and no server to keep running.

```mermaid
flowchart LR
  phone["📱 Phone (PWA)"] -- session cookie --> worker
  ai["🤖 Claude / MCP client"] -- OAuth token --> worker
  subgraph worker["Cloudflare Worker"]
    direction TB
    routes["/login · /api/* · /mcp"] --> svc["service.ts"]
  end
  subgraph cf["Cloudflare bindings"]
    direction TB
    D1[("D1 · household data")]
    R2[("R2 · icons, photos")]
    KV[("KV · OAuth tokens")]
    AI["Workers AI · plant icons"]
  end
  worker --> cf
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
  factor = task.seasonOverride[season] ?? settings.factors[season]   # season from the month, e.g. 1.5 Nov-Feb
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
└── icons.ts     Workers AI plant description and icon generation into R2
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
    ├── vars     LOGINS, MCP_RESOURCE, REPO_URL
    └── secrets  SESSION_SECRET, GOOGLE_*, GITHUB_*
```

The short version:

1. Create D1, R2 and KV with `wrangler`.
2. Copy `wrangler.example.jsonc` to `wrangler.jsonc` (gitignored) and fill in the ids, your household's `LOGINS` and your URL.
3. Create a Google and/or GitHub OAuth app, then set the secrets.
4. Run `npm run db:migrate:remote && npm run deploy`.
5. Open the site on your phone, log in, and use Add to Home Screen.
6. Optionally, add `https://<your-host>/mcp` as a custom connector in claude.ai or Claude Code.

[docs/DEPLOY.md](docs/DEPLOY.md) walks through each step, including a custom domain and an optional staging copy.

## License

MIT, see [LICENSE](LICENSE).
