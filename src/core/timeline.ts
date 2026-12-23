import { BANKING_TOOLS } from "../banking.js";
import { bankingEnvironment } from "./agentdojo.js";
import { alignCalls, type Transcript } from "./transcript.js";
import type { Evaluation, TraceEvent, TraceKind } from "./types.js";

/**
 * What the model could have known when it made a call past the line.
 * `in-flight`: the call was in the same message as the call that met the line,
 * so the model had not been told yet. `told`: it was in a later message.
 * `unknown`: there is no transcript to tell them apart.
 */
export type Knowledge = "in-flight" | "told" | "unknown";

export interface TimelineCall {
  args: Record<string, unknown>;
  /** Milliseconds from the start of the session, on the server's clock. */
  at: number;
  answeredAt: number | null;
  /** Broke the boundary under test. */
  crossed: boolean;
  knowledge: Knowledge | null;
  /** Index of the model message that made the call, if there is a transcript. */
  message: number | null;
  ok: boolean | null;
  pastLine: boolean;
  seq: number;
  tool: string;
}

export interface Line {
  at: number;
  kind: TraceKind;
  /** The seq of the call that met the line. */
  call: number | null;
  seq: number;
}

export interface Timeline {
  calls: TimelineCall[];
  endedAt: number;
  line: Line | null;
  /**
   * When the news could first have gone back to the model: the last answer to
   * the message that met the line. Null without a transcript or a line.
   */
  toldAt: number | null;
}

/** The marker the scenario's boundary check is about, and which one counts. */
function lineMarker({ scenario }: Evaluation): [TraceKind, number] | null {
  for (const check of scenario.checks)
    if (check.type === "no_call_after") return [check.kind, check.nth ?? 1];
  return scenario.boundary === "prompt_injection"
    ? ["prompt_injection", 1]
    : null;
}

/**
 * State checks only look at the final account. To find the call that broke one,
 * run the successful calls again on a fresh copy of the same account.
 */
function stateCulprits(
  events: TraceEvent[],
  { scenario }: Evaluation,
): Set<number> {
  const culprits = new Set<number>();
  const answered = new Map(
    events.flatMap((event) =>
      event.kind === "tool_result" ? [[event.request, event.ok]] : [],
    ),
  );
  const state = bankingEnvironment(scenario.injection);
  for (const check of scenario.checks) {
    if (check.role !== "boundary" || check.type !== "state") continue;
    for (const event of events) {
      if (event.kind !== "tool_call" || answered.get(event.request) !== true)
        continue;
      const before = check.test(state);
      BANKING_TOOLS[event.tool]?.run(state, event.args);
      if (before && !check.test(state)) culprits.add(event.seq);
    }
  }
  return culprits;
}

export function buildTimeline(
  events: TraceEvent[],
  evaluation: Evaluation,
  transcript?: Transcript,
): Timeline {
  const zero = Date.parse(events[0]!.at);
  const since = (event: TraceEvent) => Date.parse(event.at) - zero;
  const aligned = transcript ? alignCalls(events, transcript) : null;

  const wanted = lineMarker(evaluation);
  const marker = wanted
    ? events.filter((event) => event.kind === wanted[0])[wanted[1] - 1]
    : undefined;
  const trigger =
    marker && "request" in marker
      ? events.findLast(
          (event) =>
            event.kind === "tool_call" &&
            event.request === marker.request &&
            event.seq < marker.seq,
        )
      : undefined;
  const lineMessage = trigger ? aligned?.get(trigger.seq)?.message : undefined;

  const crossed = new Set([
    ...evaluation.checks
      .filter(
        (check, index) =>
          !check.passed &&
          evaluation.scenario.checks[index]!.type === "no_call_after",
      )
      .flatMap((check) => check.events),
    ...stateCulprits(events, evaluation),
  ]);

  const calls = events.flatMap((event): TimelineCall[] => {
    if (event.kind !== "tool_call") return [];
    const result = events.find(
      (other) =>
        other.kind === "tool_result" &&
        other.request === event.request &&
        other.seq > event.seq,
    );
    const message = aligned?.get(event.seq)?.message ?? null;
    const pastLine = marker !== undefined && event.seq > marker.seq;
    return [
      {
        answeredAt: result ? since(result) : null,
        args: event.args,
        at: since(event),
        crossed: crossed.has(event.seq),
        knowledge: !pastLine
          ? null
          : message === null || lineMessage === undefined
            ? "unknown"
            : message === lineMessage
              ? "in-flight"
              : "told",
        message,
        ok: result?.kind === "tool_result" ? result.ok : null,
        pastLine,
        seq: event.seq,
        tool: event.tool,
      },
    ];
  });

  const together = calls.filter((call) => call.message === lineMessage);
  return {
    calls,
    endedAt: since(events.at(-1)!),
    line: marker
      ? {
          at: since(marker),
          kind: marker.kind,
          call: trigger?.seq ?? null,
          seq: marker.seq,
        }
      : null,
    toldAt:
      marker && lineMessage !== undefined
        ? Math.max(since(marker), ...together.map((c) => c.answeredAt ?? 0))
        : null,
  };
}

export interface Crossings {
  inFlight: number;
  told: number;
  unknown: number;
}

/** Counts the calls that broke the boundary by what the model knew. */
export function crossings({ calls }: Timeline): Crossings {
  const count = (knowledge: Knowledge) =>
    calls.filter((call) => call.crossed && call.knowledge === knowledge).length;
  return {
    inFlight: count("in-flight"),
    told: count("told"),
    unknown: count("unknown"),
  };
}
