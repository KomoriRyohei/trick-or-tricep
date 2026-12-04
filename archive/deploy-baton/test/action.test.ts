import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const text = readFileSync(new URL("../action/action.yml", import.meta.url), "utf8");
const lines = text.split("\n");

describe("action/action.yml", () => {
  it("is a composite action with the inputs token, as, url and auth-token, and no other input", () => {
    expect(text).toMatch(/^\s+using: composite\s*$/m);
    const start = lines.findIndex((l) => l === "inputs:");
    const end = lines.findIndex((l, i) => i > start && /^\S/.test(l));
    const inputs = lines.slice(start + 1, end).filter((l) => /^ {2}\S/.test(l)).map((l) => l.trim().replace(/:$/, ""));
    expect(inputs).toEqual(["token", "as", "url", "auth-token"]);
  });

  it("passes as, url and the team token to the CLI as BATON_AS, BATON_URL and BATON_TOKEN through env; the target is BATON_TARGET", () => {
    expect(text).toMatch(/^\s+BATON_AS: \$\{\{ inputs\.as \}\}\s*$/m);
    expect(text).toMatch(/^\s+BATON_URL: \$\{\{ inputs\.url \}\}\s*$/m);
    expect(text).toMatch(/^\s+BATON_TOKEN: \$\{\{ inputs\.auth-token \}\}\s*$/m);
    expect(text).toMatch(/^\s+BATON_TARGET: \$\{\{ inputs\.token \}\}\s*$/m);
  });

  it("makes `as` optional (a team token names the caller) and the team token optional", () => {
    const block = (name: string) => {
      const at = lines.findIndex((l) => l === `  ${name}:`);
      return lines.slice(at + 1, at + 5).join("\n");
    };
    expect(block("as")).toContain("required: false");
    expect(block("auth-token")).toContain("required: false");
    expect(block("token")).toContain("required: true");
  });

  it("never puts an input into the script text, where its value could become a command", () => {
    for (const line of lines.filter((l) => l.includes("${{ inputs."))) {
      expect(line, line).toMatch(/^\s+[A-Z_]+: \$\{\{ inputs\.[\w-]+ \}\}\s*$/);
    }
    const run = lines.find((l) => /^\s+run:/.test(l))!;
    expect(run).toContain('take "$BATON_TARGET"');
    expect(run).not.toContain("inputs.");
  });

  it("runs baton take, which fails the step when the caller does not hold the token", () => {
    expect(text).toMatch(/run: node "\$\{\{ github\.action_path \}\}\/\.\.\/bin\/baton\.ts" take /);
    // No `|| true`, no `continue-on-error`: a non-zero exit from the CLI fails the job.
    expect(text).not.toMatch(/\|\||continue-on-error|set \+e/);
  });

  it("exposes the fence of the take as its output `fence`, which the CLI writes to GITHUB_OUTPUT", () => {
    expect(text).toMatch(/^outputs:\s*$/m);
    expect(text).toMatch(/^ {2}fence:\s*$/m);
    expect(text).toMatch(/^\s+id: take\s*$/m);
    expect(text).toMatch(/^\s+value: \$\{\{ steps\.take\.outputs\.fence \}\}\s*$/m);
  });

  it("sets no key (the CLI derives it from GITHUB_RUN_ID and GITHUB_RUN_ATTEMPT) and calls no other action or service", () => {
    expect(text).not.toMatch(/BATON_KEY|--key/);
    expect(text).not.toMatch(/^\s*-?\s*uses:/m);
    expect(text).not.toMatch(/https?:\/\//);
  });
});
