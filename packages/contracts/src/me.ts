import { z } from "zod";

/** Landlord self-service DTOs for the mobile app. Money is integer kobo as a string. */

export const MePropertySchema = z.object({
  id: z.string(),
  reference: z.string(),
  address: z.string(),
  use: z.string(),
  building: z.string().nullable(),
  unit: z.string().nullable(),
  isUnit: z.boolean(),
  state: z.string(),
  tenancies: z.number(),
  overdue: z.number(),
});
export type MeProperty = z.infer<typeof MePropertySchema>;

export const MeTenancySchema = z.object({
  id: z.string(),
  property: z.string(),
  tenant: z.string().nullable(),
  status: z.string(),
  /** TEN-22: "confirmed" once the landlord answers the rent decision; "not_confirmed" until then. */
  rentConfirmation: z.enum(["confirmed", "not_confirmed"]),
  rentKobo: z.string().nullable(),
  frequency: z.string().nullable(),
  commencementDate: z.string().nullable(),
  expiryDate: z.string().nullable(),
});
export type MeTenancy = z.infer<typeof MeTenancySchema>;

/** A signed-in device/session for the "Devices" settings screen (SI-APP-08). */
export const MeSessionSchema = z.object({
  id: z.string(),
  label: z.string(),
  current: z.boolean(),
  createdAt: z.string(),
  lastActiveAt: z.string(),
});
export type MeSession = z.infer<typeof MeSessionSchema>;

export const PropertyTimelineItemSchema = z.object({
  id: z.string(),
  type: z.string(),
  summary: z.string(),
  at: z.string(),
});
export type PropertyTimelineItem = z.infer<typeof PropertyTimelineItemSchema>;

export const PropertyDetailSchema = z.object({
  id: z.string(),
  reference: z.string(),
  address: z.string(),
  use: z.string(),
  buildingUse: z.string(),
  state: z.string(),
  isUnit: z.boolean(),
  building: z.string().nullable(),
  unit: z.string().nullable(),
  tenancies: z.array(MeTenancySchema),
  timeline: z.array(PropertyTimelineItemSchema),
});
export type PropertyDetail = z.infer<typeof PropertyDetailSchema>;

const StatementTotalsSchema = z.object({
  properties: z.number(),
  tenancies: z.number(),
  /** Tenancies whose current-period rent is not yet confirmed (TEN-22) — excluded from outstanding. */
  tenanciesNotConfirmed: z.number(),
  chargedKobo: z.string(),
  collectedKobo: z.string(),
  feesKobo: z.string(),
  netToLandlordKobo: z.string(),
  outstandingKobo: z.string(),
});

/** TEN-22: until the landlord confirms the rent basis, rent is "not confirmed" — no outstanding, no overdue. */
export const RentConfirmationSchema = z.enum(["confirmed", "not_confirmed"]);
export type RentConfirmation = z.infer<typeof RentConfirmationSchema>;

const StatementRowSchema = z.object({
  tenancyId: z.string(),
  property: z.string(),
  tenant: z.string().nullable(),
  status: z.string(),
  rentConfirmation: RentConfirmationSchema,
  chargedKobo: z.string(),
  collectedKobo: z.string(),
  feesKobo: z.string(),
  netToLandlordKobo: z.string(),
  outstandingKobo: z.string(),
});

export const StatementSchema = z.object({
  landlord: z.string(),
  generatedAt: z.string(),
  totals: StatementTotalsSchema,
  tenancies: z.array(StatementRowSchema),
});
export type Statement = z.infer<typeof StatementSchema>;
export type StatementRow = z.infer<typeof StatementRowSchema>;

export const MeDocumentSchema = z.object({
  id: z.string(),
  reference: z.string(),
  type: z.string(),
  title: z.string(),
  status: z.string(),
  signaturesTotal: z.number(),
  signaturesSigned: z.number(),
  tenancy: z.string().nullable(),
  createdAt: z.string(),
});
export type MeDocument = z.infer<typeof MeDocumentSchema>;

export const MeNoticeSchema = z.object({
  id: z.string(),
  status: z.string(),
  property: z.string().nullable(),
  contentHash: z.string().nullable(),
  effectiveDate: z.string().nullable(),
  serviceDate: z.string().nullable(),
  delivery: z.string().nullable(),
  createdAt: z.string(),
});
export type MeNotice = z.infer<typeof MeNoticeSchema>;

/**
 * An acceptance on record: the Terms of Use for a Property File, or the Realty Mandate for a tenancy
 * or a letting, with its Acceptance Record and the document's full text. Acceptances happen in the
 * guided flows (WhatsApp, the website chat), never at sign-up; the app shows them read-only.
 */
export const AgreementSectionSchema = z.object({
  heading: z.string(),
  body: z.string(),
});
export const AcceptedAgreementSchema = z.object({
  id: z.string(),
  kind: z.enum(["TERMS_OF_USE", "MANDATE"]),
  /** e.g. "Kiataker's Terms of Use". */
  title: z.string(),
  /** The document's version, e.g. "MT-2026-003". */
  version: z.string(),
  company: z.string(),
  acceptedAt: z.string(),
  /** The date and Lagos time in words, as the Acceptance Record states it. */
  dated: z.string().nullable(),
  channel: z.string(),
  address: z.string().nullable(),
  unit: z.string().nullable(),
  tenants: z.array(z.string()),
  /** For an acceptance of a new version: everything it covers. */
  covers: z.array(z.object({ address: z.string(), unit: z.string().optional(), tenants: z.array(z.string()).optional() })),
  preamble: z.string(),
  sections: z.array(AgreementSectionSchema),
  privacy: z.string().nullable(),
});
export type AcceptedAgreement = z.infer<typeof AcceptedAgreementSchema>;

/**
 * A decision waiting for the landlord, the same one the chat shows (KO-RUL-05, ACT-14), with the
 * buttons that settle it. Settling goes through POST /me/decisions/:key.
 */
export const MeDecisionSchema = z.object({
  key: z.string(),
  kind: z.enum(["RENT_POSITION", "OVERDUE_RENT", "WORKS_DONE"]),
  layer: z.string(),
  priority: z.string(),
  due: z.string(),
  title: z.string(),
  /** The question, in the chat's words. */
  question: z.string(),
  options: z.array(z.object({ id: z.string(), label: z.string() })),
  /** The rent for the period, for a Part paid answer (kobo as a string). */
  rentKobo: z.string().nullable(),
});
export type MeDecision = z.infer<typeof MeDecisionSchema>;

export const SettleDecisionSchema = z.object({
  choice: z.string().min(1).max(40),
  /** Part paid: how much the tenant paid for the period. Confirm payment: how much was received. */
  amountNaira: z.number().positive().max(10_000_000_000).optional(),
  /** Confirm payment: the date it was received (YYYY-MM-DD). */
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type SettleDecision = z.infer<typeof SettleDecisionSchema>;

export const SettleDecisionResultSchema = z.object({
  /** What was recorded, in the chat's words. */
  message: z.string(),
  /** A secure page to open next (a notice to approve), when there is one. */
  secureUrl: z.string().nullable(),
});
export type SettleDecisionResult = z.infer<typeof SettleDecisionResultSchema>;

/** Report something (WA-11): text about a property, which opens an Operations case for our team. */
export const ReportSomethingSchema = z.object({
  propertyId: z.string().min(1).optional(),
  category: z.string().min(1).max(40),
  description: z.string().min(3).max(2000),
  urgent: z.boolean().optional(),
});
export type ReportSomething = z.infer<typeof ReportSomethingSchema>;

/** Register a device for push (mobile app). */
export const PushRegisterSchema = z.object({
  token: z.string().min(8),
  platform: z.enum(["ios", "android", "web"]),
});
export type PushRegister = z.infer<typeof PushRegisterSchema>;
