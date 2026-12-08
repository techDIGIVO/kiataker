import { REALTY_MANDATE_MD, TERMS_OF_USE_MD } from "./legal-docs.generated.js";

/**
 * The legal documents a landlord accepts, shared by the website pages and the chat so both show
 * the same words. The full texts come from legal/*.md (scripts/build-legal.mjs). The Master Terms
 * of Use (KIA TAKER LTD) are accepted at the last step of adding each property, and create its
 * Property File(s). The Realty Mandate (KIATAKER REALTY LTD) is accepted separately, at the last
 * step of adding each tenancy or of a letting. Neither is ever accepted at sign-up, and creating a
 * Property File never accepts a Mandate. The summaries are the screens of the onboarding script
 * (P2.70, P3.70, G1.40); [Bracketed] words are filled in when the document is shown.
 */

export interface LegalSection {
  heading: string;
  body: string;
}

export interface LegalText {
  kind: "TERMS_OF_USE" | "MANDATE";
  /** What the landlord sees on the card, e.g. "Kiataker's Terms of Use". */
  title: string;
  /** The document's own version, e.g. "MT-2026-003". */
  version: string;
  company: string;
  /** The short summary shown first (script screen 1). May hold [placeholders]. */
  summary: string;
  /** The document's header and opening paragraphs. */
  preamble: string;
  sections: LegalSection[];
  /** The privacy summary shown after the Terms, for information only (not part of the hash). */
  privacy?: string;
  /** The line above "Accept" (script screen 3). May hold [placeholders]. */
  acceptLine: string;
}

interface Parsed {
  title: string;
  version: string;
  preamble: string;
  sections: LegalSection[];
}

/** Split a document into its header and its "## " sections; horizontal rules are dropped. */
function parse(md: string): Parsed {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const title = (lines.shift() ?? "").replace(/^#\s*/, "").trim();
  const text = lines.filter((l) => l.trim() !== "---").join("\n");
  const [head, ...rest] = text.split(/\n(?=## )/);
  const version = /\*\*Version:\*\*\s*([A-Z0-9-]+)/.exec(head ?? "")?.[1] ?? "";
  const sections = rest.map((chunk) => {
    const [first, ...body] = chunk.split("\n");
    return { heading: first!.replace(/^##\s*/, "").trim(), body: body.join("\n").trim() };
  });
  return { title, version, preamble: (head ?? "").trim(), sections };
}

const terms = parse(TERMS_OF_USE_MD);
const privacy = terms.sections.find((s) => s.heading === "PRIVACY SUMMARY");
const mandate = parse(REALTY_MANDATE_MD);

export const TERMS_OF_USE: LegalText = {
  kind: "TERMS_OF_USE",
  title: "Kiataker's Terms of Use",
  version: terms.version,
  company: "KIA TAKER LTD",
  summary: [
    "These Terms explain how you can use Kiataker and what each of us does. In short:",
    "• Kiataker keeps your property details and tenancy records in one place.\n• You stay in control of decisions about your property.\n• Adding a property and managing your tenancies on Kiataker are free. You pay only when you use a paid service, and you see the price before you confirm: a notice costs ₦1,000.\n• Your details stay private. We never share your phone number, email or bank details with tenants.\n• Your tenant pays rent through Kiataker into a Paystack instant account, and the money settles straight into the bank account you choose. Kiataker never holds it.",
    "When you accept, we'll create [Files for the property]. When you record a tenancy, you'll review the Kiataker Realty Mandate for that tenancy separately.",
  ].join("\n\n"),
  preamble: terms.preamble,
  sections: terms.sections.filter((s) => s !== privacy),
  // The summary's own first paragraph says how it is used; the landlord sees the rest.
  privacy: privacy?.body.split("\n\n").slice(1).join("\n\n"),
  acceptLine: "Kiataker's Terms of Use, version [Version]. When you're ready, tap Accept and we'll create [Files for the property].",
};

const mandateBase = {
  kind: "MANDATE" as const,
  title: "Kiataker Realty Mandate",
  version: mandate.version,
  company: "KIATAKER REALTY LTD",
  preamble: mandate.preamble,
  sections: mandate.sections,
};

/** The Realty Mandate for one tenancy (script P3.70). */
export const REALTY_MANDATE: LegalText = {
  ...mandateBase,
  summary: [
    "This Mandate is between you and KIATAKER REALTY LTD, for one tenancy: [Tenant names] at [Unit label], [Property address].\nYou're adding it as: [Basis label].",
    "What Kiataker Realty does for this tenancy\n• Keeps the tenancy record and Property Timeline up to date\n• Notifies your tenant and records delivery\n• Reminds you and your tenant about rent and other key dates\n• Issues rent and caution fee receipts in your name\n• Arranges a condition check every 4 months\n• Coordinates repairs through Konnect, only with your approval\n• Issues a notice only when you instruct one",
    "You remain in control. We act on your decisions. Your tenant pays rent through Kiataker into a Paystack instant account for this tenancy, and the money settles straight into the bank account you choose. Kiataker never holds it.",
    "Fees\n• Managing this tenancy on Kiataker: free, including the standard tenancy agreement form\n• Formal notice: ₦1,000 each, paid by you, only when you instruct one\n• Other services you may choose later, such as close-out: you see the price before you confirm\n• Agency fees: none on this tenancy. When Kiataker Realty finds a new tenant, that tenant pays the Agency fees (10% of the rent)\n• Repairs through Konnect: you pay the Quote price you approved, and nothing is added to it",
  ].join("\n\n"),
  acceptLine: "Kiataker Realty Mandate, version [Version], for [Tenant names] at [Unit label]. When you're ready, tap Accept and we'll notify [Tenant names].",
};

/** The Realty Mandate for a letting, with the Letting Instructions and Agency fees (script G1.40). */
export const REALTY_MANDATE_LETTING: LegalText = {
  ...mandateBase,
  title: "Letting Instructions and Kiataker Realty Mandate",
  summary: [
    "Letting Instructions\n[Letting answers]",
    "Your new tenant pays rent and the caution fee through Kiataker, into a Paystack instant account for this tenancy. The money settles straight into the bank account you choose; Kiataker never holds it. You approve who moves in.",
    "Fees and what we do\nManaging your tenancy on Kiataker: free, including the standard tenancy agreement form. A notice costs ₦1,000, paid by you, only when you instruct one. Any visit charge is shown for your approval first. When Kiataker Realty finds your tenant, the new tenant pays Agency fees of 10% of the rent; you pay no Agency fees. When you accept, you consent to Kiataker Realty collecting them from the new tenant. Kiataker Realty acts for you, and provides the new tenant the services in their Tenancy Services Agreement. We arrange viewings only with prequalified prospects, and the exact address is shared only then. You tell us of any change to the unit or to your basis for letting it.",
  ].join("\n\n"),
  acceptLine: "Letting Instructions and Kiataker Realty Mandate for letting, version [Version], for [Unit label]. When you're ready, tap Accept.",
};

/** Fill the [placeholders] of a document's summary and accept line for one property or tenancy. */
export function fillLegal(doc: LegalText, values: Record<string, string>): LegalText {
  const fill = (s: string) => s.replace(/\[([A-Za-z ]+)\]/g, (m, key: string) => (key === "Version" ? doc.version : values[key] ?? m));
  return { ...doc, summary: fill(doc.summary), acceptLine: fill(doc.acceptLine) };
}

/**
 * The accepted text, for its content hash: the full document only. The summary and the privacy
 * summary are not part of the document, as the Terms say.
 */
export function legalPlainText(doc: LegalText): string {
  return [doc.preamble, ...doc.sections.map((s) => `## ${s.heading}\n${s.body}`)].join("\n\n");
}
