#!/bin/sh
# Without an env.stg block, wrangler falls back to the top-level (production) config: the migration hits the
# production D1 and the deploy creates a jungle-butler-stg worker that takes over the production custom domain.
grep -q '"stg"[[:space:]]*:' wrangler.jsonc 2>/dev/null && exit 0
echo "wrangler.jsonc has no env.stg, so staging is not set up. Deploy to production instead (docs/DEPLOY.md)." >&2
exit 1
