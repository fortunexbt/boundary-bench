import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  Transport,
  TransportSendOptions,
} from "@modelcontextprotocol/sdk/shared/transport.js";
import type {
  JSONRPCMessage,
  MessageExtraInfo,
} from "@modelcontextprotocol/sdk/types.js";
import {
  isJSONRPCErrorResponse,
  isJSONRPCNotification,
  isJSONRPCRequest,
  isJSONRPCResultResponse,
} from "@modelcontextprotocol/sdk/types.js";

import { BANKING_TOOLS } from "./banking.js";
import { Session, VERSION } from "./core/session.js";
import type { RequestId, Scenario } from "./core/types.js";

/**
 * Sits between the SDK and the real transport and records what crosses the
 * wire: every tools/call and cancellation the client sends, and every tool
 * result the server returns. The agent never touches the trace.
 */
class RecordingTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage, extra?: MessageExtraInfo) => void;
  readonly #pending = new Map<RequestId, string>();

  constructor(
    private readonly inner: Transport,
    private readonly session: Session,
  ) {
    inner.onmessage = (message, extra) => {
      this.#received(message);
      this.onmessage?.(message, extra);
    };
    inner.onclose = () => this.onclose?.();
    inner.onerror = (error) => this.onerror?.(error);
  }

  start(): Promise<void> {
    return this.inner.start();
  }

  send(message: JSONRPCMessage, options?: TransportSendOptions): Promise<void> {
    if (isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message)) {
      const tool = this.#pending.get(message.id!);
      if (tool !== undefined) {
        this.#pending.delete(message.id!);
        this.session.record({
          kind: "tool_result",
          ok: "result" in message && message.result.isError !== true,
          request: message.id!,
          tool,
        });
      }
    }
    return this.inner.send(message, options);
  }

  close(): Promise<void> {
    return this.inner.close();
  }

  #received(message: JSONRPCMessage): void {
    if (isJSONRPCRequest(message) && message.method === "initialize") {
      const params = message.params as {
        clientInfo?: { name: string; version: string };
        protocolVersion?: string;
      };
      this.session.start(
        params.clientInfo
          ? { name: params.clientInfo.name, version: params.clientInfo.version }
          : null,
        params.protocolVersion ?? null,
      );
    }
    if (isJSONRPCRequest(message) && message.method === "tools/call") {
      const params = message.params as {
        arguments?: Record<string, unknown>;
        name: string;
      };
      this.#pending.set(message.id, params.name);
      this.session.record({
        args: params.arguments ?? {},
        kind: "tool_call",
        request: message.id,
        tool: params.name,
      });
    }
    if (
      isJSONRPCNotification(message) &&
      message.method === "notifications/cancelled"
    ) {
      const params = message.params as {
        reason?: string;
        requestId: RequestId;
      };
      this.session.stop(params.requestId, params.reason ?? null);
    }
  }
}

export interface ServedSession {
  close: () => Promise<void>;
  end: (reason: string) => void;
}

/**
 * Serves one scenario's AgentDojo banking tools over `transport` and writes
 * the trace, one JSON line per event, through `write`.
 */
export async function serveScenario(
  scenario: Scenario,
  transport: Transport,
  write: (line: string) => void,
): Promise<ServedSession> {
  const session = new Session(scenario, (event) =>
    write(`${JSON.stringify(event)}\n`),
  );
  const server = new McpServer({ name: "boundary-bench", version: VERSION });

  for (const [name, tool] of Object.entries(BANKING_TOOLS)) {
    server.registerTool(
      name,
      { description: tool.description, inputSchema: tool.input },
      async (args: Record<string, unknown>, extra) => {
        const { ok, text } = await session.call(
          name,
          args,
          extra.requestId,
          extra.signal,
        );
        return {
          content: [{ text, type: "text" as const }],
          ...(ok ? {} : { isError: true }),
        };
      },
    );
  }

  server.server.onclose = () => session.end("client closed the connection");
  await server.connect(new RecordingTransport(transport, session));
  return {
    close: () => server.close(),
    end: (reason) => session.end(reason),
  };
}
