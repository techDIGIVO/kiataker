/**
 * Display content for the Terms of Use and Realty Mandate acceptance panels (ACC-S3).
 *
 * The DB (TermsVersion) is the source of truth for *which version* is accepted — it stores
 * only a content hash, not readable text. This module holds the human-facing summary and the
 * sectioned full text the ACC-S3 panel renders, keyed by panel. The controlling legal text is
 * the signed Terms of Use (MT-2026-003) and Realty Mandate (RM-2026-002); the `sections` below
 * are the plain-language rendering shown in-app and must stay faithful to those documents — drop
 * the final legal copy in here without touching the acceptance plumbing.
 *
 * Wording honours the briefs: Kiataker records what the landlord states and asks the other party
 * to confirm; it never holds the landlord's money (BP-07) and never decides for them (BP-11);
 * management of a property attaches when the Terms are accepted, and a tenancy is managed only
 * once its Mandate is accepted (PROP-02 / ACC-02).
 */

export type AgreementKey = "TERMS" | "MANDATE";

export interface AgreementContent {
  key: AgreementKey;
  /** Which stored document kinds this panel's Accept records, in order. */
  kinds: ("TERMS_OF_USE" | "MANDATE" | "PRIVACY_NOTICE")[];
  reference: string;
  title: string;
  summary: string;
  /** Terms panel ends with the privacy summary just above the tick; null for the Mandate. */
  privacySummary: string | null;
  sections: { heading: string; body: string }[];
  minAgeConfirmation: string;
}

const MIN_AGE = "I confirm I am 18 or over.";

export const AGREEMENTS: AgreementContent[] = [
  {
    key: "TERMS",
    kinds: ["TERMS_OF_USE", "PRIVACY_NOTICE"],
    reference: "MT-2026-003",
    title: "Terms of Use",
    summary:
      "Kiataker helps you manage your property. We coordinate the things you ask us to — rent, " +
      "maintenance, notices, inspections and renewals — and we record what you tell us, then ask " +
      "the other party to confirm it. We never hold your money: rent settles directly to you, and " +
      "we never make a decision for you — you approve each step. Accepting these Terms puts a " +
      "property on record with us; a tenancy is only managed once you accept its Mandate.",
    privacySummary:
      "We use your information only to run this service for you. It is processed under the Nigeria " +
      "Data Protection Act, shared only with the parties to a tenancy and with regulators where the " +
      "law requires, and kept no longer than our retention policy allows. You can ask for a copy of " +
      "your data or ask us to correct it at any time.",
    sections: [
      {
        heading: "Using Kiataker",
        body: "You use Kiataker to coordinate the management of your property. You give the instructions; we carry out the agreed scope and keep a clear record of what was done and when.",
      },
      {
        heading: "What we do, and what we don't",
        body: "We record what you state and ask the tenant or provider to confirm it. We don't decide anything for you, we don't move or hold your money, and we don't speak for you beyond the scope you set.",
      },
      {
        heading: "Payments and fees",
        body: "Rent and other payments settle directly to you through a licensed provider — Kiataker never takes custody of your funds. Where a coordination fee applies it is shown before anything is collected.",
      },
      {
        heading: "Your responsibilities",
        body: "You confirm you are entitled to let the property and that the details you give us are accurate. You keep your sign-in secure and let us know if anything changes.",
      },
      {
        heading: "Privacy & data (NDPA)",
        body: "We process your information under the Nigeria Data Protection Act to provide the service, share it only with the parties to a tenancy and regulators where required, and retain it per our policy. You may request a copy or correction of your data.",
      },
      {
        heading: "Changes & contact",
        body: "If these Terms change we will tell you and ask you to accept the new version. You can reach our team at any time from the app.",
      },
    ],
    minAgeConfirmation: MIN_AGE,
  },
  {
    key: "MANDATE",
    kinds: ["MANDATE"],
    reference: "RM-2026-002",
    title: "Realty Management Mandate",
    summary:
      "The Mandate is how you authorise Kiataker to manage a tenancy on your behalf. It applies per " +
      "tenancy: a tenancy is only managed once you accept its Mandate, and you set the scope — rent " +
      "collection, maintenance, notices, inspections, renewals — or any part of it. You can change " +
      "the scope or withdraw the Mandate whenever you choose.",
    privacySummary: null,
    sections: [
      {
        heading: "What you're authorising",
        body: "You appoint Kiataker to coordinate the management of this tenancy within the scope you set, acting on your instructions and keeping you informed.",
      },
      {
        heading: "Scope of management",
        body: "You choose what we handle for this tenancy — rent collection, maintenance, notices, inspections and renewals — in full or in part. We act only within that scope.",
      },
      {
        heading: "Per-tenancy basis",
        body: "This Mandate covers one tenancy. Each tenancy you want managed has its own Mandate, so you are always clear on what is authorised and where.",
      },
      {
        heading: "Fees",
        body: "Any management or coordination fee for this tenancy is shown to you before it applies. We never deduct from funds we do not hold.",
      },
      {
        heading: "Ending the mandate",
        body: "You can change the scope or end this Mandate at any time. Ending it stops new management actions; anything already in progress is closed out properly.",
      },
    ],
    minAgeConfirmation: MIN_AGE,
  },
];
