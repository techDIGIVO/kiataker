/**
 * The fixed-choice questions the agent asks. For scoping questions the landlord picks one of these
 * options and cannot type an answer, so every record uses the same values. The options live here,
 * not in the model's reply, and the answer is recorded from the option tapped.
 */

export interface ChoiceOption {
  id: string;
  label: string;
}

export interface ChoiceQuestion {
  /** The question, used when the agent does not word it itself. */
  prompt: string;
  options: ChoiceOption[];
  /** Where the answer is kept: on the property being added, the letting request, the tenancy, or the landlord's profile. */
  scope: "property" | "letting" | "tenancy" | "landlord";
}

const opts = (pairs: [string, string][]): ChoiceOption[] => pairs.map(([id, label]) => ({ id, label }));

export const CHOICE_QUESTIONS = {
  property_type: {
    prompt: "What type of property is it?",
    scope: "property",
    options: opts([
      ["flat", "Flat"],
      ["self_contain", "Self-contain"],
      ["mini_flat", "Mini flat"],
      ["bungalow", "Bungalow"],
      ["duplex", "Duplex"],
      ["terrace", "Terrace house"],
      ["detached", "Detached house"],
      ["shop", "Shop"],
      ["office", "Office or warehouse"],
      ["other", "Other"],
    ]),
  },
  bedrooms: {
    prompt: "How many bedrooms does it have?",
    scope: "property",
    options: opts([["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5 or more"]]),
  },
  property_use: {
    prompt: "Is the property only for living in, or does it also have shops or an open space?",
    scope: "property",
    options: opts([
      ["homes", "Homes only"],
      ["with_shops", "Property with shop(s)"],
      ["open_space", "Property with an open space"],
      ["business", "Business use only"],
    ]),
  },
  occupancy: {
    prompt: "Is the property occupied or vacant right now?",
    scope: "property",
    options: opts([["occupied", "Occupied"], ["vacant", "Vacant"], ["partly", "Partly occupied"]]),
  },
  // Participant Basis (PRD §4.1). Provisional wording until the founder's list is confirmed.
  participant_basis: {
    prompt: "On what basis are you adding this property?",
    scope: "property",
    options: opts([
      ["PB_01_INDIVIDUAL_RESIDENTIAL", "I own it personally"],
      ["PB_02_DIASPORA", "I own it, I live abroad"],
      ["PB_03_COMMERCIAL", "My commercial property"],
      ["PB_04_CORPORATE", "For a company"],
      ["PB_05_FAMILY", "Family property"],
      ["PB_06_ESTATE_PORTFOLIO", "Estate portfolio"],
      ["PB_07_PROPERTY_MANAGEMENT_COMPANY", "As a property manager"],
      ["PB_08_AUTHORISED_REPRESENTATIVE", "Acting for the owner"],
      ["PB_09_DEVELOPER_HOLDING", "Developer holding"],
      ["PB_10_RELIGIOUS_CHARITABLE_INSTITUTIONAL", "Religious or charitable"],
      ["PB_11_CO_OWNED_JOINT", "Co-owned or joint"],
    ]),
  },
  residence: {
    prompt: "Do you live in Nigeria or abroad?",
    scope: "landlord",
    options: opts([["nigeria", "I live in Nigeria"], ["diaspora", "I live abroad"]]),
  },
  heard_about: {
    prompt: "How did you find out about Kiataker?",
    scope: "landlord",
    options: opts([
      ["cdc", "CDC"],
      ["cda", "CDA"],
      ["agent", "A Kiataker agent"],
      ["event", "An event or seminar"],
      ["online", "Online or social media"],
      ["referral", "Friend or family"],
      ["other", "Other"],
    ]),
  },
  rent_frequency: {
    prompt: "How often is the rent paid?",
    scope: "tenancy",
    options: opts([["annual", "Yearly"], ["biannual", "Every 6 months"], ["quarterly", "Quarterly"], ["monthly", "Monthly"]]),
  },
  letting_availability: {
    prompt: "When will the property be ready for a new tenant?",
    scope: "letting",
    options: opts([["now", "It is vacant now"], ["within_1m", "Within a month"], ["within_3m", "In 1 to 3 months"]]),
  },
  tenant_preference: {
    prompt: "What kind of tenant would you prefer?",
    scope: "letting",
    options: opts([["family", "A family"], ["single", "A single person"], ["company", "A company"], ["any", "No preference"]]),
  },
} satisfies Record<string, ChoiceQuestion>;

export type FixedChoiceKey = keyof typeof CHOICE_QUESTIONS;
/** Choices whose options come from the landlord's records or a document, not a fixed list. */
export type SpecialChoiceKey = "terms" | "which_property" | "letting_mandate";
export type ChoiceKey = FixedChoiceKey | SpecialChoiceKey;

export const CHOICE_KEYS = [...(Object.keys(CHOICE_QUESTIONS) as FixedChoiceKey[]), "terms", "which_property", "letting_mandate"] as const;

/** Property types that are business premises: their use is commercial, so the use question is skipped. */
export const COMMERCIAL_TYPES = new Set(["shop", "office"]);
/** Property types that are homes with a bedroom count worth asking. */
export const BEDROOM_TYPES = new Set(["flat", "bungalow", "duplex", "terrace", "detached"]);

/** The building use the property-use answer stands for. Shops and open spaces make a mixed-use building. */
export function buildingUseFor(type: string, use: string | undefined): "RESIDENTIAL" | "COMMERCIAL" | "MIXED_USE" {
  if (COMMERCIAL_TYPES.has(type)) return "COMMERCIAL";
  if (use === "business") return "COMMERCIAL";
  if (use === "with_shops" || use === "open_space") return "MIXED_USE";
  return "RESIDENTIAL";
}

/** The type as recorded on the Property File, e.g. "3-bedroom duplex" or "Self-contain". */
export function propertyTypeLabel(type: string, bedrooms: string | undefined): string {
  const label = optionLabel("property_type", type) ?? type;
  if (bedrooms && BEDROOM_TYPES.has(type)) return `${bedrooms === "5" ? "5+" : bedrooms}-bedroom ${label.toLowerCase()}`;
  return label;
}

export function optionLabel(key: FixedChoiceKey, id: string | undefined): string | undefined {
  return CHOICE_QUESTIONS[key].options.find((o) => o.id === id)?.label;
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
