import "server-only";

import { MCP_PROTOCOL_VERSIONS } from "../config";

/**
 * The MCP protocol over JSON-RPC 2.0 (ADR 0126), without a library: one message in, one answer out (stateless
 * Streamable HTTP, no session). initialize negotiates the version, ping answers, tools/list and tools/call reach the
 * tools. Notifications and the client's own answers get no reply (the route answers 202).
 */

export interface ToolResult {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface ToolDefinition<C> {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { title: string; readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  run: (args: Record<string, unknown>, context: C) => Promise<ToolResult>;
}

export type RpcId = string | number;

export interface RpcError {
  jsonrpc: "2.0";
  id: RpcId | null;
  error: { code: number; message: string; data?: unknown };
}

export interface RpcSuccess {
  jsonrpc: "2.0";
  id: RpcId;
  result: unknown;
}

export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;
export const INTERNAL_ERROR = -32603;

export const rpcError = (id: RpcId | null, code: number, message: string): RpcError => ({ jsonrpc: "2.0", id, error: { code, message } });

/** A tool's answer: the words, and the same data as structured content (and as JSON text, for older clients). */
export function toolResult(text: string, data?: Record<string, unknown>): ToolResult {
  return data
    ? { content: [{ type: "text", text: `${text}\n\n${JSON.stringify(data)}` }], structuredContent: data }
    : { content: [{ type: "text", text }] };
}

/** A tool's refusal the assistant can act on (MCP: input problems are tool results, not protocol errors). */
export const toolError = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

/** The version we answer with: the client's when we speak it, else our newest. */
export const negotiate = (asked: unknown): string =>
  typeof asked === "string" && (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0];

export const SERVER_INFO = { name: "linkyo", title: "Linkyo", version: "1.0.0" } as const;

export const INSTRUCTIONS =
  "Linkyo is a link-in-bio service. These tools read the creator's Linkyo page and save suggestions for it. Nothing you do goes live: " +
  "every change waits in one suggestion the creator reviews and applies in the Linkyo dashboard (and, with manual publishing, publishes). " +
  "Start with get_page. If it answers setUp: false the account is new: ask the creator for their name, what they do, their links, how people reach them and the look they like, then call propose_page once and give them the review link. " +
  "Use list_block_types before adding a block. Use only what the creator told you or what is on the page; never invent facts. Never ask for passwords, sign-in codes or payment details. " +
  "E-mail addresses and phone numbers on the page are hidden from you as [E-Mail] and [Telefon].";

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/**
 * Answers one JSON-RPC message; null when it needs no answer (a notification, or a response from the client).
 * `beforeCall` may refuse a tool call (a rate limit) with a tool result of its own.
 */
export async function handleMessage<C>(
  message: unknown,
  tools: readonly ToolDefinition<C>[],
  context: C,
  beforeCall?: (tool: ToolDefinition<C>) => Promise<ToolResult | null>,
): Promise<RpcSuccess | RpcError | null> {
  if (!isObject(message) || message.jsonrpc !== "2.0") return rpcError(null, INVALID_REQUEST, "Expected a JSON-RPC 2.0 message.");
  const { id, method } = message;
  if (typeof method !== "string") {
    // A response from the client (we never ask it anything): nothing to answer.
    if ("result" in message || "error" in message) return null;
    return rpcError(null, INVALID_REQUEST, "A request needs a method.");
  }
  if (id === undefined) return null;
  if (typeof id !== "string" && typeof id !== "number") return rpcError(null, INVALID_REQUEST, "The id must be a string or a number.");
  const params = message.params === undefined ? {} : message.params;
  if (!isObject(params)) return rpcError(id, INVALID_PARAMS, "params must be an object.");
  const ok = (result: unknown): RpcSuccess => ({ jsonrpc: "2.0", id, result });

  switch (method) {
    case "initialize":
      return ok({
        protocolVersion: negotiate(params.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({
        tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
      });
    case "tools/call": {
      const tool = tools.find((item) => item.name === params.name);
      if (!tool) return rpcError(id, INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
      const args = params.arguments === undefined ? {} : params.arguments;
      if (!isObject(args)) return ok(toolError("arguments must be an object."));
      const refused = beforeCall ? await beforeCall(tool) : null;
      if (refused) return ok(refused);
      try {
        return ok(await tool.run(args, context));
      } catch (error) {
        // Never the error's own words: they could carry internals.
        console.error("mcp tool failed", tool.name, error instanceof Error ? error.message : "unknown");
        return ok(toolError("Something went wrong on Linkyo's side. Please try again in a moment."));
      }
    }
    default:
      return rpcError(id, METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}
