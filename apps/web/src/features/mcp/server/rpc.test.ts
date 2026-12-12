import { describe, expect, it, vi } from "vitest";

import { handleMessage, INVALID_PARAMS, INVALID_REQUEST, METHOD_NOT_FOUND, negotiate, toolError, toolResult, type ToolDefinition } from "./rpc";

/** The MCP protocol over JSON-RPC 2.0 (ADR 0126): one message in, one answer out, no session. */

const annotations = { title: "Echo", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const echo: ToolDefinition<{ who: string }> = {
  name: "echo",
  title: "Echo",
  description: "Says it back.",
  inputSchema: { type: "object" },
  annotations,
  run: (args, context) => Promise.resolve(toolResult(`${context.who}: ${String(args.text)}`, { text: args.text })),
};
const broken: ToolDefinition<{ who: string }> = { ...echo, name: "broken", run: () => Promise.reject(new Error("db password=hunter2")) };
const TOOLS = [echo, broken];
const call = (message: unknown, beforeCall?: Parameters<typeof handleMessage>[3]) => handleMessage(message, TOOLS, { who: "linkyo" }, beforeCall as never);

describe("handleMessage", () => {
  it("negotiates the version: the client's when we speak it, else our newest", async () => {
    const answer = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } } });
    expect(answer).toMatchObject({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "linkyo" } } });
    expect((answer as { result: { instructions: string } }).result.instructions).toContain("Nothing you do goes live");
    expect(negotiate("1999-01-01")).toBe("2025-11-25");
    expect(negotiate(undefined)).toBe("2025-11-25");
  });

  it("answers ping and lists the tools with their schemas and hints", async () => {
    expect(await call({ jsonrpc: "2.0", id: "p", method: "ping" })).toEqual({ jsonrpc: "2.0", id: "p", result: {} });
    const listed = await call({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(listed).toMatchObject({ result: { tools: [{ name: "echo", title: "Echo", inputSchema: { type: "object" }, annotations }, { name: "broken" }] } });
  });

  it("calls a tool with its arguments and answers text plus structured content", async () => {
    const answer = await call({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { text: "hi" } } });
    expect(answer).toEqual({ jsonrpc: "2.0", id: 3, result: { content: [{ type: "text", text: 'linkyo: hi\n\n{"text":"hi"}' }], structuredContent: { text: "hi" } } });
  });

  it("answers nothing to notifications and to a client's responses", async () => {
    expect(await call({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await call({ jsonrpc: "2.0", id: 9, result: {} })).toBeNull();
  });

  it("refuses what is not one JSON-RPC 2.0 request", async () => {
    expect(await call({ id: 1, method: "ping" })).toMatchObject({ id: null, error: { code: INVALID_REQUEST } });
    expect(await call([{ jsonrpc: "2.0", id: 1, method: "ping" }])).toMatchObject({ error: { code: INVALID_REQUEST } });
    expect(await call({ jsonrpc: "2.0", id: { x: 1 }, method: "ping" })).toMatchObject({ id: null, error: { code: INVALID_REQUEST } });
    expect(await call({ jsonrpc: "2.0", id: 1 })).toMatchObject({ error: { code: INVALID_REQUEST } });
    expect(await call({ jsonrpc: "2.0", id: 1, method: "ping", params: [1] })).toMatchObject({ id: 1, error: { code: INVALID_PARAMS } });
    expect(await call({ jsonrpc: "2.0", id: 1, method: "resources/list" })).toMatchObject({ id: 1, error: { code: METHOD_NOT_FOUND } });
    expect(await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "nope" } })).toMatchObject({ id: 1, error: { code: INVALID_PARAMS } });
  });

  it("answers input problems as tool results the assistant can read, never with an error's own words", async () => {
    expect(await call({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "echo", arguments: "text" } })).toMatchObject({ result: { isError: true } });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failed = await call({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "broken", arguments: {} } });
    expect(failed).toEqual({ jsonrpc: "2.0", id: 5, result: toolError("Something went wrong on Linkyo's side. Please try again in a moment.") });
    expect(JSON.stringify(failed)).not.toContain("hunter2");
    log.mockRestore();
  });

  it("lets a limit refuse a call before the tool runs", async () => {
    const run = vi.spyOn(echo, "run");
    const refused = await call({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "echo", arguments: {} } }, () => Promise.resolve(toolError("Too many calls")));
    expect(refused).toMatchObject({ result: { isError: true, content: [{ text: "Too many calls" }] } });
    expect(run).not.toHaveBeenCalled();
  });
});
