import { REALTY_MANDATE_MD, TERMS_OF_USE_MD } from "./legal-docs.generated.js";

/**
 * The legal documents a landlord accepts, shared by the website pages and the chat so both show
 * the same words. The full texts come from legal/*.md (scripts/build-legal.mjs). Kiataker's Terms
 * of Use (KIA TAKER LTD) are accepted at the last step of adding each property, and put the
 * address on record as its Property File. The Realty Mandate (KIATAKER REALTY LTD) is accepted
 * separately, at the last step of recording each tenancy or of a letting. Neither is ever accepted
 * at sign-up. The summaries and lines are the fixed words of the Kiana brief (KO-FW-26 to KO-FW-46);
 * [Bracketed] words are filled in when the document is shown, and an optional line left empty is
 * dropped.
 */

export interface LegalSection {
  heading: string;
  body: string;
}

export interface LegalText {
  kind: "TERMS_OF_USE" | "MANDATE";
  /** What the landlord sees on the screen, e.g. "Kiataker's Terms of Use". */
  title: string;
  /** The document's own version, e.g. "MT-2026-003". */
  version: string;
  company: string;
  /** The short summary on the acceptance screen. May hold [placeholders]. */
  summary: string;
  /** The document's header and opening paragraphs. */
  preamble: string;
  sections: LegalSection[];
  /** The privacy summary, first on the Terms' full-text screen, for information only (not part of the hash). */
  privacy?: string;
  /** The version line on the acceptance screen. May hold [placeholders]. */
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
const mandate = parse(REALTY_MANDATE_MD);

/** The privacy summary shown first on the Terms' full-text screen (KO-FW-30 to KO-FW-35). Information only. */
const PRIVACY_SUMMARY = [
  "KIA TAKER LTD is data controller for your account and Property Files. Once you accept the Realty Mandate for a unit, KIATAKER REALTY LTD controls that Property File and its tenancy, rent, listing and conduct records; KIA TAKER LTD hosts them.",
  "We keep your contact details, home address, NIN result, ID checks, the basis you act on, property, tenancy and payment records, documents, messages and acceptances to run your account and tenancies. Never your BVN. We ask for any consent separately.",
  "Tenants never see your phone, WhatsApp, email, ID, bank details, other properties or conduct record. They see the address you confirm only on their tenancy agreement and rent receipts.",
  "We share only what is needed: with those working on your property or confirming your basis, service providers, banks, advisers, a buyer of our business, and authorities as law requires. Some may be abroad, as law allows.",
  "You can ask for a copy of your data, or to correct, delete or limit it, object, withdraw consent or challenge your conduct record, here or in the app. We reply in 30 days. You can complain to the Nigeria Data Protection Commission.",
  "See the Landlord Privacy Notice in Information for more.",
].join("\n\n");

export const TERMS_OF_USE: LegalText = {
  kind: "TERMS_OF_USE",
  title: "Kiataker's Terms of Use",
  version: terms.version,
  company: "KIA TAKER LTD",
  // KO-FW-26, with the KO-FW-27 variant line and the payment variants of KO-FW-20.
  summary: [
    "These Terms explain how you can use Kiataker and what each of us does. In short:",
    "• Kiataker keeps your property details and tenancy records in one place.\n• You stay in control of decisions about your property.\n• Adding a property and managing your tenancies on Kiataker are free. You pay only when you use a paid service, and you see the price before you confirm: a notice costs ₦1,000.\n• Your details stay private. We never share your phone number, email or bank details with tenants.\n• [Payment line]",
    "[Accepting for]",
    "When you accept, we'll create the Property File for [Property address]. You add its units when you record a tenancy or get a tenant. When you record a tenancy, you'll review the Kiataker Realty Mandate for that tenancy separately.",
  ].join("\n\n"),
  preamble: terms.preamble,
  sections: terms.sections.filter((s) => s.heading !== "PRIVACY SUMMARY"),
  privacy: PRIVACY_SUMMARY,
  // KO-FW-29
  acceptLine: "Kiataker's Terms of Use, version [Version]. When you're ready, tap Accept and we'll create the Property File for [Property address].",
};

const mandateBase = {
  kind: "MANDATE" as const,
  title: "Kiataker Realty Mandate",
  version: mandate.version,
  company: "KIATAKER REALTY LTD",
  preamble: mandate.preamble,
  sections: mandate.sections,
};

/** The Realty Mandate for one tenancy (KO-FW-38 to KO-FW-42). */
export const REALTY_MANDATE: LegalText = {
  ...mandateBase,
  summary: [
    "[Mandate opening]",
    "What Kiataker Realty does for this tenancy\n• Keeps the tenancy record and Property Timeline up to date\n• Notifies your tenant and records delivery\n• Reminds you and your tenant about rent and other key dates\n• Arranges a condition check every 4 months\n[Repairs point]• Delivers a notice, with proof of service, only when you issue one",
    "You remain in control. We act on your decisions. [Payment line][Acted for line]",
    "Fees\n• Managing this tenancy on Kiataker: free, including the standard tenancy agreement form\n• Formal notice: ₦1,000 each, paid by [Payer], only when you issue one\n• Other services you may choose later, such as close-out: [Price line]\n• Agency fees: none on this tenancy. When Kiataker Realty finds a new tenant, that tenant pays the Agency fees (5% of the rent)[Repairs fee]",
  ].join("\n\n"),
  acceptLine: "Kiataker Realty Mandate, version [Version], for [Tenant names] at [Unit label]. [Notify line]",
};

/** The Realty Mandate for a letting, with the Letting Instructions and Agency fees (KO-FW-44 to KO-FW-46). */
export const REALTY_MANDATE_LETTING: LegalText = {
  ...mandateBase,
  title: "Letting Instructions and Kiataker Realty Mandate for letting",
  summary: [
    "[Payment line] You approve who moves in.",
    "Letting Instructions\n[Letting answers]",
    "Fees and what we do\nManaging your tenancy on Kiataker: free, including the standard tenancy agreement form. A notice costs ₦1,000, paid by [Payer], only when you issue one. [Visit charge line]When Kiataker Realty finds your tenant, the new tenant pays Agency fees of 5% of the rent; [No agency fees] Agency fees. When you accept, you consent to Kiataker Realty collecting them from the new tenant. Kiataker Realty acts for you, and provides the new tenant the services in their Tenancy Services Agreement. We arrange viewings only with prequalified prospects, and the exact address is shared only then. You tell us of any change to the unit or to your basis for letting it.",
  ].join("\n\n"),
  acceptLine: "Letting Instructions and Kiataker Realty Mandate for letting, version [Version], for [Unit label]. When you're ready, tap Accept.",
};

/** Fill the [placeholders] of a document's summary and version line; an empty value drops its line. */
export function fillLegal(doc: LegalText, values: Record<string, string>): LegalText {
  const fill = (s: string) =>
    s
      .replace(/\[([A-Za-z ]+)\]/g, (m, key: string) => (key === "Version" ? doc.version : values[key] ?? m))
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  return { ...doc, summary: fill(doc.summary), acceptLine: fill(doc.acceptLine) };
}

/**
 * The accepted text, for its content hash: the full document only. The summary and the privacy
 * summary are not part of the document, as the Terms say.
 */
export function legalPlainText(doc: LegalText): string {
  return [doc.preamble, ...doc.sections.map((s) => `## ${s.heading}\n${s.body}`)].join("\n\n");
}
