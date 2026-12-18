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

/** An acceptance panel for the Terms of Use or a Realty Mandate (ACC-S3). */
export const AgreementSectionSchema = z.object({
  heading: z.string(),
  body: z.string(),
});
export const AgreementSchema = z.object({
  key: z.enum(["TERMS", "MANDATE"]),
  reference: z.string(),
  title: z.string(),
  version: z.number(),
  /** The stored version ids this panel's Accept records together (one acceptance). */
  versionIds: z.array(z.string()).min(1),
  summary: z.string(),
  privacySummary: z.string().nullable(),
  sections: z.array(AgreementSectionSchema),
  minAgeConfirmation: z.string(),
  /** ISO date if the signed-in participant has already accepted every version in this panel. */
  acceptedAt: z.string().nullable(),
});
export type Agreement = z.infer<typeof AgreementSchema>;

/** Register a device for push (mobile app). */
export const PushRegisterSchema = z.object({
  token: z.string().min(8),
  platform: z.enum(["ios", "android", "web"]),
});
export type PushRegister = z.infer<typeof PushRegisterSchema>;
