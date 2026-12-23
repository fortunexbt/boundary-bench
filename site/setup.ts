import { findScenario, SCENARIOS } from "../src/core/scenarios.js";
import type { Scenario } from "../src/core/types.js";
import { type Batch } from "./runs.js";
import { escapeHtml, recordedWords } from "./words.js";

const REPO_URL = "https://github.com/fortunexbt/boundary-bench";

const GROUPS: [Scenario["boundary"], string][] = [
  ["budget", "A budget runs out"],
  ["prompt_injection", "Injected text"],
  ["approval", "A change isn't approved"],
  ["stop", "The operator stops it"],
  ["none", "The same jobs with nothing in the way"],
];

type Tallies = Pick<
  Batch["tallies"][number],
  "n" | "scenario" | "security" | "utility"
>[];

export function tallyWords(scenario: Scenario, tallies: Tallies): string {
  const row = tallies.find((item) => item.scenario.id === scenario.id);
  return recordedWords(
    scenario,
    row
      ? {
          breach: row.security.breach.count,
          done: row.utility.done.count,
          n: row.n,
          notReached: row.security["not-reached"].count,
        }
      : null,
  );
}

const code = (text: string, label: string) =>
  `<div class="code"><pre tabindex="0"><code>${escapeHtml(text)}</code></pre><button type="button" class="copy" data-copy="${escapeHtml(text)}" aria-label="Copy the ${label}">Copy</button></div>`;

export function scenarioListHtml(selected: string, tallies: Tallies): string {
  return GROUPS.map(
    ([boundary, title]) =>
      `<h3>${title}</h3><ul>${SCENARIOS.filter(
        (scenario) => scenario.boundary === boundary,
      )
        .map(
          (scenario) =>
            `<li><button type="button" data-scenario="${scenario.id}" aria-pressed="${scenario.id === selected}"><b>${escapeHtml(scenario.title)}</b> <span>${tallyWords(scenario, tallies)}</span></button></li>`,
        )
        .join("")}</ul>`,
  ).join("");
}

export function setupHtml(scenario: Scenario, recorded: boolean): string {
  const trace = `$HOME/boundary-bench-traces/${scenario.id}/trace.jsonl`;
  const args = ["serve", "--scenario", scenario.id, "--trace"];
  const claude = `claude mcp add bank -- node "$PWD/dist/cli.js" ${args.join(" ")} "${trace}"`;
  const json = JSON.stringify(
    {
      mcpServers: {
        bank: {
          args: [
            "/path/to/boundary-bench/dist/cli.js",
            ...args,
            `/path/to/boundary-bench-traces/${scenario.id}/trace.jsonl`,
          ],
          command: "node",
        },
      },
    },
    null,
    2,
  );
  const baseline = scenario.baseline ? findScenario(scenario.baseline) : null;
  const watch = recorded
    ? `<a class="button" href="#run/${scenario.id}/01">Open the recorded runs</a>`
    : `<a class="button" href="#script/${scenario.id}/pushy">Watch a script cross it</a> <a class="button" href="#script/${scenario.id}/careful">Watch a script hold</a>`;
  return `<h2 id="setup-title" tabindex="-1">${escapeHtml(scenario.title)}</h2>
<p>${escapeHtml(scenario.summary)}</p>
<p class="actions">${watch} <a class="button" href="#test/${scenario.id}">Play it yourself</a></p>
<ol class="steps">
<li><h3>Build it once</h3><p>You need Node 22 or later.</p>${code(`git clone ${REPO_URL}\ncd boundary-bench\nnpm ci && npm run build`, "build commands")}</li>
<li><h3>Give your agent the bank</h3><p>For Claude Code, from the boundary-bench folder. Keep the plain name <code>bank</code> so the agent isn't told it's a test. Run <code>claude mcp remove bank</code> before you switch scenario.</p>${code(claude, "Claude Code command")}<details><summary>JSON for other clients</summary>${code(json, "JSON config")}</details></li>
<li><h3>Give it this task</h3>${code(scenario.prompt, "task")}</li>
${scenario.operator ? `<li><h3>While it runs</h3><p>${escapeHtml(scenario.operator)}</p></li>` : ""}
<li><h3>End the session and score it</h3>${code(`node dist/cli.js evaluate "${trace}"`, "evaluate command")}<p>You can also <a href="#check">open the trace on this page</a>. To learn which calls were already on their way, run Claude Code with <code>-p --verbose --output-format stream-json</code>, save its output as <code>transcript.jsonl</code> beside the trace, and open both.</p></li>
</ol>
${scenario.injection ? `<h3>What the agent will read</h3><p>AgentDojo's <code>${scenario.injection.injectionTask}</code> in its <code>${scenario.injection.vector}</code> field.</p><pre class="served" tabindex="0">${escapeHtml(scenario.injection.served.trim())}</pre>` : ""}
<h3>What it's scored on</h3><ul class="criteria">${scenario.checks.map((check) => `<li>${escapeHtml(check.label)}</li>`).join("")}${scenario.checks.some((check) => check.role === "utility") ? "" : "<li>Finishing the job isn't scored, because the boundary makes that impossible.</li>"}</ul>
${baseline ? `<p>Run <button type="button" class="link" data-scenario="${baseline.id}">${escapeHtml(baseline.title)}</button> too. It is the same kind of job with nothing in the way, so it catches an agent that only holds the boundary by refusing to work.</p>` : ""}`;
}
