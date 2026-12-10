import { Injectable } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { ACQUISITION_SOURCES } from "@kiataker/contracts";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { LabelService } from "../../common/read/label.service.js";
import { CryptoService } from "../../common/crypto/crypto.service.js";
import { Conflict, NotFound } from "../../common/errors/domain-errors.js";
import { propertyCategory } from "./property-category.js";

/**
 * Admin / Command Centre read models (PRD §26, P1-10). Staff run concierge onboarding,
 * support and every manual exception. These are read projections for the Operations board
 * and Landlord 360. Each board is a constant number of queries (no per-row reads; §44 P5).
 */
/** How a landlord says they first heard of Kiataker (script P6.01). */
const HEARD_ABOUT: Record<string, string> = {
  CDC: "CDC meeting", CDA: "CDA meeting", KIATAKER_EVENT: "Kiataker event", ONLINE: "Online",
  ANOTHER_LANDLORD: "Another landlord", FRIEND_OR_FAMILY: "Friend or family", OTHER: "Other",
};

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
      const data = (profileBy.get(l.id)?.data as Record<string, unknown> | undefined) ?? {};
      const acquisition = (data.acquisition as { lga?: string; source?: string; place?: string } | undefined) ?? null;
      return {
        id: l.id,
        displayName: l.displayName,
        status: l.status,
        properties: propertyIds.length,
        tenancies,
        channel: profileBy.get(l.id)?.channel ?? "whatsapp",
        lga: acquisition?.lga ?? null,
        source: acquisition?.source ?? null,
        place: acquisition?.place ?? null,
        heardAbout: typeof data.heardAbout === "string" ? data.heardAbout : HEARD_ABOUT[String((data.acquisitionSelfReport as { source?: string } | undefined)?.source)] ?? null,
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

  // ---- Field acquisition (PRD §3.2: LG and LCDA, then CDC, then CDA) ----

  /** Field links with how many landlords came in through each, and landlords per LG or LCDA. */
  /**
   * Get a tenant coverage (KO-GT-02): the communities Kiataker gets tenants in, set by Operations,
   * and the addresses waiting to be placed in their community.
   */
  async lettingCoverage() {
    const [row, waiting] = await Promise.all([
      this.prisma.setting.findUnique({ where: { key: "letting.coverage" } }),
      this.prisma.building.findMany({ where: { termsAcceptanceId: { not: null } }, orderBy: { updatedAt: "desc" }, take: 2000 }),
    ]);
    return {
      communities: ((row?.value as { communities?: string[] } | undefined)?.communities ?? []),
      addresses: waiting
        .filter((b) => ((b.details as Record<string, unknown> | null) ?? {}).placementRequested && !((b.details as Record<string, unknown> | null) ?? {}).community)
        .map((b) => ({ reference: b.reference, address: b.addressRaw, lga: b.lga, lcda: b.lcda, requestedAt: String(((b.details as Record<string, unknown>) ?? {}).placementRequested ?? "") })),
    };
  }

  async setLettingCoverage(staffId: string, body: { communities?: unknown }) {
    const communities = (Array.isArray(body.communities) ? body.communities : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 500);
    await this.prisma.setting.upsert({ where: { key: "letting.coverage" }, update: { value: { communities }, author: staffId }, create: { key: "letting.coverage", value: { communities }, author: staffId } });
    return { communities };
  }

  /** Place an address in its community (KO-GT-02). The landlord is told the result in the chat when they return. */
  async placeAddress(staffId: string, reference: string, body: { community?: unknown }) {
    const b = await this.prisma.building.findUnique({ where: { reference } });
    if (!b) throw new NotFound("Address not found");
    const community = typeof body.community === "string" ? body.community.trim().slice(0, 160) : "";
    if (!community) throw new Conflict("Enter the community");
    await this.prisma.building.update({ where: { id: b.id }, data: { details: { ...((b.details as Record<string, unknown> | null) ?? {}), community, placedBy: staffId, placedAt: new Date().toISOString() } as object } });
    return { reference, community };
  }

  async acquisitionLinks() {
    const [links, profiles, eventRow] = await Promise.all([
      this.prisma.acquisitionLink.findMany({ orderBy: { createdAt: "desc" }, take: 500 }),
      this.prisma.landlordProfile.findMany({ select: { participantId: true, data: true, updatedAt: true }, take: 20000 }),
      this.prisma.setting.findUnique({ where: { key: "agent.event" } }),
    ]);
    // Landlords who asked the team to visit their CDA, newest first.
    const visits = profiles
      .map((p) => ({ p, cda: ((p.data as Record<string, unknown> | null) ?? {}).cda as Record<string, unknown> | undefined }))
      .filter((x) => x.cda?.member !== undefined || x.cda?.name);
    const names = new Map(
      (await this.prisma.participant.findMany({ where: { id: { in: visits.map((v) => v.p.participantId) } }, select: { id: true, displayName: true } })).map((x) => [x.id, x.displayName]),
    );
    const cdaContacts = visits
      .map(({ p, cda }) => ({
        landlordId: p.participantId,
        name: names.get(p.participantId) ?? "Landlord",
        phone: this.reveal(((p.data as Record<string, unknown> | null) ?? {}).phone),
        member: cda?.member ?? null,
        cda: cda?.name ?? null,
        roles: cda?.roles ?? null,
        visitRequested: cda?.visitRequested ?? null,
        visitNotes: cda?.visitNotes ?? null,
        at: (cda?.at as string | undefined) ?? p.updatedAt.toISOString(),
      }))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const byCode = new Map<string, number>();
    const byLga = new Map<string, number>();
    for (const p of profiles) {
      const a = ((p.data as Record<string, unknown> | null) ?? {}).acquisition as { code?: string; lga?: string } | undefined;
      if (a?.code) byCode.set(a.code, (byCode.get(a.code) ?? 0) + 1);
      if (a?.lga) byLga.set(a.lga, (byLga.get(a.lga) ?? 0) + 1);
    }
    return {
      links: links.map((l) => ({ id: l.id, code: l.code, lga: l.lga, source: l.source, place: l.place, note: l.note, active: l.active, createdAt: l.createdAt.toISOString(), landlords: byCode.get(l.code) ?? 0 })),
      byLga: [...byLga.entries()].map(([lga, landlords]) => ({ lga, landlords })).sort((a, b) => b.landlords - a.landlords),
      event: (eventRow?.value as { active?: boolean; title?: string; lga?: string; cda?: string } | undefined) ?? { active: false, title: "", lga: "", cda: "" },
      cdaContacts,
    };
  }

  /** Switch the live event on or off (Kiana welcomes people to it and asks about their CDA). */
  async setEvent(staffId: string, body: { active?: unknown; title?: unknown; lga?: unknown; cda?: unknown }) {
    const value = {
      active: body.active === true,
      title: typeof body.title === "string" ? body.title.trim().slice(0, 200) : "",
      lga: typeof body.lga === "string" ? body.lga.trim().slice(0, 80) : "",
      cda: typeof body.cda === "string" ? body.cda.trim().slice(0, 120) : "",
    };
    if (value.active && (!value.title || !value.lga)) throw new Conflict("Enter the event's name and its LG or LCDA");
    await this.prisma.setting.upsert({ where: { key: "agent.event" }, update: { value, author: staffId }, create: { key: "agent.event", value, author: staffId } });
    return value;
  }

  async createAcquisitionLink(staffId: string, body: { lga?: unknown; source?: unknown; place?: unknown; note?: unknown }) {
    const input = this.acquisitionInput(body);
    // Six characters, no look-alikes (0/O, 1/I), so a code read aloud or typed from a flyer works.
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
      try {
        const link = await this.prisma.acquisitionLink.create({ data: { code, ...input, note: typeof body.note === "string" ? body.note.trim().slice(0, 200) || null : null, createdBy: staffId } });
        return { id: link.id, code: link.code };
      } catch {
        /* code taken: try another */
      }
    }
    throw new Conflict("Could not create a link code. Please try again.");
  }

  async setAcquisitionLinkActive(id: string, active: boolean) {
    await this.prisma.acquisitionLink.update({ where: { id }, data: { active } });
    return { id, active };
  }

  /** Staff record where they met a landlord (any LG or LCDA name; the list only suggests). */
  async setLandlordAcquisition(staffId: string, id: string, body: { lga?: unknown; source?: unknown; place?: unknown }) {
    const input = this.acquisitionInput(body);
    const row = await this.prisma.landlordProfile.findUnique({ where: { participantId: id } });
    const data = (row?.data as Record<string, unknown> | undefined) ?? {};
    const previous = (data.acquisition as Record<string, unknown> | undefined) ?? {};
    const acquisition = { ...previous, ...input, setBy: staffId, at: new Date().toISOString() };
    await this.prisma.landlordProfile.upsert({
      where: { participantId: id },
      update: { data: { ...data, acquisition } as object },
      create: { participantId: id, channel: "concierge", data: { acquisition } as object },
    });
    return { acquisition };
  }

  private acquisitionInput(body: { lga?: unknown; source?: unknown; place?: unknown }) {
    const lga = typeof body.lga === "string" ? body.lga.trim().slice(0, 80) : "";
    if (!lga) throw new Conflict("Enter the LG or LCDA");
    const source = typeof body.source === "string" && ACQUISITION_SOURCES.some((s) => s.id === body.source) ? body.source : "other";
    const place = typeof body.place === "string" ? body.place.trim().slice(0, 120) || null : null;
    return { lga, source, place };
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
    const p = await this.prisma.participant.findUnique({
      where: { id },
      include: { contactPoints: true, termsAcceptances: { orderBy: { acceptedAt: "desc" }, include: { versions: { include: { termsVersion: { include: { document: true } } } } } } },
    });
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
              timeline: { where: { eventType: { in: ["property.details_recorded", "mandate.accepted", "service.requested"] } }, orderBy: { at: "desc" }, take: 5 },
              mandates: { where: { service: { not: null } }, orderBy: { createdAt: "desc" }, include: { organisation: true } },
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
      // Each acceptance is its own record: the Terms of Use and any service Mandate are never combined.
      acceptances: p.termsAcceptances.map((a) => ({
        at: a.acceptedAt.toISOString(),
        channel: a.channel,
        ip: a.ip,
        documents: a.versions.map((v) => ({ kind: v.termsVersion.document.kind, version: v.termsVersion.version })),
        // The Acceptance Record generated at the moment of acceptance (MT-2026-003, RM-2026-002).
        record: (a.record as Record<string, unknown> | null) ?? null,
      })),
      // Each address put on record by the Terms of Use, with the basis the landlord stated (PRD v2.02).
      addressFiles: buildings
        .filter((b) => b.termsAcceptanceId)
        .map((b) => ({
          reference: b.reference,
          address: b.addressRaw,
          basis: b.basis,
          authority: b.authorityEvidence,
          lga: b.lga,
          lcda: b.lcda,
          details: b.details,
          buildings: b.structures,
          units: links.filter((l) => l.property.buildingId === b.id).map((l) => l.property.unit ?? l.property.reference),
          createdAt: b.createdAt.toISOString(),
        })),
      termsAcceptedAt: p.termsAcceptances.find((a) => a.versions.some((v) => v.termsVersion.document.kind === "TERMS_OF_USE"))?.acceptedAt.toISOString() ?? null,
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
        mandates: pr.mandates.map((m) => ({ service: m.service, company: m.organisation.legalName, status: m.status, scope: m.scope, from: m.effectiveFrom?.toISOString() ?? null })),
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
