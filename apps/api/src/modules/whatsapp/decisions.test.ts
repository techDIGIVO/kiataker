import { describe, it, expect } from "vitest";
import { decisionsMessage, menuRows, nextSteps, type Decision, type RecordFacts } from "./decisions.service.js";

const facts = (f: Partial<RecordFacts> = {}): RecordFacts => ({
  addressFiles: 1, units: 1, unitsWithoutTenancy: 0, addressesWithoutUnit: 0, tenancies: 1, vacantUnits: 0,
  tenanciesWithoutCondition: 0, acceptances: 2, emailVerified: true, financialRecords: 0, ...f,
});
const rentPosition: Decision = { key: "rent_position:t1", kind: "RENT_POSITION", layer: "Tenancies", priority: "Important", due: new Date(), title: "Rent position for Flat 1", tenancyId: "t1" };

describe("the decisions message (KO-FW-105, KO-FW-106)", () => {
  it("counts by layer with the plural rule", () => {
    expect(decisionsMessage([rentPosition])).toBe("1 thing needs your decision: 1 in Tenancies.");
    expect(decisionsMessage([rentPosition, { ...rentPosition, key: "x" }])).toBe("2 things need your decision: 2 in Tenancies.");
    expect(decisionsMessage([rentPosition], true)).toBe("1 more needs your decision: 1 in Tenancies.");
  });
});

describe("the Menu (KO-DB-01)", () => {
  it("before any Property File: Properties, How it works and More services, never Dashboard", () => {
    expect(menuRows(facts({ addressFiles: 0, units: 0, tenancies: 0 }), [], {}).map((r) => r.title)).toEqual(["Properties", "How it works", "More services"]);
  });

  it("with a decision open: Dashboard and its layer, counted, in layer order, at most three rows", () => {
    const rows = menuRows(facts(), [rentPosition], { Properties: 5 });
    expect(rows.map((r) => r.title)).toEqual(["Dashboard", "Properties", "Tenancies", "More services"]);
    expect(rows[0]!.description).toBe("1 decision waiting");
    expect(rows[2]!.description).toBe("1 decision waiting");
  });

  it("never shows a switched-off layer", () => {
    const rows = menuRows(facts(), [], { Maintenance: 9 });
    expect(rows.some((r) => r.title === "Maintenance" || r.title === "Requests")).toBe(false);
    expect(rows.length).toBeLessThanOrEqual(4);
  });
});

describe("the next steps (KO-DB-07)", () => {
  it("follow the rule order, at most three", () => {
    expect(nextSteps(facts({ addressFiles: 0, units: 0, tenancies: 0 })).map((s) => s.label)).toEqual(["Add a property"]);
    const steps = nextSteps(facts({ addressesWithoutUnit: 1, tenanciesWithoutCondition: 1, vacantUnits: 1, emailVerified: false }));
    expect(steps.map((s) => s.label)).toEqual(["Record a tenancy", "Record condition", "Get a tenant"]);
    expect(steps[1]!.layer).toBe("Condition Checks");
  });
});
