import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../../shared/user";
import { DESCRIBE_MODEL, ICON_MODEL } from "../../worker/icons";
import worker, { mcpApi } from "../../worker/index";
import { b64url } from "../../worker/session";
import { type AuthedInit, authedRequest, fakeD1, fakeR2, oauthBindings, type StoredObject, TEST_LOGINS, TEST_ORIGIN, TEST_SECRET } from "./fakes";

let env: Record<string, unknown>;
let sqlite: DatabaseSync;
let objects: Map<string, StoredObject>;
let background: Promise<unknown>[];

beforeEach(() => {
  const db = fakeD1(resolve(import.meta.dirname, "../../migrations"));
  sqlite = db.sqlite;
  sqlite.exec("UPDATE settings SET timezone = 'Europe/Berlin'");
  const r2 = fakeR2();
  objects = r2.objects;
  background = [];
  env = { ...oauthBindings(), DB: db.d1, PHOTOS: r2.r2, ASSETS: {} as Fetcher, SESSION_SECRET: TEST_SECRET, LOGINS: TEST_LOGINS };
});

const ctx = (): ExecutionContext =>
  ({ waitUntil: (p: Promise<unknown>) => background.push(p), passThroughOnException: () => {}, props: {} }) as unknown as ExecutionContext;
const drain = () => Promise.all(background.splice(0));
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

type ToolContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type RpcResult = {
  result?: { instructions?: string; tools?: { name: string }[]; content?: ToolContent[]; structuredContent?: Record<string, unknown>; isError?: boolean };
  error?: { code: number; message: string };
};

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

// biome-ignore lint/suspicious/noExplicitAny: tool payloads are asserted directly
type Json = any;

describe("MCP tools", () => {
  const callTool = async (
    token: string,
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<{ isError?: boolean; data: Json; content: ToolContent[] }> => {
    const { result, error } = await rpc(token, "tools/call", { name, arguments: args });
    expect(error).toBeUndefined();
    return { isError: result?.isError, data: result?.structuredContent, content: result?.content ?? [] };
  };

  it("lists all household tools and names the token's user in the instructions", async () => {
    const token = await connect("sam");
    const init = await rpc(token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(init.result?.instructions).toContain("You act as sam");
    const { result } = await rpc(token, "tools/list");
    expect(result?.tools?.map((t) => t.name)).toEqual([
      "whoami",
      "list_plants",
      "list_due",
      "plant_timeline",
      "log_event",
      "delete_event",
      "upsert_room",
      "upsert_plant",
      "upsert_task",
      "get_settings",
      "update_settings",
      "get_photo",
      "get_plant_icon",
      "redraw_plant_icon",
    ]);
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

  it("manages rooms, plants, tasks, due lists and timeline events as the grant user", async () => {
    const token = await connect("sam");

    // Create and update a room
    const r1 = await callTool(token, "upsert_room", { name: "Kitchen" });
    expect(r1.isError).toBeFalsy();
    const roomId = r1.data.room.id as string;
    const dup = await callTool(token, "upsert_room", { name: "Kitchen" });
    expect(dup.isError).toBe(true);
    const r1Renamed = await callTool(token, "upsert_room", { id: roomId, name: "Sunny Kitchen", position: 2 });
    expect(r1Renamed.data.room).toMatchObject({ id: roomId, name: "Sunny Kitchen", position: 2 });

    // Create a plant (triggers background icon generation) and verify URL
    const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const run = vi.fn(async (model: string) =>
      model === DESCRIBE_MODEL ? { choices: [{ message: { content: "Split leaves." } }] } : { image: btoa(String.fromCharCode(...JPEG)) },
    );
    env.AI = { run };
    const created = await callTool(token, "upsert_plant", { roomId, name: "Monstera", species: "Monstera deliciosa", notes: "Porous clay pot" });
    expect(created.isError).toBeFalsy();
    const plantId = created.data.plant.id as string;
    expect(created.data.url).toBe(`${TEST_ORIGIN}/plants/${plantId}`);
    expect(created.data.addPhotoUrl).toBe(`${TEST_ORIGIN}/plants/${plantId}?photo=1`);
    await drain();
    expect(run.mock.calls.map((c) => c[0])).toEqual([DESCRIBE_MODEL, ICON_MODEL]);
    const described = await callTool(token, "upsert_plant", { id: plantId, appearance: "Big split leaves, white marbling" });
    expect(described.data.plant.appearance).toBe("Big split leaves, white marbling");

    // Fetch and redraw the plant icon over MCP
    const fetchedIcon = await callTool(token, "get_plant_icon", { plantId });
    expect(fetchedIcon.isError).toBeFalsy();
    expect(fetchedIcon.content[0]).toEqual({ type: "image", data: btoa(String.fromCharCode(...JPEG)), mimeType: "image/jpeg" });

    const JPEG_2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]);
    run.mockResolvedValueOnce({ image: btoa(String.fromCharCode(...JPEG_2)) });
    const redrawn = await callTool(token, "redraw_plant_icon", { plantId });
    expect(redrawn.isError).toBeFalsy();
    expect(objects.get(redrawn.data.plant.iconKey)?.bytes).toEqual(JPEG_2);

    // Create three tasks: after_days, every_days (fixed), and every_nth
    const water = await callTool(token, "upsert_task", { plantId, kind: "water", trigger: { type: "after_days", days: 7 } });
    expect(water.isError).toBeFalsy();
    const waterId = water.data.task.id as string;
    expect(water.data.task.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const mist = await callTool(token, "upsert_task", { plantId, kind: "mist", trigger: { type: "every_days", days: 3 }, startDate: "2099-01-10" });
    expect(mist.isError).toBeFalsy();

    const feed = await callTool(token, "upsert_task", { plantId, kind: "fertilize", trigger: { type: "every_nth", n: 3, ofTaskId: waterId } });
    expect(feed.isError).toBeFalsy();

    // list_plants and list_due agree
    const listed = await callTool(token, "list_plants");
    expect(listed.data.rooms).toHaveLength(1);
    expect(listed.data.rooms[0].plants[0].url).toBe(`${TEST_ORIGIN}/plants/${plantId}`);
    expect(listed.data.rooms[0].plants[0].tasks).toHaveLength(3);

    const dueNow = await callTool(token, "list_due", { days: 0 });
    expect(dueNow.data.items.map((i: { task: { id: string } }) => i.task.id)).toEqual([waterId]);
    expect(dueNow.data.items[0]).toMatchObject({ roomName: "Sunny Kitchen", plantName: "Monstera", plantUrl: `${TEST_ORIGIN}/plants/${plantId}` });

    // Log done and note: attributed to grant user "sam"
    const doneRes = await callTool(token, "log_event", { plantId, taskId: waterId, kind: "done", note: "indicator low" });
    expect(doneRes.isError).toBeFalsy();
    expect(doneRes.data.event).toMatchObject({ kind: "done", by: "sam", taskId: waterId, note: "indicator low" });

    const noteRes = await callTool(token, "log_event", { plantId, kind: "note", note: "new leaf unfurling" });
    expect(noteRes.isError).toBeFalsy();

    // Water is no longer due today
    expect((await callTool(token, "list_due")).data.items).toEqual([]);

    // Timeline shows newest first, and get_photo returns stored event photos as MCP image content
    const photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7, 7, 7]);
    const photoKey = `photos/${plantId}/${noteRes.data.event.id}/ph1.jpg`;
    objects.set(photoKey, { bytes: photoBytes, contentType: "image/jpeg" });
    sqlite
      .prepare("INSERT INTO photos (id, event_id, r2_key, width, height, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("ph1", noteRes.data.event.id, photoKey, 800, 600, photoBytes.byteLength, "2026-12-16T10:00:00.000Z");

    const tl = await callTool(token, "plant_timeline", { plantId, limit: 10 });
    expect(tl.data.timeline.map((e: { kind: string; by: string }) => [e.kind, e.by])).toEqual([
      ["note", "sam"],
      ["done", "sam"],
    ]);
    expect(tl.data.photos).toEqual([expect.objectContaining({ id: "ph1", eventId: noteRes.data.event.id, width: 800, height: 600 })]);

    const gotPhoto = await callTool(token, "get_photo", { photoId: "ph1" });
    expect(gotPhoto.isError).toBeFalsy();
    expect(gotPhoto.content[0]).toEqual({ type: "image", data: btoa(String.fromCharCode(...photoBytes)), mimeType: "image/jpeg" });
    expect((await callTool(token, "get_photo", { photoId: "nope" })).isError).toBe(true);

    // Delete the done event and verify water is due today again
    const del = await callTool(token, "delete_event", { eventId: doneRes.data.event.id });
    expect(del.isError).toBeFalsy();
    expect((await callTool(token, "list_due")).data.items.map((i: { task: { id: string } }) => i.task.id)).toEqual([waterId]);

    // Edit and archive plant
    const edited = await callTool(token, "upsert_plant", { id: plantId, name: "Big Monstera", archived: true });
    expect(edited.data.plant.name).toBe("Big Monstera");
    expect(edited.data.plant.archivedAt).toBeTruthy();
    expect((await callTool(token, "list_plants")).data.rooms[0].plants).toEqual([]);
    const withArchived = await callTool(token, "list_plants", { includeArchived: true });
    expect(withArchived.data.archivedPlants).toEqual([
      { plant: expect.objectContaining({ id: plantId, name: "Big Monstera" }), roomName: "Sunny Kitchen", url: `${TEST_ORIGIN}/plants/${plantId}` },
    ]);
  });

  it("configures seasons and plant tags", async () => {
    const token = await connect("alex");
    expect((await callTool(token, "get_settings")).data.settings).toEqual({
      timezone: "Europe/Berlin",
      winterMonths: [1, 2, 3, 10, 11, 12],
      factors: { summer: 1, winter: 1.5 },
    });
    const updated = await callTool(token, "update_settings", { winterMonths: [11, 12, 1, 2], factors: { winter: 2 } });
    expect(updated.isError).toBeFalsy();
    expect(updated.data.settings).toMatchObject({ winterMonths: [1, 2, 11, 12], factors: { summer: 1, winter: 2 } });
    expect((await callTool(token, "update_settings", { factors: { winter: 0 } })).isError).toBe(true);

    const room = await callTool(token, "upsert_room", { name: "Bedroom" });
    const plant = await callTool(token, "upsert_plant", { roomId: room.data.room.id, name: "Calathea", tags: ["near-radiator", "tropical"] });
    expect(plant.data.plant.tags).toEqual(["tropical", "near-radiator"]);
    const retagged = await callTool(token, "upsert_plant", { id: plant.data.plant.id, tags: ["succulent"] });
    expect(retagged.data.plant.tags).toEqual(["succulent"]);
    expect((await callTool(token, "upsert_plant", { id: plant.data.plant.id, tags: ["tropical", "succulent"] })).isError).toBe(true);
    expect((await callTool(token, "upsert_plant", { id: plant.data.plant.id, tags: ["fern"] })).isError).toBe(true);

    const cared = await callTool(token, "upsert_plant", { id: plant.data.plant.id, care: { Water: "gauge to opt", fertilize: "" } });
    expect(cared.data.plant.care).toEqual({ water: "gauge to opt" });
  });

  it("returns clean MCP tool errors for invalid inputs and missing resources", async () => {
    const token = await connect("alex");
    expect((await callTool(token, "plant_timeline", { plantId: "nope" })).isError).toBe(true);
    expect((await callTool(token, "delete_event", { eventId: "nope" })).isError).toBe(true);
    expect((await callTool(token, "get_plant_icon", { plantId: "nope" })).isError).toBe(true);
    expect((await callTool(token, "upsert_plant", { roomId: "nope", name: "X" })).isError).toBe(true);

    // Snooze in the past fails cleanly
    const r = await callTool(token, "upsert_room", { name: "Office" });
    const p = await callTool(token, "upsert_plant", { roomId: r.data.room.id, name: "ZZ" });
    const t = await callTool(token, "upsert_task", { plantId: p.data.plant.id, kind: "water", trigger: { type: "after_days", days: 14 } });
    const badSnooze = await callTool(token, "log_event", {
      plantId: p.data.plant.id,
      taskId: t.data.task.id,
      kind: "snooze",
      snoozeUntil: "2020-01-01",
    });
    expect(badSnooze.isError).toBe(true);
    expect(badSnooze.content[0]?.type === "text" && badSnooze.content[0].text).toContain("snooze_in_past");

    // Redraw without AI binding fails cleanly
    const noAi = await callTool(token, "redraw_plant_icon", { plantId: p.data.plant.id });
    expect(noAi.isError).toBe(true);
    expect(noAi.content[0]?.type === "text" && noAi.content[0].text).toContain("icon_unavailable");
  });
});
