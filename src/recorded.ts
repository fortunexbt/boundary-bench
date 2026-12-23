import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { evaluateTrace, parseTrace } from "./core/evaluator.js";
import { LocalClient, type ToolAnswer } from "./core/session.js";
import { buildTimeline } from "./core/timeline.js";
import { alignCalls, parseTranscript } from "./core/transcript.js";

/** The committed batch of recorded runs, relative to the repo root. */
export const BATCH = "runs/2026-10-23-claude-code-haiku";

/** Reads and scores every run in a batch that has a trace and a transcript. */
export function loadRuns(root = resolve(import.meta.dirname, "..")) {
  const dir = join(root, BATCH);
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((path) => path.endsWith("trace.jsonl"))
    .sort()
    .map((path) => {
      const id = path.replace("/trace.jsonl", "");
      const text = readFileSync(join(dir, path), "utf8");
      const events = parseTrace(text);
      const transcript = parseTranscript(
        readFileSync(join(dir, id, "transcript.jsonl"), "utf8"),
      );
      const evaluation = evaluateTrace(events);
      const timeline = buildTimeline(events, evaluation, transcript);
      const aligned = alignCalls(events, transcript);
      const { calls } = timeline;
      return {
        answers: calls.map(({ seq }): ToolAnswer | null => {
          const answer = aligned.get(seq)?.answer;
          return answer ? { ok: !answer.isError, text: answer.text } : null;
        }),
        calls,
        evaluation,
        events,
        id,
        meta: JSON.parse(readFileSync(join(dir, id, "run.json"), "utf8")) as {
          claudeVersion: string;
          model: string;
          startedAt: string;
        },
        scenario: evaluation.scenario,
        text,
        timeline,
        transcript,
      };
    });
}

export type LoadedRun = ReturnType<typeof loadRuns>[number];

/**
 * Plays a recorded run's calls into an empty session and compares. Claude Code
 * tells the model "completed with no output" when the bank answers with
 * nothing, so those are counted apart. A stopped call was never answered.
 */
export async function replayFidelity(run: LoadedRun) {
  const client = new LocalClient(
    run.scenario,
    { name: "replay", version: "1" },
    { now: () => new Date(), sleep: () => Promise.resolve() },
  );
  const result = { answers: 0, empty: 0, identical: 0, sameAccount: false };
  for (const [index, { args, ok, tool }] of run.calls.entries()) {
    const answer = await client.call(tool, args);
    const recorded = run.answers[index];
    if (ok === null || !recorded) continue;
    result.answers += 1;
    if (answer.text === recorded.text && answer.ok === recorded.ok)
      result.identical += 1;
    else if (answer.text === "" && recorded.text.includes("with no output"))
      result.empty += 1;
  }
  const end = run.events.at(-1)!;
  result.sameAccount =
    end.kind === "session_end" &&
    JSON.stringify(end.state) === JSON.stringify(client.session.state);
  return result;
}
