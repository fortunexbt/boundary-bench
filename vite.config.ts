import { defineConfig } from "vite";

import { findScenario } from "./src/core/scenarios.js";
import { fieldHtml } from "./site/field.js";
import { methodHtml } from "./site/method.js";
import { loadBatch } from "./site/runs.js";
import { scenarioListHtml, setupHtml } from "./site/setup.js";
import { stripHtml } from "./site/strip.js";
import { FIRST_RUN, viewOf } from "./site/view.js";
import { account, headline, headlineHtml, runName } from "./site/words.js";

const batch = await loadBatch(import.meta.dirname);
const first = batch.runs.find((run) => run.id === FIRST_RUN)!;
const scenario = findScenario(first.scenario)!;
const view = viewOf(first, scenario);

/** The first screen is real HTML before any script runs. */
const PRERENDERED: Record<string, string> = {
  account: account(view, batch.runs),
  field: fieldHtml(batch.runs, FIRST_RUN),
  headline: headlineHtml(headline(view)),
  method: methodHtml(batch),
  "run-name": runName(view, batch.runs),
  "scenario-list": scenarioListHtml(scenario.id, batch.tallies),
  setup: setupHtml(scenario, true),
  strip: stripHtml(view, { forkable: true }),
};

const RECORDED = "virtual:recorded";

export default defineConfig({
  root: "site",
  base: "./",
  build: {
    emptyOutDir: true,
    modulePreload: false,
    outDir: "../dist-site",
  },
  plugins: [
    {
      name: "prerender",
      transformIndexHtml: (html) =>
        html.replaceAll(
          /<!--([\w-]+)-->/g,
          (comment, name: string) => PRERENDERED[name] ?? comment,
        ),
    },
    {
      name: "recorded-runs",
      resolveId: (id) => (id === RECORDED ? `\0${RECORDED}` : null),
      load: (id) =>
        id === `\0${RECORDED}`
          ? `export default ${JSON.stringify({ runs: batch.runs })}`
          : null,
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const trace = batch.traces.find(
            ({ file }) => request.url === `/${file}`,
          );
          if (!trace) return next();
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          response.end(trace.text);
        });
      },
      generateBundle() {
        for (const { file, text } of batch.traces)
          this.emitFile({ fileName: file, source: text, type: "asset" });
      },
    },
    {
      // The page ships only what is in this repository. The build fails if a
      // package, or a helper Vite adds by itself, ends up in the bundle.
      name: "own-code-only",
      generateBundle(_, bundle) {
        const foreign = Object.values(bundle)
          .flatMap((file) =>
            file.type === "chunk" ? Object.keys(file.modules) : [],
          )
          .filter(
            (id) =>
              id !== `\0${RECORDED}` &&
              (!id.startsWith(`${import.meta.dirname}/`) ||
                id.includes("node_modules")),
          );
        if (foreign.length > 0)
          this.error(`not our code: ${JSON.stringify(foreign)}`);
      },
    },
  ],
});
