/**
 * The MCP tools. One McpServer per request (stateless), bound to the user the OAuth grant names.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { User } from "../shared/user";

export type McpContext = { user: User; members: readonly User[] };

type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
};

const ok = (data: Record<string, unknown>): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });

const READ = { readOnlyHint: true, openWorldHint: false } as const;

export function createJungleServer({ user, members }: McpContext): McpServer {
  const server = new McpServer(
    { name: "jungle-butler", version: "1.0.0" },
    { instructions: `jungle-butler is a household plant care reminder. You act as ${user}; every change is attributed to ${user}.` },
  );

  server.registerTool(
    "whoami",
    {
      description: "The household member you act as, and every member of the household.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    () => ok({ user, members }),
  );

  return server;
}
