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

  it("starts a new visitor at the first hello", () => {
    expect(onboardingGaps(newVisitor)[0]).toMatch(/KO-FW-01/);
    expect(buildAgentContext(newVisitor, new Date())).toContain("New visitor");
  });

  it("never asks a WhatsApp landlord for their number, and offers a tenancy for an address with no unit", () => {
    const r: AgentRecords = {
      channel: "whatsapp",
      phone: "+2348031234567",
      landlord: {
        displayName: "Ada Obi",
        profile: { fullName: "Ada Obi", email: "ada@example.com" },
        addresses: [{ reference: "KT-BLD-ABC123", address: "5 Allen Avenue, Ikeja", basis: "Individual Landlord", buildings: [], units: 0 }],
        properties: [],
      },
    };
    const gaps = onboardingGaps(r);
    expect(gaps.some((g) => /phone number/.test(g))).toBe(false);
    expect(gaps.some((g) => g.includes("Record a tenancy at 5 Allen Avenue, Ikeja (no unit yet)"))).toBe(true);
    expect(buildAgentContext(r, new Date())).toContain("do not ask for it");
  });

  it("puts an open decision before anything else", () => {
    const r: AgentRecords = {
      channel: "web",
      landlord: { displayName: "Ada", profile: { fullName: "Ada Obi" }, decisions: ["Rent position for Flat 1 (Tenancies)"], decisionsMessage: "1 thing needs your decision: 1 in Tenancies.", addresses: [], properties: [] },
    };
    expect(onboardingGaps(r)[0]).toMatch(/^decisions first/);
    expect(buildAgentContext(r, new Date())).toContain('"1 thing needs your decision: 1 in Tenancies." with CHOICES: Review');
  });

  it("in event mode adds only the CDA question and never mentions the event", () => {
    const ctx = buildAgentContext({ channel: "web", event: { cda: "Ijaiye Ojokoro CDA" } }, new Date());
    expect(ctx).toContain("Is the property within Ijaiye Ojokoro CDA?");
    expect(ctx).toContain("Never mention the event");
    expect(ctx).not.toMatch(/welcome them to the meeting/i);
  });
});

describe("app channel", () => {
  it("tells a signed-in app landlord's agent not to ask who they are", () => {
    const ctx = buildAgentContext({ channel: "app", signedIn: true }, new Date());
    expect(ctx).toContain("The Kiataker app. They are signed in");
    expect(ctx).not.toContain("before sign-in");
  });

  it("points a visitor before sign-in who already uses Kiataker to sign in, not to set up again", () => {
    const ctx = buildAgentContext({ channel: "app" }, new Date());
    expect(ctx).toContain("The Kiataker app, before sign-in");
    expect(ctx).toContain("do not set them up again here");
  });

  it("says the history spans channels only when it does", () => {
    expect(buildAgentContext({ channel: "app", signedIn: true, elsewhere: true }, new Date())).toContain("It is one conversation with the same landlord");
    expect(buildAgentContext({ channel: "whatsapp", phone: "2348030000002" }, new Date())).not.toContain("one conversation with the same landlord");
  });
});
