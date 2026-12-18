/** The property kinds the admin groups properties by (the Properties board's sub-tabs). */
export const PROPERTY_CATEGORIES = ["Flat", "Duplex", "Bungalow", "Terrace", "House", "Room", "Short-let", "Shop", "Office", "Warehouse", "Other"] as const;
export type PropertyCategory = (typeof PROPERTY_CATEGORIES)[number];

/**
 * A property's kind from the type the landlord gave ("3-bedroom flat", "4-bedroom detached
 * duplex") and, for a unit in a building, its unit use. A shop or office unit is a shop or office
 * even when the building is described as "block of flats with shops".
 */
export function propertyCategory(type: string | null, unitUse: string | null): PropertyCategory {
  if (unitUse === "SHOP") return "Shop";
  if (unitUse === "OFFICE") return "Office";
  if (unitUse === "WAREHOUSE") return "Warehouse";
  const t = (type ?? "").toLowerCase();
  if (/short[- ]?let/.test(t)) return "Short-let";
  if (/duplex/.test(t)) return "Duplex";
  if (/bungalow/.test(t)) return "Bungalow";
  if (/terrace/.test(t)) return "Terrace";
  if (/flat|apartment|studio|self[- ]?contain|mini[- ]?flat|penthouse/.test(t)) return "Flat";
  if (/(^|[^a-z])room|bedsit/.test(t)) return "Room"; // not "bedroom"
  if (/shop|store|kiosk|boutique/.test(t)) return "Shop";
  if (/office/.test(t)) return "Office";
  if (/warehouse|store/.test(t)) return "Warehouse";
  if (/house|detached|mansion|semi/.test(t)) return "House";
  if (unitUse === "RESIDENTIAL") return "Flat";
  return "Other";
}
