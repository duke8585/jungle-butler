# CLAUDE.md

Follow the shared house style (`~/devel/house-style/STYLE-GUIDE.md`, Tier 2 personal app). Run `node ~/devel/house-style/audit.mjs .` before closing out.

Account-specific notes (deploy permission, URLs, plan) go in the gitignored `CLAUDE.local.md`. `DESIGN.md` holds the agreed v1 design and the build order.

- Users are config, not code: never put real names, emails, GitHub ids, domains or Cloudflare resource ids in tracked files. The repo is public.

## Pre-commit & formatting

- The Biome pre-commit hook (`.githooks/pre-commit`) rejects unformatted staged files: run `npm run fix` and stage again.

## Environment gotchas

- The sandbox blocks git commit/push, every wrangler call (`~/Library/Preferences/.wrangler`) and the dev server port. Run those unsandboxed.
- `$TMPDIR` differs inside and outside the sandbox. Use the absolute scratchpad path in scripts that cross both.
- `wrangler.jsonc` is gitignored, so a new worktree lacks it. `npm run dev` copies it from `wrangler.example.jsonc`; copy the real one from the main checkout before deploying.
- "no such table" locally means a stale local D1: `npm run db:reset`.
- Browser checks: `npx vite --port 8788`, log in with `POST /auth/dev` (loopback only, needs `DEV_LOGIN=true` in `.dev.vars`).
- Staging deploy scripts (`deploy:stg`, `db:migrate:stg`) require an `env.stg` block in `wrangler.jsonc` and refuse to run without one.
