import { describe, it, expect } from "vitest";
import { REALTY_MANDATE, REALTY_MANDATE_LETTING, TERMS_OF_USE, fillLegal, legalPlainText } from "@kiataker/contracts";
import { CHOICE_QUESTIONS, buildingUseFor, choiceReplyId, lcdaOptions, matchTypedOption, parseChoiceReplyId, unitUseFor } from "./agent-choices.js";
import { AGENT_SYSTEM_PROMPT, onboardingGaps } from "./agent.prompt.js";
import { propertyCategory } from "../admin/property-category.js";

describe("fixed-choice questions (onboarding script)", () => {
  it("round-trips a tapped option's reply id and rejects unknown questions", () => {
    expect(parseChoiceReplyId(choiceReplyId("participant_basis", "PB_05_FAMILY"))).toEqual({ key: "participant_basis", optionId: "PB_05_FAMILY" });
    expect(parseChoiceReplyId("ch:made_up:x")).toBeNull();
    expect(parseChoiceReplyId("qr:Yes")).toBeNull();
  });

  it("accepts a typed answer only when it is one of the options", () => {
    const opts = CHOICE_QUESTIONS.unit_occupancy.options;
    expect(matchTypedOption(opts, "vacant")?.id).toBe("vacant");
    expect(matchTypedOption(opts, "it's empty since June")).toBeUndefined();
  });

  it("offers the script's nine bases, in its order, and never 'lives abroad' as a basis", () => {
    expect(CHOICE_QUESTIONS.participant_basis.options.map((o) => o.label)).toEqual([
      "Individual Landlord", "Multiple Landlords", "Family Landlord", "Corporate Landlord", "Estate portfolio",
      "Management company", "Representative", "Developer holding", "Religious or charitable",
    ]);
    expect(CHOICE_QUESTIONS.participant_basis.options.some((o) => o.id.includes("DIASPORA"))).toBe(false);
  });

  it("offers the script's property types, with House with shops instead of mixed use", () => {
    const labels = CHOICE_QUESTIONS.property_type.options.map((o) => o.label);
    expect(labels).toContain("House with shops");
    expect(labels).toContain("Short-Let");
    expect(labels.join(" ").toLowerCase()).not.toContain("mixed");
    expect(buildingUseFor("house_with_shops", ["home"])).toBe("MIXED_USE");
    expect(buildingUseFor("flat", ["home", "home"])).toBe("RESIDENTIAL");
    expect(buildingUseFor("shop", [])).toBe("COMMERCIAL");
    expect(unitUseFor("business", "store")).toBe("WAREHOUSE");
  });

  it("asks the LCDA from the LGA, with Not sure first", () => {
    expect(lcdaOptions(["Ojodu", "Onigbongbo"]).map((o) => o.label)).toEqual(["Not sure", "Ojodu", "Onigbongbo"]);
  });

  it("files units under the admin's kinds", () => {
    expect(propertyCategory("Flat / Apartment", null)).toBe("Flat");
    expect(propertyCategory("Room / Bedsit", null)).toBe("Room");
    expect(propertyCategory("Short-Let", null)).toBe("Short-let");
    expect(propertyCategory("Detached House", null)).toBe("House");
    expect(propertyCategory("5-bedroom house", null)).toBe("House");
    expect(propertyCategory("Store", "WAREHOUSE")).toBe("Warehouse");
  });

  it("keeps button questions within WhatsApp's title length", () => {
    for (const [key, q] of Object.entries(CHOICE_QUESTIONS)) {
      if (q.options.length <= 3) for (const o of q.options) expect(o.label.length, `${key}: ${o.label}`).toBeLessThanOrEqual(20);
      for (const o of q.options) expect(o.label.length, `${key}: ${o.label}`).toBeLessThanOrEqual(24);
    }
  });
});

describe("the legal documents", () => {
  it("are the signed-off versions, with their own content hashes", () => {
    expect(TERMS_OF_USE.version).toBe("MT-2026-003");
    expect(REALTY_MANDATE.version).toBe("RM-2026-002");
    expect(legalPlainText(TERMS_OF_USE)).toContain("No management fee");
    // The tenancy and letting Mandates are one document: the same accepted text.
    expect(legalPlainText(REALTY_MANDATE_LETTING)).toBe(legalPlainText(REALTY_MANDATE));
    expect(TERMS_OF_USE.privacy).toContain("Nigeria Data Protection Commission");
  });

  it("fill the script's placeholders and nothing else", () => {
    const t = fillLegal(TERMS_OF_USE, { "Files for the property": "the Property File for 2 Amodu Street" });
    expect(t.acceptLine).toBe("Kiataker's Terms of Use, version MT-2026-003. When you're ready, tap Accept and we'll create the Property File for 2 Amodu Street.");
    const m = fillLegal(REALTY_MANDATE, { "Tenant names": "Tenant A", "Unit label": "Flat 1", "Property address": "Example Street", "Basis label": "Individual Landlord" });
    expect(m.summary).toContain("for one tenancy: Tenant A at Flat 1, Example Street");
    expect(m.summary).toContain("Agency fees: none on this tenancy");
  });
});

describe("Kiana's instructions", () => {
  it("quote the documents' fees, never the old management fee", () => {
    expect(AGENT_SYSTEM_PROMPT).toContain("no management fee");
    expect(AGENT_SYSTEM_PROMPT).toContain("₦1,000 each");
    expect(AGENT_SYSTEM_PROMPT).not.toMatch(/management fee is 5%|5% of rent/);
  });

  it("start a new visitor at the first hello, and an account at the first property", () => {
    expect(onboardingGaps({ channel: "web" })[0]).toMatch(/P1\.01/);
    const gaps = onboardingGaps({ channel: "web", landlord: { displayName: "Ada", profile: { fullName: "Ada Obi", livesOutsideNigeria: false }, properties: [] } });
    expect(gaps.some((g) => /Part 2/.test(g))).toBe(true);
    expect(gaps.some((g) => /lives_outside_nigeria/.test(g))).toBe(false);
  });
});
