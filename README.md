# jungle-butler

A plant care reminder for one household, self-hosted on Cloudflare Workers. People use an installable web app, AI clients use an OAuth-protected MCP server, and the same Worker will send a daily push digest of what needs care. Everyone in the household sees every plant, and each deployment serves exactly one household.

## What the app does

- The home screen is an agenda by time. Tap the check to log a task as done, then use Undo within a few seconds to take it back. The three dots open a sheet to skip, snooze by 1, 2 or 7 days, or add a note.
- A task that counts another task (fertilize with every 3rd watering) sits under Later as "after 2 waterings" until it is due.
- A plant page lists its tasks and a timeline of who did what and when. A wrong entry can be deleted after a confirmation, and due dates are recalculated without it.
- Settings add, rename and reorder rooms, list every plant including those without tasks, add plants, and log out. Everyone in the household sees and edits the same rooms, plants and timeline.
- Task kinds are free text. Water, fertilize, repot and treat-pests get an icon, any other kind gets a dot.

This repository has login with a Google or GitHub allowlist, the app shell, an MCP endpoint with one read-only tool, and the data behind the app: rooms, plants, care tasks and the event timeline, with due dates computed from the timeline and a `/api` to read and write them. The app screens, MCP tools, push and photos come next. `npm run dev` starts it locally with dev login, no OAuth app needed, and loads a demo household of six rooms (`seed/seed.sql`). `npm run db:reset` rebuilds the local database. The v1 decisions and build order are in [DESIGN.md](DESIGN.md), and [docs/DEPLOY.md](docs/DEPLOY.md) takes a fresh Cloudflare account to a running deployment.
