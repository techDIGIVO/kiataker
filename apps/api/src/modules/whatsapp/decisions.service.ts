import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { CryptoService } from "../../common/crypto/crypto.service.js";
import { OutboundService } from "../../common/messaging/outbound.service.js";
import { NotFound, Conflict } from "../../common/errors/domain-errors.js";
import { env } from "../../common/config/env.js";
import type { MeDecision, SettleDecision, SettleDecisionResult } from "@kiataker/contracts";
import { RentService } from "../rent/rent.service.js";
import { NoticesService } from "../notices/notices.service.js";
import { PushService } from "../push/push.service.js";

/** The landlord's account layers, always in this order (KO-RUL-05). */
export const LAYERS = ["Dashboard", "Properties", "Tenancies", "Maintenance", "Notices & Agreements", "Condition Checks", "Requests", "Information"] as const;
export type Layer = (typeof LAYERS)[number];

/** Each layer's usual Menu note (KO-DB-01). */
export const LAYER_NOTES: Record<Layer, string> = {
  Dashboard: "Your decisions and settings",
  Properties: "Property Files, add a property or unit, records",
  Tenancies: "Record a tenancy, rent, get a tenant, tenant contacts",
  Maintenance: "Report a problem, Quotes and Work",
  "Notices & Agreements": "Issue a notice, tenancy agreements",
  "Condition Checks": "Condition records and what is due",
  Requests: "Request a service, open requests",
  Information: "Documents, statements, accepted terms",
};

const PRIORITY = ["Critical", "Urgent", "Overdue", "Important", "Normal"] as const;

/** One decision waiting for the landlord (an Act Now item), with what settles it. */
export interface Decision {
  key: string;
  kind: "RENT_POSITION" | "OVERDUE_RENT" | "WORKS_DONE";
  layer: Layer;
  priority: (typeof PRIORITY)[number];
  due: Date;
  title: string;
  tenancyId: string;
  chargeId?: string;
  mandateId?: string;
}

/** The record facts the Menu, the layers and the next steps are chosen from. */
export interface RecordFacts {
  addressFiles: number;
  units: number;
  unitsWithoutTenancy: number;
  addressesWithoutUnit: number;
  tenancies: number;
  vacantUnits: number;
  tenanciesWithoutCondition: number;
  acceptances: number;
  emailVerified: boolean;
  financialRecords: number;
}

const DAY = 24 * 60 * 60 * 1000;
const naira = (kobo: bigint) => `₦${Number(kobo / 100n).toLocaleString("en-NG")}`;
const ddmmyyyy = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos", day: "2-digit", month: "2-digit", year: "numeric" });
const names = (list: string[]) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
const PER: Record<string, string> = { annual: "a year", biannual: "every 6 months", quarterly: "a quarter", monthly: "a month", weekly: "a week" };

/** "1 thing needs" / "3 things need" (section 15 plural rule). */
export function thingsNeed(n: number): string {
  return n === 1 ? "1 thing needs" : `${n} things need`;
}

/** The decisions message (KO-FW-105): counts by layer, in layer order. */
export function decisionsMessage(items: Pick<Decision, "layer">[], more = false): string {
  const byLayer = LAYERS.map((l) => [l, items.filter((i) => i.layer === l).length] as const).filter(([, n]) => n > 0);
  const where = byLayer.map(([l, n]) => `${n} in ${l}`).join(", ");
  if (more) return `${items.length === 1 ? "1 more needs" : `${items.length} more need`} your decision: ${where}.`;
  return `${thingsNeed(items.length)} your decision: ${where}.`;
}

/**
 * The Menu rows (KO-DB-01): with no Property File, Properties and How it works; otherwise at most
 * three layer rows, chosen in order (Dashboard while a decision is open, the layers with open
 * decisions, the layers used most in 90 days, the rest that are relevant) and always shown in
 * layer order, then More services. Switched-off layers never appear.
 */
export function menuRows(facts: RecordFacts, decisions: Decision[], used: Partial<Record<Layer, number>>, off: Layer[] = ["Maintenance", "Requests"]): { id: string; title: string; description: string }[] {
  const more = { id: "menu:more", title: "More services", description: "Everything else you can do" };
  if (facts.addressFiles === 0 && facts.units === 0) {
    return [{ id: "menu:Properties", title: "Properties", description: LAYER_NOTES.Properties }, { id: "menu:how", title: "How it works", description: "What Kiataker does" }, more];
  }
  const relevant = new Set<Layer>(["Properties", "Tenancies"]);
  if (facts.tenancies > 0) ["Dashboard", "Notices & Agreements", "Condition Checks"].forEach((l) => relevant.add(l as Layer));
  if (facts.acceptances > 0 || facts.financialRecords > 0) relevant.add("Information");
  const chosen: Layer[] = [];
  const add = (l: Layer) => {
    if (chosen.length < 3 && !chosen.includes(l) && !off.includes(l)) chosen.push(l);
  };
  if (decisions.length) add("Dashboard");
  for (const d of [...decisions].sort(byPriority)) add(d.layer);
  for (const [l] of Object.entries(used).filter(([l]) => l !== "Dashboard").sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))) if (relevant.has(l as Layer)) add(l as Layer);
  for (const l of ["Properties", "Tenancies", "Notices & Agreements", "Condition Checks", "Information"] as Layer[]) if (relevant.has(l)) add(l);
  const count = (l: Layer) => (l === "Dashboard" ? decisions.length : decisions.filter((d) => d.layer === l).length);
  const note = (l: Layer) => (count(l) ? `${count(l)} ${count(l) === 1 ? "decision" : "decisions"} waiting` : LAYER_NOTES[l]);
  return [...LAYERS.filter((l) => chosen.includes(l)).map((l) => ({ id: `menu:${l}`, title: l, description: note(l) })), more];
}

/** Most pressing first: priority, then due date (ACT-03). */
export function byPriority(a: Decision, b: Decision): number {
  return PRIORITY.indexOf(a.priority) - PRIORITY.indexOf(b.priority) || a.due.getTime() - b.due.getTime();
}

/**
 * The next steps (KO-DB-07), from the record alone, in rule order, at most three, each named with
 * the layer it opens. Rules that need a service not built yet (the rent account) are left out.
 */
export function nextSteps(facts: RecordFacts): { label: string; layer: Layer }[] {
  const out: { label: string; layer: Layer }[] = [];
  const push = (label: string, layer: Layer) => out.length < 3 && !out.some((s) => s.label === label) && out.push({ label, layer });
  if (facts.addressFiles === 0 && facts.units === 0) push("Add a property", "Properties");
  if (facts.addressesWithoutUnit > 0 || facts.unitsWithoutTenancy > 0) push("Record a tenancy", "Tenancies");
  if (facts.tenanciesWithoutCondition > 0) push("Record condition", "Condition Checks");
  if (facts.vacantUnits > 0) push("Get a tenant", "Tenancies");
  if (!facts.emailVerified && (facts.addressFiles > 0 || facts.units > 0)) push("Add your email", "Properties");
  push("Add a property", "Properties");
  return out;
}

/**
 * Decisions waiting for each landlord, the Menu and layer facts, and the alert that brings a
 * landlord back to new decisions (KO-RUL-05, KO-DB-01 to KO-DB-08, KO-FW-117). A decision closes
 * only from its source event: an answered rent position, a payment, a notice, or Give more time
 * moving it to Waiting until its review date (ACT-04).
 */
@Injectable()
export class DecisionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Decisions");
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly outbound: OutboundService,
    private readonly rent: RentService,
    private readonly notices: NoticesService,
    private readonly push: PushService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_DECISION_ALERTS === "1") return;
    this.timer = setInterval(() => void this.alertSweep().catch((e) => this.logger.warn(`alert sweep failed: ${(e as Error).message}`)), 5 * 60 * 1000);
  }
  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tenancyIds(participantId: string): Promise<string[]> {
    const links = await this.prisma.propertyParticipant.findMany({ where: { participantId }, select: { propertyId: true } });
    const t = await this.prisma.tenancy.findMany({ where: { propertyId: { in: links.map((l) => l.propertyId) }, status: { notIn: ["ENDED"] } }, select: { id: true } });
    return t.map((x) => x.id);
  }

  /** Works for a letting the landlord arranges while `layer.maintenance` is Off, waiting to be confirmed done. */
  private async worksWaiting(participantId: string): Promise<Decision[]> {
    const lettings = await this.prisma.mandate.findMany({ where: { service: "LETTING", status: "ACTIVE", property: { participants: { some: { participantId } } } }, include: { property: true } });
    return lettings
      .filter((m) => ((m.scope as { works?: unknown[]; worksDone?: boolean } | null)?.works?.length ?? 0) > 0 && !(m.scope as { worksDone?: boolean }).worksDone)
      .map((m) => ({ key: `works:${m.id}`, kind: "WORKS_DONE" as const, layer: "Tenancies" as Layer, priority: "Normal" as const, due: m.createdAt, title: `Works at ${m.property.unit ?? m.property.addressRaw}`, tenancyId: "", mandateId: m.id }));
  }

  /** The landlord's open decisions, most pressing first. */
  async open(participantId: string): Promise<Decision[]> {
    const works = await this.worksWaiting(participantId);
    const ids = await this.tenancyIds(participantId);
    if (!ids.length) return works;
    const now = new Date();
    const [pending, overdue] = await Promise.all([
      this.prisma.tenancy.findMany({ where: { id: { in: ids }, rentPosition: "PENDING" }, include: { property: true } }),
      this.prisma.rentCharge.findMany({ where: { tenancyId: { in: ids }, status: "OVERDUE", AND: [{ OR: [{ waitUntil: null }, { waitUntil: { lte: now } }] }, { OR: [{ waitReason: null }, { waitReason: "more_time" }] }] } }),
    ]);
    const props = new Map((await this.prisma.tenancy.findMany({ where: { id: { in: overdue.map((c) => c.tenancyId) } }, include: { property: true } })).map((t) => [t.id, t.property]));
    const items: Decision[] = [
      ...pending.map((t) => ({ key: `rent_position:${t.id}`, kind: "RENT_POSITION" as const, layer: "Tenancies" as Layer, priority: "Important" as const, due: t.createdAt, title: `Rent position for ${t.property.unit ?? t.property.addressRaw}`, tenancyId: t.id })),
      ...overdue.map((c) => ({ key: `overdue:${c.id}`, kind: "OVERDUE_RENT" as const, layer: "Tenancies" as Layer, priority: "Overdue" as const, due: c.dueDate, title: `Rent overdue for ${props.get(c.tenancyId)?.unit ?? props.get(c.tenancyId)?.addressRaw ?? "a unit"}`, tenancyId: c.tenancyId, chargeId: c.id })),
    ];
    return [...items, ...works].sort(byPriority);
  }

  /** The words and options that open a decision (KO-FW-108, KO-FW-113). */
  async question(d: Decision): Promise<string> {
    if (d.kind === "WORKS_DONE") {
      const m = await this.prisma.mandate.findUnique({ where: { id: d.mandateId! }, include: { property: true } });
      return `Are the works at ${m?.property.unit ?? "the unit"} done?`;
    }
    const t = await this.prisma.tenancy.findUnique({ where: { id: d.tenancyId }, include: { property: { include: { buildingRecord: true } }, terms: { orderBy: { version: "desc" }, take: 1 }, participants: { include: { tenantProfile: true } } } });
    if (!t) return d.title;
    const tenants = t.participants.map((p) => p.tenantProfile.name);
    const term = t.terms[0];
    if (d.kind === "RENT_POSITION") {
      const c = await this.prisma.rentCharge.findFirst({ where: { tenancyId: t.id, status: "UNCONFIRMED" }, orderBy: { periodStart: "desc" } });
      const from = c ? ddmmyyyy(c.periodStart) : ddmmyyyy(t.commencementDate ?? t.createdAt);
      const to = c ? ddmmyyyy(new Date(c.periodEnd.getTime() - DAY)) : "";
      return `${tenants.length > 1 ? "Have" : "Has"} ${names(tenants)} paid rent for ${from} to ${to}? The rent is ${naira(term?.rentKobo ?? 0n)} ${PER[term?.frequency ?? "annual"] ?? ""}.`;
    }
    const c = await this.prisma.rentCharge.findUnique({ where: { id: d.chargeId! } });
    const where = `${t.property.unit ?? "the unit"}, ${t.property.buildingRecord?.addressRaw ?? t.property.addressRaw}`;
    const reported = t.rentPosition === "PART" || t.rentPosition === "UNPAID";
    return reported && c && c.periodStart <= t.createdAt
      ? `Rent for ${where} was due on ${ddmmyyyy(c.dueDate)}. ${naira(c.amountKobo)} is outstanding, as you told us. What would you like to do?`
      : `Rent for ${where} was due on ${ddmmyyyy(c?.dueDate ?? new Date())}. ${naira(c?.amountKobo ?? 0n)} has not been received through Kiataker. What would you like to do?`;
  }

  /** The buttons that settle each kind of decision, as the chat shows them (agent-choices). */
  private static readonly OPTIONS: Record<Decision["kind"], { id: string; label: string }[]> = {
    RENT_POSITION: [{ id: "PAID", label: "Paid in full" }, { id: "PART", label: "Part paid" }, { id: "UNPAID", label: "Not paid" }],
    OVERDUE_RENT: [{ id: "confirm_payment", label: "Confirm payment" }, { id: "issue_notice", label: "Issue a notice" }, { id: "more_time", label: "Give more time" }],
    WORKS_DONE: [{ id: "confirm", label: "Confirm" }, { id: "not_yet", label: "Not yet" }],
  };

  private async rentKobo(tenancyId: string): Promise<bigint | null> {
    const term = await this.prisma.tenancyTerm.findFirst({ where: { tenancyId }, orderBy: { version: "desc" } });
    return term?.rentKobo ?? null;
  }

  /** The open decisions for the app (ACT-14): the chat's question and buttons for each. */
  async forApp(participantId: string): Promise<MeDecision[]> {
    const items = await this.open(participantId);
    return Promise.all(
      items.map(async (d) => ({
        key: d.key,
        kind: d.kind,
        layer: d.layer,
        priority: d.priority,
        due: d.due.toISOString(),
        title: d.title,
        question: await this.question(d),
        options: DecisionService.OPTIONS[d.kind],
        rentKobo: d.kind === "RENT_POSITION" && d.tenancyId ? ((await this.rentKobo(d.tenancyId))?.toString() ?? null) : null,
      })),
    );
  }

  /**
   * Settle a decision from the app, through the same commands as the chat's buttons. Only a
   * decision open for this landlord can be settled, so nobody can act on another landlord's record.
   */
  async settle(participantId: string, key: string, input: SettleDecision): Promise<SettleDecisionResult> {
    const d = (await this.open(participantId)).find((x) => x.key === key);
    if (!d) throw new NotFound("That decision is no longer waiting");
    if (!DecisionService.OPTIONS[d.kind].some((o) => o.id === input.choice)) throw new Conflict("That option doesn't fit this decision");
    const done = (message: string, secureUrl: string | null = null) => ({ message, secureUrl });

    if (d.kind === "WORKS_DONE") {
      if (input.choice !== "confirm") return done("Thank you. It stays open until the works are done.");
      const m = await this.prisma.mandate.findUniqueOrThrow({ where: { id: d.mandateId! }, include: { property: true } });
      await this.prisma.mandate.update({ where: { id: m.id }, data: { scope: { ...((m.scope as Record<string, unknown>) ?? {}), worksDone: true, worksDoneAt: new Date().toISOString() } as object } });
      await this.openCase(participantId, `Works done: agree a day for the pre-listing inspection of ${m.property.unit ?? m.property.addressRaw}`);
      return done("Thank you. Our team will contact you to agree a day for the inspector's visit.");
    }

    if (d.kind === "RENT_POSITION") {
      if (input.choice === "PAID" || input.choice === "UNPAID") {
        await this.rent.confirmRentPosition(participantId, d.tenancyId, input.choice);
        return done(input.choice === "PAID"
          ? "Thank you. We've recorded the rent for this period as paid before Kiataker, as reported by you."
          : "Thank you. We've recorded the rent for this period as outstanding, as reported by you. What to do about it is now a decision.");
      }
      const rent = await this.rentKobo(d.tenancyId);
      const paid = input.amountNaira !== undefined ? BigInt(Math.round(input.amountNaira)) * 100n : 0n;
      if (!rent || paid <= 0n || paid > rent) throw new Conflict(`Enter how much was paid: more than ₦0 and no more than the rent${rent ? `, ${naira(rent)}` : ""}.`);
      if (paid === rent) {
        await this.rent.confirmRentPosition(participantId, d.tenancyId, "PAID");
        return done(`${naira(rent)} is the full rent for this period. We've recorded it as paid before Kiataker, as reported by you.`);
      }
      await this.rent.confirmRentPosition(participantId, d.tenancyId, "PART", rent - paid);
      return done(`Thank you. We've recorded ${naira(paid)} paid before Kiataker, as reported by you, and ${naira(rent - paid)} outstanding for this period.`);
    }

    // Overdue rent.
    const chargeId = d.chargeId!;
    if (input.choice === "more_time") {
      const until = await this.giveMoreTime(chargeId);
      return done(`Thank you. We'll ask you again on ${ddmmyyyy(until)}, unless the rent is paid first.`);
    }
    if (input.choice === "confirm_payment") {
      const amount = input.amountNaira !== undefined ? BigInt(Math.round(input.amountNaira)) * 100n : 0n;
      const paidOn = input.paidOn ? new Date(`${input.paidOn}T00:00:00Z`) : null;
      if (amount <= 0n) throw new Conflict("Enter the amount you received.");
      if (!paidOn || Number.isNaN(paidOn.getTime()) || paidOn > new Date()) throw new Conflict("Enter the date you received it. It can't be in the future.");
      await this.reportPayment(participantId, chargeId, amount, paidOn);
      return done("Thank you. We've recorded it as reported by you. Our team will check it before it counts as paid.");
    }
    // Issue a notice: the app has already shown that a notice costs ₦1,000, paid by the landlord.
    const template = (await this.notices.listTemplates()).find((t) => /rent arrears/i.test(t.name));
    if (!template) {
      await this.waitForNotice(chargeId);
      await this.openCase(participantId, `Prepare a Rent Arrears Demand for the overdue rent on ${d.title.replace(/^Rent overdue for /, "")}`);
      return done("That notice can't be issued here yet. Our team will contact you about it.");
    }
    const out = await this.notices.instruct(participantId, { tenancyId: d.tenancyId, templateVersionId: template.templateVersionId });
    await this.waitForNotice(chargeId);
    return done(`Thank you. We're preparing the ${template.name}. You'll approve it on a secure page before it's issued.`, `${env.WEB_BASE_URL}/t/${out.secureTaskToken}`);
  }

  /** Open a case for our team (the admin inbox), from the chat or the app. */
  async openCase(participantId: string, reason: string): Promise<void> {
    const profile = await this.prisma.landlordProfile.findUnique({ where: { participantId } });
    const data = (profile?.data as Record<string, unknown> | null) ?? {};
    const handoffs = Array.isArray(data.handoffs) ? (data.handoffs as unknown[]) : [];
    const entry = { at: new Date().toISOString(), reason: reason.slice(0, 300) };
    await this.prisma.landlordProfile.upsert({
      where: { participantId },
      update: { data: { ...data, handoffs: [...handoffs, entry] } as object },
      create: { participantId, channel: "app", data: { handoffs: [entry] } },
    });
  }

  /** Give more time: the item waits 7 days (`rent.overdueReviewDays`) unless a payment closes it first (KO-FW-115). */
  async giveMoreTime(chargeId: string): Promise<Date> {
    const until = new Date(Date.now() + 7 * DAY);
    await this.prisma.rentCharge.update({ where: { id: chargeId }, data: { waitUntil: until, waitReason: "more_time" } });
    return until;
  }

  /** A payment the landlord says they received directly: recorded as reported, checked by our team before it counts (KO-TN-19, PAY-05). */
  async reportPayment(participantId: string, chargeId: string, amountKobo: bigint, paidOn: Date) {
    const c = await this.prisma.rentCharge.findUniqueOrThrow({ where: { id: chargeId } });
    await this.prisma.$transaction([
      this.prisma.payment.create({ data: { tenancyId: c.tenancyId, rentChargeId: c.id, amountKobo, netKobo: amountKobo, provenance: "landlord_reported", status: "REPORTED", reference: `Reported by the landlord, paid ${paidOn.toISOString().slice(0, 10)}`, recordedBy: participantId } }),
      this.prisma.rentCharge.update({ where: { id: c.id }, data: { waitReason: "payment_reported", waitUntil: null } }),
    ]);
  }

  /** A notice chosen from the overdue rent item: the item waits until the notice is issued (KO-TN-23). */
  async waitForNotice(chargeId: string) {
    await this.prisma.rentCharge.update({ where: { id: chargeId }, data: { waitReason: "notice", waitUntil: null } });
  }

  /** What the record holds, for the Menu, the layers and the next steps. */
  async facts(participantId: string): Promise<RecordFacts> {
    const [files, links, profile, acceptances] = await Promise.all([
      this.prisma.building.findMany({ where: { landlordId: participantId, termsAcceptanceId: { not: null } }, select: { id: true } }),
      this.prisma.propertyParticipant.findMany({ where: { participantId }, include: { property: { include: { tenancies: { where: { status: { notIn: ["ENDED"] } }, select: { id: true } }, mandates: { where: { service: "LETTING", status: "ACTIVE" }, select: { id: true } } } } } }),
      this.prisma.landlordProfile.findUnique({ where: { participantId } }),
      this.prisma.termsAcceptance.count({ where: { participantId } }),
    ]);
    const tenancyIds = links.flatMap((l) => l.property.tenancies.map((t) => t.id));
    const [withCondition, payments] = await Promise.all([
      this.prisma.conditionCheck.findMany({ where: { tenancyId: { in: tenancyIds }, status: { in: ["CONFIRMED", "AWAITING_TENANT"] } }, select: { tenancyId: true } }),
      this.prisma.payment.count({ where: { tenancyId: { in: tenancyIds } } }),
    ]);
    const unitBuildings = new Set(links.map((l) => l.property.buildingId).filter(Boolean));
    const data = (profile?.data as Record<string, unknown> | null) ?? {};
    return {
      addressFiles: files.length,
      units: links.length,
      unitsWithoutTenancy: links.filter((l) => l.property.tenancies.length === 0 && l.property.operatingState === "Occupied").length,
      addressesWithoutUnit: files.filter((f) => !unitBuildings.has(f.id)).length,
      tenancies: tenancyIds.length,
      // A vacant unit already being let (its letting Mandate accepted) is not offered Get a tenant again (KO-DB-07 rule 5).
      vacantUnits: links.filter((l) => l.property.tenancies.length === 0 && l.property.operatingState !== "Occupied" && l.property.mandates.length === 0).length,
      tenanciesWithoutCondition: tenancyIds.filter((id) => !withCondition.some((c) => c.tenancyId === id)).length,
      acceptances,
      emailVerified: Boolean(data.emailVerifiedAt),
      financialRecords: payments,
    };
  }

  /**
   * The alert that brings a landlord back to new decisions (KO-FW-117, ACT-07): when a decision
   * opens while the landlord is outside the 24-hour window, one `decision_waiting` template (and
   * email where verified), at most once every 24 hours, never between 21:00 and 07:00 Lagos time.
   * It names only the number of decisions. While the template is not approved the WhatsApp side
   * stays in test mode; email carries the alert.
   */
  async alertSweep(now = new Date()): Promise<number> {
    const hour = Number(now.toLocaleString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", hour12: false }));
    if (hour >= 21 || hour < 7) return 0;
    const landlords = await this.prisma.propertyParticipant.findMany({ distinct: ["participantId"], select: { participantId: true }, take: 2000 });
    let sent = 0;
    for (const { participantId } of landlords) {
      const items = await this.open(participantId);
      if (!items.length) continue;
      const profile = await this.prisma.landlordProfile.findUnique({ where: { participantId } });
      const data = (profile?.data as Record<string, unknown> | null) ?? {};
      const last = data.decisionAlert as { at: string; keys: string[] } | undefined;
      const fresh = items.filter((i) => !last?.keys.includes(i.key));
      if (!fresh.length || (last && now.getTime() - new Date(last.at).getTime() < DAY)) continue;
      const contacts = await this.prisma.contactPoint.findMany({ where: { participantId } });
      const sessions = await this.prisma.conversationSession.findMany({ where: { participantId }, select: { address: true } });
      const addresses = [...sessions.map((s) => s.address), ...contacts.filter((c) => c.channel === "WHATSAPP").map((c) => this.crypto.decrypt(c.valueEncrypted))];
      const lastIn = addresses.length ? await this.prisma.messageLog.findFirst({ where: { address: { in: addresses }, direction: "in" }, orderBy: { at: "desc" } }) : null;
      if (lastIn && now.getTime() - lastIn.at.getTime() < DAY) continue; // inside the window: the chat shows decisions first
      const first = String(data.fullName ?? "").split(/\s+/)[0] || "there";
      const text = `Hello ${first}, you have ${items.length} thing(s) waiting for your decision on Kiataker.`;
      const whatsapp = contacts.find((c) => c.channel === "WHATSAPP");
      if (whatsapp) await this.outbound.whatsapp(this.crypto.decrypt(whatsapp.valueEncrypted), text, { name: "decision_waiting", params: [first, String(items.length)] });
      // The app gets the same alert, with nothing about any tenant, amount or arrears (ACT-07).
      await this.push.notifyParticipant(participantId, "A decision is waiting", "Open Kiataker to review it.", { type: "decision_waiting", route: "/" }).catch(() => undefined);
      if (data.emailVerifiedAt && typeof data.email === "string") await this.outbound.email(this.crypto.decrypt(data.email), "A decision is waiting on Kiataker", `${text}\n\nOpen your chat with Kiataker and reply MENU to see it.`);
      await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...data, decisionAlert: { at: now.toISOString(), keys: items.map((i) => i.key) } } as object } });
      sent++;
    }
    return sent;
  }
}
