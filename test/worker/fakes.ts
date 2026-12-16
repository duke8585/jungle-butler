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
