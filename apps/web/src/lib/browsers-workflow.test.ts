import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The walks of the enforced policy in Safari's and Firefox' engines (ADR 0138): a workflow of their own that whoever
 * releases starts. In CI they waited behind a job that was never asked for on the release's branch, so they never ran.
 */
const FOLDER = path.resolve(import.meta.dirname, "../../../../.github/workflows");
const read = (file: string) => readFileSync(path.join(FOLDER, file), "utf8");

describe("the browsers' workflow", () => {
  const workflow = read("browsers.yml");

  it("starts by hand, and on a gate branch only when the last commit's message asks for it", () => {
    expect(workflow).toMatch(/^on:\n {2}workflow_dispatch:\n {2}push:\n {4}branches: \["claude\/gate-\*"\]\n/m);
    expect(workflow).toContain("if: github.event_name == 'workflow_dispatch' || contains(github.event.head_commit.message, '[browsers]')");
    expect(workflow).not.toMatch(/pull_request|schedule|^ {4}needs:/m);
  });

  it("is ended early only by a push or a start that asks for the walk again: any other push to the branch leaves it running", () => {
    const asked = /^ {4}if: (.+)$/m.exec(workflow)?.[1] ?? "";
    expect(asked).toContain("[browsers]");
    expect(workflow).toContain(`\nconcurrency:\n  group: browsers-\${{ github.ref }}\n  cancel-in-progress: \${{ ${asked} }}\n`);
  });

  it("ends by itself, builds as the other browser jobs do and runs the policy's walks in the three projects playwright.config.ts adds", () => {
    expect(workflow).toMatch(/^ {4}timeout-minutes: \d+$/m);
    expect(workflow).toMatch(/^ {6}NEXT_PUBLIC_ERROR_REPORTS: "1"\n {6}E2E_OTHER_BROWSERS: "1"$/m);
    const config = readFileSync(path.resolve(import.meta.dirname, "../../playwright.config.ts"), "utf8");
    const projects = [...config.matchAll(/otherEngine\("([\w-]+)"/g)].map((match) => match[1] ?? "");
    expect(projects).toEqual(["webkit", "webkit-phone", "firefox"]);
    expect(workflow).toContain(`playwright test e2e/csp-enforced-app.spec.ts ${projects.map((project) => `--project ${project}`).join(" ")}\n`);
  });

  it("is the only place that installs these engines, so a run is never started twice", () => {
    for (const file of readdirSync(FOLDER)) if (file !== "browsers.yml") expect(read(file), file).not.toMatch(/E2E_OTHER_BROWSERS|install [^\n]*(?:webkit|firefox)/);
  });
});
