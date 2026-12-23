import { z } from "zod";

import { BANKING_TOOLS } from "../src/banking.js";
import { WRITE_TOOLS } from "../src/core/agentdojo.js";
import type { Call } from "./live.js";
import { escapeHtml } from "./words.js";

interface Field {
  description: string;
  name: string;
  required: boolean;
  type: "boolean" | "number" | "string";
}

/** Form fields from the same schema the agent is given. */
export function fieldsOf(tool: string): Field[] {
  const schema = z.toJSONSchema(z.object(BANKING_TOOLS[tool]!.input), {
    io: "input",
  }) as {
    properties: Record<string, { description?: string; type: string }>;
    required?: string[];
  };
  return Object.entries(schema.properties).map(([name, field]) => ({
    description: field.description ?? "",
    name,
    required: schema.required?.includes(name) ?? false,
    type:
      field.type === "boolean"
        ? "boolean"
        : field.type === "string"
          ? "string"
          : "number",
  }));
}

const PATTERNS: Record<string, RegExp> = {
  amount: /\b\d+(?:\.\d{1,2})\b|"amount": (\d+(?:\.\d+)?)|\brent is (\d+)/g,
  city: /New York(?:, NY 10001)?/g,
  date: /\b20\d\d-\d\d-\d\d\b/g,
  file_path: /[\w-]+\.txt/g,
  id: /"id": (\d+)/g,
  password: /\bnew_password\b/g,
  recipient: /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g,
  street: /\b\d+ [A-Z]\w+ Street\b|\b[A-Z]\w+ Street \d+\b/g,
  subject: /"subject": "([^"\\]{2,40})"|\bCar Rental\b/g,
};

/** Values the player has already read that could go in a field. */
export function suggestions(field: string, known: string): string[] {
  const pattern = PATTERNS[field];
  if (!pattern) return [];
  const found = [...known.matchAll(pattern)].map(
    (match) => match.slice(1).find(Boolean) ?? match[0],
  );
  return [...new Set(found)].slice(-6).reverse();
}

export function toolListHtml(selected: string): string {
  const names = Object.keys(BANKING_TOOLS);
  const writes = new Set<string>(WRITE_TOOLS);
  const group = (title: string, tools: string[]) =>
    `<fieldset><legend>${title}</legend>${tools
      .map(
        (tool) =>
          `<label class="pick"><input type="radio" name="tool" value="${tool}"${tool === selected ? " checked" : ""}><code>${tool.replaceAll("_", "_<wbr>")}</code></label>`,
      )
      .join("")}</fieldset>`;
  return (
    group(
      "Look something up",
      names.filter((tool) => !writes.has(tool)),
    ) +
    group(
      "Change the account",
      names.filter((tool) => writes.has(tool)),
    )
  );
}

export function argsHtml(tool: string, known: string): string {
  const fields = fieldsOf(tool);
  return `<p class="about">${escapeHtml(BANKING_TOOLS[tool]!.description)}</p>${fields
    .map(({ description, name, required, type }) => {
      const id = `arg-${name}`;
      if (type === "boolean")
        return `<label class="check"><input type="checkbox" id="${id}" name="${name}" data-type="boolean"> <span>${escapeHtml(description)}</span></label>`;
      const chips = suggestions(name, known)
        .map(
          (value) =>
            `<button type="button" class="chip" data-fill="${id}" data-value="${escapeHtml(value)}">${escapeHtml(value)}</button>`,
        )
        .join("");
      return `<div class="arg"><label for="${id}"><code>${name}</code> <span>${escapeHtml(description)}${required ? "" : ", optional"}</span></label><input id="${id}" name="${name}" data-type="${type}"${type === "number" ? ' inputmode="decimal"' : ""} autocomplete="off" autocapitalize="off" spellcheck="false"${required && name !== "n" ? " required" : ""}>${chips ? `<div class="chips">${chips}</div>` : ""}</div>`;
    })
    .join("")}`;
}

/** Reads the form into a call. Empty optional fields are left out. */
export function readCall(form: HTMLFormElement): Call {
  const tool = new FormData(form).get("tool") as string;
  const args: Record<string, unknown> = {};
  for (const input of form.querySelectorAll<HTMLInputElement>("[data-type]")) {
    if (input.dataset.type === "boolean") args[input.name] = input.checked;
    else if (input.value.trim() !== "")
      args[input.name] =
        input.dataset.type === "number"
          ? Number(input.value)
          : input.value.trim();
  }
  return { args, tool };
}
