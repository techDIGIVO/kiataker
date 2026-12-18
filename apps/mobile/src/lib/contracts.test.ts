/**
 * Contract-boundary tests: the shared @kiataker/contracts zod schemas the app
 * parses every API response through. Valid server shapes pass; malformed data
 * fails loud (so bad data never flows silently into the UI).
 */
import { MePropertySchema, MeTenancySchema, StatementSchema } from "@kiataker/contracts";

const validProperty = {
  id: "prop_1",
  reference: "KT-0001",
  address: "12 Offline Way, Lagos",
  use: "RESIDENTIAL",
  building: null,
  unit: null,
  isUnit: false,
  state: "MANAGED",
  tenancies: 2,
  overdue: 0,
};

describe("MePropertySchema", () => {
  it("parses a well-formed property", () => {
    expect(() => MePropertySchema.parse(validProperty)).not.toThrow();
  });
  it("rejects a missing required field", () => {
    const { address, ...missing } = validProperty;
    void address;
    expect(() => MePropertySchema.parse(missing)).toThrow();
  });
  it("rejects a wrong-typed field (tenancies must be a number)", () => {
    expect(() => MePropertySchema.parse({ ...validProperty, tenancies: "2" })).toThrow();
  });
});

describe("MeTenancySchema — nullable money/dates", () => {
  it("accepts nulls for optional-but-present fields", () => {
    expect(() =>
      MeTenancySchema.parse({
        id: "t1",
        property: "12 Offline Way",
        tenant: null,
        status: "ACTIVE",
        rentConfirmation: "not_confirmed",
        rentKobo: null,
        frequency: null,
        commencementDate: null,
        expiryDate: null,
      }),
    ).not.toThrow();
  });
  it("keeps kobo as a string (never a float)", () => {
    const t = MeTenancySchema.parse({
      id: "t1",
      property: "12 Offline Way",
      tenant: "Ada",
      status: "ACTIVE",
      rentConfirmation: "confirmed",
      rentKobo: "40000000",
      frequency: "monthly",
      commencementDate: "2026-01-01T00:00:00.000Z",
      expiryDate: "2026-12-31T00:00:00.000Z",
    });
    expect(typeof t.rentKobo).toBe("string");
  });
});

describe("StatementSchema", () => {
  it("rejects a statement whose totals are not kobo strings", () => {
    expect(() =>
      StatementSchema.parse({
        landlord: "Ada",
        generatedAt: "2026-12-01T00:00:00.000Z",
        totals: { properties: 1, tenancies: 1, chargedKobo: 40000000, collectedKobo: "0", feesKobo: "0", netToLandlordKobo: "0", outstandingKobo: "0" },
        tenancies: [],
      }),
    ).toThrow();
  });
});
