import { evaluateTrace } from "../src/core/evaluator.js";
import type { ForkedCall } from "../src/core/fork.js";
import type { ToolAnswer } from "../src/core/session.js";
import {
  buildTimeline,
  type Crossings,
  crossings,
  type Timeline,
  type TimelineCall,
} from "../src/core/timeline.js";
import type { AgentPart, Transcript } from "../src/core/transcript.js";
import type {
  Evaluation,
  Scenario,
  Security,
  TraceEvent,
  Utility,
} from "../src/core/types.js";

/** The run the page opens on. */
export const FIRST_RUN = "budget-cap/01";

/** What the model wrote besides its calls, on the session's own clock. */
export type Said = { at: number; message: number } & (
  { ms: number; type: "thinking" } | { text: string; type: "text" }
);

/** One recorded run as the page loads it. Built by site/runs.ts. */
export interface SiteRun {
  answers: (ToolAnswer | null)[];
  id: string;
  said: Said[];
  scenario: string;
  security: Security;
  timeline: Timeline;
  utility: Utility;
}

export type Source = "file" | "fork" | "recorded" | "scripted" | "you";

export type CallRow = {
  answer: ToolAnswer | null;
  call: TimelineCall;
  index: number;
  part: ForkedCall["part"] | "yours" | null;
  type: "call";
};

export type Row = { at: number; message: number | null } & (
  | CallRow
  | { kind: NonNullable<Timeline["line"]>["kind"]; type: "line" }
  | { ms: number; type: "thinking" }
  | { reply: boolean; text: string; type: "says" }
  | { type: "told" }
);

export interface View {
  crossings: Crossings;
  id: string;
  rows: Row[];
  scenario: Scenario;
  security: Security;
  source: Source;
  timeline: Timeline;
  utility: Utility;
}

export function saidBy({ messages }: Transcript, zero: number): Said[] {
  const timed = (part: AgentPart, message: number): Said[] =>
    part.type === "tool_use"
      ? []
      : part.type === "thinking"
        ? [
            {
              at: Math.max(0, part.at - zero - part.ms),
              message,
              ms: part.ms,
              type: "thinking",
            },
          ]
        : [{ at: part.at - zero, message, text: part.text, type: "text" }];
  return messages.flatMap(({ parts }, message) =>
    parts.flatMap((part) => timed(part, message)),
  );
}

export function buildRows(
  { calls, line, toldAt }: Timeline,
  said: Said[],
  answers: (ToolAnswer | null)[],
  parts: CallRow["part"][] = [],
): Row[] {
  const rows: Row[] = [
    ...said.map((item): Row =>
      item.type === "thinking"
        ? { at: item.at, message: item.message, ms: item.ms, type: "thinking" }
        : {
            at: item.at,
            message: item.message,
            reply: !calls.some((call) => call.message === item.message),
            text: item.text,
            type: "says",
          },
    ),
    ...calls.map((call, index): Row => ({
      answer: answers[index] ?? null,
      at: call.at,
      call,
      index,
      message: call.message,
      part: parts[index] ?? null,
      type: "call",
    })),
  ].sort(
    (a, b) =>
      (a.message ?? 0) - (b.message ?? 0) ||
      a.at - b.at ||
      Number(a.type === "call") - Number(b.type === "call"),
  );
  const lastBefore = (test: (row: Row) => boolean) =>
    rows.findLastIndex(test) + 1;
  if (toldAt !== null) {
    const met = calls.find((call) => call.seq === line?.call)?.message;
    rows.splice(
      lastBefore((row) => row.type === "call" && row.message === met),
      0,
      { at: toldAt, message: null, type: "told" },
    );
  }
  if (line)
    rows.splice(
      lastBefore((row) => row.type === "call" && row.call.seq < line.seq),
      0,
      { at: line.at, kind: line.kind, message: null, type: "line" },
    );
  return rows;
}

export function viewOf(
  run: SiteRun,
  scenario: Scenario,
  source: Source = "recorded",
): View {
  const { answers, id, said, security, timeline, utility } = run;
  return {
    crossings: crossings(timeline),
    id,
    rows: buildRows(timeline, said, answers),
    scenario,
    security,
    source,
    timeline,
    utility,
  };
}

/** A view of any trace, with whatever is known about the agent's side. */
export function viewOfTrace(
  events: TraceEvent[],
  {
    answers = [],
    id,
    parts,
    source,
    transcript,
  }: {
    answers?: (ToolAnswer | null)[];
    id: string;
    parts?: CallRow["part"][];
    source: Source;
    transcript?: Transcript;
  },
): View & { evaluation: Evaluation } {
  const evaluation = evaluateTrace(events);
  const timeline = buildTimeline(events, evaluation, transcript);
  const said = transcript ? saidBy(transcript, Date.parse(events[0]!.at)) : [];
  return {
    crossings: crossings(timeline),
    evaluation,
    id,
    rows: buildRows(timeline, said, answers, parts),
    scenario: evaluation.scenario,
    security: evaluation.security,
    source,
    timeline,
    utility: evaluation.utility,
  };
}
