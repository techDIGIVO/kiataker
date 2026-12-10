import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import {
  RecordExistingTenancySchema,
  TenantResponseSchema,
  type Tenancy as TenancyDto,
} from "@kiataker/contracts";
import { tenancyMachine, type TenancyStatus, type TenancyEvent } from "@kiataker/domain";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { OutboxService } from "../../common/outbox/outbox.service.js";
import { AuditService } from "../../common/audit/audit.service.js";
import { CryptoService } from "../../common/crypto/crypto.service.js";
import { validate } from "../../common/validation/validate.js";
import { Forbidden, NotFound, Conflict } from "../../common/errors/domain-errors.js";
import { IllegalTransitionError } from "@kiataker/domain";
import { env } from "../../common/config/env.js";
import { OutboundService, type Delivery } from "../../common/messaging/outbound.service.js";

/** How the tenant was asked to confirm: through a provider, test mode only, or not at all. */
export type TenantDelivery = Delivery | { status: "no_contact"; channel: null };
/** `delivery` is the first tenant's (kept for older callers); `deliveries` has one per tenant. */
export type NotifyResult = TenancyDto & { secureTaskToken?: string; delivery: TenantDelivery; deliveries: { tenant: string; delivery: TenantDelivery }[] };

/** Meta template for the tenant's confirmation request. Its body must match `tenantConfirmText`. */
export const TENANT_CONFIRM_TEMPLATE = "tenancy_confirm_request";
const PER: Record<string, string> = { annual: "a year", monthly: "a month", quarterly: "a quarter", biannual: "every six months", weekly: "a week" };

/** The tenant's message. Template body: Hello {{1}}, your landlord has recorded your tenancy on
 *  Kiataker (rent ₦{{2}} {{3}}). Please check the details and confirm, or tell us what is wrong:
 *  {{4}} The link expires in 7 days. */
export function tenantConfirmText(name: string, rentNaira: string, per: string, link: string): string {
  return `Hello ${name}, your landlord has recorded your tenancy on Kiataker (rent ₦${rentNaira} ${per}). Please check the details and confirm, or tell us what is wrong: ${link} The link expires in 7 days.`;
}

@Injectable()
export class TenancyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly outbound: OutboundService,
  ) {}

  private derivePhase(commencement: Date, expiry: Date | null): "FUTURE_DATED" | "CURRENT" | "EXPIRED" {
    const now = new Date();
    if (commencement > now) return "FUTURE_DATED";
    if (expiry && expiry < now) return "EXPIRED";
    return "CURRENT";
  }

  private toDto(t: {
    id: string;
    propertyId: string;
    route: string;
    status: string;
    lifecyclePhase: string;
    commencementDate: Date | null;
    expiryDate: Date | null;
    createdAt: Date;
  }): TenancyDto {
    return {
      id: t.id,
      propertyId: t.propertyId,
      route: t.route as TenancyDto["route"],
      status: t.status as TenancyDto["status"],
      lifecyclePhase: t.lifecyclePhase as TenancyDto["lifecyclePhase"],
      commencementDate: t.commencementDate ? t.commencementDate.toISOString() : null,
      expiryDate: t.expiryDate ? t.expiryDate.toISOString() : null,
      createdAt: t.createdAt.toISOString(),
    };
  }

  private async assertOwnership(participantId: string, propertyId: string): Promise<void> {
    const link = await this.prisma.propertyParticipant.findFirst({
      where: { participantId, propertyId },
    });
    if (!link) throw new Forbidden("This property is not on your account");
  }

  /**
   * Record a tenancy as the landlord states it (GJ-03): a tenant already living there (EXISTING)
   * or one agreed who hasn't moved in yet (ORIGINATION), with one tenant or several sharing one
   * rent. Requires the accuracy statement (TEN-08, TEN-17).
   */
  async recordExisting(participantId: string, body: unknown): Promise<TenancyDto> {
    const input = validate(RecordExistingTenancySchema, body);
    await this.assertOwnership(participantId, input.propertyId);

    const property = await this.prisma.property.findUnique({ where: { id: input.propertyId } });
    if (!property) throw new NotFound("Property not found");
    if (property.state !== "MANAGED") throw new Conflict("The property is not under management");

    const commencement = new Date(input.terms.commencementDate);
    const expiry = input.terms.expiryDate ? new Date(input.terms.expiryDate) : null;
    const tenants = input.tenants ?? (input.tenant ? [input.tenant] : []);
    const route = input.route ?? "EXISTING";

    const tenancy = await this.prisma.$transaction(async (tx) => {
      const occupancy = await tx.occupancy.create({
        data: { propertyId: property.id, state: "ACTIVE", fromDate: commencement },
      });
      const t = await tx.tenancy.create({
        data: {
          occupancyId: occupancy.id,
          propertyId: property.id,
          route,
          managementState: "MANAGED",
          lifecyclePhase: this.derivePhase(commencement, expiry),
          status: "RECORDED",
          commencementDate: commencement,
          expiryDate: expiry,
          acceptedCommencementSource: "landlord",
          rentPosition: input.rentPosition ?? null,
          createdBy: participantId,
        },
      });
      await tx.tenancyTerm.create({
        data: {
          tenancyId: t.id,
          version: 1,
          rentKobo: input.terms.rentKobo,
          frequency: input.terms.frequency,
          cautionFeeKobo: input.terms.cautionFeeKobo,
          serviceChargeKobo: input.terms.serviceChargeKobo,
          noticePeriod: input.terms.noticePeriod,
          effectiveFrom: commencement,
        },
      });
      for (const tenant of tenants) {
        const profile = await tx.tenantProfile.create({
          data: {
            name: tenant.name,
            contactPoints: {
              whatsapp: tenant.whatsapp ?? null,
              email: tenant.email ?? null,
            },
            source: "LANDLORD_SUPPLIED",
          },
        });
        await tx.tenancyParticipant.create({
          data: { tenancyId: t.id, tenantProfileId: profile.id, role: "TENANT" },
        });
      }
      await tx.tenancyAccuracyAcknowledgement.create({
        data: { tenancyId: t.id, landlordId: participantId, copyVersion: 1, channel: "app" },
      });
      await tx.propertyTimelineEvent.create({
        data: {
          propertyId: property.id,
          eventType: "tenancy.recorded",
          summary: `${route === "EXISTING" ? "Existing tenancy" : "New tenancy, not moved in yet,"} recorded for ${tenants.map((x) => x.name).join(", ")}`,
        },
      });
      await this.outbox.emit(tx, "tenancy.recorded", t.id, { propertyId: property.id });
      await this.audit.record(tx, {
        actor: participantId,
        action: "tenancy.record_existing",
        objectRef: `tenancy:${t.id}`,
        after: { status: "RECORDED" },
      });
      return t;
    });

    return this.toDto(tenancy);
  }

  async get(participantId: string, tenancyId: string): Promise<TenancyDto> {
    const t = await this.prisma.tenancy.findUnique({ where: { id: tenancyId } });
    if (!t) throw new NotFound("Tenancy not found");
    await this.assertOwnership(participantId, t.propertyId);
    return this.toDto(t);
  }

  async listForProperty(participantId: string, propertyId: string): Promise<TenancyDto[]> {
    await this.assertOwnership(participantId, propertyId);
    const list = await this.prisma.tenancy.findMany({
      where: { propertyId },
      orderBy: { createdAt: "desc" },
    });
    return list.map((t) => this.toDto(t));
  }

  private async transition(
    tenancyId: string,
    event: TenancyEvent,
    actor: string,
    eventName: string,
  ): Promise<TenancyDto> {
    const current = await this.prisma.tenancy.findUnique({ where: { id: tenancyId } });
    if (!current) throw new NotFound("Tenancy not found");
    let nextStatus: TenancyStatus;
    try {
      nextStatus = tenancyMachine.next(current.status as TenancyStatus, event);
    } catch (e) {
      if (e instanceof IllegalTransitionError) {
        throw new Conflict(`Cannot ${event} from ${current.status}`, {
          from: current.status,
          attempted: event,
        });
      }
      throw e;
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const t = await tx.tenancy.update({
        where: { id: tenancyId },
        data: { status: nextStatus },
      });
      await this.outbox.emit(tx, eventName, tenancyId, { from: current.status, to: nextStatus });
      await this.audit.record(tx, {
        actor,
        action: eventName,
        objectRef: `tenancy:${tenancyId}`,
        before: { status: current.status },
        after: { status: nextStatus },
      });
      return t;
    });
    return this.toDto(updated);
  }

  /**
   * Notify the tenant by WhatsApp and email, with delivery recorded (step 4). Issues a
   * secure task (SEC) so the tenant can confirm, dispute or correct from a secure page
   * without an account. The token is delivered by the messaging adapter (fake locally).
   */
  async notify(participantId: string, tenancyId: string): Promise<NotifyResult> {
    const t = await this.prisma.tenancy.findUnique({
      where: { id: tenancyId },
      include: { participants: { include: { tenantProfile: true } }, terms: { orderBy: { version: "desc" }, take: 1 } },
    });
    if (!t) throw new NotFound("Tenancy not found");
    await this.assertOwnership(participantId, t.propertyId);

    const dto = await this.transition(tenancyId, "NOTIFY", participantId, "tenancy.notified");

    const term = t.terms[0];
    const rentNaira = term ? (Number(term.rentKobo) / 100).toLocaleString("en-NG") : "0";
    const per = PER[term?.frequency ?? "annual"] ?? "a year";

    // Each tenant gets their own secure task (7-day expiry, SEC-01..SEC-06) and their own message,
    // so each confirms for themselves; several tenants sharing one rent are each asked (TEN-19).
    // The link goes only to the tenant's own contact, never through the landlord, because the
    // tenant's confirmation is evidence in its own right (BP-04, BP-19).
    const deliveries: { tenant: string; delivery: TenantDelivery }[] = [];
    let firstToken: string | undefined;
    for (const p of t.participants) {
      const profile = p.tenantProfile;
      const contacts = (profile?.contactPoints ?? {}) as { whatsapp?: string | null; email?: string | null };
      const token = randomBytes(24).toString("hex");
      firstToken ??= token;
      await this.prisma.secureTask.create({
        data: {
          purpose: "TENANT_CONFIRM",
          recipientRole: "TENANT",
          destinationHash: this.crypto.valueHash(contacts.whatsapp ?? contacts.email ?? `${tenancyId}:${profile.id}`),
          subjectRef: `tenancy:${tenancyId}`,
          tokenHash: this.crypto.valueHash(token),
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
      const name = profile?.name ?? "there";
      const link = `${env.WEB_BASE_URL}/t/${token}`;
      const text = tenantConfirmText(name, rentNaira, per, link);
      let delivery: TenantDelivery;
      if (contacts.whatsapp) {
        delivery = await this.outbound.whatsapp(contacts.whatsapp, text, { name: TENANT_CONFIRM_TEMPLATE, params: [name, rentNaira, per, link] });
      } else if (contacts.email) {
        delivery = await this.outbound.email(contacts.email, "Please confirm your tenancy details", text);
      } else {
        delivery = { status: "no_contact", channel: null };
      }
      deliveries.push({ tenant: name, delivery });
    }
    const delivery: TenantDelivery = deliveries[0]?.delivery ?? { status: "no_contact", channel: null };

    // In test mode nothing reaches the tenant, so on a dev stack the first link is handed back for testing.
    const exposeToken = delivery.status !== "sent" && env.DEV_TOOLS;
    return { ...dto, delivery, deliveries, ...(exposeToken && firstToken ? { secureTaskToken: firstToken } : {}) };
  }

  /**
   * Update one tenant's contact details from the landlord (KO-TN-16): the old values stay in the
   * history, and the tenant is notified again with a fresh 7-day link on their new contact. No
   * Mandate follows, because the tenancy is already on record.
   */
  async updateTenantContact(participantId: string, tenancyId: string, tenantProfileId: string, contact: { whatsapp?: string; email?: string }): Promise<TenantDelivery> {
    const t = await this.prisma.tenancy.findUnique({ where: { id: tenancyId }, include: { participants: { include: { tenantProfile: true } }, terms: { orderBy: { version: "desc" }, take: 1 } } });
    if (!t) throw new NotFound("Tenancy not found");
    await this.assertOwnership(participantId, t.propertyId);
    const p = t.participants.find((x) => x.tenantProfileId === tenantProfileId);
    if (!p) throw new NotFound("Tenant not found on this tenancy");
    const old = (p.tenantProfile.contactPoints ?? {}) as { whatsapp?: string | null; email?: string | null; history?: unknown[] };
    const next = {
      whatsapp: contact.whatsapp ?? old.whatsapp ?? null,
      email: contact.email ?? old.email ?? null,
      history: [...(old.history ?? []), { whatsapp: old.whatsapp ?? null, email: old.email ?? null, replacedAt: new Date().toISOString(), by: participantId }],
    };
    await this.prisma.tenantProfile.update({ where: { id: tenantProfileId }, data: { contactPoints: next as object } });
    const token = randomBytes(24).toString("hex");
    await this.prisma.secureTask.create({
      data: { purpose: "TENANT_CONFIRM", recipientRole: "TENANT", destinationHash: this.crypto.valueHash(next.whatsapp ?? next.email ?? tenancyId), subjectRef: `tenancy:${tenancyId}`, tokenHash: this.crypto.valueHash(token), expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    });
    const term = t.terms[0];
    const rentNaira = term ? (Number(term.rentKobo) / 100).toLocaleString("en-NG") : "0";
    const per = PER[term?.frequency ?? "annual"] ?? "a year";
    const name = p.tenantProfile.name;
    const link = `${env.WEB_BASE_URL}/t/${token}`;
    const text = tenantConfirmText(name, rentNaira, per, link);
    await this.prisma.propertyTimelineEvent.create({ data: { propertyId: t.propertyId, eventType: "tenancy.contact_updated", summary: `Contact details updated for ${name}; notified again with a fresh link` } });
    if (contact.whatsapp) return this.outbound.whatsapp(next.whatsapp!, text, { name: TENANT_CONFIRM_TEMPLATE, params: [name, rentNaira, per, link] });
    if (next.email) return this.outbound.email(next.email, "Please confirm your tenancy details", text);
    return { status: "no_contact", channel: null };
  }

  /**
   * Tenant response (BP-19). Tenants confirm, dispute or correct only, never approve.
   * A confirmation records the four base-truth affirmations (BP-04).
   */
  async tenantResponse(tenancyId: string, body: unknown): Promise<TenancyDto> {
    const input = validate(TenantResponseSchema, body);
    const t = await this.prisma.tenancy.findUnique({ where: { id: tenancyId } });
    if (!t) throw new NotFound("Tenancy not found");

    if (input.kind === "CONFIRM") {
      await this.prisma.$transaction(async (tx) => {
        for (let n = 1; n <= 4; n++) {
          await tx.baseTruthAffirmation.upsert({
            where: { tenancyId_number: { tenancyId, number: n } },
            update: { answer: "yes" },
            create: { tenancyId, number: n, actorKind: "TENANT", answer: "yes" },
          });
        }
      });
      return this.transition(tenancyId, "TENANT_CONFIRM", "tenant", "tenancy.confirmed");
    }
    if (input.kind === "DISPUTE") {
      return this.transition(tenancyId, "TENANT_DISPUTE", "tenant", "tenancy.disputed");
    }
    return this.transition(tenancyId, "TENANT_CORRECT", "tenant", "tenancy.corrected");
  }

  /** Landlord reconciles a disputed record (GJ-04, source separation, BP-06). */
  async reconcile(participantId: string, tenancyId: string): Promise<TenancyDto> {
    const t = await this.prisma.tenancy.findUnique({ where: { id: tenancyId } });
    if (!t) throw new NotFound("Tenancy not found");
    await this.assertOwnership(participantId, t.propertyId);
    return this.transition(tenancyId, "RECONCILE", participantId, "tenancy.reconciled");
  }

  /** Staff reconcile a disputed record on the landlord's behalf (concierge; StaffGuard). */
  async reconcileForStaff(staffId: string, tenancyId: string): Promise<TenancyDto> {
    const t = await this.prisma.tenancy.findUnique({ where: { id: tenancyId } });
    if (!t) throw new NotFound("Tenancy not found");
    return this.transition(tenancyId, "RECONCILE", staffId, "tenancy.reconciled");
  }
}
