import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { NdpaService } from "../ndpa/ndpa.service.js";
import { NotFound } from "../../common/errors/domain-errors.js";

/**
 * Landlord self-service read models for the mobile app. Every query is scoped to
 * the authenticated landlord's own properties (resolved via PropertyParticipant),
 * so a landlord only ever sees their portfolio. Each board is a constant number
 * of queries (no per-row reads), matching the admin read-model discipline (§44).
 */
@Injectable()
export class MeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ndpa: NdpaService,
  ) {}

  /**
   * Delete the signed-in landlord's account (App Store Guideline 5.1.1(v)). Anonymises their
   * personal data and revokes every session via the NDPA erasure path; legally-retained records
   * are kept and disclosed. After this the caller's token is dead — the app signs out.
   */
  async deleteAccount(participantId: string) {
    return this.ndpa.eraseSelf(participantId);
  }

  /** The caller's active sessions for the Devices screen (SI-APP-08). */
  async sessions(participantId: string, currentSid?: string) {
    const rows = await this.prisma.session.findMany({
      where: { participantId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { updatedAt: "desc" },
    });
    return rows.map((s) => ({
      id: s.id,
      label: s.deviceId ?? "Unknown device",
      current: !!currentSid && s.id === currentSid,
      createdAt: s.createdAt.toISOString(),
      lastActiveAt: s.updatedAt.toISOString(),
    }));
  }

  /** "Sign out this device": revoke a session that belongs to the caller (SI-APP-08). */
  async revokeSession(participantId: string, sessionId: string): Promise<{ ok: true }> {
    const res = await this.prisma.session.updateMany({
      where: { id: sessionId, participantId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) throw new NotFound("Session not found");
    return { ok: true };
  }

  private async propertyIdsFor(landlordId: string): Promise<string[]> {
    const links = await this.prisma.propertyParticipant.findMany({
      where: { participantId: landlordId },
      select: { propertyId: true },
    });
    return [...new Set(links.map((l) => l.propertyId))];
  }

  /** The landlord's properties, each with its tenancy count and any overdue rent. */
  async properties(landlordId: string) {
    const ids = await this.propertyIdsFor(landlordId);
    if (ids.length === 0) return [];

    const [props, tenancies] = await Promise.all([
      this.prisma.property.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: "desc" } }),
      this.prisma.tenancy.findMany({ where: { propertyId: { in: ids } }, select: { id: true, propertyId: true, rentPosition: true } }),
    ]);
    const tenancyToProp = new Map(tenancies.map((t) => [t.id, t.propertyId]));
    // TEN-22: a tenancy whose rent basis isn't confirmed contributes no overdue count.
    const confirmedTenancy = new Set(tenancies.filter((t) => t.rentPosition !== "PENDING").map((t) => t.id));
    const overdue = tenancies.length
      ? await this.prisma.rentCharge.findMany({
          where: { tenancyId: { in: tenancies.map((t) => t.id) }, status: "OVERDUE" },
          select: { tenancyId: true },
        })
      : [];

    const countByProp = new Map<string, number>();
    for (const t of tenancies) countByProp.set(t.propertyId, (countByProp.get(t.propertyId) ?? 0) + 1);
    const overdueByProp = new Map<string, number>();
    for (const o of overdue) {
      if (!confirmedTenancy.has(o.tenancyId)) continue;
      const pid = tenancyToProp.get(o.tenancyId);
      if (pid) overdueByProp.set(pid, (overdueByProp.get(pid) ?? 0) + 1);
    }

    return props.map((p) => ({
      id: p.id,
      reference: p.reference,
      address: p.addressRaw,
      use: useLabel(p.buildingUse, p.unitUse),
      building: p.building,
      unit: p.unit,
      isUnit: Boolean(p.buildingId),
      state: p.state,
      tenancies: countByProp.get(p.id) ?? 0,
      overdue: overdueByProp.get(p.id) ?? 0,
    }));
  }

  /** The landlord's tenancies across every property. */
  async tenancies(landlordId: string) {
    const ids = await this.propertyIdsFor(landlordId);
    if (ids.length === 0) return [];
    const tenancies = await this.prisma.tenancy.findMany({
      where: { propertyId: { in: ids } },
      include: {
        property: true,
        participants: { include: { tenantProfile: true } },
        terms: { orderBy: { version: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "desc" },
    });
    return tenancies.map((t) => ({
      id: t.id,
      property: `${t.property.reference} · ${t.property.addressRaw}`,
      tenant: t.participants[0]?.tenantProfile?.name ?? null,
      status: t.status,
      rentConfirmation: (t.rentPosition !== "PENDING" ? "confirmed" : "not_confirmed") as "confirmed" | "not_confirmed",
      rentKobo: t.terms[0] ? t.terms[0].rentKobo.toString() : null,
      frequency: t.terms[0]?.frequency ?? null,
      commencementDate: t.commencementDate?.toISOString() ?? null,
      expiryDate: t.expiryDate?.toISOString() ?? null,
    }));
  }

  /** One property with its tenancies and recent timeline — scoped to the landlord. */
  async propertyDetail(landlordId: string, propertyId: string) {
    const link = await this.prisma.propertyParticipant.findFirst({
      where: { participantId: landlordId, propertyId },
    });
    if (!link) throw new NotFound("Property not found");
    const property = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new NotFound("Property not found");

    const [tenancies, timeline] = await Promise.all([
      this.prisma.tenancy.findMany({
        where: { propertyId },
        include: {
          property: true,
          participants: { include: { tenantProfile: true } },
          terms: { orderBy: { version: "desc" }, take: 1 },
        },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.propertyTimelineEvent.findMany({
        where: { propertyId },
        orderBy: { at: "desc" },
        take: 8,
      }),
    ]);

    return {
      id: property.id,
      reference: property.reference,
      address: property.addressRaw,
      use: useLabel(property.buildingUse, property.unitUse),
      buildingUse: property.buildingUse,
      state: property.state,
      isUnit: Boolean(property.buildingId),
      building: property.building,
      unit: property.unit,
      tenancies: tenancies.map((t) => ({
        id: t.id,
        property: `${t.property.reference} · ${t.property.addressRaw}`,
        tenant: t.participants[0]?.tenantProfile?.name ?? null,
        status: t.status,
        rentConfirmation: (t.rentPosition !== "PENDING" ? "confirmed" : "not_confirmed") as "confirmed" | "not_confirmed",
        rentKobo: t.terms[0] ? t.terms[0].rentKobo.toString() : null,
        frequency: t.terms[0]?.frequency ?? null,
        commencementDate: t.commencementDate?.toISOString() ?? null,
        expiryDate: t.expiryDate?.toISOString() ?? null,
      })),
      timeline: timeline.map((e) => ({ id: e.id, type: e.eventType, summary: e.summary, at: e.at.toISOString() })),
    };
  }

  /** The landlord's sealed documents (agreements), with signature progress. */
  async documents(landlordId: string) {
    const ids = await this.propertyIdsFor(landlordId);
    if (ids.length === 0) return [];
    const [tenancies, props] = await Promise.all([
      this.prisma.tenancy.findMany({ where: { propertyId: { in: ids } }, select: { id: true, propertyId: true } }),
      this.prisma.property.findMany({ where: { id: { in: ids } }, select: { id: true, reference: true, addressRaw: true } }),
    ]);
    const tenancyIds = tenancies.map((t) => t.id);
    if (tenancyIds.length === 0) return [];
    const docs = await this.prisma.sealedDocument.findMany({
      where: { tenancyId: { in: tenancyIds } },
      include: { signatures: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const tenancyToProp = new Map(tenancies.map((t) => [t.id, t.propertyId]));
    const propLabel = new Map(props.map((p) => [p.id, `${p.reference} · ${p.addressRaw}`]));
    return docs.map((d) => ({
      id: d.id,
      reference: d.reference,
      type: d.type,
      title: d.title,
      status: d.status,
      signaturesTotal: d.signatures.length,
      signaturesSigned: d.signatures.filter((s) => s.status === "SIGNED").length,
      tenancy: d.tenancyId ? propLabel.get(tenancyToProp.get(d.tenancyId) ?? "") ?? null : null,
      createdAt: d.createdAt.toISOString(),
    }));
  }

  /** The landlord's notices, with truthful delivery status (BP-16). */
  async notices(landlordId: string) {
    const ids = await this.propertyIdsFor(landlordId);
    if (ids.length === 0) return [];
    const [notices, props] = await Promise.all([
      this.prisma.notice.findMany({ where: { propertyId: { in: ids } }, include: { recipients: true }, orderBy: { createdAt: "desc" }, take: 100 }),
      this.prisma.property.findMany({ where: { id: { in: ids } }, select: { id: true, reference: true, addressRaw: true } }),
    ]);
    const propLabel = new Map(props.map((p) => [p.id, `${p.reference} · ${p.addressRaw}`]));
    return notices.map((n) => {
      const r = n.recipients[0];
      return {
        id: n.id,
        status: n.status,
        property: propLabel.get(n.propertyId) ?? null,
        contentHash: n.contentHash,
        effectiveDate: n.effectiveDate?.toISOString() ?? null,
        serviceDate: n.serviceDate?.toISOString() ?? null,
        delivery: r ? (r.outcome === "sent" ? "sent, not confirmed" : r.outcome) : null,
        createdAt: n.createdAt.toISOString(),
      };
    });
  }
}

const UNIT_USE: Record<string, string> = {
  RESIDENTIAL: "Residential",
  SHOP: "Shop",
  OFFICE: "Office",
  WAREHOUSE: "Warehouse",
  OTHER_BUSINESS: "Business",
};
const BUILDING_USE: Record<string, string> = {
  RESIDENTIAL: "Residential",
  COMMERCIAL: "Commercial",
  MIXED_USE: "Mixed-use",
};

function useLabel(buildingUse: string, unitUse: string | null): string {
  if (unitUse) return UNIT_USE[unitUse] ?? unitUse;
  return BUILDING_USE[buildingUse] ?? buildingUse;
}
