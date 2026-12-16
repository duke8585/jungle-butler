import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { User } from "../../shared/user";
import { SESSION_COOKIE, signSession } from "../../worker/session";

export const TEST_SECRET = "test-session-secret";
export const TEST_LOGINS = { alex: {}, sam: {} };

/** `as`: the session user to send (default alex), or null for no session cookie. */
export type AuthedInit = RequestInit & { as?: User | null };

export async function authedRequest(url: string, { as = "alex", ...init }: AuthedInit = {}): Promise<Request> {
  const req = new Request(url, init);
  if (as) req.headers.append("cookie", `${SESSION_COOKIE}=${await signSession(TEST_SECRET, as)}`);
  return req;
}

/** Map-backed KV with what OAuthProvider uses: get (text/json), put, delete, prefix list. TTLs are ignored. */
export function fakeKV(): { kv: KVNamespace; data: Map<string, string> } {
  const data = new Map<string, string>();
  const kv = {
    get: async (key: string, opts?: "text" | "json" | { type?: "text" | "json" }) => {
      const v = data.get(key);
      if (v === undefined) return null;
      const type = typeof opts === "string" ? opts : opts?.type;
      return type === "json" ? JSON.parse(v) : v;
    },
    put: async (key: string, value: string) => {
      data.set(key, value);
    },
    delete: async (key: string) => {
      data.delete(key);
    },
    list: async ({ prefix = "" }: { prefix?: string } = {}) => ({
      keys: [...data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true,
      cacheStatus: null,
    }),
  };
  return { kv: kv as unknown as KVNamespace, data };
}

export const TEST_ORIGIN = "https://jungle-butler.example";
/** Bindings index.ts needs on top of the app's: the OAuth store and the MCP resource URL. */
export const oauthBindings = (): { OAUTH_KV: KVNamespace; MCP_RESOURCE: string } => ({ OAUTH_KV: fakeKV().kv, MCP_RESOURCE: `${TEST_ORIGIN}/mcp` });

class FakeStatement {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    readonly params: SQLInputValue[] = [],
  ) {}
  bind(...params: SQLInputValue[]): FakeStatement {
    return new FakeStatement(this.db, this.sql, params);
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] };
  }
  async run(): Promise<{ meta: { changes: number } }> {
    const { changes } = this.db.prepare(this.sql).run(...this.params);
    return { meta: { changes: Number(changes) } };
  }
}

/** D1 is SQLite underneath, so node:sqlite runs the real migrations and the repo's SQL unchanged. Foreign keys are on, as in D1. */
export function fakeD1(migrationsDir: string): { d1: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(join(migrationsDir, f), "utf8"));
  }
  return { d1: { prepare: (sql: string) => new FakeStatement(sqlite, sql) } as unknown as D1Database, sqlite };
}

export type StoredObject = { bytes: Uint8Array; contentType?: string };

/** Just the R2 calls the Worker makes: put, get, delete. */
export function fakeR2(): { r2: R2Bucket; objects: Map<string, StoredObject> } {
  const objects = new Map<string, StoredObject>();
  const r2 = {
    put: async (key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) => {
      objects.set(key, { bytes: new Uint8Array(value instanceof Uint8Array ? value : value.slice(0)), contentType: opts?.httpMetadata?.contentType });
    },
    get: async (key: string) => {
      const o = objects.get(key);
      return o ? { body: o.bytes, arrayBuffer: async () => o.bytes.slice().buffer, httpMetadata: { contentType: o.contentType } } : null;
    },
    delete: async (key: string) => {
      objects.delete(key);
    },
  };
  return { r2: r2 as unknown as R2Bucket, objects };
}
