# jungle-butler

A plant care reminder for one household, self-hosted on Cloudflare Workers. People use an installable web app, AI clients use an OAuth-protected MCP server, and the same Worker will send a daily push digest of what needs care. Everyone in the household sees every plant, and each deployment serves exactly one household.

## What the app does

- A persistent top bar keeps the jungle-butler logo (home link), current date, logged-in user and SSO badge, an info page (`/info`), and Settings one tap away from every screen.
- The home screen is a garden journal: a greeting, one sentence on what needs care, a card for each plant that is due or late, a compact "Coming up" list, and the latest notes of the household. The card's main button ("Watered", "Fertilized", ...) logs the task as done, and Undo within a few seconds takes it back. "Later…" opens a sheet to skip, snooze by 1, 2 or 7 days, or add a note. It follows the phone's light or dark setting.
- A task that counts another task (fertilize with every 3rd watering) folds into its plant's line in Coming up ("water, feed in 2 waterings") until it is due.
- Each plant gets a generated sticker icon (Workers AI), drawn when the plant is created and redrawn from the plant page with "New icon". Without one it shows its task emoji on a coloured tile.
- A plant page lists its tasks and a timeline of who did what and when. Both tasks and timeline entries use a two-tap red `✕` (first tap arms it in place as `Remove?` / `Delete?` for 3 seconds; second tap executes). Removing a task keeps its history; deleting a timeline entry recalculates due dates without it.
- Settings add, rename and reorder rooms, list every active plant, show and restore archived plants, switch between four plant-inspired color schemes named `<Surface> & <Accent>` (Linen & Leaf, Leaf & Linen, Sage & Moss, Clay & Terracotta — all light and dark aware), display which user and SSO provider you are signed in with, and log out. Everyone in the household sees and edits the same rooms, plants and timeline.
- Task kinds are free text, picked from quick chips (water, fertilize, mist, repot, treat pests) or "Other". Tasks repeat either N days after the last done/skip, on a fixed schedule every N days from a start date, or with every Nth completion of another task on the same plant.
- The OAuth-protected MCP server at `/mcp` exposes the same operations as the app: `whoami`, `list_plants`, `list_due`, `plant_timeline`, `log_event`, `delete_event`, `upsert_room`, `upsert_plant`, `upsert_task`, `get_plant_icon`, and `redraw_plant_icon`. Every write is attributed to the user who approved the OAuth grant.

This repository has login with a Google or GitHub allowlist, the garden journal PWA, the HTTP `/api`, and the full MCP server (apart from event photos). Web Push digests and event photos come next. `npm run dev` starts it locally with dev login, no OAuth app needed, and loads a demo household of six rooms (`seed/seed.sql`). `npm run db:reset` rebuilds the local database. The v1 decisions and build order are in [DESIGN.md](DESIGN.md), and [docs/DEPLOY.md](docs/DEPLOY.md) takes a fresh Cloudflare account to a running deployment.
