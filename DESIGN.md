# jungle-butler design

jungle-butler reminds a household when its plants need care and keeps a timeline of what everyone did. It runs as one Cloudflare Worker per household: a PWA for people, an OAuth-protected MCP server for AI clients, and a daily cron that sends a Web Push digest. It has no sensors and does no detection. People tell it what they did.

This page records the v1 decisions and why they were made.

## Scope of v1

In v1:

- Plants, each in a room, with any number of care tasks (water, fertilize, repot, treat pests, or any other kind).
- A per-plant timeline of events: done, skip, snooze, and free-text notes with photos.
- Due dates computed from the timeline, adjusted by a household season factor.
- One Web Push digest per scheduled run, sent to every subscribed device in the household.
- An MCP server that reads and writes the same data, photos included.

Out of v1, each addable later without changing the schema:

- Telegram and email notifications. Web Push is the only channel.
- A species database or care advice.
- Home Assistant entities.
- Per-task season factors in the app. The column exists and MCP sets it (`upsert_task` `seasonOverride`); the task form does not.
- Tags that change due dates (for example a default factor per care type). Tags are labels in v1.
- An assigned caretaker per plant. Any household member picks up any task.

## One household per deployment

Each deployment serves one household. Members log in with Google or GitHub, and an allowlist in the Worker config (`LOGINS`) names who may enter. Everyone sees every plant. There is no `owner_id` anywhere, because there is only one owner.

Anyone who wants their own jungle-butler deploys their own Worker. A hosted multi-tenant service would add tenant isolation, abuse handling and data responsibility for strangers, none of which a household needs.

## Data model

The timeline is the source of truth. Due dates are never stored; they are computed from the timeline every time someone asks.

```
rooms    (id, name, position, created_at)
plants   (id, room_id, name, species, notes, tags, care, created_at, archived_at)
tasks    (id, plant_id, kind, trigger, every_days, every_nth, of_task_id,
          active_until, season_factor_override, created_at, archived_at)
events   (id, plant_id, task_id?, kind, snooze_until?, note?, by_user, at)
photos   (id, event_id, r2_key, width, height, bytes, created_at)
settings (single row: timezone, winter_months, season factors, digest schedule)
push_subscriptions (endpoint, user, p256dh, auth, created_at, last_ok_at)
```

### Rooms

The household organizes plants by room: kitchen, bathroom, hallway, bedroom, living room, office. Rooms are rows in `rooms`, not code and not free text on the plant, so a household adds or renames a room without a deploy and a typo cannot split "Kitchen" in two. `position` orders the rooms in the app, and `name` is unique. Every plant belongs to exactly one room, and a room is never deleted in v1, so no plant is left without one.

### Tasks have a kind, a trigger and a start date

`kind` is free text (with quick chips for water, fertilize, mist, repot and treat pests), so a household can add "rotate" or "prune" without a code change. `trigger` decides when the task is due and is one of three shapes:

| trigger      | fields            | example                                                                         |
| ------------ | ----------------- | ------------------------------------------------------------------------------- |
| `after_days` | `days`            | Water the monstera 7 days after it was last watered or skipped.                 |
| `every_days` | `days`            | Mist every 3 days on a fixed rhythm from `start_date`, regardless of late care. |
| `every_nth`  | `n`, `of_task_id` | Fertilize with every 3rd watering of task `t1`.                                 |

`start_date` defaults to today when a task is created. For `every_days` it is day one of the fixed schedule; for `after_days` it is the first due date until the task has been done once; for `every_nth` only parent completions on or after `start_date` count. `active_until` ends a task series, for example a pest treatment repeated every 7 days until the infestation is gone.

### Events belong to a plant, tasks are optional

A `done`, `skip` or `snooze` event points at a task. A `note` event points only at the plant, because "new leaf unfurling" or "thrips under the leaves" is about the plant, not about a task. Photos attach to any event.

| event | plant    | task | kind   | note                         | by_user |
| ----- | -------- | ---- | ------ | ---------------------------- | ------- |
| e1    | monstera | t1   | done   |                              | sam     |
| e2    | monstera |      | note   | new leaf unfurling           | alex    |
| e3    | calathea | t4   | done   | sprayed spinosad, both sides | alex    |
| e4    | monstera | t1   | snooze |                              | alex    |

`by_user` comes from the login, never from the request body. Events are append-only. A mistake is fixed by deleting the event, not by editing state somewhere else.

`skip` means "not needed this time". It restarts the interval like `done`, but it does not count as a watering for an `every_nth` task.

Calendar dates are household-local `YYYY-MM-DD` strings. Event timestamps are UTC instants, and the Worker converts them to the household's timezone when it computes a due date. "Today" is computed once per request from `settings.timezone` and handed to the pure functions, which never read the clock.

### Due dates

One pure function computes when a task is next due. The Worker uses it for the API, the MCP tools and the digest, so the three can never disagree.

```
seasonFactor(task, settings, date):
  season = month(date in settings.timezone) in settings.winter_months ? "winter" : "summer"
  return task.season_factor_override?[season] ?? settings.factors[season]

nextDue(task, events, settings, today):
  if task.active_until < today: not due
  after_days: base = lastDoneOrSkip(task) + round(task.days * seasonFactor(...))
              (a task never done is due on start_date, or today if null)
  every_days: fixed slots starting at start_date, stepping by round(task.days * seasonFactor(slot))
              on-time/late done/skip moves to the next slot after it; early care advances one slot
  every_nth:  due once doneCount(of_task since lastDoneOrSkip(task), on/after start_date) >= task.n
  return max(base, latestSnoozeUntil(task))
```

`nextDue` returns one of three results instead of a nullable date: `due` (with the date and how many days overdue), `after` (an `every_nth` task that still needs `remaining` more waterings), or `inactive`. A `due` date can lie in the future. A few rules the pseudocode leaves out:

- The season factor is taken at the date of the last care, so a due date does not move when the season changes afterwards. Watered on 30 March in winter, a 7-day task is due on 10 April, not 7 April.
- A skip or done of an `every_nth` task itself restarts its count, the same way it restarts an `every_days` interval.
- Only a snooze logged after the last done or skip counts. Deleting a mistaken event is how a snooze is undone.

The season factor is a household setting (for example summer 1.0 and winter 1.5, with November to February as winter), edited under Settings → Seasons or through MCP (`get_settings`, `update_settings`). The app edits winter as one run of months and the winter factor; MCP can set any month list and the summer factor too. Factors stay above 0, so there is no winter pause: a feeding that is not wanted gets skipped by hand. The timezone is not editable this way, because changing it moves every "today".

Fertilizing is modelled as `every_nth` of the plant's water task. It is never multiplied itself, so it stretches exactly as much as the watering it counts. The per-task override replaces the household factor for one task, so a fern can ignore winter.

### Plant tags

`plants.tags` is a JSON list from a fixed set: one care type (`tropical`, `succulent`, `water-grown`) and placement tags (`near-radiator`). The Worker rejects a second care type or an unknown tag, and stores the list deduplicated in a fixed order. Tags are informational in v1. They exist so that a later version can give a care type a default season factor, or stretch less for a plant near a radiator, without a migration.

### Plant care remarks

`plants.care` is a JSON object from task kind to free text: `{"water": "gauge to opt, refill after min shows 2-3 days"}`. Keys are lowercased and trimmed, the same way task kinds are compared; blank remarks are dropped, and a write replaces the whole object. Remarks live on the plant, not the task, because they describe the plant and should survive a task being edited or replaced. The plant form offers one field per kind the plant's tasks use, plus any kind that still has a remark but no task. A Home card shows the remark for its task's kind.

## Notifications

The PWA is where people act. A push notification only tells them to open it.

- A cron trigger runs every hour. Each run converts "now" to the household timezone and sends a digest only when the local time matches the digest schedule for the current season. Running hourly makes the schedule follow daylight-saving changes without any cron edits.
- Default schedule: daily at 08:00 in summer, Sundays at 09:00 in winter.
- A digest lists every task due within its window: today for a daily digest, the next 7 days for a weekly one. Overdue tasks stay in every digest until someone marks them done, skips or snoozes them. There is no separate nagging logic.
- One push per digest, for example "4 plants need care this week". On Android the notification can carry action buttons. On iOS, Web Push works only for a PWA added to the home screen and shows no action buttons, so tapping opens the app on the due list.
- The Worker signs pushes with VAPID keys using Web Crypto. A push service answering 404 or 410 means the subscription is dead, and the Worker deletes it. The app shows whether this device is subscribed.
- `notify(digest)` is the only function that knows about Web Push. A second channel would be a second implementation of that function.

## Photos

Photos live in a private R2 bucket and are served only through the Worker, to a logged-in household member or an MCP client with a valid token. There are no public URLs.

The browser shrinks every photo before upload, to at most 1600 px on the long side as JPEG or WebP. A phone photo of several megabytes becomes a few hundred kilobytes, and the Worker never needs an image library.

The MCP server returns photos as MCP image content, so an AI client can look at a plant's timeline, photos included.

## MCP server

The MCP server lives at `/mcp`, protected by `@cloudflare/workers-oauth-provider`. The OAuth login is the same Google or GitHub login and allowlist as the app. Tools act as the logged-in member, so `by_user` is filled in the same way.

Tools:

| tool                | does                                                                  |
| ------------------- | --------------------------------------------------------------------- |
| `whoami`            | Logged-in member and all household members.                           |
| `list_plants`       | Rooms, active plants, tasks with next due dates, and recent notes.    |
| `list_due`          | Tasks due within a window, overdue first.                             |
| `plant_timeline`    | One plant's tasks and event timeline, newest first.                   |
| `log_event`         | Record done, skip, snooze or a note as the logged-in member.          |
| `delete_event`      | Delete a timeline event; due dates recalculate without it.            |
| `upsert_room`       | Create, rename or reorder a room.                                     |
| `upsert_plant`      | Create, edit, archive or restore a plant; returns its app URL.        |
| `upsert_task`       | Create, edit, archive or restore a task and its trigger/start date.   |
| `get_plant_icon`    | Return a plant's generated sticker icon as MCP image content.         |
| `redraw_plant_icon` | Regenerate a plant's sticker icon via Workers AI from its appearance. |
| `get_photo`         | One timeline photo as image content (step 6).                         |

## Stack

The stack is the same as the author's other household Workers, so the setup, login and deploy steps carry over.

| part    | choice                                                                                                            |
| ------- | ----------------------------------------------------------------------------------------------------------------- |
| Runtime | One Cloudflare Worker with static assets, `run_worker_first` so login guards the app shell too.                   |
| API     | Hono.                                                                                                             |
| App     | React with Vite (`@cloudflare/vite-plugin`), installable as a PWA with a hand-written service worker.             |
| Data    | D1 with plain SQL migrations.                                                                                     |
| Photos  | R2.                                                                                                               |
| MCP     | `agents` (`createMcpHandler`) and `@modelcontextprotocol/server`, behind `@cloudflare/workers-oauth-provider` v1. |
| Push    | Web Push with VAPID, sent with Web Crypto from the Worker.                                                        |
| Tests   | Vitest, with the care logic tested as pure functions.                                                             |

Account-specific config (`wrangler.jsonc`, `.dev.vars`) is gitignored. `wrangler.example.jsonc` is the template, and real people's logins never go into tracked files.

## Build order

Each step ends in something that runs and is checked before the next one starts.

1. Scaffold: the Worker, login with the allowlist, the PWA shell, an MCP endpoint with one read-only tool, and tests running.
2. Schema, the care logic and the HTTP API: migrations, `nextDue`, `seasonFactor`, tests for both, and the `/api` routes the app will call (home, plant, events, and create/edit of rooms, plants and tasks).
3. App: the plant list with due chips, a plant page with its timeline, and done, skip, snooze and note actions.
4. MCP tools from the table above, apart from photos.
5. Web Push: subscribe a device, the hourly cron, the digest.
6. Photos: upload with in-browser resizing, R2 storage, timeline display, and `get_photo`.
