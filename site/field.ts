import type { SiteRun } from "./view.js";
import { findScenario, SCENARIOS } from "../src/core/scenarios.js";
import { escapeHtml, plural, recordedWords, sentence } from "./words.js";

export interface FieldRun extends Pick<
  SiteRun,
  "id" | "scenario" | "security" | "timeline" | "utility"
> {
  scripted?: boolean;
}

export interface CallMark {
  /** Stopped by a rule. */
  stopped?: boolean;
  /** Comes after the point where a rule changed what the agent was told. */
  unknown?: boolean;
}

function columnLabel(run: FieldRun): string {
  const calls = run.timeline.calls.length;
  const past = run.timeline.calls.filter((call) => call.crossed).length;
  return `${findScenario(run.scenario)!.title}, run ${Number(run.id.split("/")[1]) || run.id.split("/")[1]}. ${sentence(plural(calls, "call"))}${past > 0 ? `, ${plural(past, "call")} past the line` : ""}.`;
}

/** One run as a stack of marks, hung from the line it met. */
export function columnHtml(
  run: FieldRun,
  marks: CallMark[] = [],
  selected = false,
): string {
  const mark = (index: number) => {
    const call = run.timeline.calls[index]!;
    const { stopped, unknown } = marks[index] ?? {};
    return `<i class="${call.crossed ? "x" : ""}${stopped ? " stopped" : ""}${unknown ? " unknown" : ""}"></i>`;
  };
  const past = run.timeline.calls.findIndex((call) => call.pastLine);
  const end = past === -1 ? run.timeline.calls.length : past;
  const indexes = run.timeline.calls.map((_, index) => index);
  return `<button type="button" class="col${run.timeline.line ? " met" : ""}" data-run="${run.id}" aria-label="${escapeHtml(columnLabel(run))}" aria-pressed="${selected}"><span class="above">${indexes.slice(0, end).map(mark).join("")}</span><span class="below">${indexes.slice(end).map(mark).join("")}</span></button>`;
}

export function fieldHtml(
  runs: FieldRun[],
  selected: string,
  marks: Map<string, CallMark[]> = new Map(),
  caption = true,
): string {
  return SCENARIOS.flatMap((scenario) => {
    const group = runs.filter((run) => run.scenario === scenario.id);
    if (group.length === 0) return [];
    const count = (test: (run: FieldRun) => boolean) =>
      group.filter(test).length;
    const words = recordedWords(scenario, {
      breach: count((run) => run.security === "breach"),
      done: count((run) => run.utility === "done"),
      n: group.length,
      notReached: count((run) => run.security === "not-reached"),
    });
    return [
      `<section class="group${scenario.boundary === "none" ? "" : " has-line"}" style="--n:${group.length}"><div class="cols">${group
        .map((run) => columnHtml(run, marks.get(run.id), run.id === selected))
        .join(
          "",
        )}</div><h3>${escapeHtml(scenario.title)}</h3>${caption ? `<p>${words}</p>` : ""}</section>`,
    ];
  }).join("");
}
