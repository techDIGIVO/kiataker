/**
 * The fixed-choice questions the agent asks, with the options and wording of the onboarding script
 * (Kiana_WhatsApp_Onboarding_Script, steps noted per question). Every scoping question is a tap:
 * the landlord picks one of these options and cannot type an answer, so every record uses the
 * same values. The options live here, not in the model's reply, and the answer is recorded from
 * the option tapped.
 */
import { LAGOS_LCDAS, LAGOS_LGAS } from "@kiataker/contracts";

export interface ChoiceOption {
  id: string;
  label: string;
  description?: string;
}

export interface ChoiceQuestion {
  /** The script's question, used when the agent does not word it itself. */
  prompt: string;
  options: ChoiceOption[];
  /** Where the answer is kept: the property or unit being added, the tenancy, the letting request, or the landlord's profile. */
  scope: "property" | "unit" | "letting" | "tenancy" | "landlord";
}

const opts = (rows: ([string, string] | [string, string, string])[]): ChoiceOption[] =>
  rows.map(([id, label, description]) => ({ id, label, ...(description ? { description } : {}) }));
const OTHER_FOLLOW_UP = "Something different. Our team will follow up.";

export const CHOICE_QUESTIONS = {
  // P1.07: never a Participant Basis.
  lives_outside_nigeria: { prompt: "Do you live outside Nigeria?", scope: "landlord", options: opts([["yes", "Yes"], ["no", "No"]]) },
  // P2.02 Participant Basis, in the script's order. Ids are the PRD's PB codes.
  participant_basis: {
    prompt: "On what basis are you adding this property?",
    scope: "property",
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
  // P2.06
  family_acting_with: {
    prompt: "Who in the family are you acting with or for?",
    scope: "property",
    options: opts([
      ["WHOLE_FAMILY", "The whole family", "All the family members together"],
      ["PARENTS", "Parents", "Your parents"],
      ["SIBLINGS", "Brothers and sisters", "Your siblings"],
      ["CHILDREN", "Children", "Your children"],
      ["SPOUSE", "Spouse", "Your spouse"],
      ["OTHER_RELATIVES", "Other relatives", "Aunts, uncles, cousins or others"],
      ["SEVERAL", "Several of these", "More than one group in the family"],
    ]),
  },
  // P2.11
  acting_role: {
    prompt: "What's your role there?",
    scope: "property",
    options: opts([["DIRECTOR", "Director"], ["COMPANY_SECRETARY", "Company secretary"], ["TRUSTEE", "Trustee"], ["MANAGER", "Manager"], ["STAFF", "Staff member"], ["OTHER", "Other role"]]),
  },
  // P2.14
  basis_document: { prompt: "Do you have a document showing you can act for this property? It's optional.", scope: "property", options: opts([["have_one", "I have one"], ["later", "Later"]]) },
  // P2.20 to P2.23
  state: { prompt: "Which state is the property in?", scope: "property", options: opts([["lagos", "Lagos"], ["other", "Another state"]]) },
  lga: { prompt: "Which local government area (LGA) is it in?", scope: "property", options: LAGOS_LGAS.map((l) => ({ id: l, label: l })) },
  // The LCDA options depend on the LGA chosen (see lcdaOptions); this list is every LCDA.
  lcda: { prompt: "Which local council development area (LCDA) is it in?", scope: "property", options: LAGOS_LCDAS.map((l) => ({ id: l, label: l })) },
  // P2.27
  estate_association: { prompt: "Is the property in an estate with a residents' or estate association?", scope: "property", options: opts([["yes", "Yes"], ["no", "No"], ["not_sure", "Not sure"]]) },
  // P2.30
  property_type: {
    prompt: "What type of property is it?",
    scope: "property",
    options: opts([
      ["flat", "Flat / Apartment"],
      ["bungalow", "Bungalow"],
      ["duplex", "Duplex"],
      ["terrace", "Terrace"],
      ["detached", "Detached House"],
      ["room", "Room / Bedsit"],
      ["shared_house", "Shared House"],
      ["office", "Office"],
      ["shop", "Shop"],
      ["warehouse", "Warehouse"],
      ["house_with_shops", "House with shops", "A property with rental apartments and shops"],
      ["short_let", "Short-Let"],
      ["other", "Other", OTHER_FOLLOW_UP],
    ]),
  },
  // P2.40, P2.41
  units_layout: { prompt: "Is it one unit, or several units let separately?", scope: "property", options: opts([["one", "One unit"], ["several", "Several units"]]) },
  unit_count: {
    prompt: "How many units are let separately?",
    scope: "property",
    options: [...["2", "3", "4", "5", "6", "7", "8", "9"].map((n) => ({ id: n, label: n })), { id: "10_plus", label: "10 or more" }],
  },
  // P2.44 to P2.47, asked for each unit.
  unit_use: { prompt: "Is this unit used as a home or for business?", scope: "unit", options: opts([["home", "Home"], ["business", "Business"]]) },
  unit_type_home: {
    prompt: "What type of unit is it?",
    scope: "unit",
    options: opts([["flat", "Flat"], ["room", "Room"], ["house", "House", "A house let on its own, such as a duplex"], ["other", "Other", OTHER_FOLLOW_UP]]),
  },
  unit_type_business: {
    prompt: "What type of unit is it?",
    scope: "unit",
    options: opts([["shop", "Shop"], ["office", "Office"], ["store", "Store"], ["other", "Other", OTHER_FOLLOW_UP]]),
  },
  unit_occupancy: { prompt: "Is it occupied or vacant right now?", scope: "unit", options: opts([["occupied", "Occupied"], ["vacant", "Vacant"]]) },
  // P3.03, P3.30, P3.37
  tenancy_route: { prompt: "Is your tenant already living there, or moving in?", scope: "tenancy", options: opts([["existing", "Already living there"], ["moving_in", "Moving in"]]) },
  rent_frequency: {
    prompt: "How often is the rent paid?",
    scope: "tenancy",
    options: opts([["annual", "Yearly"], ["biannual", "Every 6 months"], ["quarterly", "Quarterly"], ["monthly", "Monthly"]]),
  },
  notice_period: {
    prompt: "What notice period does the tenancy agreement give?",
    scope: "tenancy",
    options: opts([["1 week", "1 week"], ["2 weeks", "2 weeks"], ["1 month", "1 month"], ["3 months", "3 months"], ["6 months", "6 months"], ["not_stated", "Not stated", "We'll use the standard period for this kind of tenancy"]]),
  },
  // Letting (interim, until the full G1 Letting Instructions are built).
  letting_availability: { prompt: "When will the unit be ready for a new tenant?", scope: "letting", options: opts([["now", "It is vacant now"], ["within_1m", "Within a month"], ["within_3m", "In 1 to 3 months"]]) },
  tenant_preference: { prompt: "What kind of tenant would you prefer?", scope: "letting", options: opts([["family", "A family"], ["single", "A single person"], ["company", "A company"], ["any", "No preference"]]) },
  // P6.01: asked once, at a random moment after a finished action.
  heard_about: {
    prompt: "How did you first hear about Kiataker?",
    scope: "landlord",
    options: opts([
      ["CDC", "CDC meeting", "A Community Development Committee meeting"],
      ["CDA", "CDA meeting", "A Community Development Association meeting"],
      ["KIATAKER_EVENT", "Kiataker event", "An event run by Kiataker"],
      ["ONLINE", "Online", "Social media, a search or a website"],
      ["ANOTHER_LANDLORD", "Another landlord", "A landlord who uses Kiataker"],
      ["FRIEND_OR_FAMILY", "Friend or family"],
      ["OTHER", "Other"],
      ["SKIP", "Skip", "I'd rather not say"],
    ]),
  },
  // P6.04
  heard_about_area: {
    prompt: "Which local government (LG or LCDA) was it in?",
    scope: "landlord",
    options: [...[...LAGOS_LGAS, ...LAGOS_LCDAS].sort((a, b) => a.localeCompare(b)).map((l) => ({ id: l, label: l })), { id: "not_sure", label: "Not sure" }],
  },
} satisfies Record<string, ChoiceQuestion>;

export type FixedChoiceKey = keyof typeof CHOICE_QUESTIONS;
/** Choices whose options come from the landlord's records or a document, not a fixed list. */
export type SpecialChoiceKey = "terms" | "tenancy_mandate" | "letting_mandate" | "which_property";
export type ChoiceKey = FixedChoiceKey | SpecialChoiceKey;

export const CHOICE_KEYS = [...(Object.keys(CHOICE_QUESTIONS) as FixedChoiceKey[]), "terms", "tenancy_mandate", "letting_mandate", "which_property"] as const;

/** Answers that belong to one property draft (cleared when it is created or a new one starts). */
export const PROPERTY_KEYS = ["participant_basis", "family_acting_with", "acting_role", "basis_document", "state", "lga", "lcda", "estate_association", "property_type", "units_layout", "unit_count", "units", "property"];
/** Answers that belong to the unit being described; save_unit moves them into the units list. */
export const UNIT_KEYS = ["unit_use", "unit_type_home", "unit_type_business", "unit_occupancy"];
export const TENANCY_KEYS = ["tenancy_route", "rent_frequency", "notice_period", "tenancy"];
export const LETTING_KEYS = ["which_property", "letting_availability", "tenant_preference", "asking_rent", "letting_notes"];

/** Business premises: their units are business units. */
export const COMMERCIAL_TYPES = new Set(["office", "shop", "warehouse"]);

/** The building use the property type and its units stand for (internal; landlords never see "mixed use"). */
export function buildingUseFor(type: string, unitUses: string[]): "RESIDENTIAL" | "COMMERCIAL" | "MIXED_USE" {
  if (type === "house_with_shops") return "MIXED_USE";
  const home = unitUses.includes("home");
  const business = unitUses.includes("business");
  if (home && business) return "MIXED_USE";
  if (business || (!home && COMMERCIAL_TYPES.has(type))) return "COMMERCIAL";
  return "RESIDENTIAL";
}

/** The internal unit use for a unit's answers. */
export function unitUseFor(use: string | undefined, type: string | undefined): "RESIDENTIAL" | "SHOP" | "OFFICE" | "WAREHOUSE" | "OTHER_BUSINESS" {
  if (use !== "business") return "RESIDENTIAL";
  if (type === "shop") return "SHOP";
  if (type === "office") return "OFFICE";
  if (type === "store") return "WAREHOUSE";
  return "OTHER_BUSINESS";
}

export function optionLabel(key: FixedChoiceKey, id: string | undefined): string | undefined {
  return CHOICE_QUESTIONS[key].options.find((o) => o.id === id)?.label;
}

/** The LCDAs to offer once the LGA is known: "Not sure" first (P2.23), then that LGA's LCDAs. */
export function lcdaOptions(lcdas: string[]): ChoiceOption[] {
  return [{ id: "not_sure", label: "Not sure", description: "That's fine, we can leave it for now" }, ...lcdas.map((l) => ({ id: l, label: l }))];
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

/** Match a typed answer to an option (WhatsApp users may type the option instead of tapping it). */
export function matchTypedOption(options: ChoiceOption[], text: string): ChoiceOption | undefined {
  const t = text.trim().toLowerCase().replace(/[.!]+$/, "");
  if (!t) return undefined;
  return options.find((o) => o.label.toLowerCase() === t || o.id.toLowerCase() === t);
}
