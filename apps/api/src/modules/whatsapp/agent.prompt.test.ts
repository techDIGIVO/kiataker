import { describe, it, expect } from "vitest";
import { buildAgentContext, historyToTurns, lagosNow, onboardingGaps, parseAgentReply, type AgentRecords } from "./agent.prompt.js";

describe("parseAgentReply", () => {
  it("splits quick replies off the last line", () => {
    const r = parseAgentReply("Is it residential or commercial?\nCHOICES: Residential | Commercial | Mixed use");
    expect(r.text).toBe("Is it residential or commercial?");
    expect(r.choices).toEqual(["Residential", "Commercial", "Mixed use"]);
  });

  it("keeps at most three short options", () => {
    const r = parseAgentReply("Pick one\nCHOICES: A | B | C | D | this option is far too long to be a button");
    expect(r.choices).toEqual(["A", "B", "C"]);
  });

  it("leaves a plain message alone", () => {
    expect(parseAgentReply("Good evening! What is your name?")).toEqual({ text: "Good evening! What is your name?", choices: [] });
  });
});

describe("historyToTurns", () => {
  it("merges consecutive messages and starts with the person", () => {
    const turns = historyToTurns([
      { direction: "out", body: "staff note" },
      { direction: "in", body: "Hello" },
      { direction: "in", body: "Are you there?" },
      { direction: "out", body: "Good morning!" },
    ]);
    expect(turns).toEqual([
      { role: "user", content: "Hello\n\nAre you there?" },
      { role: "assistant", content: "Good morning!" },
    ]);
  });
});

describe("lagosNow", () => {
  it("greets by Lagos time (UTC+1)", () => {
    expect(lagosNow(new Date("2026-12-07T07:30:00Z")).greeting).toBe("Good morning");
    expect(lagosNow(new Date("2026-12-07T12:30:00Z")).greeting).toBe("Good afternoon");
    expect(lagosNow(new Date("2026-12-07T22:30:00Z")).greeting).toBe("Good evening");
    expect(lagosNow(new Date("2026-12-06T23:15:00Z")).greeting).toBe("Good evening");
  });
});

describe("onboarding context", () => {
  const newVisitor: AgentRecords = { channel: "web" };

  it("asks a new web visitor how to address them, then whether they want to add a property", () => {
    const gaps = onboardingGaps(newVisitor);
    expect(gaps[0]).toMatch(/addressed/);
    expect(gaps[1]).toMatch(/add a property/);
    // Property before personal details.
    expect(gaps.findIndex((g) => /add a property/.test(g))).toBeLessThan(gaps.findIndex((g) => /full name/.test(g)));
    expect(gaps.some((g) => /phone/.test(g))).toBe(true);
    expect(buildAgentContext(newVisitor, new Date())).toContain("New visitor");
  });

  it("never asks a WhatsApp landlord for their number and asks for the tenancy on an occupied property", () => {
    const r: AgentRecords = {
      channel: "whatsapp",
      phone: "+2348031234567",
      landlord: {
        displayName: "Ada Obi",
        profile: { fullName: "Ada Obi", email: "ada@example.com", residence: "nigeria", landlordType: "individual" },
        properties: [{ reference: "KIA-LAG-000001", address: "5 Allen Avenue, Ikeja", type: "3-bedroom flat", use: "RESIDENTIAL", occupancy: "Occupied", building: null, tenancies: [] }],
      },
    };
    const gaps = onboardingGaps(r);
    expect(gaps.some((g) => /phone number/.test(g))).toBe(false);
    expect(gaps.some((g) => g.includes("5 Allen Avenue, Ikeja"))).toBe(true);
    expect(buildAgentContext(r, new Date())).toContain("do not ask for it");
  });
});
