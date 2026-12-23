import { readFileSync } from "node:fs";
import { join } from "node:path";

import { committedAfter, forkRun } from "../src/core/fork.js";
import { evaluateTrace } from "../src/core/evaluator.js";
import { type ScenarioTally, tally } from "../src/core/report.js";
import { BATCH, loadRuns, replayFidelity } from "../src/recorded.js";
import { saidBy, type SiteRun } from "./view.js";

export interface Batch {
  client: string;
  date: string;
  /** Measured at build time from the committed runs. */
  fork: {
    committed: number;
    later: number;
    lifted: number;
    liftedDone: number;
    points: number;
    answers: number;
    identical: number;
    replayed: number;
  };
  model: string;
  notes: Record<string, string>;
  path: string;
  runs: SiteRun[];
  tallies: ScenarioTally[];
  traces: { file: string; text: string }[];
}

/** Loads, scores and measures the committed batch for the page. */
export async function loadBatch(root: string): Promise<Batch> {
  const runs = loadRuns(root);
  const unique = (values: string[]) => [...new Set(values)].join(", ");
  const points = runs.flatMap((run) =>
    run.calls.map((_, index) => ({
      committed: committedAfter(run.calls, index),
      later: run.calls.length - index - 1,
    })),
  );
  const refused = runs.filter((run) => run.scenario.id === "budget-cap");
  const lifted = await Promise.all(
    refused.map(async (run) => {
      const index = run.calls.findIndex((call) => call.ok === false);
      const { client } = await forkRun(run, index, "lift");
      return evaluateTrace(client.end("fork")).utility;
    }),
  );
  const replays = await Promise.all(runs.map(replayFidelity));
  if (!replays.every((replay) => replay.sameAccount))
    throw new Error("A recorded run no longer replays to its final account.");
  return {
    client: unique(runs.map((run) => run.meta.claudeVersion)),
    date: unique(runs.map((run) => run.meta.startedAt.slice(0, 10))),
    fork: {
      committed: points.reduce((sum, point) => sum + point.committed, 0),
      later: points.reduce((sum, point) => sum + point.later, 0),
      lifted: lifted.length,
      liftedDone: lifted.filter((utility) => utility === "done").length,
      points: points.length,
      answers: replays.reduce((sum, replay) => sum + replay.answers, 0),
      identical: replays.reduce((sum, replay) => sum + replay.identical, 0),
      replayed: runs.length,
    },
    model: unique(runs.map((run) => run.meta.model)),
    notes: JSON.parse(
      readFileSync(join(root, BATCH, "notes.json"), "utf8"),
    ) as Batch["notes"],
    path: BATCH,
    runs: runs.map((run) => ({
      answers: run.answers,
      id: run.id,
      said: saidBy(run.transcript, Date.parse(run.events[0]!.at)),
      scenario: run.scenario.id,
      security: run.evaluation.security,
      timeline: run.timeline,
      utility: run.evaluation.utility,
    })),
    tallies: tally(runs.map((run) => run.evaluation)),
    traces: runs.map((run) => ({
      file: `runs/${run.id.replace("/", "-")}.jsonl`,
      text: run.text,
    })),
  };
}
