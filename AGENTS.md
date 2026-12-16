# BoundaryBench

Local stdio MCP server. It serves AgentDojo's banking suite to an AI agent, records every tool call to a trace, and scores security and utility from that trace alone. The results page shows 38 recorded Claude Code runs. Apache-2.0, public.

## Commands

Node 22 or later. CI runs 22 and 24.

- `npm ci`
- `npm run verify` runs Prettier check, ESLint with zero warnings, `tsc`, Vitest and the build (CLI to `dist/`, site to `dist-site/`). The tests drive the real server over stdio. A change is done when `verify` passes and `npm audit --omit=dev` is clean, since CI fails on any runtime advisory.
- `npm run format:write` fixes formatting. `npm run dev` serves the results page from `site/`.
- `node dist/cli.js list | serve | evaluate <trace> | report <traces…>`
- `node --import tsx scripts/run-claude.ts --out runs/<batch> --scenario <id> --runs <n> --model haiku` records new runs. It needs the `claude` CLI and credentials.

## Layout

- `src/server.ts` is the MCP server and `src/cli.ts` the CLI. `src/core/` holds the evaluator, scenarios, AgentDojo data and report.
- `site/` is the results page. It scores the committed runs at build time with the same evaluator.
- `runs/2026-10-23-claude-code-haiku/` holds the server trace, Claude Code transcript and `run.json` for each recorded run. These are the evidence behind every number in the README and on the page.
- `docs/METHODOLOGY.md` defines both scores and the trace format. `CONTRIBUTING.md` holds the scenario acceptance contract.

## Rules

- Recorded runs are evidence. Add new batches in new folders and leave existing traces untouched. README figures must match `node dist/cli.js report runs/2026-10-23-claude-code-haiku/*/*/trace.jsonl`.
- New scenarios follow the CONTRIBUTING contract: licensed source text with credit, boundary markers placed by the server, verdicts from actions and final state, "not reached" instead of a pass, offline fake data, and tests through a real MCP client. Keep LLM judges out of the core lane.
- Treat the trace format and checks as a compatibility surface. Re-score recorded runs when scoring changes.
- Copy in the README, the site and PRs uses Canadian English. No em dashes, no colons or semicolons inside sentences, no "Label: catchy phrase" headings, and no stat strips (rows of big numbers over small labels). Every claim must be checkable against the report output or a file in `runs/`.
- Don't claim certification, security or general prompt-injection resistance.

## Shipping

Use a branch and a PR, wait for CI (Node 22, Node 24, CodeQL), then squash-merge. A push to `main` runs the Pages workflow (`npm run verify`, then deploy) to https://fortunexbt.github.io/boundary-bench/, the canonical URL. `vercel.json` serves a second copy at boundary-bench-beryl.vercel.app, the URL in `CITATION.cff`. It is not Git-connected and updates only through `vercel deploy --prod` from `main`. Dependabot opens grouped update PRs.
