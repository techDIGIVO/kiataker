import { describe, it, expect } from "vitest";
import { nextPeriod } from "./rent.service.js";

describe("rent periods", () => {
  it("steps weekly rent by 7 days", () => {
    expect(nextPeriod(new Date("2026-03-01T00:00:00Z"), "weekly").toISOString().slice(0, 10)).toBe("2026-03-08");
  });

  it("steps other rent by whole months", () => {
    expect(nextPeriod(new Date("2026-03-01T00:00:00Z"), "monthly").toISOString().slice(0, 10)).toBe("2026-04-01");
    expect(nextPeriod(new Date("2026-03-01T00:00:00Z"), "biannual").toISOString().slice(0, 10)).toBe("2026-09-01");
    expect(nextPeriod(new Date("2026-03-01T00:00:00Z"), "annual").toISOString().slice(0, 10)).toBe("2027-03-01");
  });
});
