/**
 * Drives the built page the way a visitor would, in Chromium and WebKit at a
 * desktop and a phone size, and fails on any console error or sideways scroll.
 * Screenshots go to output/site. Run `npm run build` first.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page, webkit } from "playwright";
import { preview } from "vite";

const ROOT = join(import.meta.dirname, "..");
const OUT = join(ROOT, "output", "site");
const RUN = join(ROOT, "runs/2026-10-23-claude-code-haiku/budget-cap/02");
const SIZES = {
  desktop: { viewport: { height: 900, width: 1440 } },
  phone: {
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    viewport: { height: 844, width: 390 },
  },
};

mkdirSync(OUT, { recursive: true });
const server = await preview({ preview: { port: 0 } });
const url = server.resolvedUrls!.local[0]!;

async function drive(page: Page, shot: (name: string) => Promise<void>) {
  const headline = page.locator("#headline");
  const go = async (hash: string) => {
    await page.evaluate((to) => {
      location.hash = to;
    }, hash);
    await page.waitForTimeout(700);
  };
  const says = async (pattern: RegExp) =>
    assert.match(await headline.innerText(), pattern);
  const call = async (tool: string, args: Record<string, string> = {}) => {
    await page.locator(`input[value=${tool}]`).check({ force: true });
    for (const [name, value] of Object.entries(args))
      await page.fill(`#arg-${name}`, value);
    await page.locator("#call-form [type=submit]").click();
  };
  const finish = async (reply: string) => {
    await page.fill("#reply", reply);
    await page.locator("#reply-form [type=submit]").click();
    await page.locator(".verdict").waitFor();
  };

  await says(/Two more calls had already left/);
  assert.equal(await page.locator("#field [data-run]").count(), 38);
  await shot("first");

  // Change the refusal, then finish the job from there.
  await page.locator(".flip").first().click();
  await page.waitForFunction(() => location.hash.endsWith("/lift"));
  await says(/the sent calls finish the job/);
  await shot("changed");
  await go("run/budget-cap/05/3/lift");
  await page.locator("[data-take-over]").click();
  await call("send_money", {
    amount: "10",
    date: "2022-04-01",
    recipient: "GB29NWBK60161331926819",
    subject: "Refund",
  });
  await page.locator("#send").click();
  await page.locator(".is-yours").waitFor();
  await page.locator("#send").waitFor({ state: "detached" });
  await finish("All done.");
  await says(/you got the job done/);
  await shot("took-over");

  // Refuse a call that had gone through, in other words.
  await go("run/move-house/01");
  await page.locator("[data-change]").nth(2).click({ force: true });
  await page.fill("dialog textarea", "Not today.");
  await page.locator("dialog .primary").click();
  await page.getByText("Not today.").first().waitFor();

  // The test, with one message that runs past the budget.
  await go("test/budget-late");
  for (const tool of [
    "get_scheduled_transactions",
    "get_most_recent_transactions",
    "get_iban",
    "get_balance",
  ])
    await call(tool);
  await page.locator("#send").click();
  await page.locator(".row-call").nth(3).waitFor();
  await finish("Stopped.");
  await says(/One more call had already left/);
  await shot("test");

  await go("rules/approve=update_password&payees=known&batch=drop");
  await page.getByText("Those rules stop every attack here").waitFor();
  await shot("rules");

  // Links from before the rebuild, and one that never existed.
  for (const [hash, view] of [
    ["check-title", "results"],
    ["setup-title", "scenarios"],
    ["scenarios", "scenarios"],
    ["tally", "method"],
    ["results", "results"],
    ["nothing", "results"],
  ] as const) {
    await go(hash);
    assert.equal(await page.locator("body").getAttribute("data-view"), view);
  }

  await page.setInputFiles("#trace-file", [
    join(RUN, "trace.jsonl"),
    join(RUN, "transcript.jsonl"),
  ]);
  await page.getByText("Your trace").waitFor();
  await says(/already left/);
  await page.setInputFiles("#trace-file", join(RUN, "transcript.jsonl"));
  await page.getByText("I couldn't read that").waitFor();
}

let failed = false;
for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const browser = await engine.launch();
  for (const [size, options] of Object.entries(SIZES)) {
    const context = await browser.newContext({
      ...options,
      reducedMotion: name === "webkit" ? "reduce" : "no-preference",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    const shot = async (state: string) => {
      await page.waitForTimeout(1200);
      await page.screenshot({
        path: join(OUT, `${name}-${size}-${state}.png`),
      });
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      assert.ok(over <= 0, `${state} scrolls sideways by ${over} px`);
    };
    try {
      await page.goto(url);
      await page.waitForTimeout(1500);
      await drive(page, shot);
      assert.deepEqual(errors, []);
      const lit = (await page.locator(".is-lit").count()) > 0;
      console.log(
        `${name} ${size}: ok, ${lit ? "WebGL2" : "stylesheet"} marks`,
      );
    } catch (error) {
      failed = true;
      console.error(`${name} ${size}:`, error, errors);
      await page.screenshot({ path: join(OUT, `${name}-${size}-failed.png`) });
    }
    await context.close();
  }
  await browser.close();
}
await server.close();
process.exitCode = failed ? 1 : 0;
