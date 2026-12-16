import { beforeEach, describe, expect, it } from "vitest";
import type { User } from "../../shared/user";
import worker, { mcpApi } from "../../worker/index";
import { b64url } from "../../worker/session";
import { type AuthedInit, authedRequest, oauthBindings, TEST_LOGINS, TEST_ORIGIN, TEST_SECRET } from "./fakes";

let env: Record<string, unknown>;

beforeEach(() => {
  env = { ...oauthBindings(), ASSETS: {} as Fetcher, SESSION_SECRET: TEST_SECRET, LOGINS: TEST_LOGINS };
});

const ctx = (): ExecutionContext => ({ waitUntil: () => {}, passThroughOnException: () => {}, props: {} }) as unknown as ExecutionContext;
const call = async (path: string, init: AuthedInit = {}): Promise<Response> =>
  (await worker.fetch((await authedRequest(`${TEST_ORIGIN}${path}`, init)) as never, env as never, ctx())) as Response;

const REDIRECT = "https://client.example/callback";

/** Set-Cookie headers of a response as a Cookie header (name=value pairs). */
const cookiesOf = (res: Response): string =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

async function register(name = "Claude"): Promise<string> {
  const res = await call("/register", {
    as: null,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: name, token_endpoint_auth_method: "none" }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}

async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  return { verifier, challenge: b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))) };
}

const authorizePath = (clientId: string, challenge: string): string =>
  `/authorize?${new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    state: "st-1",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: `${TEST_ORIGIN}/mcp`,
  })}`;

/** GET /authorize as `as`: the approval page, its handle and the consent binding cookie. */
async function consentPage(clientId: string, challenge: string, as: User) {
  const res = await call(authorizePath(clientId, challenge), { as });
  const html = await res.text();
  const handle = html.match(/name="handle" value="([^"]+)"/)?.[1];
  return { res, html, handle: handle!, binding: cookiesOf(res) };
}

const approve = (fields: Record<string, string>, as: User | null, binding: string): Promise<Response> =>
  call("/authorize", {
    as,
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: binding },
    body: new URLSearchParams(fields).toString(),
  });

/** The whole browser + client dance: register, approve as `as`, exchange the code. Returns an access token. */
async function connect(as: User): Promise<string> {
  const clientId = await register();
  const { verifier, challenge } = await pkce();
  const page = await consentPage(clientId, challenge, as);
  const res = await approve({ handle: page.handle, user: as, action: "approve" }, as, page.binding);
  expect(res.status).toBe(302);
  const code = new URL(res.headers.get("location")!).searchParams.get("code")!;
  const token = await call("/token", {
    as: null,
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
      resource: `${TEST_ORIGIN}/mcp`,
    }).toString(),
  });
  expect(token.status).toBe(200);
  return ((await token.json()) as { access_token: string }).access_token;
}

type RpcResult = { result?: { instructions?: string; tools?: { name: string }[]; structuredContent?: unknown }; error?: { code: number; message: string } };

const rpcRequest = (token: string, method: string, params: unknown = {}): Promise<Response> =>
  call("/mcp", {
    as: null,
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

async function rpc(token: string, method: string, params: unknown = {}): Promise<RpcResult> {
  const res = await rpcRequest(token, method, params);
  expect(res.status).toBe(200);
  const text = await res.text();
  const data = res.headers.get("content-type")?.includes("text/event-stream")
    ? text
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6))
        .at(-1)!
    : text;
  return JSON.parse(data) as RpcResult;
}

describe("OAuth endpoints", () => {
  it("advertises the authorization server and the protected resource", async () => {
    const as = (await (await call("/.well-known/oauth-authorization-server", { as: null })).json()) as Record<string, unknown>;
    expect(as).toMatchObject({
      authorization_endpoint: `${TEST_ORIGIN}/authorize`,
      token_endpoint: `${TEST_ORIGIN}/token`,
      registration_endpoint: `${TEST_ORIGIN}/register`,
    });
    // RFC 9728: the metadata of resource /mcp lives at the well-known prefix + /mcp.
    const pr = (await (await call("/.well-known/oauth-protected-resource/mcp", { as: null })).json()) as Record<string, unknown>;
    expect(pr).toMatchObject({ resource: `${TEST_ORIGIN}/mcp`, resource_name: "jungle-butler", authorization_servers: [TEST_ORIGIN] });
  });

  it("answers /mcp without a token with 401 and a WWW-Authenticate challenge", async () => {
    const res = await call("/mcp", { as: null, method: "POST", body: "{}" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(`resource_metadata="${TEST_ORIGIN}/.well-known/oauth-protected-resource/mcp"`);
  });

  it("does not let a web session reach /mcp", async () => {
    const res = await call("/mcp", { as: "alex", method: "POST", body: "{}" });
    expect(res.status).toBe(401);
  });
});

describe("/authorize", () => {
  it("sends a browser without a session to /login and back to the same /authorize URL", async () => {
    const clientId = await register();
    const path = authorizePath(clientId, (await pkce()).challenge);
    const res = await call(path, { as: null });
    expect(res.status).toBe(302);
    const login = new URL(res.headers.get("location")!, TEST_ORIGIN);
    expect(login.pathname).toBe("/login");
    expect(login.searchParams.get("next")).toBe(path);
    const back = await call(`/login?next=${encodeURIComponent(path)}`, { as: "alex" });
    expect(back.headers.get("location")).toBe(path);
  });

  it("shows the escaped client name and the acting user, with anti-framing headers", async () => {
    const clientId = await register('<img src=x onerror="alert(1)">');
    const page = await consentPage(clientId, (await pkce()).challenge, "sam");
    expect(page.res.status).toBe(200);
    expect(page.html).toContain(
      "&#60;img src=x onerror=&#34;alert(1)&#34;&#62;</strong> wants to read and edit your jungle-butler plants as <strong>sam</strong>",
    );
    expect(page.html).not.toContain("<img");
    expect(page.res.headers.get("x-frame-options")).toBe("DENY");
    expect(page.res.headers.get("content-security-policy")).toContain("form-action 'self' https://client.example");
  });

  it("rejects an invalid authorization request", async () => {
    const res = await call(authorizePath("no-such-client", "x".repeat(43)), { as: "alex" });
    expect(res.status).toBe(400);
  });

  it("approves only with the browser's consent cookie, the right handle and the same session user", async () => {
    const clientId = await register();
    const { challenge } = await pkce();
    const page = await consentPage(clientId, challenge, "alex");
    expect((await approve({ handle: page.handle, user: "alex", action: "approve" }, "alex", "")).status).toBe(400);
    expect((await approve({ handle: "forged", user: "alex", action: "approve" }, "alex", page.binding)).status).toBe(400);
    expect((await approve({ handle: page.handle, user: "alex", action: "approve" }, null, page.binding)).status).toBe(401);
    expect((await approve({ handle: page.handle, user: "alex", action: "approve" }, "sam", page.binding)).status).toBe(400);
    const ok = await approve({ handle: page.handle, user: "alex", action: "approve" }, "alex", page.binding);
    expect(ok.status).toBe(302);
    const to = new URL(ok.headers.get("location")!);
    expect(`${to.origin}${to.pathname}`).toBe(REDIRECT);
    expect(to.searchParams.get("state")).toBe("st-1");
    expect(to.searchParams.get("code")).toBeTruthy();
    // single use
    expect((await approve({ handle: page.handle, user: "alex", action: "approve" }, "alex", page.binding)).status).toBe(400);
  });

  it("Cancel sends access_denied back to the client", async () => {
    const clientId = await register();
    const page = await consentPage(clientId, (await pkce()).challenge, "alex");
    const res = await approve({ handle: page.handle, user: "alex", action: "cancel" }, "alex", page.binding);
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get("location")!);
    expect(to.searchParams.get("error")).toBe("access_denied");
    expect(to.searchParams.get("code")).toBeNull();
  });
});

describe("MCP tools", () => {
  it("lists whoami as the only tool and names the token's user in the instructions", async () => {
    const token = await connect("sam");
    const init = await rpc(token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(init.result?.instructions).toContain("You act as sam");
    const { result } = await rpc(token, "tools/list");
    expect(result?.tools?.map((t) => t.name)).toEqual(["whoami"]);
  });

  it("whoami returns the user from the grant and the household's members", async () => {
    for (const user of ["alex", "sam"]) {
      const { result } = await rpc(await connect(user), "tools/call", { name: "whoami", arguments: {} });
      expect(result?.structuredContent).toEqual({ user, members: ["alex", "sam"] });
    }
  });

  it("answers 403 once the grant's user is no longer in LOGINS", async () => {
    const token = await connect("sam");
    expect((await rpcRequest(token, "tools/list")).status).toBe(200);
    env.LOGINS = { alex: {} };
    expect((await rpcRequest(token, "tools/list")).status).toBe(403);
  });

  it("refuses a grant whose user was never in LOGINS", async () => {
    const req = new Request(`${TEST_ORIGIN}/mcp`, { method: "POST", body: "{}" });
    const res = await mcpApi.fetch(req as never, env as never, { ...ctx(), props: { user: "eve" } } as never);
    expect(res.status).toBe(403);
  });
});
