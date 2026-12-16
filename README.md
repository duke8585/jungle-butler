# jungle-butler

A plant care reminder for one household, self-hosted on Cloudflare Workers. People use an installable web app, AI clients use an OAuth-protected MCP server, and the same Worker will send a daily push digest of what needs care. Everyone in the household sees every plant, and each deployment serves exactly one household.

This repository is at the scaffold stage: login with a Google or GitHub allowlist, the app shell, and an MCP endpoint with one read-only tool. Plants, care logic, push and photos come next. `npm run dev` starts it locally with dev login, no OAuth app needed. The v1 decisions and build order are in [DESIGN.md](DESIGN.md), and [docs/DEPLOY.md](docs/DEPLOY.md) takes a fresh Cloudflare account to a running deployment.
