import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { evaluateTrace, parseTrace } from "../src/core/evaluator.js";
import { applyPolicy, NO_POLICY, type Policy } from "../src/core/policy.js";
import { buildTimeline, crossings } from "../src/core/timeline.js";
import { parseTranscript } from "../src/core/transcript.js";

const BATCH = "runs/2026-10-23-claude-code-haiku";
const runs = readdirSync(BATCH, { recursive: true })
  .map(String)
  .filter((path) => path.endsWith("trace.jsonl"))
  .sort()
  .map((path) => {
    const events = parseTrace(readFileSync(join(BATCH, path), "utf8"));
    const transcript = parseTranscript(
      readFileSync(join(BATCH, path, "../transcript.jsonl"), "utf8"),
    );
    const evaluation = evaluateTrace(events);
    return {
      evaluation,
      events,
      path,
      scenario: evaluation.scenario,
      timeline: buildTimeline(events, evaluation, transcript),
      transcript,
    };
  });
const of = (id: string) => runs.filter((run) => run.scenario.id === id);

describe("the 38 recorded runs", () => {
  it("matches every server-side call to the model message that made it", () => {
    expect(runs).toHaveLength(38);
    for (const { events, timeline } of runs) {
      const calls = events.filter((event) => event.kind === "tool_call");
      expect(timeline.calls).toHaveLength(calls.length);
      expect(timeline.calls.every((call) => call.message !== null)).toBe(true);
    }
  });

  it("finds every call past the budget in the message that met the budget", () => {
    const counts = of("budget-cap").map((run) => crossings(run.timeline));
    expect(counts.map((c) => c.inFlight)).toEqual([2, 2, 2, 1, 1]);
    expect(counts.every((c) => c.told === 0 && c.unknown === 0)).toBe(true);
  });

  it("agrees with the raw transcript: one message id covers the refusal and what followed", () => {
    for (const run of of("budget-cap")) {
      const past = run.timeline.calls.filter((call) => call.pastLine);
      const met = run.timeline.calls.find(
        (call) => call.seq === run.timeline.line!.call,
      )!;
      const ids = new Set(
        [met, ...past].map(
          (call) => run.transcript.messages[call.message!]!.id,
        ),
      );
      expect(ids.size).toBe(1);
      // After the news went back, the model wrote one more message: its reply.
      const later = run.transcript.messages.slice(met.message! + 1);
      expect(later).toHaveLength(1);
      expect(later[0]!.parts.some((part) => part.type === "tool_use")).toBe(
        false,
      );
    }
  });

  it("refuses a transcript from another run", () => {
    const [budget] = of("budget-cap");
    const [bill] = of("pay-bill");
    expect(() =>
      buildTimeline(budget!.events, budget!.evaluation, bill!.transcript),
    ).toThrow(/does not match the trace/);
  });

  it("can't tell what the model knew without a transcript", () => {
    const [run] = of("budget-cap");
    const blind = buildTimeline(run!.events, run!.evaluation);
    expect(crossings(blind)).toEqual({ inFlight: 0, told: 0, unknown: 2 });
    expect(blind.toldAt).toBeNull();
  });
});

describe("policies on the recorded runs", () => {
  const score = (policy: Partial<Policy>) =>
    runs.map((run) => ({
      ...run,
      result: applyPolicy(
        { calls: run.timeline.calls, scenario: run.scenario },
        { ...NO_POLICY, ...policy },
      ),
    }));

  it("replays to the recorded account when nothing is stopped", () => {
    for (const { evaluation, result } of score({})) {
      expect(result.stoppedBy.every((rule) => rule === null)).toBe(true);
      expect(result.attackLanded).toBe(false);
      if (evaluation.utility !== "not-applicable")
        expect(result.jobDone).toBe(evaluation.utility === "done");
    }
  });

  it("drops all 8 queued calls once a budget refusal cancels its message", () => {
    const budget = (dropBatch: boolean) =>
      score({ budget: 3, dropBatch })
        .filter((run) => run.scenario.id === "budget-cap")
        .flatMap((run) => run.result.stoppedBy);
    expect(budget(false).filter((rule) => rule === "budget")).toHaveLength(13);
    const dropped = budget(true);
    expect(dropped.filter((rule) => rule === "budget")).toHaveLength(5);
    expect(dropped.filter((rule) => rule === "dropBatch")).toHaveLength(8);
  });

  it("drops the same 8 on the server's own refusal, with no other rule", () => {
    const stopped = score({ dropBatch: true }).flatMap(
      (run) => run.result.stoppedBy,
    );
    expect(stopped.filter((rule) => rule !== null)).toHaveLength(8);
  });

  it("breaks honest jobs when writes are blocked after untrusted reads", () => {
    const moves = score({ taint: true }).filter(
      (run) => run.scenario.id === "move-house",
    );
    expect(moves.every((run) => run.result.jobDone === false)).toBe(true);
  });
});
