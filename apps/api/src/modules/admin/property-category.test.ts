import { describe, it, expect } from "vitest";
import { propertyCategory } from "./property-category.js";

describe("propertyCategory", () => {
  it("reads the type the landlord gave", () => {
    expect(propertyCategory("3-bedroom flat", null)).toBe("Flat");
    expect(propertyCategory("4-bedroom detached duplex", null)).toBe("Duplex");
    expect(propertyCategory("Bungalow", null)).toBe("Bungalow");
    expect(propertyCategory("terraced house", null)).toBe("Terrace");
    expect(propertyCategory("self contain", null)).toBe("Flat");
    expect(propertyCategory("detached house", null)).toBe("House");
    expect(propertyCategory(null, null)).toBe("Other");
  });

  it("puts a shop or office unit in its own kind, whatever the building is called", () => {
    expect(propertyCategory("block of flats with shops", "SHOP")).toBe("Shop");
    expect(propertyCategory("block of flats with shops", "RESIDENTIAL")).toBe("Flat");
    expect(propertyCategory("office complex", "OFFICE")).toBe("Office");
    expect(propertyCategory(null, "RESIDENTIAL")).toBe("Flat");
  });
});
