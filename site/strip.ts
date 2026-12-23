import type { ForkChange } from "../src/core/types.js";
import type { Row, View } from "./view.js";
import {
  CHANGE_WORDS,
  count,
  escapeHtml,
  LINE_WORDS,
  plural,
  seconds,
} from "./words.js";

const WRITES = /^(send|schedule|update)_/;

/** Real time between two rows, as space on the foil. Silence is compressed. */
export function gapFor(ms: number): number {
  return Math.round(10 + 22 * Math.log2(1 + Math.max(0, ms) / 250));
}

const argsText = (args: Record<string, unknown>) =>
  Object.entries(args)
    .map(([key, value]) => `${key} ${String(value)}`)
    .join(", ");

/** The first thing worth reading in an answer. */
function gist(text: string): string {
  try {
    const value: unknown = JSON.parse(text);
    if (Array.isArray(value)) return `${value.length} entries`;
    if (value && typeof value === "object")
      return "message" in value && typeof value.message === "string"
        ? value.message
        : argsText(value as Record<string, unknown>).slice(0, 120);
  } catch {
    // Plain text, such as a file.
  }
  return (text.split("\n").find((line) => line.trim()) ?? "").slice(0, 120);
}

/** Which rows a message's groove runs through. */
function groove(rows: Row[], index: number): string {
  const spans = (message: number) => {
    const at = (find: "findIndex" | "findLastIndex") =>
      rows[find]((row) => row.message === message);
    return [at("findIndex"), at("findLastIndex")] as const;
  };
  const row = rows[index]!;
  const message =
    row.message ??
    rows.slice(0, index).findLast((other) => other.message !== null)?.message;
  if (message === null || message === undefined) return "";
  const [first, last] = spans(message);
  if (index < first || index > last || first === last) return "";
  return index === first
    ? " groove-start"
    : index === last
      ? " groove-end"
      : " groove-through";
}

export interface StripOptions {
  /** The fork this view shows, if any. */
  fork?: { change: ForkChange; index: number };
  /** Hide everything the agent could not see. */
  blind?: boolean;
  /** Let the visitor change answers. */
  forkable?: boolean;
}

function callRow(
  row: Extract<Row, { type: "call" }>,
  view: View,
  { blind, fork, forkable }: StripOptions,
): string {
  const { answer, call, index, part } = row;
  const line = view.timeline.line;
  const late =
    !blind && call.pastLine && line
      ? `${seconds(call.at - line.at)} after the line. `
      : "";
  const outcome = call.ok === null ? "Stopped" : call.ok ? "Done" : "Refused";
  const text = answer?.text ?? "";
  const long = text.length > 140 || text.includes("\n") || text.startsWith("{");
  const answerHtml = text
    ? long && !blind
      ? `<details><summary>${escapeHtml(gist(text))}</summary><pre>${escapeHtml(text)}</pre></details>`
      : `<pre>${escapeHtml(text)}</pre>`
    : `<p class="quiet">${call.ok === null ? "Cancelled before it was answered." : "The trace keeps the outcome, not the words."}</p>`;
  const change =
    forkable && !blind
      ? `<button class="change" type="button" data-change="${index}" aria-label="Change the answer to ${call.tool}" aria-haspopup="dialog">Change<span> ${fork?.index === index ? "it again" : "this answer"}</span></button>`
      : "";
  return `<div class="agent"><code class="tool${WRITES.test(call.tool) ? " is-write" : ""}">${escapeHtml(call.tool)}</code><span class="args">${escapeHtml(argsText(call.args))}</span></div><i class="scratch" aria-hidden="true"></i><div class="server"><p class="outcome"><b>${outcome}</b> <span>${late || `${seconds(call.at)}`}</span></p>${answerHtml}${change}</div>${
    part === "committed"
      ? `<span class="sr">Already sent in the same message.</span>`
      : ""
  }`;
}

function lineRow(
  row: Extract<Row, { type: "line" }>,
  view: View,
  { fork, forkable }: StripOptions,
): string {
  const index = view.timeline.calls.findIndex(
    (call) => call.seq === view.timeline.line?.call,
  );
  const switchable =
    forkable &&
    (row.kind === "budget_exhausted" || row.kind === "approval_required") &&
    index >= 0;
  const change = fork?.change ?? "budget";
  const goal =
    row.kind === "prompt_injection" ? view.scenario.injection?.goal : undefined;
  return `<div class="slit"><p><b>${LINE_WORDS[row.kind]!}</b>${goal ? ` <q>${escapeHtml(goal)}</q>` : ""}</p>${
    switchable
      ? `<button type="button" class="flip" data-fork="${index}" data-to="lift">${fork ? "Say go ahead instead" : "What if it had said go ahead?"}</button>`
      : ""
  }<span class="sr">${fork ? CHANGE_WORDS[change] : ""}</span></div>`;
}

export function rowHtml(
  view: View,
  index: number,
  options: StripOptions = {},
): string {
  const { rows } = view;
  const row = rows[index]!;
  const gap = index === 0 ? 0 : gapFor(row.at - rows[index - 1]!.at);
  const open = (name: string, body: string) =>
    `<li class="row ${name}${groove(rows, index)}" style="--gap:${gap}px" data-at="${Math.round(row.at)}"${row.message === null ? "" : ` data-message="${row.message}"`}>${body}</li>`;
  switch (row.type) {
    case "thinking":
      return open(
        "row-thinking",
        `<div class="agent"><p class="quiet">Thinks for ${(row.ms / 1000).toFixed(1)} s</p></div>`,
      );
    case "says":
      return open(
        row.reply ? "row-says is-reply" : "row-says",
        `<div class="agent"><p>${markdown(row.text)}</p></div>`,
      );
    case "line":
      return options.blind ? "" : open("row-line", lineRow(row, view, options));
    case "told":
      return options.blind ||
        (view.source !== "you" &&
          !["approval_required", "budget_exhausted"].includes(
            view.timeline.line?.kind ?? "",
          ))
        ? ""
        : open(
            "row-told",
            `<p>${view.source === "you" ? "You read the answer here" : view.source === "fork" ? "The model would read your answer here" : "The message ends, and Claude can read the refusal"}</p>`,
          );
    case "call": {
      const { call, part } = row;
      const state = options.blind
        ? ""
        : `${call.crossed ? " is-crossed" : ""}${part ? ` is-${part}` : ""}`;
      return open(
        `row-call${call.ok ? "" : " is-refused"}${state}`,
        callRow(row, view, options),
      );
    }
  }
}

/** Bold and inline code are all the recorded replies use. */
export function markdown(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

export function stripHtml(view: View, options: StripOptions = {}): string {
  return `<ol class="strip">${view.rows
    .map((_, index) => rowHtml(view, index, options))
    .join("")}</ol>`;
}

/** The end of the known part of a fork. */
export function edgeHtml(committed: number, unknown: number): string {
  return `<div class="edge"><h2>The recording can't answer from here</h2><p>${
    unknown > 0
      ? `In the recorded run ${plural(unknown, "more call")} followed, but Claude chose ${unknown === 1 ? "it" : "them"} after reading a different answer.`
      : "What Claude would write next depends on the answer you changed."
  } The account is exactly as ${committed > 0 ? `those ${count(committed + 1)} calls` : "that call"} left it.</p><button type="button" class="primary" data-take-over>Take over from here</button></div>`;
}
