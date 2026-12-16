import { Hono } from "hono";
import type { User } from "../shared/user";
import { type AuthEnv, authRoutes, PUBLIC_PATHS, renewSession, sessionUser, unauthenticated } from "./auth";

export type Bindings = { ASSETS: Fetcher } & AuthEnv;
export type Env = { Bindings: Bindings; Variables: { user: User } };

const app = new Hono<Env>().basePath("/api");

/** The acting user comes from the session cookie, never from the client. */
app.use("*", async (c, next) => {
  const user = await sessionUser(c.req.raw, c.env);
  if (!user) return c.json({ error: "auth_required" }, 401, { "cache-control": "no-store" });
  c.set("user", user);
  await next();
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal", message: err.message }, 500);
});

app.get("/me", (c) => c.json({ user: c.get("user") }));

app.notFound((c) => c.json({ error: "not_found" }, 404));

/**
 * Everything that is not OAuth or MCP (see index.ts). Login covers the static assets too
 * (assets.run_worker_first: true). /api goes to Hono and everything else to the assets binding,
 * which still applies the SPA fallback (deep links get index.html).
 */
export const appHandler = {
  async fetch(req, env, ctx) {
    const handled = await authRoutes(req, env);
    if (handled) return handled;
    const { pathname } = new URL(req.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return renewSession(req, env, await app.fetch(req, env, ctx));
    if (PUBLIC_PATHS.has(pathname)) return env.ASSETS.fetch(req);
    if (await sessionUser(req, env)) return renewSession(req, env, await env.ASSETS.fetch(req));
    return unauthenticated(req);
  },
} satisfies ExportedHandler<Bindings>;
