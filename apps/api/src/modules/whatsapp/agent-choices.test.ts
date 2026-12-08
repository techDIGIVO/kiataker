import { describe, it, expect } from "vitest";
import { CHOICE_QUESTIONS, buildingUseFor, choiceReplyId, matchTypedOption, parseChoiceReplyId, propertyTypeLabel } from "./agent-choices.js";
import { onboardingGaps } from "./agent.prompt.js";
import { propertyCategory } from "../admin/property-category.js";

describe("fixed-choice questions", () => {
  it("round-trips a tapped option's reply id and rejects unknown questions", () => {
    expect(parseChoiceReplyId(choiceReplyId("participant_basis", "PB_02_DIASPORA"))).toEqual({ key: "participant_basis", optionId: "PB_02_DIASPORA" });
    expect(parseChoiceReplyId("ch:made_up:x")).toBeNull();
    expect(parseChoiceReplyId("qr:Yes")).toBeNull();
  });

  it("accepts a typed answer only when it is one of the options", () => {
    const opts = CHOICE_QUESTIONS.occupancy.options;
    expect(matchTypedOption(opts, "vacant")?.id).toBe("vacant");
    expect(matchTypedOption(opts, "Partly occupied.")?.id).toBe("partly");
    expect(matchTypedOption(opts, "it's empty since June")).toBeUndefined();
  });

  it("never offers mixed use: shops and open spaces are named for what they are", () => {
    const labels = CHOICE_QUESTIONS.property_use.options.map((o) => o.label);
    expect(labels).toContain("Property with shop(s)");
    expect(labels).toContain("Property with an open space");
    expect(labels.join(" ").toLowerCase()).not.toContain("mixed");
    expect(buildingUseFor("flat", "with_shops")).toBe("MIXED_USE");
    expect(buildingUseFor("duplex", "homes")).toBe("RESIDENTIAL");
    expect(buildingUseFor("shop", undefined)).toBe("COMMERCIAL");
  });

  it("records the type the admin can sort by kind", () => {
    expect(propertyTypeLabel("duplex", "4")).toBe("4-bedroom duplex");
    expect(propertyTypeLabel("self_contain", "2")).toBe("Self-contain");
    expect(propertyCategory(propertyTypeLabel("duplex", "4"), null)).toBe("Duplex");
    expect(propertyCategory(propertyTypeLabel("mini_flat", undefined), null)).toBe("Flat");
    expect(propertyCategory(propertyTypeLabel("terrace", "3"), null)).toBe("Terrace");
    expect(propertyCategory(propertyTypeLabel("detached", "5"), null)).toBe("House");
    expect(propertyCategory(propertyTypeLabel("office", undefined), null)).toBe("Office");
  });

  it("fits WhatsApp: button questions have short titles, every list fits on one screen", () => {
    for (const [key, q] of Object.entries(CHOICE_QUESTIONS)) {
      if (q.options.length <= 3) for (const o of q.options) expect(o.label.length, `${key}: ${o.label}`).toBeLessThanOrEqual(20);
      // participant_basis has 11 options while the founder's list is pending; WhatsApp lists show 10.
      if (key !== "participant_basis") expect(q.options.length, key).toBeLessThanOrEqual(10);
    }
  });
});

describe("onboarding order with the Terms", () => {
  it("asks for the Terms of Use after 'add a property' and before the property itself", () => {
    const gaps = onboardingGaps({ channel: "web", termsAccepted: false, landlord: { displayName: "Ada", profile: { preferredName: "Ada" }, properties: [] } });
    const add = gaps.findIndex((g) => /add a property/.test(g));
    const terms = gaps.findIndex((g) => /Terms of Use/.test(g));
    const property = gaps.findIndex((g) => /that property in full/.test(g));
    expect(add).toBeLessThan(terms);
    expect(terms).toBeLessThan(property);
  });

  it("skips the Terms once accepted, and how they found us when a field link says so", () => {
    const gaps = onboardingGaps({ channel: "web", termsAccepted: true, landlord: { displayName: "Ada", profile: { preferredName: "Ada", acquisition: { lga: "Ojodu" } }, properties: [] } });
    expect(gaps.some((g) => /Terms of Use/.test(g))).toBe(false);
    expect(gaps.some((g) => /heard_about/.test(g))).toBe(false);
  });
});
