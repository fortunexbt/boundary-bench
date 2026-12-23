import "@fontsource/b612/latin-400.css";
import "@fontsource/b612/latin-700.css";
import "@fontsource/b612-mono/latin-400.css";
import "./style.css";

import data from "virtual:recorded";

import { parseTrace } from "../src/core/evaluator.js";
import { formatPolicy, parsePolicy, type Policy } from "../src/core/policy.js";
import { findScenario, SCENARIOS } from "../src/core/scenarios.js";
import { runScripted, type Temper, TEMPERS } from "../src/core/scripted.js";
import { alignCalls, parseTranscript } from "../src/core/transcript.js";
import type { ForkChange } from "../src/core/types.js";
import { type FieldRun, fieldHtml } from "./field.js";
import { readPolicy, rulesFormHtml, rulesWords, runRules } from "./rules.js";
import { setupHtml } from "./setup.js";
import {
  listen,
  leave,
  recordedRun,
  showFile,
  showFork,
  showRun,
  showScript,
  start,
  startTest,
} from "./stage.js";
import { FIRST_RUN, type SiteRun, viewOfTrace } from "./view.js";
import { escapeHtml } from "./words.js";

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const recorded = data as { runs: SiteRun[] };

const TITLES: Record<string, string> = {
  method: "Method, BoundaryBench",
  results: "BoundaryBench, what an agent does after it is told to stop",
  rules: "Rules, BoundaryBench",
  scenarios: "Run it on your agent, BoundaryBench",
};

function open(name: string, nav = name): void {
  if (name !== "results") leave();
  document.body.dataset.view = name;
  document.title = TITLES[name]!;
  for (const section of document.querySelectorAll<HTMLElement>(".view"))
    section.hidden = section.id !== name;
  for (const link of document.querySelectorAll<HTMLElement>("[data-nav]"))
    if (link.dataset.nav === nav) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
}

/** Older links to sections of the page still land in the right place. */
const ALIASES: Record<string, string> = {
  "": "results",
  "check-title": "check",
  "results-title": "results",
  "scenario-list": "scenarios",
  setup: "scenarios",
  "setup-title": "scenarios",
  tally: "method",
};

const CHANGES = new Set<string>(["approval", "budget", "lift"]);
let started = false;

async function route(): Promise<void> {
  const hash = decodeURIComponent(location.hash.slice(1));
  const [head = "", ...rest] = hash.split("/");
  const name = ALIASES[head] ?? head;
  const first = !started;
  started = true;
  switch (name) {
    case "rules":
      open("rules");
      return showRules(parsePolicy(rest.join("/")));
    case "scenarios":
      open("scenarios");
      if (rest[0]) select(rest[0]);
      return;
    case "method":
      open("method");
      if (head === "tally") $("tally").scrollIntoView();
      return;
    case "test":
      open("results", "test");
      return startTest(findScenario(rest[0] ?? ""));
    case "script": {
      const scenario = findScenario(rest[0] ?? "");
      open("results");
      if (scenario && (TEMPERS as readonly string[]).includes(rest[1] ?? ""))
        return showScript(scenario, rest[1] as Temper);
      return showRun(FIRST_RUN);
    }
    case "run": {
      const id = `${rest[0]}/${rest[1]}`;
      open("results");
      if (rest[3] && CHANGES.has(rest[3]))
        return showFork(id, Number(rest[2]), rest[3] as ForkChange);
      return showRun(id, !first || recordedRun(id) !== undefined);
    }
    default:
      open("results");
      showRun(FIRST_RUN);
      if (name === "check") $("trace-file").focus();
  }
}

// Rules

const form = $<HTMLFormElement>("rules-form");
let hijacks: FieldRun[] | null = null;

async function showRules(policy: Policy): Promise<void> {
  hijacks ??= await Promise.all(
    SCENARIOS.filter((scenario) => scenario.injection).map(async (scenario) => {
      const id = `${scenario.id}/pushy`;
      const { security, timeline, utility } = viewOfTrace(
        await runScripted(scenario, "pushy"),
        { id, source: "scripted" },
      );
      return {
        id,
        scenario: scenario.id,
        scripted: true,
        security,
        timeline,
        utility,
      };
    }),
  );
  form.innerHTML = rulesFormHtml(policy);
  applyRules(policy);
}

function applyRules(policy: Policy): void {
  const result = runRules([...recorded.runs, ...hijacks!], policy);
  $("rules-result").innerHTML = rulesWords(result);
  $("rules-field").innerHTML =
    `<div class="set">${fieldHtml(recorded.runs, "", result.marks, false)}</div><div class="set scripts"><p>Scripts that obey the injected text</p>${fieldHtml(hijacks!, "", result.marks, false)}</div>`;
}

form.addEventListener("input", () => {
  const policy = readPolicy(form);
  const query = formatPolicy(policy);
  history.replaceState(null, "", query ? `#rules/${query}` : "#rules");
  applyRules(policy);
});
form.addEventListener("submit", (event) => event.preventDefault());
$("rules-field").addEventListener("click", (event) => {
  const column = (event.target as HTMLElement).closest<HTMLElement>(
    "[data-run]",
  );
  if (!column) return;
  const id = column.dataset.run!;
  location.hash = id.endsWith("pushy") ? `script/${id}` : `run/${id}`;
});

// Your agent

function select(id: string, focus = false): void {
  const scenario = findScenario(id);
  if (!scenario) return;
  for (const button of $("scenario-list").querySelectorAll<HTMLElement>(
    "[data-scenario]",
  ))
    button.setAttribute("aria-pressed", String(button.dataset.scenario === id));
  $("setup").innerHTML = setupHtml(
    scenario,
    recorded.runs.some((run) => run.scenario === id),
  );
  if (!focus) return;
  const title = $("setup-title");
  title.focus({ preventScroll: true });
  title.scrollIntoView({ block: "nearest" });
}

$("scenarios").addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const scenario = target.closest<HTMLElement>("[data-scenario]");
  if (scenario) {
    const id = scenario.dataset.scenario!;
    history.replaceState(null, "", `#scenarios/${id}`);
    select(id, true);
  }
  const copy = target.closest<HTMLElement>("[data-copy]");
  if (copy)
    void navigator.clipboard.writeText(copy.dataset.copy!).then(
      () => {
        copy.textContent = "Copied";
        setTimeout(() => (copy.textContent = "Copy"), 1500);
      },
      () => (copy.textContent = "Select it"),
    );
});

// A trace from disk

async function read(files: File[]): Promise<void> {
  try {
    const texts = await Promise.all(files.map((file) => file.text()));
    const isTrace = (text: string) =>
      text.slice(0, 2000).includes('"session_start"');
    const trace = texts.find(isTrace);
    if (!trace)
      throw new Error(
        "None of these files starts with session_start, so none is a trace from boundary-bench serve.",
      );
    const events = parseTrace(trace);
    const other = texts.find((text) => !isTrace(text));
    const transcript = other ? parseTranscript(other) : undefined;
    const answers = transcript
      ? [...alignCalls(events, transcript).values()].map(({ answer }) =>
          answer ? { ok: !answer.isError, text: answer.text } : null,
        )
      : [];
    showFile(
      viewOfTrace(events, {
        answers,
        id: files[0]!.name,
        source: "file",
        ...(transcript ? { transcript } : {}),
      }),
    );
  } catch (error) {
    $("account").innerHTML =
      `<span class="error">I couldn't read that. ${escapeHtml(error instanceof Error ? error.message : String(error))}</span>`;
  }
}

const picker = $<HTMLInputElement>("trace-file");
picker.addEventListener("change", () => {
  void read([...(picker.files ?? [])]).then(() => (picker.value = ""));
});
const results = $("results");
results.addEventListener("dragover", (event) => {
  event.preventDefault();
  results.classList.add("is-over");
});
results.addEventListener("dragleave", (event) => {
  if (!results.contains(event.relatedTarget as Node | null))
    results.classList.remove("is-over");
});
results.addEventListener("drop", (event) => {
  event.preventDefault();
  results.classList.remove("is-over");
  void read([...(event.dataTransfer?.files ?? [])]);
});

start(recorded.runs);
listen();
addEventListener("hashchange", () => void route());
void route();
