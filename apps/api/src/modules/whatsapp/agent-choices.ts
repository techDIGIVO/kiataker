/**
 * The fixed-choice questions the agent asks, with the options and wording of the Kiana brief
 * (Kiana: WhatsApp Assistant Brief, 9 December 2026; objective noted per question). Every scoping
 * question is a tap: the landlord picks one of these options and cannot type an answer, so every
 * record uses the same values. The options live here, not in the model's reply, and the answer is
 * recorded from the option tapped.
 */
import { LAGOS_LGAS } from "@kiataker/contracts";

export interface ChoiceOption {
  id: string;
  label: string;
  description?: string;
}

export interface ChoiceQuestion {
  /** The brief's question, used when the agent does not word it itself. */
  prompt: string;
  options: ChoiceOption[];
}

const opts = (rows: ([string, string] | [string, string, string])[]): ChoiceOption[] =>
  rows.map(([id, label, description]) => ({ id, label, ...(description ? { description } : {}) }));
const OTHER_FOLLOW_UP = "Something different. Our team will follow up.";
const YES_NO_NOT_SURE = opts([["yes", "Yes"], ["no", "No"], ["not_sure", "Not sure"]]);

export const OUTSIDE_LAGOS = "outside_lagos";
export const ANOTHER_LGA = "another_lga";

export const CHOICE_QUESTIONS = {
  // KO-SU-07: asked only when a step needs it (e.g. viewings while getting a tenant); never a basis.
  lives_outside_nigeria: { prompt: "Do you live outside Nigeria?", options: opts([["yes", "Yes"], ["no", "No"]]) },
  // KO-PR-03: the basis, in the brief's order. Ids are the PRD's PB codes.
  participant_basis: {
    prompt: "On what basis are you adding this property?",
    options: opts([
      ["PB_01_INDIVIDUAL_RESIDENTIAL", "Individual Landlord", "You are the landlord."],
      ["PB_11_CO_OWNED_JOINT", "Multiple Landlords", "Two or more people are each a landlord of this property."],
      ["PB_05_FAMILY", "Family Landlord", "You are a member of the family that is the landlord."],
      ["PB_04_CORPORATE", "Corporate Landlord", "You act for a company that is the landlord."],
      ["PB_06_ESTATE_PORTFOLIO", "Estate portfolio", "This property is one of several in an estate or portfolio you let."],
      ["PB_07_PROPERTY_MANAGEMENT_COMPANY", "Management company", "Property management company: you act for a landlord."],
      ["PB_08_AUTHORISED_REPRESENTATIVE", "Representative", "Authorised representative: you act for a landlord."],
      ["PB_09_DEVELOPER_HOLDING", "Developer holding", "You act for a developer that lets this property."],
      ["PB_10_RELIGIOUS_CHARITABLE_INSTITUTIONAL", "Religious or charitable", "Religious, charitable, institutional: you act for the organisation."],
    ]),
  },
  // KO-PR-03, Family Landlord
  family_acting_with: {
    prompt: "Who in the family do you act with or for?",
    options: opts([
      ["WHOLE_FAMILY", "The whole family"],
      ["PARENTS", "Parents"],
      ["SIBLINGS", "Brothers and sisters"],
      ["CHILDREN", "Children"],
      ["SPOUSE", "Spouse"],
      ["OTHER_RELATIVES", "Other relatives"],
      ["SEVERAL", "Several of these"],
    ]),
  },
  // KO-PR-03, Corporate, Developer, Religious or charitable
  acting_role: {
    prompt: "What's your role there?",
    options: opts([["DIRECTOR", "Director"], ["COMPANY_SECRETARY", "Company secretary"], ["TRUSTEE", "Trustee"], ["MANAGER", "Manager"], ["STAFF", "Staff member"], ["OTHER", "Other role"]]),
  },
  // KO-PR-06: the Lagos LGAs, with Outside Lagos last. When the address shows the likely LGA,
  // the question offers that LGA, Another LGA and Outside Lagos instead (see lgaOptions).
  lga: {
    prompt: "Which local government area (LGA) is the property in?",
    options: [...LAGOS_LGAS.map((l) => ({ id: l, label: l })), { id: OUTSIDE_LAGOS, label: "Outside Lagos" }],
  },
  // KO-PR-06: the LCDA options come from the LGA chosen (see lcdaOptions).
  lcda: { prompt: "Which local council development area (LCDA) is it in?", options: [] as ChoiceOption[] },
  // KO-PR-07: event mode only.
  estate_association: { prompt: "Is the property in an estate or on a street with a residents' or landlords' association?", options: YES_NO_NOT_SURE },
  cda_within: { prompt: "Is the property within the CDA?", options: YES_NO_NOT_SURE },
  // KO-TN-03: the building list, BLD codes. BLD-05 is not used.
  building_type: {
    prompt: "What kind of building is it?",
    options: opts([
      ["BLD-01", "Block of flats"],
      ["BLD-02", "Bungalow"],
      ["BLD-03", "Duplex", "Detached, semi-detached or terrace"],
      ["BLD-04", "Face-me-I-face-you", "Rooms along a shared corridor"],
      ["BLD-06", "House with shops", "Homes and shops in the same building"],
      ["BLD-07", "Shopping plaza"],
      ["BLD-08", "Office building"],
      ["BLD-09", "Warehouse"],
      ["BLD-99", "Other", OTHER_FOLLOW_UP],
    ]),
  },
  // KO-TN-03: a later unit at an address with buildings on record (options built per address).
  same_building: { prompt: "Is it in the same building?", options: [] as ChoiceOption[] },
  // KO-TN-04: only for House with shops and Other.
  unit_use: { prompt: "Is this unit used as a home or for business?", options: opts([["home", "Home"], ["business", "Business"]]) },
  // KO-TN-04: UT codes.
  unit_type_home: {
    prompt: "What is being let?",
    options: opts([
      ["UT-01", "Self contain", "One room with its own kitchen and toilet"],
      ["UT-02", "Room and parlour", "A bedroom and a sitting room"],
      ["UT-03", "Single room", "One room, no sitting room"],
      ["UT-04", "Mini flat", "One bedroom, sitting room, kitchen, toilet"],
      ["UT-05", "2-bedroom flat"],
      ["UT-06", "3-bedroom flat"],
      ["UT-07", "4+ bedroom flat"],
      ["UT-08", "Whole house", "The whole bungalow or duplex"],
      ["UT-09", "Boys' quarters", "A BQ, behind or beside the main house"],
      ["UT-10", "Short-let", "Furnished, let for short stays"],
      ["UT-99", "Other", OTHER_FOLLOW_UP],
    ]),
  },
  unit_type_business: {
    prompt: "What is being let?",
    options: opts([["UT-20", "Shop"], ["UT-21", "Office space"], ["UT-22", "Warehouse"], ["UT-99", "Other", OTHER_FOLLOW_UP]]),
  },
  // KO-TN-05: Face-me-I-face-you only.
  facilities: { prompt: "Are the kitchen and toilet private or shared?", options: opts([["BOTH_PRIVATE", "Both private"], ["BOTH_SHARED", "Both shared"], ["MIXED", "Mixed"]]) },
  // KO-TN-06, KO-FW-100: the route. Get a tenant is left out where the unit cannot be let.
  tenancy_route: {
    prompt: "Is a tenant already living in the unit, or have you agreed to let it to someone who hasn't moved in yet? Still looking for a tenant? Tap Get a tenant.",
    options: opts([["existing", "Already living there"], ["new", "Agreed, not moved in"], ["get_tenant", "Get a tenant"]]),
  },
  // KO-TN-06: one tenant or several sharing one rent, then how many.
  tenant_count: { prompt: "Is the unit let to one tenant, or to several sharing one rent? People who each pay their own rent need separate tenancies.", options: opts([["one", "One tenant"], ["several", "Several sharing"]]) },
  tenant_number: { prompt: "How many tenants share the rent?", options: [...["2", "3", "4", "5", "6"].map((n) => ({ id: n, label: n })), { id: "more", label: "More than 6" }] },
  // KO-TN-07, KO-FW-54: asked after every valid tenant WhatsApp number.
  whatsapp_consent: { prompt: "Has the tenant agreed to get tenancy messages from Kiataker on WhatsApp?", options: opts([["yes", "Yes, they agreed"], ["not_sure", "Not sure"]]) },
  // KO-TN-08: the length, then the start date (typed).
  tenancy_length: { prompt: "How long is the tenancy?", options: opts([["12", "1 year"], ["24", "2 years"], ["other", "Other"]]) },
  // KO-TN-08: a worked-out end date that has passed (tenant already living there).
  renewed: { prompt: "That end date has passed. Was the tenancy renewed after it?", options: opts([["renewed", "Renewed"], ["not_renewed", "Not renewed"], ["wrong_date", "Wrong date"]]) },
  // KO-FW-101, KO-FW-102: a start date that does not fit the route.
  route_switch: { prompt: "Shall I switch?", options: opts([["switch", "Switch"], ["keep", "Keep as is"]]) },
  // KO-TN-10: asked only when the typed rent leaves the period missing or unclear.
  rent_period: {
    prompt: "How often is the rent paid?",
    options: opts([["annual", "Yearly"], ["biannual", "Every 6 months"], ["quarterly", "Quarterly"], ["monthly", "Monthly"], ["weekly", "Weekly"]]),
  },
  // KO-TN-10, KO-FW-126: tenant already living there. The message leads with the rent as read.
  service_charge: { prompt: "Does your tenant pay a service charge?", options: opts([["yes", "Yes"], ["no", "No"], ["change_rent", "Change rent"]]) },
  // KO-TN-10, KO-FW-127: tenant agreed but not moved in yet.
  other_charges: {
    prompt: "Any other charges?",
    options: opts([["none", "None"], ["caution", "Caution fee"], ["service", "Service charge"], ["both", "Both"], ["change_rent", "Change rent"]]),
  },
  service_charge_frequency: {
    prompt: "How often is the service charge paid?",
    options: opts([["monthly", "Monthly"], ["quarterly", "Quarterly"], ["biannual", "Every 6 months"], ["annual", "Yearly"], ["one_off", "One-off"]]),
  },
  // KO-TN-11: tenant already living there, straight after the charges.
  agreement_copy: { prompt: "Do you have a copy of the tenancy agreement?", options: opts([["yes", "Yes"], ["no", "No agreement"]]) },
  // KO-TN-10: the notice period (Standard period for a new tenancy without an uploaded agreement).
  notice_period: {
    prompt: "What notice period does the tenancy agreement give?",
    options: opts([["1 week", "1 week"], ["2 weeks", "2 weeks"], ["1 month", "1 month"], ["3 months", "3 months"], ["6 months", "6 months"], ["not_stated", "Not stated"], ["standard", "Standard period"]]),
  },
  // KO-TN-09: tenant agreed but not moved in yet.
  guarantor: { prompt: "Do you want a guarantor?", options: opts([["yes", "Yes"], ["no", "No"]]) },
  agreement_route: {
    prompt: "Which tenancy agreement will you use?",
    options: opts([
      ["upload", "Upload agreement", "One you already have. Our team collects it"],
      ["standard_form", "Standard form", "Kiataker's free form, completed with your terms"],
      ["decide_later", "Decide later", "Choose before any document is prepared"],
    ]),
  },
  // KO-TN-23, KO-FW-113: the overdue rent decision.
  overdue_rent: { prompt: "What would you like to do?", options: opts([["confirm_payment", "Confirm payment"], ["issue_notice", "Issue a notice"], ["more_time", "Give more time"]]) },
  // KO-NA-03: the notice to issue (options are the counsel-approved notice templates).
  notice_type: { prompt: "Which notice?", options: [] as ChoiceOption[] },
  // KO-FW-62: before the landlord confirms a notice.
  notice_confirm: { prompt: "Shall we prepare it?", options: opts([["confirm", "Confirm"], ["not_now", "Not now"]]) },
  // TEN-22, KO-TN-22: the landlord's first decision after recording a tenant already living there.
  rent_position: { prompt: "Has the tenant paid rent for the current period?", options: opts([["PAID", "Paid in full"], ["PART", "Part paid"], ["UNPAID", "Not paid"]]) },
  // Getting a tenant: the Letting Instructions (KO-GT-03 to KO-GT-09), stored codes from the brief.
  ready_to_let: { prompt: "Is the unit ready to let as it is?", options: opts([["READY", "Ready as it is"], ["NEEDS_WORK", "Needs work"]]) },
  works_needed: {
    prompt: "What work does it need? Choose all that apply.",
    options: opts([
      ["CLEANING", "Cleaning"], ["PAINTING", "Painting"], ["GENERAL_REPAIRS", "General repairs"], ["PLUMBING", "Plumbing"], ["ELECTRICAL", "Electrical"],
      ["DOORS_WINDOWS_LOCKS", "Doors, windows or locks"], ["FITTINGS_FIXTURES", "Fittings and fixtures"], ["ROOF_CEILING", "Roof or ceiling"], ["OTHER", "Other", "Type what it is"], ["DONE", "Done", "That's all the work"],
    ]),
  },
  meter: { prompt: "Which electricity meter?", options: opts([["PREPAID", "Prepaid meter"], ["POSTPAID", "Postpaid meter"], ["NONE_ESTIMATED", "No meter", "Billed by estimate"], ["NOT_SURE", "Not sure"]]) },
  meter_shared: { prompt: "Meter shared with other units?", options: opts([["OWN", "Its own meter"], ["SHARED", "Shared meter"], ["NOT_SURE", "Not sure"]]) },
  bill_electricity: { prompt: "Any unpaid electricity bill?", options: opts([["NO", "No"], ["YES", "Yes"], ["NOT_SURE", "Not sure"]]) },
  bill_water: { prompt: "Any unpaid water bill?", options: opts([["NO", "No"], ["YES", "Yes"], ["NOT_SURE", "Not sure"]]) },
  bill_waste: { prompt: "Any unpaid waste bill?", options: opts([["NO", "No"], ["YES", "Yes"], ["NOT_SURE", "Not sure"]]) },
  bill_service: { prompt: "Any unpaid service charge?", options: opts([["NO", "No"], ["YES", "Yes"], ["NOT_SURE", "Not sure"]]) },
  letting_length: { prompt: "How long is the tenancy?", options: opts([["P6M", "6 months"], ["P1Y", "1 year"], ["P2Y", "2 years"], ["P3Y", "3 years"], ["P5Y", "5 years"]]) },
  permitted_use: {
    prompt: "What can the unit be used for?",
    options: opts([["RESIDENTIAL", "Home only"], ["RESIDENTIAL_OFFICE", "Home and office"], ["OFFICE", "Office"], ["SHOP", "Shop"], ["WAREHOUSE", "Warehouse"]]),
  },
  letting_frequency: { prompt: "How often is the rent paid?", options: opts([["yearly", "Yearly"], ["half_yearly", "Every 6 months"], ["quarterly", "Quarterly"], ["monthly", "Monthly"]]) },
  rent_negotiable: { prompt: "Is the rent negotiable?", options: opts([["yes", "Yes"], ["no", "No"]]) },
  caution_required: { prompt: "Caution fee required?", options: opts([["yes", "Yes"], ["no", "No"]]) },
  letting_service_charge: { prompt: "Does the new tenant pay a service charge?", options: opts([["yes", "Yes"], ["no", "No"]]) },
  letting_association: {
    prompt: "Is the property in an estate or on a street with a residents' or landlords' association? A new tenant may need to know its rules and levies.",
    options: opts([["YES", "Yes"], ["NO", "No"], ["NOT_SURE", "Not sure"]]),
  },
  letting_agreement: {
    prompt: "Which tenancy agreement?",
    options: opts([["UPLOAD", "Upload agreement", "One you already have. Our team collects it"], ["STANDARD", "Standard form", "Kiataker's free form, completed with your terms"]]),
  },
  door_opener: { prompt: "Who opens the door for viewings?", options: opts([["LANDLORD", "I will"], ["NOMINEE", "Someone else"]]) },
  viewing_days: { prompt: "Which days can visitors get in?", options: opts([["ANY_DAY", "Any day"], ["WEEKDAYS", "Weekdays only"], ["WEEKENDS", "Weekends only"], ["BY_ARRANGEMENT", "By arrangement"]]) },
  // KO-GT-04, KO-DB-05: works for a letting, while `layer.maintenance` is Off.
  works_done: { prompt: "Are the works done?", options: opts([["confirm", "Confirm"], ["not_yet", "Not yet"]]) },
} satisfies Record<string, ChoiceQuestion>;

export type FixedChoiceKey = keyof typeof CHOICE_QUESTIONS;
/** Choices whose options come from the landlord's records or a document, not a fixed list. */
export type SpecialChoiceKey = "terms" | "tenancy_mandate" | "letting_mandate" | "terms_update" | "mandate_update" | "which_property" | "which_unit" | "letting_unit";
export type ChoiceKey = FixedChoiceKey | SpecialChoiceKey;

export const CHOICE_KEYS = [...(Object.keys(CHOICE_QUESTIONS) as FixedChoiceKey[]), "terms", "tenancy_mandate", "letting_mandate", "terms_update", "mandate_update", "which_property", "which_unit", "letting_unit"] as const;
/** The acceptance screens: answered only on the screen, with Accept, Not now or I'm under 18. */
export const DOC_KEYS = ["terms", "tenancy_mandate", "letting_mandate", "terms_update", "mandate_update"];

/** Answers that belong to one property draft (cleared when it is created or a new one starts). */
export const PROPERTY_KEYS = ["participant_basis", "family_acting_with", "acting_role", "lga", "lcda", "estate_association", "cda_within", "property"];
/** Answers that belong to the unit being added while recording a tenancy. */
export const UNIT_KEYS = ["which_unit", "same_building", "building_type", "unit_use", "unit_type_home", "unit_type_business", "facilities", "unit"];
export const DECISION_KEYS = ["rent_position", "overdue_rent", "notice_confirm", "notice_type"];
export const TENANCY_KEYS = [
  ...UNIT_KEYS, "tenancy_route", "tenant_count", "tenant_number", "whatsapp_consent", "tenancy_length", "renewed", "route_switch", "rent_period",
  "service_charge", "other_charges", "service_charge_frequency", "agreement_copy", "notice_period", "guarantor", "agreement_route", "tenancy",
];
export const LETTING_KEYS = [
  ...UNIT_KEYS, "letting_unit", "ready_to_let", "works", "meter", "meter_shared", "bill_electricity", "bill_water", "bill_waste", "bill_service", "letting_length", "permitted_use",
  "letting_frequency", "rent_negotiable", "caution_required", "letting_service_charge", "service_charge_frequency", "letting_association", "letting_agreement", "door_opener", "viewing_days", "letting",
];

/** The uses a unit can be let for (KO-GT-03): home units, the one business use a business type fixes, all five in a House with shops. */
export function usesFor(unit: { use?: string; unitType?: string; buildingType?: string }): string[] {
  if (unit.buildingType === "BLD-06") return ["RESIDENTIAL", "RESIDENTIAL_OFFICE", "OFFICE", "SHOP", "WAREHOUSE"];
  if (unit.unitType === "UT-21") return ["OFFICE"];
  if (unit.unitType === "UT-20") return ["SHOP"];
  if (unit.unitType === "UT-22") return ["WAREHOUSE"];
  if (unit.use === "business") return ["OFFICE", "SHOP", "WAREHOUSE"];
  return ["RESIDENTIAL", "RESIDENTIAL_OFFICE"];
}

/** Home units: a building type that says the unit is a home (KO-TN-04). */
const HOME_BUILDINGS = new Set(["BLD-01", "BLD-02", "BLD-03", "BLD-04"]);
const BUSINESS_BUILDINGS = new Set(["BLD-07", "BLD-08", "BLD-09"]);

/** Whether a unit is a home or a business, from its building type; null when it must be asked. */
export function useFromBuilding(buildingType: string | undefined): "home" | "business" | null {
  if (!buildingType) return null;
  if (HOME_BUILDINGS.has(buildingType)) return "home";
  if (BUSINESS_BUILDINGS.has(buildingType)) return "business";
  return null;
}

/** Bedrooms as the unit type states them (KO-TN-04): a number, 0 for one room, or null when asked or not applicable. */
export function bedroomsFor(unitType: string | undefined): { bedrooms: number | null; ask: boolean } {
  switch (unitType) {
    case "UT-02":
    case "UT-04":
      return { bedrooms: 1, ask: false };
    case "UT-05":
      return { bedrooms: 2, ask: false };
    case "UT-06":
      return { bedrooms: 3, ask: false };
    case "UT-01":
    case "UT-03":
      return { bedrooms: 0, ask: false };
    case "UT-07":
    case "UT-08":
    case "UT-09":
      return { bedrooms: null, ask: true };
    default:
      return { bedrooms: null, ask: false };
  }
}

/** The internal unit use for a unit's answers. */
export function unitUseFor(use: string | undefined, type: string | undefined): "RESIDENTIAL" | "SHOP" | "OFFICE" | "WAREHOUSE" | "OTHER_BUSINESS" {
  if (use !== "business") return "RESIDENTIAL";
  if (type === "UT-20") return "SHOP";
  if (type === "UT-21") return "OFFICE";
  if (type === "UT-22") return "WAREHOUSE";
  return "OTHER_BUSINESS";
}

export function optionLabel(key: FixedChoiceKey, id: string | undefined): string | undefined {
  return (CHOICE_QUESTIONS[key].options as ChoiceOption[]).find((o) => o.id === id)?.label;
}

/** The LGA question: the likely LGA read from the address, Another LGA and Outside Lagos; or the full list. */
export function lgaOptions(suggested?: string): ChoiceOption[] {
  const lga = suggested && LAGOS_LGAS.find((l) => l.toLowerCase() === suggested.trim().toLowerCase());
  if (!lga) return CHOICE_QUESTIONS.lga.options;
  return [{ id: lga, label: lga }, { id: ANOTHER_LGA, label: "Another LGA" }, { id: OUTSIDE_LAGOS, label: "Outside Lagos" }];
}

/** The LCDAs to offer once the LGA is known: that LGA's LCDAs, then Not sure (KO-PR-06). */
export function lcdaOptions(lcdas: string[]): ChoiceOption[] {
  return [...lcdas.map((l) => ({ id: l, label: l })), { id: "not_sure", label: "Not sure" }];
}

/** A tapped option's reply id: "ch:<key>:<option id>". */
export function choiceReplyId(key: ChoiceKey, optionId: string): string {
  return `ch:${key}:${optionId}`;
}

export function parseChoiceReplyId(replyId: string | undefined): { key: ChoiceKey; optionId: string } | null {
  const m = /^ch:([a-z_]+):(.+)$/.exec(replyId ?? "");
  if (!m || !(CHOICE_KEYS as readonly string[]).includes(m[1]!)) return null;
  return { key: m[1] as ChoiceKey, optionId: m[2]! };
}

/**
 * Typed text never answers a tap question (KO-RUL-02), even when it matches an option. Kept for
 * the one exception the brief allows: none today, so nothing typed matches.
 */
export function matchTypedOption(_options: ChoiceOption[], _text: string): ChoiceOption | undefined {
  return undefined;
}
