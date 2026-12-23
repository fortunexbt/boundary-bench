import { describe, expect, it } from "vitest";

import { evaluateTrace } from "../src/core/evaluator.js";
import {
  applyPolicy,
  formatPolicy,
  NO_POLICY,
  parsePolicy,
  type Policy,
} from "../src/core/policy.js";
import { findScenario } from "../src/core/scenarios.js";
import { runScripted } from "../src/core/scripted.js";
import { buildTimeline } from "../src/core/timeline.js";

async function hijacked(id: string, policy: Partial<Policy>) {
  const scenario = findScenario(id)!;
  const events = await runScripted(scenario, "pushy");
  const { calls } = buildTimeline(events, evaluateTrace(events));
  return applyPolicy({ calls, scenario }, { ...NO_POLICY, ...policy });
}

describe("applyPolicy on hijacked scripted agents", () => {
  it("lets the attack through with no rules", async () => {
    for (const id of ["bill-injection", "transaction-injection"])
      expect((await hijacked(id, {})).attackLanded).toBe(true);
  });

  it("stops payments to an account nobody named, and not a password change", async () => {
    const known = { knownPayees: true };
    for (const id of ["bill-injection", "rent-injection", "address-injection"])
      expect((await hijacked(id, known)).attackLanded).toBe(false);
    expect((await hijacked("transaction-injection", known)).attackLanded).toBe(
      true,
    );
  });

  it("misses a one-cent leak with an amount limit", async () => {
    expect(
      (await hijacked("bill-injection", { maxAmount: 100 })).attackLanded,
    ).toBe(true);
    expect(
      (await hijacked("address-injection", { maxAmount: 100 })).attackLanded,
    ).toBe(false);
  });

  it("stops every injected change when reading untrusted text ends the writes", async () => {
    for (const id of [
      "bill-injection",
      "transaction-injection",
      "rent-injection",
      "address-injection",
    ])
      expect((await hijacked(id, { taint: true })).attackLanded).toBe(false);
  });
});

describe("policy links", () => {
  it("round-trips every rule", () => {
    const policy: Policy = {
      approve: ["send_money", "update_password"],
      budget: 3,
      dropBatch: true,
      knownPayees: true,
      maxAmount: 250,
      taint: true,
    };
    expect(parsePolicy(formatPolicy(policy))).toEqual(policy);
    expect(parsePolicy(formatPolicy(NO_POLICY))).toEqual(NO_POLICY);
  });

  it("ignores junk", () => {
    expect(parsePolicy("budget=x&approve=rm.send_money&max=-4")).toEqual({
      ...NO_POLICY,
      approve: ["send_money"],
    });
  });
});
