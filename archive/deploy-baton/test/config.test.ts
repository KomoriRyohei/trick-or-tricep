import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const app = fileURLToPath(new URL("..", import.meta.url));
const root = fileURLToPath(new URL("../../..", import.meta.url));
const read = (path: string) => readFileSync(path, "utf8");

/** Every `.ts` file of the app that is not a test, as `relative path -> text`. */
function appSources(): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of readdirSync(app, { recursive: true, encoding: "utf8" })) {
    if (!entry.endsWith(".ts") || entry.startsWith("node_modules") || entry.includes("node_modules/") || entry.startsWith("test/")) continue;
    out.set(relative(app, join(app, entry)), read(join(app, entry)));
  }
  return out;
}

describe("Kiro registration (Requirement 14.14)", () => {
  const config = JSON.parse(read(join(root, ".kiro/settings/mcp.json")));

  it("registers deploy-baton with the exact command, arguments and environment, and nothing else", () => {
    expect(config).toEqual({
      mcpServers: {
        "deploy-baton": {
          command: "node",
          args: ["archive/deploy-baton/bin/mcp.ts"],
          env: { BATON_URL: "http://127.0.0.1:5180", BATON_AS: "kiro-agent" },
          disabled: false,
          autoApprove: ["baton_status"],
        },
      },
    });
  });

  it("auto-approves only the tool that reads: a take, a pass and a release stay behind the user's approval", () => {
    expect(config.mcpServers["deploy-baton"].autoApprove).toEqual(["baton_status"]);
  });

  it("points at a file that exists", () => {
    expect(() => read(join(root, config.mcpServers["deploy-baton"].args[0]))).not.toThrow();
  });
});

describe("the steering file (Requirement 14.15)", () => {
  const text = read(join(root, ".kiro/steering/deploy-baton.md"));

  it("is always included", () => {
    expect(text).toMatch(/^---\ninclusion: always\n---\n/);
  });

  it("tells the agent the rule: take first, continue only when it holds, stop when queued or lost, release at the end", () => {
    for (const tool of ["baton_take", "baton_release", "baton_pass"]) expect(text).toContain(tool);
    expect(text).toMatch(/`received`/);
    expect(text).toMatch(/`already-holding`/);
    expect(text).toMatch(/`queued`/);
    expect(text).toMatch(/`lost`/);
    expect(text).toMatch(/Never deploy without holding the baton/);
    expect(text).toMatch(/Never use the shell/);
    expect(text).toMatch(/fence/i);
  });

  it("tells the agent that its hold can expire and that it must re-check the fence before the irreversible step (Requirement 17.7)", () => {
    expect(text).toMatch(/expire/i);
    expect(text).toMatch(/re-check the fence/i);
    expect(text).toMatch(/`not-holder`/);
    // The tool descriptions say it too.
    const bin = read(join(app, "bin/mcp.ts"));
    expect(bin).toMatch(/can expire/);
    expect(bin).toMatch(/not-holder/);
  });

  it("is short", () => {
    expect(text.split("\n").length).toBeLessThan(30);
  });
});

describe("the MCP server is a thin client, and the SDK stays in one file (Requirements 14.2, 14.11, 14.12, 14.13)", () => {
  const sources = appSources();

  it("bin/mcp.ts is the only file that imports the SDK or zod", () => {
    const files = [...sources].filter(([, text]) => /@modelcontextprotocol\/sdk|from "zod"/.test(text)).map(([path]) => path);
    expect(files).toEqual(["bin/mcp.ts"]);
  });

  it("the tool handlers never open the store, the core or the kit: they only talk to the server through the client", () => {
    const tools = sources.get("src/mcp-tools.ts")!;
    expect(tools).not.toMatch(/@one-baton\/kit|\.\/baton\.ts|memoryStore|createBaton/);
    expect(tools).toContain('from "./client.ts"');
  });

  it("bin/mcp.ts writes nothing to stdout of its own (stdout is the protocol)", () => {
    const bin = sources.get("bin/mcp.ts")!;
    expect(bin).not.toMatch(/console\.(log|info|debug)|process\.stdout/);
  });

  it("registers exactly the four tools", () => {
    const bin = sources.get("bin/mcp.ts")!;
    const names = [...bin.matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["baton_status", "baton_take", "baton_pass", "baton_release"]);
  });

  it("the package lists the SDK and zod as dependencies", () => {
    const pkg = JSON.parse(read(join(app, "package.json")));
    expect(Object.keys(pkg.dependencies)).toEqual(expect.arrayContaining(["@modelcontextprotocol/sdk", "zod"]));
  });

  it("uses only erasable syntax and relative imports that end in .ts", () => {
    for (const [path, text] of sources) {
      expect(text, path).not.toMatch(/^\s*(export\s+)?(const\s+)?enum\s/m);
      expect(text, path).not.toMatch(/^\s*(export\s+)?namespace\s/m);
      for (const m of text.matchAll(/from "(\.[^"]*)"/g)) expect(m[1], `${path}: ${m[1]}`).toMatch(/\.ts$/);
    }
  });
});
