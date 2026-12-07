import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { LabelService } from "../../common/read/label.service.js";
import { CryptoService } from "../../common/crypto/crypto.service.js";
import { NotFound } from "../../common/errors/domain-errors.js";
import { propertyCategory } from "./property-category.js";

/**
 * Admin / Command Centre read models (PRD §26, P1-10). Staff run concierge onboarding,
 * support and every manual exception. These are read projections for the Operations board
 * and Landlord 360. Each board is a constant number of queries (no per-row reads; §44 P5).
 */
@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labels: LabelService,
    private readonly crypto: CryptoService,
  ) {}

  async overview() {
    const [landlords, properties, tenancies, openActions, controls, pendingDisputes] =
      await Promise.all([
        this.prisma.participant.count({ where: { kind: "LANDLORD" } }),
        this.prisma.property.count(),
        this.prisma.tenancy.count(),
        this.prisma.action.count({
          where: { status: { in: ["AVAILABLE", "ACKNOWLEDGED", "IN_PROGRESS", "OVERDUE", "ESCALATED"] } },
        }),
        this.prisma.platformControl.count({ where: { enabled: true } }),
        this.prisma.tenancy.count({ where: { status: "TENANT_DISPUTED" } }),
      ]);
    return { landlords, properties, tenancies, openActions, controlsEnabled: controls, pendingDisputes };
  }

  async landlords() {
    const list = await this.prisma.participant.findMany({
      where: { kind: "LANDLORD" },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { propertyLinks: true },
    });
    const profiles = await this.prisma.landlordProfile.findMany({ where: { participantId: { in: list.map((l) => l.id) } } });
    const profileBy = new Map(profiles.map((p) => [p.participantId, p]));
    // One grouped count over every property, summed per landlord in memory (no per-landlord query).
    const allPropertyIds = [...new Set(list.flatMap((l) => l.propertyLinks.map((p) => p.propertyId)))];
    const grouped = allPropertyIds.length
      ? await this.prisma.tenancy.groupBy({ by: ["propertyId"], where: { propertyId: { in: allPropertyIds } }, _count: { _all: true } })
      : [];
    const byProperty = new Map(grouped.map((g) => [g.propertyId, g._count._all]));
    return list.map((l) => {
      const propertyIds = l.propertyLinks.map((p) => p.propertyId);
      const tenancies = propertyIds.reduce((sum, id) => sum + (byProperty.get(id) ?? 0), 0);
      return {
        id: l.id,
        displayName: l.displayName,
        status: l.status,
        properties: propertyIds.length,
        tenancies,
        channel: profileBy.get(l.id)?.channel ?? "whatsapp",
        joinedAt: l.createdAt.toISOString(),
      };
    });
  }

  /** Properties board: every property with its kind (the board's sub-tabs), in constant queries. */
  async propertiesBoard() {
    const props = await this.prisma.property.findMany({
      orderBy: { createdAt: "desc" },
      take: 500,
      include: {
        participants: { include: { participant: true }, take: 1 },
        buildingRecord: true,
        tenancies: { where: { status: { not: "ENDED" } }, orderBy: { createdAt: "desc" }, take: 1, include: { participants: { include: { tenantProfile: true } } } },
      },
    });
    return props.map((p) => ({
      id: p.id,
      reference: p.reference,
      address: p.addressRaw,
      type: p.type,
      category: propertyCategory(p.type, p.unitUse),
      use: p.buildingUse,
      unit: p.unit,
      building: p.buildingRecord ? { reference: p.buildingRecord.reference, address: p.buildingRecord.addressRaw } : null,
      occupancy: p.operatingState,
      landlord: p.participants[0] ? { id: p.participants[0].participant.id, name: p.participants[0].participant.displayName } : null,
      tenant: p.tenancies[0]?.participants[0]?.tenantProfile.name ?? null,
      createdAt: p.createdAt.toISOString(),
    }));
  }

  /** Decrypt a stored contact value; null if it cannot be read. */
  private reveal(blob: unknown): string | null {
    if (typeof blob !== "string") return null;
    try {
      return this.crypto.decrypt(blob);
    } catch {
      return null;
    }
  }

  /** Landlord 360 (PRD §26): everything on file for one landlord, in a constant number of queries. */
  async landlord(id: string) {
    const p = await this.prisma.participant.findUnique({ where: { id }, include: { contactPoints: true, termsAcceptances: { orderBy: { acceptedAt: "desc" }, take: 1 } } });
    if (!p || p.kind !== "LANDLORD") throw new NotFound("Landlord not found");
    const [profileRow, links, sessions, buildings] = await Promise.all([
      this.prisma.landlordProfile.findUnique({ where: { participantId: id } }),
      this.prisma.propertyParticipant.findMany({
        where: { participantId: id },
        orderBy: { createdAt: "asc" },
        include: {
          property: {
            include: {
              tenancies: { orderBy: { createdAt: "desc" }, include: { terms: { orderBy: { version: "desc" }, take: 1 }, participants: { include: { tenantProfile: true } } } },
              timeline: { where: { eventType: "property.details_recorded" }, orderBy: { at: "desc" }, take: 3 },
            },
          },
        },
      }),
      this.prisma.conversationSession.findMany({ where: { participantId: id } }),
      this.prisma.building.findMany({ where: { landlordId: id } }),
    ]);

    const data = { ...((profileRow?.data as Record<string, unknown> | undefined) ?? {}) };
    const phone = this.reveal(data.phone);
    const email = this.reveal(data.email);
    delete data.phone;
    delete data.email;
    const contacts = p.contactPoints.map((c) => ({ channel: c.channel, value: this.reveal(c.valueEncrypted), verified: Boolean(c.verifiedAt) }));
    if (phone) contacts.push({ channel: "PHONE", value: phone, verified: false });
    if (email) contacts.push({ channel: "EMAIL", value: email, verified: false });

    // Every conversation this landlord has had: WhatsApp numbers on file plus web chat sessions.
    const addresses = new Set<string>(sessions.map((s) => s.address));
    for (const c of contacts) if (c.channel === "WHATSAPP" && c.value) addresses.add(c.value);
    const messages = addresses.size
      ? await this.prisma.messageLog.findMany({ where: { address: { in: [...addresses] } }, orderBy: { at: "asc" }, take: 500 })
      : [];
    const buildingRef = new Map(buildings.map((b) => [b.id, b.reference]));
    const naira = (k: bigint | null | undefined) => (k == null ? null : Number(k / 100n));

    return {
      id: p.id,
      displayName: p.displayName,
      status: p.status,
      channel: profileRow?.channel ?? "whatsapp",
      joinedAt: p.createdAt.toISOString(),
      termsAcceptedAt: p.termsAcceptances[0]?.acceptedAt.toISOString() ?? null,
      contacts,
      profile: data,
      properties: links.map(({ property: pr }) => ({
        id: pr.id,
        reference: pr.reference,
        address: pr.addressRaw,
        type: pr.type,
        use: pr.buildingUse,
        unitUse: pr.unitUse,
        unit: pr.unit,
        building: pr.buildingId ? buildingRef.get(pr.buildingId) ?? null : null,
        occupancy: pr.operatingState,
        state: pr.state,
        createdAt: pr.createdAt.toISOString(),
        notes: pr.timeline.map((t) => t.summary),
        tenancies: pr.tenancies.map((t) => {
          const term = t.terms[0];
          const tenant = t.participants[0]?.tenantProfile;
          const tc = (tenant?.contactPoints as { whatsapp?: string | null; email?: string | null } | null) ?? {};
          return {
            id: t.id,
            tenant: tenant?.name ?? "Tenant",
            tenantWhatsapp: tc.whatsapp ?? null,
            tenantEmail: tc.email ?? null,
            rentNaira: naira(term?.rentKobo),
            frequency: term?.frequency ?? null,
            cautionFeeNaira: naira(term?.cautionFeeKobo),
            serviceChargeNaira: naira(term?.serviceChargeKobo),
            start: t.commencementDate?.toISOString() ?? null,
            end: t.expiryDate?.toISOString() ?? null,
            status: t.status,
          };
        }),
      })),
      conversations: [...addresses].map((address) => ({
        address,
        channel: address.startsWith("web:") ? "web" : "whatsapp",
        messages: messages.filter((m) => m.address === address).map((m) => ({ direction: m.direction, body: m.body, at: m.at.toISOString() })),
      })),
    };
  }

  async operationsQueue() {
    const actions = await this.prisma.action.findMany({
      where: {
        status: { in: ["AVAILABLE", "ACKNOWLEDGED", "IN_PROGRESS", "OVERDUE", "ESCALATED"] },
      },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
      take: 100,
    });
    const properties = await this.labels.properties(actions.map((a) => a.propertyScope));
    return actions.map((a) => ({
      id: a.id,
      title: a.title,
      callToAction: a.callToAction,
      priority: a.priority,
      status: a.status,
      property: a.propertyScope ? properties.get(a.propertyScope) ?? null : null,
      link: this.actionLink(a.type),
      createdAt: a.createdAt.toISOString(),
    }));
  }

  /** Where a staff member goes to resolve an Operations-queue item (actions close from the event). */
  private actionLink(type: string): string {
    if (type === "tenancy.disputed") return "/admin/reconciliation";
    if (type === "rent.period_overdue") return "/admin/rent";
    if (type === "notice.delivery_failed") return "/admin/notices";
    if (type === "renewal.window_open") return "/admin/renewals";
    return "/admin";
  }

  async controls() {
    const controls = await this.prisma.platformControl.findMany({ orderBy: { key: "asc" } });
    return controls.map((c) => ({
      key: c.key,
      enabled: c.enabled,
      risk: c.risk,
      parentKey: c.parentKey,
    }));
  }

  private async propertyLabel(propertyId: string): Promise<string | null> {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId } });
    return p ? `${p.reference} · ${p.addressRaw}` : null;
  }

  /** Konnect / maintenance board: every issue with its Quotes and Work status (GJ-09). */
  async issuesBoard() {
    const issues = await this.prisma.maintenanceIssue.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
    const issueIds = issues.map((i) => i.id);
    const [quoteCounts, works, properties] = await Promise.all([
      issueIds.length ? this.prisma.serviceQuote.groupBy({ by: ["issueId"], where: { issueId: { in: issueIds } }, _count: { _all: true } }) : [],
      issueIds.length ? this.prisma.work.findMany({ where: { issueId: { in: issueIds } } }) : [],
      this.labels.properties(issues.map((i) => i.propertyId)),
    ]);
    const quoteByIssue = new Map(quoteCounts.map((q) => [q.issueId, q._count._all]));
    const workByIssue = new Map<string, (typeof works)[number]>();
    for (const w of works) if (!workByIssue.has(w.issueId)) workByIssue.set(w.issueId, w);
    return issues.map((i) => {
      const work = workByIssue.get(i.id);
      return {
        id: i.id,
        category: i.category,
        description: i.description,
        urgency: i.urgency,
        status: i.status,
        property: properties.get(i.propertyId) ?? null,
        quoteCount: quoteByIssue.get(i.id) ?? 0,
        workStatus: work?.status ?? null,
        workId: work?.id ?? null,
        createdAt: i.createdAt.toISOString(),
      };
    });
  }

  /** Staff view of one issue, with every Quote and the Work (no ownership gate; staff only). */
  async issueDetail(issueId: string) {
    const issue = await this.prisma.maintenanceIssue.findUnique({ where: { id: issueId } });
    if (!issue) return null;
    const [quotes, work, property] = await Promise.all([
      this.prisma.serviceQuote.findMany({ where: { issueId }, orderBy: { amountKobo: "asc" } }),
      this.prisma.work.findFirst({ where: { issueId } }),
      this.propertyLabel(issue.propertyId),
    ]);
    return {
      id: issue.id,
      category: issue.category,
      description: issue.description,
      urgency: issue.urgency,
      status: issue.status,
      property,
      createdAt: issue.createdAt.toISOString(),
      quotes: quotes.map((q) => ({ id: q.id, providerName: q.providerName, amountKobo: q.amountKobo.toString(), scope: q.scope, status: q.status })),
      work: work ? { id: work.id, status: work.status, providerName: work.providerName, acceptedAt: work.acceptedAt?.toISOString() ?? null } : null,
    };
  }

  /** Notices board: every notice with its property and delivery outcome (GJ-07). */
  async noticesBoard() {
    const notices = await this.prisma.notice.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { recipients: true } });
    const [properties, tenancies] = await Promise.all([
      this.labels.properties(notices.map((n) => n.propertyId)),
      this.labels.tenancies(notices.map((n) => n.tenancyId)),
    ]);
    return notices.map((n) => {
      const recipient = n.recipients[0];
      return {
        id: n.id,
        status: n.status,
        property: properties.get(n.propertyId) ?? null,
        tenant: n.tenancyId ? tenancies.get(n.tenancyId)?.tenant ?? null : null,
        effectiveDate: n.effectiveDate?.toISOString() ?? null,
        delivery: recipient ? (recipient.outcome === "sent" ? "sent, not confirmed" : recipient.outcome) : null,
        contentHash: n.contentHash,
        createdAt: n.createdAt.toISOString(),
      };
    });
  }

  /** Arrears board: overdue rent charges aggregated by tenancy in the database (GJ-11). */
  async arrearsBoard() {
    // Aggregate in the DB (groupBy), not by fetching rows, so the board is correct and fast at
    // any volume: one row per tenancy with arrears, oldest-due first, capped at 300 tenancies.
    const grouped = await this.prisma.rentCharge.groupBy({
      by: ["tenancyId"],
      where: { status: "OVERDUE" },
      _count: { _all: true },
      _sum: { amountKobo: true },
      _min: { dueDate: true },
      orderBy: { _min: { dueDate: "asc" } },
      take: 300,
    });
    const tenancies = await this.labels.tenancies(grouped.map((g) => g.tenancyId));
    return grouped.map((g) => {
      const label = tenancies.get(g.tenancyId);
      return {
        tenancyId: g.tenancyId,
        property: label?.property ?? null,
        tenant: label?.tenant ?? null,
        overdueCount: g._count._all,
        arrearsKobo: (g._sum.amountKobo ?? 0n).toString(),
        oldestDue: g._min.dueDate?.toISOString() ?? null,
      };
    });
  }

  /** Reconciliation queue: tenancies a tenant has disputed (GJ-04). */
  async reconciliationQueue() {
    const disputed = await this.prisma.tenancy.findMany({ where: { status: "TENANT_DISPUTED" }, orderBy: { updatedAt: "desc" }, take: 200 });
    const tenancies = await this.labels.tenancies(disputed.map((t) => t.id));
    return disputed.map((t) => {
      const label = tenancies.get(t.id);
      return { tenancyId: t.id, property: label?.property ?? null, tenant: label?.tenant ?? null, status: t.status, updatedAt: t.updatedAt.toISOString() };
    });
  }
}
