import { z } from "zod";
import { KoboSchema } from "./common.js";

export const TenancyRouteSchema = z.enum(["EXISTING", "ORIGINATION"]);
export const TenancyStatusSchema = z.enum([
  "RECORDED",
  "TENANT_NOTIFIED",
  "TENANT_CONFIRMED",
  "TENANT_DISPUTED",
  "RECONCILED",
  "RENEWED",
  "ENDED",
]);

/** Record an existing tenancy (TEN route EXISTING, GJ-03). Opens with the accuracy prompt. */
const TenantInputSchema = z.object({
  name: z.string().min(2).max(120),
  whatsapp: z.string().optional(),
  email: z.string().email().optional(),
});

export const RecordExistingTenancySchema = z
  .object({
    propertyId: z.string(),
    /** One tenant, or several sharing one rent (TEN-19): each is jointly responsible. */
    tenant: TenantInputSchema.optional(),
    tenants: z.array(TenantInputSchema).min(1).max(6).optional(),
    /** EXISTING: a tenant already living there. ORIGINATION: agreed, not moved in yet. */
    route: z.enum(["EXISTING", "ORIGINATION"]).optional(),
    terms: z.object({
      rentKobo: KoboSchema,
      frequency: z.enum(["weekly", "monthly", "quarterly", "biannual", "annual"]),
      cautionFeeKobo: KoboSchema.optional(),
      serviceChargeKobo: KoboSchema.optional(),
      noticePeriod: z.string().optional(),
      commencementDate: z.string(),
      /** Omitted for a tenancy with no fixed end (periodic). */
      expiryDate: z.string().optional(),
    }),
    /** PENDING: the current period's rent waits for the landlord's answer and is never shown as overdue (TEN-22). */
    rentPosition: z.literal("PENDING").optional(),
    accuracyAcknowledged: z.literal(true, {
      errorMap: () => ({ message: "Please confirm the details are accurate before recording" }),
    }),
  })
  .refine((v) => v.tenant || v.tenants?.length, { message: "At least one tenant is needed", path: ["tenants"] });
export type RecordExistingTenancyInput = z.infer<typeof RecordExistingTenancySchema>;

export const TenancySchema = z.object({
  id: z.string(),
  propertyId: z.string(),
  route: TenancyRouteSchema,
  status: TenancyStatusSchema,
  lifecyclePhase: z.enum(["FUTURE_DATED", "CURRENT", "EXPIRED"]),
  commencementDate: z.string().nullable(),
  expiryDate: z.string().nullable(),
  createdAt: z.string(),
});
export type Tenancy = z.infer<typeof TenancySchema>;

/** Tenant confirms, disputes or corrects (BP-19). They never approve or decline. */
export const TenantResponseSchema = z.object({
  kind: z.enum(["CONFIRM", "DISPUTE", "CORRECT"]),
  note: z.string().max(1000).optional(),
});
