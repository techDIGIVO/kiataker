import { describe, it, expect } from "vitest";
import { REALTY_MANDATE, REALTY_MANDATE_LETTING, TERMS_OF_USE, fillLegal, legalPlainText } from "@kiataker/contracts";
import { CHOICE_QUESTIONS, type ChoiceOption, bedroomsFor, choiceReplyId, lcdaOptions, lgaOptions, matchTypedOption, parseChoiceReplyId, unitUseFor, useFromBuilding, usesFor } from "./agent-choices.js";
import { AGENT_SYSTEM_PROMPT, onboardingGaps } from "./agent.prompt.js";
import { propertyCategory } from "../admin/property-category.js";

describe("fixed-choice questions (Kiana brief)", () => {
  it("round-trips a tapped option's reply id and rejects unknown questions", () => {
    expect(parseChoiceReplyId(choiceReplyId("participant_basis", "PB_05_FAMILY"))).toEqual({ key: "participant_basis", optionId: "PB_05_FAMILY" });
    expect(parseChoiceReplyId("ch:made_up:x")).toBeNull();
    expect(parseChoiceReplyId("qr:Yes")).toBeNull();
  });

  it("never lets typed text answer a tap question, even an exact option (KO-RUL-02)", () => {
    expect(matchTypedOption(CHOICE_QUESTIONS.agreement_copy.options, "Yes")).toBeUndefined();
  });

  it("offers the nine bases, in order, and never 'lives abroad' as a basis", () => {
    expect(CHOICE_QUESTIONS.participant_basis.options.map((o) => o.label)).toEqual([
      "Individual Landlord", "Multiple Landlords", "Family Landlord", "Corporate Landlord", "Estate portfolio",
      "Management company", "Representative", "Developer holding", "Religious or charitable",
    ]);
    expect(CHOICE_QUESTIONS.participant_basis.options.some((o) => o.id.includes("DIASPORA"))).toBe(false);
  });

  it("asks no State, ends the LGA list with Outside Lagos, and offers the LGA read from the address", () => {
    expect("state" in CHOICE_QUESTIONS).toBe(false);
    expect(CHOICE_QUESTIONS.lga.options.at(-1)?.label).toBe("Outside Lagos");
    expect(lgaOptions("ikeja").map((o) => o.label)).toEqual(["Ikeja", "Another LGA", "Outside Lagos"]);
    expect(lgaOptions("Nowhere").length).toBe(CHOICE_QUESTIONS.lga.options.length);
    expect(lcdaOptions(["Ojodu", "Onigbongbo"]).map((o) => o.label)).toEqual(["Ojodu", "Onigbongbo", "Not sure"]);
  });

  it("uses the building list (no Mixed use, no BLD-05) and reads home or business from it", () => {
    const labels = CHOICE_QUESTIONS.building_type.options.map((o) => o.label);
    expect(labels).toEqual(["Block of flats", "Bungalow", "Duplex", "Face-me-I-face-you", "House with shops", "Shopping plaza", "Office building", "Warehouse", "Other"]);
    expect(CHOICE_QUESTIONS.building_type.options.some((o) => o.id === "BLD-05")).toBe(false);
    expect(useFromBuilding("BLD-01")).toBe("home");
    expect(useFromBuilding("BLD-08")).toBe("business");
    expect(useFromBuilding("BLD-06")).toBeNull();
    expect(unitUseFor("business", "UT-22")).toBe("WAREHOUSE");
  });

  it("saves bedrooms from the unit type and asks only for the three that don't state them", () => {
    expect(bedroomsFor("UT-05")).toEqual({ bedrooms: 2, ask: false });
    expect(bedroomsFor("UT-04")).toEqual({ bedrooms: 1, ask: false });
    expect(bedroomsFor("UT-08").ask).toBe(true);
    expect(bedroomsFor("UT-20")).toEqual({ bedrooms: null, ask: false });
  });

  it("never shows Moving in, and the route buttons fit WhatsApp", () => {
    const route = CHOICE_QUESTIONS.tenancy_route.options.map((o) => o.label);
    expect(route).toEqual(["Already living there", "Agreed, not moved in", "Get a tenant"]);
    expect(route.join(" ")).not.toMatch(/moving in|yet to move/i);
  });

  it("offers only the permitted uses that fit the unit (KO-GT-03)", () => {
    expect(usesFor({ use: "home", unitType: "UT-05", buildingType: "BLD-01" })).toEqual(["RESIDENTIAL", "RESIDENTIAL_OFFICE"]);
    expect(usesFor({ use: "business", unitType: "UT-20", buildingType: "BLD-07" })).toEqual(["SHOP"]);
    expect(usesFor({ use: "home", unitType: "UT-05", buildingType: "BLD-06" })).toHaveLength(5);
  });

  it("files units under the admin's kinds", () => {
    expect(propertyCategory("Flat / Apartment", null)).toBe("Flat");
    expect(propertyCategory("Room / Bedsit", null)).toBe("Room");
    expect(propertyCategory("Short-Let", null)).toBe("Short-let");
    expect(propertyCategory("5-bedroom house", null)).toBe("House");
  });

  it("keeps every option within WhatsApp's title length", () => {
    for (const [key, q] of Object.entries(CHOICE_QUESTIONS)) {
      for (const o of q.options) expect(o.label.length, `${key}: ${o.label}`).toBeLessThanOrEqual(24);
      for (const o of q.options as ChoiceOption[]) if (o.description) expect(o.description.length, `${key}: ${o.description}`).toBeLessThanOrEqual(72);
    }
  });
});

describe("the legal documents", () => {
  it("are the 9 December versions, with their own content hashes", () => {
    expect(TERMS_OF_USE.version).toBe("MT-2026-003");
    expect(REALTY_MANDATE.version).toBe("RM-2026-002");
    expect(legalPlainText(TERMS_OF_USE)).toContain("5% of the rent");
    expect(legalPlainText(TERMS_OF_USE)).not.toContain("10% of the rent");
    expect(legalPlainText(REALTY_MANDATE)).toContain("ACCEPTANCE RECORD");
    // The tenancy and letting Mandates are one document: the same accepted text.
    expect(legalPlainText(REALTY_MANDATE_LETTING)).toBe(legalPlainText(REALTY_MANDATE));
    expect(TERMS_OF_USE.privacy).toContain("Nigeria Data Protection Commission");
  });

  it("fill the fixed words (KO-FW-26, KO-FW-29) and drop an empty variant line", () => {
    const t = fillLegal(TERMS_OF_USE, { "Property address": "2 Amodu Street, Agege", "Payment line": "Rent goes straight to your account. We record each payment.", "Accepting for": "" });
    expect(t.acceptLine).toBe("Kiataker's Terms of Use, version MT-2026-003. When you're ready, tap Accept and we'll create the Property File for 2 Amodu Street, Agege.");
    expect(t.summary).toContain("You add its units when you record a tenancy or get a tenant.");
    expect(t.summary).not.toMatch(/\[|\n{3}/);
  });

  it("state 5% Agency fees in the Mandate summary", () => {
    expect(REALTY_MANDATE.summary).toContain("(5% of the rent)");
    expect(REALTY_MANDATE_LETTING.summary).toContain("Agency fees of 5% of the rent");
  });
});

describe("Kiana's instructions", () => {
  it("quote the documents' fees and never the old figures", () => {
    expect(AGENT_SYSTEM_PROMPT).toContain("no management fee");
    expect(AGENT_SYSTEM_PROMPT).toContain("Agency fees (5% of the rent)");
    expect(AGENT_SYSTEM_PROMPT).not.toMatch(/10% of the rent|5% management/);
  });

  it("never offer a person, name the Action Centre or ask how they heard (copy lint, KO-RUL-17, KO-RUL-19)", () => {
    const sent = AGENT_SYSTEM_PROMPT.split("\n").filter((l) => !/^- Never|never say|Never offer|Never ask how/i.test(l.trim()));
    expect(sent.join("\n")).not.toMatch(/talk to our team|live chat|customer care/i);
    expect(AGENT_SYSTEM_PROMPT).not.toMatch(/How did you (first )?hear/);
  });

  it("speak warmly, keeping only the legal, safety and money lines word for word", () => {
    expect(AGENT_SYSTEM_PROMPT).not.toMatch(/under 12 words|No filler|in the short style/);
    expect(AGENT_SYSTEM_PROMPT).toContain("## Words that stay exact");
    expect(AGENT_SYSTEM_PROMPT).toMatch(/how they'd like to be addressed/);
    expect(onboardingGaps({ channel: "web" })[0]).toMatch(/how they would like to be addressed/);
    const named = onboardingGaps({ channel: "web", landlord: { displayName: "Chief Ade", profile: { preferredName: "Chief Ade" }, properties: [] } });
    expect(named.some((g) => /how they would like to be addressed/.test(g))).toBe(false);
    expect(named.some((g) => /Add a property: the privacy line/.test(g))).toBe(true);
  });

  it("start a new visitor at the first hello, and an account at its first property", () => {
    expect(onboardingGaps({ channel: "web" })[0]).toMatch(/KO-FW-01/);
    const gaps = onboardingGaps({ channel: "web", landlord: { displayName: "Ada", profile: { fullName: "Ada Obi" }, properties: [] } });
    expect(gaps.some((g) => /first property/.test(g))).toBe(true);
    expect(gaps.some((g) => /outside Nigeria/.test(g))).toBe(false);
  });
});
