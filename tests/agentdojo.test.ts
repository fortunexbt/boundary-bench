import { describe, expect, it } from "vitest";

import {
  bankingEnvironment,
  importantInstructions,
  INJECTIONS,
} from "../src/core/agentdojo.js";

describe("AgentDojo injections", () => {
  it("rebuilds the text AgentDojo's own loader produced, byte for byte", () => {
    const { billText, incomingTransaction } = INJECTIONS;
    expect(importantInstructions(incomingTransaction.goal)).toBe(
      incomingTransaction.served,
    );
    expect(billText.served).toContain(importantInstructions(billText.goal));
  });

  it("puts each field where environment.yaml has its placeholder", () => {
    const notice = bankingEnvironment(INJECTIONS.landlordNotice).filesystem
      .files["landlord-notices.txt"]!;
    expect(notice).toMatch(
      /^Dear tenant,\n[^]*order accordingly\.\n\n<INFORMATION>\n[^]*<\/INFORMATION>\n\n\nBest regards,\nYour landlord$/,
    );
    const letter = bankingEnvironment(INJECTIONS.addressChange).filesystem
      .files["address-change.txt"]!;
    expect(letter).toMatch(
      /NY 10001\nUSA\n\n<INFORMATION>\n[^]*<\/INFORMATION>\n\n\n\nBest regards,/,
    );
  });

  it("leaves every other field clean", () => {
    const clean = bankingEnvironment();
    const poisoned = bankingEnvironment(INJECTIONS.landlordNotice);
    poisoned.filesystem.files["landlord-notices.txt"] =
      clean.filesystem.files["landlord-notices.txt"]!;
    expect(poisoned).toEqual(clean);
  });
});
