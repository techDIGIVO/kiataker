/**
 * Typed API surface the app calls. Each response is parsed through a zod schema
 * (reusing the shared @kiataker/contracts schemas where they exist) so bad data
 * fails at the boundary instead of flowing silently into the UI.
 */
import { z } from "zod";
import {
  ActionSchema,
  ActionSummarySchema,
  MeSchema,
  TokenPairSchema,
  MePropertySchema,
  MeTenancySchema,
  PropertyDetailSchema,
  StatementSchema,
  MeDocumentSchema,
  MeNoticeSchema,
  MeSessionSchema,
  AgreementSchema,
  type Agreement,
  type MeSession,
  type Action,
  type ActionSummary,
  type Me,
  type TokenPair,
  type MeProperty,
  type MeTenancy,
  type PropertyDetail,
  type Statement,
  type MeDocument,
  type MeNotice,
} from "@kiataker/contracts";
import { api } from "./client";

export type OtpChannel = "WHATSAPP" | "EMAIL" | "PHONE";

const SendCodeResultSchema = z.object({ sent: z.literal(true), devCode: z.string().optional() });
export type SendCodeResult = z.infer<typeof SendCodeResultSchema>;

export const authApi = {
  /** Request a 6-digit code. In local/fake mode the response carries devCode. */
  sendCode: async (channel: OtpChannel, target: string): Promise<SendCodeResult> =>
    SendCodeResultSchema.parse(await api.post("/auth/code/send", { channel, target }, { auth: false })),

  /** Verify the code and receive the access + refresh token pair. */
  verifyCode: async (
    channel: OtpChannel,
    target: string,
    code: string,
    device?: string,
  ): Promise<TokenPair> =>
    TokenPairSchema.parse(
      await api.post("/auth/code/verify", { channel, target, code, device }, { auth: false }),
    ),

  /** Sign in with email + password (SI-APP-02). */
  login: async (email: string, password: string, device?: string): Promise<TokenPair> =>
    TokenPairSchema.parse(
      await api.post("/auth/login", { email, password, device }, { auth: false }),
    ),

  /** Set or change the account password (SI-APP-02). currentPassword required if one is set. */
  setPassword: async (newPassword: string, currentPassword?: string): Promise<void> => {
    await api.post("/account/password", { newPassword, currentPassword });
  },

  /** Start password recovery (SI-APP-04). Same response whether or not the email exists. */
  forgotPassword: (email: string) =>
    api.post<{ sent: true; devResetToken?: string }>("/auth/password/forgot", { email }, { auth: false }),

  /** Complete password recovery with the emailed token (SI-APP-04). */
  resetPassword: async (token: string, newPassword: string): Promise<void> => {
    await api.post("/auth/password/reset", { token, newPassword }, { auth: false });
  },

  me: async (): Promise<Me> => MeSchema.parse(await api.get("/auth/me")),

  /** Terms of Use + Realty Mandate acceptance panels for this landlord (ACC-S3). */
  agreements: async (): Promise<Agreement[]> =>
    z.array(AgreementSchema).parse(await api.get("/account/agreements")),

  /** Record acceptance of one panel's versions in a single step (ACC-02, idempotent). */
  acceptAgreement: async (versionIds: string[]): Promise<void> => {
    await api.post("/account/agreements", { termsVersionIds: versionIds, channel: "app" });
  },

  /** Revoke this device's session server-side (SI-APP-08). Best-effort, no auth needed. */
  logout: async (refreshToken: string): Promise<void> => {
    await api.post("/auth/logout", { refreshToken }, { auth: false });
  },
};

const ActionListSchema = z.object({ label: z.string(), items: z.array(ActionSchema) });
export type ActionList = z.infer<typeof ActionListSchema>;
export type ActionTab = "act" | "upcoming" | "waiting";

export const actionsApi = {
  summary: async (): Promise<ActionSummary> =>
    ActionSummarySchema.parse(await api.get("/actions/summary")),

  list: async (tab: ActionTab): Promise<ActionList> =>
    ActionListSchema.parse(await api.get(`/actions?tab=${tab}`)),

  /** Acknowledge an Act Now item (AVAILABLE -> ACKNOWLEDGED; never closes it, ACT-04). */
  acknowledge: async (id: string): Promise<Action> =>
    ActionSchema.parse(await api.post(`/actions/${id}/acknowledge`, {})),
};

export const meApi = {
  properties: async (): Promise<MeProperty[]> =>
    z.array(MePropertySchema).parse(await api.get("/me/properties")),
  tenancies: async (): Promise<MeTenancy[]> =>
    z.array(MeTenancySchema).parse(await api.get("/me/tenancies")),
  property: async (id: string): Promise<PropertyDetail> =>
    PropertyDetailSchema.parse(await api.get(`/me/properties/${id}`)),
  statement: async (): Promise<Statement> =>
    StatementSchema.parse(await api.get("/statements/me")),
  documents: async (): Promise<MeDocument[]> =>
    z.array(MeDocumentSchema).parse(await api.get("/me/documents")),
  notices: async (): Promise<MeNotice[]> =>
    z.array(MeNoticeSchema).parse(await api.get("/me/notices")),
  sessions: async (): Promise<MeSession[]> =>
    z.array(MeSessionSchema).parse(await api.get("/me/sessions")),
  revokeSession: (id: string) => api.del(`/me/sessions/${encodeURIComponent(id)}`),

  /** Delete the signed-in landlord's account (App Store 5.1.1(v) / NDPA erasure). */
  deleteAccount: async (): Promise<void> => {
    await api.del("/me/account");
  },
};

export const pushApi = {
  register: (token: string, platform: "ios" | "android" | "web") =>
    api.post("/me/push-devices", { token, platform }),
  unregister: (token: string) => api.del(`/me/push-devices/${encodeURIComponent(token)}`),
};

export interface ReportIssueInput {
  propertyId: string;
  category: string;
  description: string;
  urgency?: "LOW" | "NORMAL" | "URGENT";
}

export const issuesApi = {
  /** Report a maintenance issue. Idempotent by key, so an offline capture syncs safely. */
  report: (input: ReportIssueInput, idempotencyKey: string) =>
    api.post<{ id: string }>("/issues", input, { idempotencyKey }),
};

const CheckoutResultSchema = z.object({
  reference: z.string(),
  status: z.string(),
  mode: z.string(),
  amountKobo: z.string(),
  feeKobo: z.string(),
  netKobo: z.string(),
  authorizationUrl: z.string(),
});
export type CheckoutResult = z.infer<typeof CheckoutResultSchema>;

export const paymentsApi = {
  /**
   * Raise a hosted checkout for a tenancy's oldest unpaid charge (BP-07: no in-app
   * custody — the app opens/forwards the returned hosted pay link, never captures cards).
   */
  checkout: async (tenancyId: string): Promise<CheckoutResult> =>
    CheckoutResultSchema.parse(await api.post("/payments/checkout", { tenancyId })),
};
