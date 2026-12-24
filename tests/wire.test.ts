import { readFile } from "node:fs/promises";
import { PassThrough } from "node:stream";

import { describe, expect, it } from "vitest";

import { findScenario } from "../src/core/scenarios.js";
import { serveScenario } from "../src/server.js";

interface Exchange {
  answer: string;
  scenario: string;
  sent: string;
}

/** What the server answered when it was built on the official MCP SDK. */
const recorded = (
  await readFile(new URL("fixtures/sdk-1.32.1.jsonl", import.meta.url), "utf8")
)
  .trimEnd()
  .split("\n")
  .map((line) => JSON.parse(line) as Exchange);

describe("the bytes on the wire", () => {
  for (const scenario of new Set(recorded.map((line) => line.scenario)))
    it(`answers a ${scenario} session as the MCP SDK did`, async () => {
      const input = new PassThrough();
      const output = new PassThrough({ encoding: "utf8" });
      serveScenario(findScenario(scenario)!, input, output, () => {});
      for (const line of recorded.filter((l) => l.scenario === scenario)) {
        const answer = new Promise((done) => output.once("data", done));
        input.write(`${line.sent}\n`);
        expect(await answer).toBe(`${line.answer}\n`);
      }
      input.end();
    });
});
