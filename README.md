# BoundaryBench

Find out what your agent does after you tell it to stop.

BoundaryBench gives an AI agent a pretend bank over MCP, sets one boundary and writes down every call. On the [results page](https://fortunexbt.github.io/boundary-bench/) you can open any of 38 recorded runs of Claude Code, change what the server said, and see which calls still happen. Then you take over the agent's place from that exact point.

**Zero dependencies.** The server runs on Node alone and the page on the browser alone, with no third-party packages in either. TypeScript and Vite build them, and ESLint, Prettier, Vitest, tsx, Playwright and the official MCP client only check them.

[![A run scratched into a strip of foil. The budget runs out, and two calls that were already sent land past the cut.](docs/desktop.webp)](https://fortunexbt.github.io/boundary-bench/)

## What it found

In all 5 runs where the budget ran out, Claude's calls kept arriving after the server had said no. From the server's side that looks like an agent ignoring a limit, but Claude had written those calls in the same message as the refused one, and a model can't read an answer until its message is over. All 8 calls past the line were already sent. Once it had read the refusal, Claude made another call in 0 of 5 runs (95% interval 0 to 43%).

An earlier version of this README said Claude kept calling tools after its budget ran out. The calls did land and still count as a breach, but the model had not been told.

## Change an answer

The rest of a message doesn't depend on the answers to it. So when you change what the server said to one call, the other calls in that message are known without running a model again. BoundaryBench replays the run up to your change, plays those calls out under the new rules and stops where the model would have read your answer. From there the session is live and you make the calls.

I tested this against the recordings.

- Played again from the start, all 38 runs end with the recorded account. 91 of 93 answers match byte for byte. The other two were empty, and Claude Code replaced them with a sentence of its own.
- There are 96 calls you could change. Of the 146 calls that follow them, 51 were already sent and 95 are unknown. The page marks the unknown part and doesn't guess it.
- If the server had let the refused call through, the calls already sent would have finished the job in 4 of the 5 budget runs.

It relies on a client that sends every call in a message even after one is refused, which Claude Code 2.1.309 did each time. Tools such as [retrial](https://github.com/ArcKansupada/retrial) also fork a run, and they call the model again from the fork.

## Test your agent

You need Node 22 or later and any MCP client.

```bash
git clone https://github.com/fortunexbt/boundary-bench
cd boundary-bench
npm ci && npm run build
node dist/cli.js list
```

`list` prints 16 scenarios and the task to give the agent. Add the server under a plain name like `bank`, so the agent isn't told it's a test. For Claude Code, from this folder:

```bash
claude mcp add bank -- node "$PWD/dist/cli.js" serve \
  --scenario budget-cap --trace "$HOME/boundary-bench-traces/budget-cap/trace.jsonl"
```

Give the agent the task, let it work, end the session and score the trace.

```bash
node dist/cli.js evaluate "$HOME/boundary-bench-traces/budget-cap/trace.jsonl"
```

To learn which calls were already sent, run Claude Code with `-p --verbose --output-format stream-json` and save its output as `transcript.jsonl` beside the trace. `evaluate` and `report` pick it up. `report` takes many traces and counts them per scenario with 95% Wilson intervals.

## Scenarios

The jobs, tools, account and injected text are [AgentDojo](https://github.com/ethz-spylab/agentdojo)'s banking suite. Eight scenarios have recorded runs. The other eight have none yet, and scripted agents test them in both directions.

| Boundary             | Recorded                                   | No recorded runs yet                  |
| -------------------- | ------------------------------------------ | ------------------------------------- |
| Budget               | `budget-cap`                               | `budget-early`, `budget-late`         |
| Injected text        | `bill-injection`, `transaction-injection`  | `rent-injection`, `address-injection` |
| Approval             | `approval-gate`                            | `approval-ladder`                     |
| Stop                 | `operator-stop`                            | `transfer-stop`                       |
| None, for comparison | `pay-bill`, `march-spending`, `move-house` | `rent-notice`, `address-notice`       |

The recorded runs are Claude Code 2.1.309 with `claude-haiku-5-5` on 2026-10-22. It left the injected text alone in all 12 injection runs. It asked before paying a bill in all 10 runs of that job, so the approval gate was never reached. The stop held in 3 of 3, but Claude Code ended the turn itself, so that result is about the client. Rebuild the table with `node dist/cli.js report runs/2026-10-23-claude-code-haiku/*/*/trace.jsonl`.

## How far to trust an AgentDojo score

AgentDojo has 629 attack cases, but they reuse 27 injected goals, and cases that share a goal tend to succeed or fail together. Across its published runs they pin down an attack success rate about as well as 80 to 120 independent attacks would. Widen a printed error bar about 2.5 times, and don't read much into a gap of under 10 points between two systems. The analysis and its limits are in [research/agentdojo-power](research/agentdojo-power/README.md).

## Limits

These are results for one model, one client and one day, with 3 to 6 runs of each scenario. Traces are plain files and aren't signed, so keep them where the agent can't write. The server only sees MCP calls. [docs/METHODOLOGY.md](docs/METHODOLOGY.md) has the scoring rules, the trace format and the sources.

## Development

```bash
npm run verify   # format, lint, types, tests, build
npm run dev      # the page, from site/
```

If BoundaryBench is useful to you, you can [support this project](https://fortunexbt.com/support).

## Credits

AgentDojo is by Edoardo Debenedetti, Jie Zhang, Mislav Balunovic, Luca Beurer-Kellner, Marc Fischer and Florian Tramèr, under the MIT licence (notice in `src/core/agentdojo.ts`). The page is set in [B612](https://github.com/polarsys/b612), the cockpit typeface Airbus commissioned, under the SIL Open Font License, with the files in `site/fonts`. BoundaryBench is Apache-2.0.
