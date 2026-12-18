import { tones, statusTone, lightColors, darkColors } from "./tokens";

describe("statusTone — record/action status → semantic tone", () => {
  it("maps settled/positive states to ok", () => {
    for (const s of ["PAID", "SIGNED", "MANAGED", "ACTIVE", "RENEWED", "COMPLETED", "PASSED", "CONFIRMED"]) {
      expect(statusTone(s)).toBe("ok");
    }
  });
  it("maps failure states to danger", () => {
    for (const s of ["OVERDUE", "FAILED", "FLAGGED", "FORFEIT", "ESCALATED"]) {
      expect(statusTone(s)).toBe("danger");
    }
  });
  it("maps pending/attention states to warn", () => {
    for (const s of ["DUE", "PENDING", "AWAITING", "IN_REVIEW", "URGENT"]) {
      expect(statusTone(s)).toBe("warn");
    }
  });
  it("maps in-flight states to info", () => {
    for (const s of ["DISPUTED", "SERVED", "SENT", "IN_PROGRESS", "ACKNOWLEDGED"]) {
      expect(statusTone(s)).toBe("info");
    }
  });
  it("is case-insensitive", () => {
    expect(statusTone("paid")).toBe("ok");
    expect(statusTone("overdue")).toBe("danger");
  });
  it("falls back to muted for unknown status", () => {
    expect(statusTone("WHATEVER")).toBe("muted");
    expect(statusTone("")).toBe("muted");
  });
});

describe("tones — tone → fg/bg for the active palette", () => {
  it("resolves all five tones against light and dark palettes", () => {
    for (const palette of [lightColors, darkColors]) {
      const t = tones(palette);
      for (const name of ["ok", "warn", "danger", "info", "muted"] as const) {
        expect(t[name]).toBeDefined();
        expect(typeof t[name].fg).toBe("string");
        expect(typeof t[name].bg).toBe("string");
        expect(t[name].fg).toMatch(/^#|rgb/);
      }
    }
  });
});
