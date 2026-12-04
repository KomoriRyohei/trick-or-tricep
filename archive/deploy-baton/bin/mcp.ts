#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createTools, type ToolResult, type Tools } from "../src/mcp-tools.ts";

/**
 * The Deploy Baton MCP server, over stdio. This is the only file that imports the protocol library: it registers the four
 * functions of `src/mcp-tools.ts` and starts the transport. The rules are in the baton server, which these tools call
 * (BATON_URL), so an agent, a human at the CLI and a CI job contend for the same token.
 *
 * The caller's name is BATON_AS of this process (for Kiro, "kiro-agent"). No tool takes a name as an argument.
 * Stdout is the protocol channel, so everything else goes to stderr.
 */

let tools: Tools;
try {
  // The name comes from the team token (BATON_TOKEN, kind agent) when there is one, else from BATON_AS. Never from a tool's arguments.
  tools = createTools({
    url: process.env.BATON_URL || "http://127.0.0.1:5180",
    as: process.env.BATON_AS ?? "",
    ...(process.env.BATON_TOKEN ? { token: process.env.BATON_TOKEN } : {}),
  });
} catch (e) {
  process.stderr.write(`deploy-baton MCP server: ${e instanceof Error ? e.message : String(e)}\nSet BATON_TOKEN to the team token of this agent (made with: baton token issue --kind agent), or BATON_AS to its name (for example kiro-agent) for a server without team tokens, and BATON_URL to the baton server.\n`);
  process.exit(2);
}

const server = new McpServer({ name: "deploy-baton", version: "0.1.0" });

const reply = (r: ToolResult) => ({
  content: [{ type: "text" as const, text: r.text }],
  structuredContent: r.structured,
  isError: r.isError,
});

const token = z.string().describe("The target's token id, for example deploy:web");
const key = z.string().optional().describe("An idempotency key. Send the same key again to repeat a call without taking or queuing twice. Made for you if you leave it out.");

server.registerTool(
  "baton_status",
  {
    title: "Baton status",
    description:
      "Who holds the right to deploy to a target, its fence number, how long they have had it, the time left before the hold expires, and who is waiting. Changes nothing. A hold can expire: right before an irreversible step, check that you are still the holder, the status is not expired, and the fence is the one you were given.",
    inputSchema: { token },
    annotations: { readOnlyHint: true },
  },
  async (args) => reply(await tools.baton_status(args)),
);

server.registerTool(
  "baton_take",
  {
    title: "Take the baton",
    description:
      "Take the right to deploy to a target. Call this before anything that deploys or releases. Continue only if the answer is received or already-holding (it gives a fence number). If it is queued or lost, stop and tell the user who holds the baton. Your hold can expire (the hold time, 10 minutes by default): if you do not release or pass in time, the right moves to the next caller. Before the irreversible step, call baton_take again (or baton_status) and continue only if you still get already-holding with the same fence. lost means stop.",
    inputSchema: {
      token,
      key,
      at: z.number().optional().describe("Epoch milliseconds, at most 5 minutes ahead. The call waits until then before it sends (for a race demo)."),
    },
  },
  async (args) => reply(await tools.baton_take(args)),
);

server.registerTool(
  "baton_pass",
  {
    title: "Pass the baton to a named person",
    description: "The holder passes the right to deploy to the named next holder. Only the holder can: if your hold has expired the answer is refused: not-holder.",
    inputSchema: { token, to: z.string().describe("The name of the next holder, for example bob"), key },
  },
  async (args) => reply(await tools.baton_pass(args)),
);

server.registerTool(
  "baton_release",
  {
    title: "Let go of the baton",
    description:
      "The holder lets go of the right to deploy without naming anyone: it goes to the head of the queue, or is released for the next take. Call this when the work is finished or has failed. Only the holder can: if your hold has expired the answer is refused: not-holder.",
    inputSchema: { token, key },
  },
  async (args) => reply(await tools.baton_release(args)),
);

await server.connect(new StdioServerTransport());
