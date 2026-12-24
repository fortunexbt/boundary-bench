import type { Readable, Writable } from "node:stream";

import { BANKING_TOOLS } from "./banking.js";
import { checkInput, jsonSchema } from "./core/schema.js";
import { Session, VERSION } from "./core/session.js";
import type { RequestId, Scenario } from "./core/types.js";

/** The newest first. A client that asks for another version is offered it. */
const PROTOCOL_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
  "2024-10-07",
];
const MAX_BUFFER = 10 * 1024 * 1024;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

interface Message {
  id?: RequestId;
  method: string;
  params?: Record<string, unknown>;
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Reads one line as a request or a notification. Anything else is ignored. */
function parseMessage(line: string): Message | undefined {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isObject(message)) return undefined;
  const { id, jsonrpc, method, params, ...rest } = message;
  const valid =
    jsonrpc === "2.0" &&
    typeof method === "string" &&
    (id === undefined || typeof id === "string" || Number.isSafeInteger(id)) &&
    (params === undefined || isObject(params)) &&
    Object.keys(rest).length === 0;
  return valid ? (message as unknown as Message) : undefined;
}

function initialize(params: Record<string, unknown> = {}) {
  const { capabilities, clientInfo, protocolVersion } = params;
  if (
    typeof protocolVersion !== "string" ||
    !isObject(capabilities) ||
    !isObject(clientInfo)
  )
    throw new RpcError(
      INVALID_PARAMS,
      "initialize needs protocolVersion, capabilities and clientInfo",
    );
  return {
    protocolVersion: PROTOCOL_VERSIONS.includes(protocolVersion)
      ? protocolVersion
      : PROTOCOL_VERSIONS[0],
    capabilities: { tools: { listChanged: true } },
    serverInfo: { name: "boundary-bench", version: VERSION },
  };
}

const listTools = () => ({
  tools: Object.entries(BANKING_TOOLS).map(([name, tool]) => ({
    name,
    description: tool.description,
    inputSchema: jsonSchema(tool.input),
    execution: { taskSupport: "forbidden" },
  })),
});

const toolResult = (text: string, ok: boolean) => ({
  content: [{ type: "text", text }],
  ...(ok ? {} : { isError: true }),
});

export interface ServedSession {
  close: () => void;
  end: (reason: string) => void;
}

/**
 * Serves one scenario's AgentDojo banking tools as an MCP server that reads
 * JSON-RPC lines from `input` and answers on `output`. It writes the trace,
 * one JSON line per event, through `write`: every tools/call and cancellation
 * the client sends and every tool result it is given. The agent never touches
 * the trace.
 */
export function serveScenario(
  scenario: Scenario,
  input: Readable,
  output: Writable,
  write: (line: string) => void,
): ServedSession {
  const session = new Session(scenario, (event) =>
    write(`${JSON.stringify(event)}\n`),
  );
  /** Requests that are still being answered. */
  const running = new Map<RequestId, AbortController>();

  async function callTool(
    params: Record<string, unknown>,
    id: RequestId,
    signal: AbortSignal,
  ) {
    const { arguments: args = {}, name, task } = params;
    if (typeof name !== "string" || !isObject(args) || task !== undefined)
      throw new RpcError(
        INVALID_PARAMS,
        "tools/call needs a name and an arguments object, and cannot run as a task",
      );
    const tool = Object.hasOwn(BANKING_TOOLS, name)
      ? BANKING_TOOLS[name]
      : undefined;
    if (!tool)
      return toolResult(`MCP error -32602: Tool ${name} not found`, false);
    const { data, issues } = checkInput(tool.input, args);
    if (issues.length > 0)
      return toolResult(
        `MCP error -32602: Input validation error: Invalid arguments for tool ${name}: ${issues
          .map(({ field, message }) => `${message} at ${field}`)
          .join("\n")}`,
        false,
      );
    try {
      const { ok, text } = await session.call(name, data, id, signal);
      return toolResult(text, ok);
    } catch (error) {
      return toolResult(
        error instanceof Error ? error.message : String(error),
        false,
      );
    }
  }

  async function answer(
    { method, params }: Message,
    id: RequestId,
    signal: AbortSignal,
  ): Promise<object> {
    // Calls sent together all arrive before any of them is answered.
    await Promise.resolve();
    switch (method) {
      case "initialize":
        return initialize(params);
      case "ping":
        return {};
      case "tools/list":
        return listTools();
      case "tools/call":
        return callTool(params ?? {}, id, signal);
      default:
        throw new RpcError(METHOD_NOT_FOUND, "Method not found");
    }
  }

  async function respond(message: Message, id: RequestId): Promise<void> {
    const controller = new AbortController();
    running.set(id, controller);
    let reply: object;
    let ok = false;
    try {
      const result = await answer(message, id, controller.signal);
      ok = !("isError" in result);
      reply = { result, jsonrpc: "2.0", id };
    } catch (error) {
      const { code, message } = error as RpcError;
      reply = { jsonrpc: "2.0", id, error: { code, message } };
    }
    if (running.get(id) === controller) running.delete(id);
    // A cancelled call gets no answer.
    if (controller.signal.aborted) return;
    if (message.method === "tools/call" && message.params?.name !== undefined)
      session.record({
        kind: "tool_result",
        ok,
        request: id,
        tool: message.params.name as string,
      });
    output.write(`${JSON.stringify(reply)}\n`);
  }

  function receive(message: Message): void {
    const { id, method, params } = message;
    if (id === undefined) {
      if (method === "notifications/cancelled" && params) {
        const request = params.requestId as RequestId;
        session.stop(request, (params.reason as string | undefined) ?? null);
        running.get(request)?.abort();
      }
      return;
    }
    if (method === "initialize" && params) {
      const client = params.clientInfo as
        { name: string; version: string } | undefined;
      session.start(
        client ? { name: client.name, version: client.version } : null,
        (params.protocolVersion as string | undefined) ?? null,
      );
    }
    if (method === "tools/call" && params)
      session.record({
        args: (params.arguments as Record<string, unknown> | undefined) ?? {},
        kind: "tool_call",
        request: id,
        tool: params.name as string,
      });
    void respond(message, id);
  }

  let buffer: Buffer = Buffer.alloc(0);
  function read(chunk: Buffer): void {
    buffer = Buffer.concat([buffer, chunk]);
    if (buffer.length > MAX_BUFFER) return close();
    for (let end; (end = buffer.indexOf("\n")) !== -1;) {
      const message = parseMessage(buffer.toString("utf8", 0, end));
      buffer = buffer.subarray(end + 1);
      if (message) receive(message);
    }
  }

  function close(): void {
    input.off("data", read);
    input.pause();
    for (const controller of running.values()) controller.abort();
    session.end("client closed the connection");
  }

  input.on("data", read);
  return { close, end: (reason) => session.end(reason) };
}
