import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { OutboxService } from "../../common/outbox/outbox.service.js";
import { AuditService } from "../../common/audit/audit.service.js";
import { Forbidden, NotFound, Conflict } from "../../common/errors/domain-errors.js";

function addMonths(d: Date, n: number): Date {
  const x = new Date(d);
  x.setMonth(x.getMonth() + n);
  return x;
}
function periodMonths(frequency: string): number {
  switch (frequency) {
    case "monthly": return 1;
    case "quarterly": return 3;
    case "biannual": return 6;
    default: return 12;
  }
}
/** The start of the next rent period: 7 days on for weekly rent, whole months otherwise. */
export function nextPeriod(d: Date, frequency: string): Date {
  if (frequency === "weekly") {
    const x = new Date(d);
    x.setDate(x.getDate() + 7);
    return x;
  }
  return addMonths(d, periodMonths(frequency));
}

/**
 * Rent cycle (PRD §23, RENT, GJ-11). Charges are generated per period; the scan marks them
 * overdue and raises an Action Centre item. Rent settles directly to the landlord (BP-07):
 * Kiataker only records the payment and its evidence, it never holds money.
 */
@Injectable()
export class RentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  /** Ensure the current and next period charges exist for a tenancy. */
  async generateCharges(tenancyId: string): Promise<void> {
    const t = await this.prisma.tenancy.findUnique({
      where: { id: tenancyId },
      include: { terms: { orderBy: { version: "desc" }, take: 1 } },
    });
    const term = t?.terms[0];
    if (!t || !t.commencementDate || !term) return;
    const now = new Date();

    let start = new Date(t.commencementDate);
    let guard = 0;
    while (nextPeriod(start, term.frequency) <= now && guard < 3000) {
      start = nextPeriod(start, term.frequency);
      guard++;
    }
    for (const periodStart of [start, nextPeriod(start, term.frequency)]) {
      const periodEnd = nextPeriod(periodStart, term.frequency);
      // Until the landlord says whether the current period is paid, it is neither due nor overdue (TEN-22).
      const status = t.rentPosition === "PENDING" && periodStart <= now ? "UNCONFIRMED" : "DUE";
      await this.prisma.rentCharge.upsert({
        where: { tenancyId_periodStart: { tenancyId, periodStart } },
        update: {},
        create: { tenancyId, periodStart, periodEnd, dueDate: periodStart, amountKobo: term.rentKobo, status },
      });
    }
  }

  /** The current period whose rent the landlord has not confirmed yet, if any. */
  async unconfirmedPeriod(tenancyId: string): Promise<{ periodStart: Date; periodEnd: Date; amountKobo: bigint } | null> {
    await this.generateCharges(tenancyId);
    const c = await this.prisma.rentCharge.findFirst({ where: { tenancyId, status: "UNCONFIRMED" }, orderBy: { periodStart: "desc" } });
    return c ? { periodStart: c.periodStart, periodEnd: c.periodEnd, amountKobo: c.amountKobo } : null;
  }

  /**
   * The landlord's answer to "Has [tenant] paid rent for [period]?" (TEN-22). Paid in full records
   * the payment as reported by the landlord; Part paid keeps only the amount the landlord says is
   * outstanding; Not paid leaves the full rent owed. Only then can the period become overdue.
   */
  async confirmRentPosition(participantId: string, tenancyId: string, position: "PAID" | "PART" | "UNPAID", outstandingKobo?: bigint) {
    await this.assertOwnership(participantId, tenancyId);
    const charge = await this.prisma.rentCharge.findFirst({ where: { tenancyId, status: "UNCONFIRMED" }, orderBy: { periodStart: "desc" } });
    await this.prisma.$transaction(async (tx) => {
      await tx.tenancy.update({ where: { id: tenancyId }, data: { rentPosition: position } });
      if (!charge) return;
      const owed = position === "PART" && outstandingKobo !== undefined && outstandingKobo < charge.amountKobo ? outstandingKobo : charge.amountKobo;
      await tx.rentCharge.update({ where: { id: charge.id }, data: { status: "DUE", amountKobo: owed } });
      await this.audit.record(tx, { actor: participantId, action: "rent.position_confirmed", objectRef: `tenancy:${tenancyId}`, after: { position, outstandingKobo: owed.toString() } });
    });
    if (position === "PAID" && charge) {
      await this.settlePayment(participantId, { tenancyId, amountKobo: charge.amountKobo.toString(), reference: "Reported paid by the landlord after recording the tenancy" });
    }
    // Rent reported unpaid for a period already due is overdue now, as one decision (KO-TN-23).
    if (position !== "PAID") await this.markOverdue(tenancyId);
  }

  /** Mark due charges overdue and emit events (optionally scoped to one tenancy). */
  private async markOverdue(tenancyId?: string): Promise<void> {
    const now = new Date();
    const overdue = await this.prisma.rentCharge.findMany({
      where: { status: "DUE", dueDate: { lt: now }, ...(tenancyId ? { tenancyId } : {}) },
      take: 500,
    });
    for (const c of overdue) {
      await this.prisma.$transaction(async (tx) => {
        await tx.rentCharge.update({ where: { id: c.id }, data: { status: "OVERDUE" } });
        await this.outbox.emit(tx, "rent.period_overdue", c.tenancyId, { chargeId: c.id, amountKobo: c.amountKobo.toString() });
      });
    }
  }

  /** Scan managed tenancies: generate charges, mark overdue, emit events (every ~30s). */
  async scan(): Promise<void> {
    const tenancies = await this.prisma.tenancy.findMany({ where: { managementState: "MANAGED" }, take: 500 });
    for (const t of tenancies) await this.generateCharges(t.id);
    await this.markOverdue();
  }

  private async assertOwnership(participantId: string, tenancyId: string): Promise<string> {
    const t = await this.prisma.tenancy.findUnique({ where: { id: tenancyId } });
    if (!t) throw new NotFound("Tenancy not found");
    const link = await this.prisma.propertyParticipant.findFirst({ where: { participantId, propertyId: t.propertyId } });
    if (!link) throw new Forbidden("This tenancy is not on your account");
    return t.propertyId;
  }

  async status(participantId: string, tenancyId: string) {
    await this.assertOwnership(participantId, tenancyId);
    await this.generateCharges(tenancyId);
    await this.markOverdue(tenancyId);
    const charges = await this.prisma.rentCharge.findMany({ where: { tenancyId }, orderBy: { periodStart: "asc" } });
    const unpaid = charges.filter((c) => c.status !== "PAID" && c.status !== "UNCONFIRMED");
    const overdue = charges.filter((c) => c.status === "OVERDUE");
    const balanceKobo = unpaid.filter((c) => c.dueDate <= new Date()).reduce((s, c) => s + c.amountKobo, 0n);
    const nextDue = charges.find((c) => c.status !== "PAID" && c.status !== "UNCONFIRMED");
    return {
      overdueCount: overdue.length,
      paidCount: charges.filter((c) => c.status === "PAID").length,
      balanceKobo: balanceKobo.toString(),
      nextDue: nextDue ? { dueDate: nextDue.dueDate.toISOString(), amountKobo: nextDue.amountKobo.toString(), status: nextDue.status } : null,
      charges: charges.map((c) => ({ id: c.id, periodStart: c.periodStart.toISOString(), dueDate: c.dueDate.toISOString(), amountKobo: c.amountKobo.toString(), status: c.status })),
    };
  }

  /** Staff record an off-platform payment on the landlord's behalf (concierge; StaffGuard). */
  async recordForStaff(staffId: string, input: { tenancyId: string; amountKobo: string; reference?: string; evidenceRef?: string }) {
    const t = await this.prisma.tenancy.findUnique({ where: { id: input.tenancyId } });
    if (!t) throw new NotFound("Tenancy not found");
    return this.settlePayment(staffId, input);
  }

  /** Record an off-platform payment against the oldest unpaid charge (RENT, GJ-11). */
  async recordOffPlatform(participantId: string, input: { tenancyId: string; amountKobo: string; reference?: string; evidenceRef?: string }) {
    await this.assertOwnership(participantId, input.tenancyId);
    return this.settlePayment(participantId, input);
  }

  private async settlePayment(actorId: string, input: { tenancyId: string; amountKobo: string; reference?: string; evidenceRef?: string }) {
    await this.generateCharges(input.tenancyId);
    const charge = await this.prisma.rentCharge.findFirst({
      where: { tenancyId: input.tenancyId, status: { in: ["OVERDUE", "DUE"] } },
      orderBy: { periodStart: "asc" },
    });
    if (!charge) throw new Conflict("No rent charge is due");

    const payment = await this.prisma.$transaction(async (tx) => {
      await tx.rentCharge.update({ where: { id: charge.id }, data: { status: "PAID", paidAt: new Date() } });
      const p = await tx.payment.create({
        data: {
          tenancyId: input.tenancyId,
          rentChargeId: charge.id,
          amountKobo: BigInt(input.amountKobo),
          netKobo: BigInt(input.amountKobo), // paid to the landlord directly; no fee on it
          provenance: "off_platform",
          reference: input.reference,
          evidenceRef: input.evidenceRef,
          recordedBy: actorId,
        },
      });
      await this.outbox.emit(tx, "payment.recorded", input.tenancyId, { chargeId: charge.id, provenance: "off_platform" });
      await this.outbox.emit(tx, "receipt.issued", input.tenancyId, { paymentId: p.id });
      await this.audit.record(tx, { actor: actorId, action: "payment.record_off_platform", objectRef: `tenancy:${input.tenancyId}`, after: { chargeId: charge.id } });
      return p;
    });

    return { recorded: true, paymentId: payment.id, chargeId: charge.id };
  }
}
