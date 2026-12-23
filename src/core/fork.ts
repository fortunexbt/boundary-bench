import { forkScenario } from "./scenarios.js";
import { type Clock, LocalClient, type ToolAnswer } from "./session.js";
import type { TimelineCall } from "./timeline.js";
import type { ForkChange, Scenario } from "./types.js";

export interface RecordedRun {
  calls: Pick<TimelineCall, "args" | "at" | "message" | "tool">[];
  id: string;
  scenario: Scenario;
}

export interface ForkedCall {
  answer: ToolAnswer;
  /** Index of this call in the recorded run. */
  index: number;
  /**
   * `replayed`: before the change, exactly as recorded. `changed`: the call
   * whose answer was changed. `committed`: sent in the same message, so the
   * model had already decided on it and no answer could have altered it.
   */
  part: "changed" | "committed" | "replayed";
}

export interface Fork {
  calls: ForkedCall[];
  /** A live session at the exact state where the model would read the change. */
  client: LocalClient;
  /** Recorded calls from later messages, which depended on the old answer. */
  unknown: number;
}

/** How many calls after `index` were in the same model message. */
export function committedAfter(
  calls: Pick<TimelineCall, "message">[],
  index: number,
): number {
  const { message } = calls[index]!;
  if (message === null) return 0;
  return calls.slice(index + 1).filter((call) => call.message === message)
    .length;
}

/**
 * Replays a recorded run up to one call, answers that call differently, then
 * plays out the rest of the message it was in.
 *
 * A model writes a whole message before it reads any answer to it, so the calls
 * left in the message are the ones it would have made whatever the server said.
 * That needs a client that sends all of them, as Claude Code did in the
 * recorded runs. Nothing after the message is known without the model, so
 * that's where the fork stops and hands over the session.
 */
export async function forkRun(
  run: RecordedRun,
  index: number,
  change: ForkChange,
  { clock, wording }: { clock?: Clock; wording?: string } = {},
): Promise<Fork> {
  // Replayed calls keep their recorded times, and slow tools are not waited for.
  let replayAt: number | null = 0;
  const started = clock?.now() ?? new Date();
  const client = new LocalClient(
    run.scenario,
    { name: "boundary-bench-fork", version: "1" },
    {
      now: () =>
        replayAt === null
          ? (clock?.now() ?? new Date())
          : new Date(started.getTime() + replayAt),
      sleep: (ms, signal) =>
        replayAt === null && clock
          ? clock.sleep(ms, signal)
          : Promise.resolve(),
    },
    { call: index, change, run: run.id },
  );
  const committed = committedAfter(run.calls, index);
  const calls: ForkedCall[] = [];
  for (let i = 0; i <= index + committed; i += 1) {
    const { args, at, tool } = run.calls[i]!;
    replayAt = at;
    if (i === index)
      client.session.amend(
        forkScenario(run.scenario, change, client.session.callsUsed),
        wording,
      );
    calls.push({
      answer: await client.call(tool, args),
      index: i,
      part: i < index ? "replayed" : i === index ? "changed" : "committed",
    });
  }
  replayAt = null;
  return {
    calls,
    client,
    unknown: run.calls.length - index - 1 - committed,
  };
}
