import type { TraceEvent } from "./types.js";

export type AgentPart =
  | { at: number; ms: number; type: "thinking" }
  | { at: number; text: string; type: "text" }
  | {
      args: Record<string, unknown>;
      at: number;
      id: string;
      tool: string;
      type: "tool_use";
    };

/** One model response. Every call in it was decided before any was answered. */
export interface AgentMessage {
  id: string;
  parts: AgentPart[];
}

export interface AgentAnswer {
  at: number;
  isError: boolean;
  text: string;
}

export interface Transcript {
  answers: Map<string, AgentAnswer>;
  messages: AgentMessage[];
}

interface StreamLine {
  message?: { content?: unknown; id?: string };
  thinking_duration_ms?: number;
  timestamp?: string;
  type?: string;
}

interface Block {
  content?: string | { text?: string; type: string }[];
  id?: string;
  input?: Record<string, unknown>;
  is_error?: boolean;
  name?: string;
  text?: string;
  tool_use_id?: string;
  type: string;
}

/**
 * Reads Claude Code's `--output-format stream-json`. It splits one model
 * response over several lines, so lines are joined again by message id. A
 * response is generated from one request and can't contain anything the tools
 * answered after that request was sent.
 */
export function parseTranscript(text: string): Transcript {
  const answers = new Map<string, AgentAnswer>();
  const messages: AgentMessage[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    let value: StreamLine;
    try {
      value = JSON.parse(line) as StreamLine;
    } catch {
      throw new Error("The transcript is not JSON Lines.");
    }
    const { message, type } = value;
    if (!Array.isArray(message?.content)) continue;
    const at = Date.parse(value.timestamp ?? "");
    for (const block of message.content as Block[]) {
      if (type === "user" && block.type === "tool_result") {
        const { content } = block;
        answers.set(block.tool_use_id!, {
          at,
          isError: block.is_error === true,
          text:
            typeof content === "string"
              ? content
              : (content ?? []).map((part) => part.text ?? "").join(""),
        });
      }
      if (type !== "assistant") continue;
      let current = messages.at(-1);
      if (!current || current.id !== message.id) {
        current = { id: message.id!, parts: [] };
        messages.push(current);
      }
      if (block.type === "thinking")
        current.parts.push({
          at,
          ms: value.thinking_duration_ms ?? 0,
          type: "thinking",
        });
      if (block.type === "text")
        current.parts.push({ at, text: block.text ?? "", type: "text" });
      if (block.type === "tool_use")
        current.parts.push({
          args: block.input ?? {},
          at,
          id: block.id!,
          tool: block.name!.replace(/^mcp__.+?__/, ""),
          type: "tool_use",
        });
    }
  }
  if (messages.length === 0)
    throw new Error("The transcript has no model messages.");
  return { answers, messages };
}

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : inner,
  );

export interface AlignedCall {
  answer?: AgentAnswer;
  /** Index into `Transcript.messages`. */
  message: number;
}

/**
 * Matches every tool_call the server saw to the model message that made it.
 * The two files were written by different programs, so tool names and arguments
 * have to agree in order, or the transcript belongs to another run.
 */
export function alignCalls(
  events: TraceEvent[],
  transcript: Transcript,
): Map<number, AlignedCall> {
  const uses = transcript.messages.flatMap(({ parts }, message) =>
    parts.flatMap((part) =>
      part.type === "tool_use" ? [{ message, part }] : [],
    ),
  );
  const calls = events.filter((event) => event.kind === "tool_call");
  const aligned = new Map<number, AlignedCall>();
  calls.forEach((call, index) => {
    const use = uses[index];
    if (
      !use ||
      use.part.tool !== call.tool ||
      canonical(use.part.args) !== canonical(call.args)
    )
      throw new Error(
        `The transcript does not match the trace at call ${index + 1} (${call.tool}).`,
      );
    aligned.set(call.seq, {
      answer: transcript.answers.get(use.part.id),
      message: use.message,
    });
  });
  return aligned;
}
