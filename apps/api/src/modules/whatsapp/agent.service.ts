import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { CryptoService } from "../../common/crypto/crypto.service.js";
import { AiService } from "./ai.service.js";
import { PropertyService } from "../property/property.service.js";
import { BuildingService, type UnitUse } from "../property/building.service.js";
import { TenancyService } from "../tenancy/tenancy.service.js";
import { MaintenanceService } from "../maintenance/maintenance.service.js";
import { StatementService } from "../information/statement.service.js";
import { ActionService } from "../action/action.service.js";
import { RentService } from "../rent/rent.service.js";
import { normalizePhone, readContact } from "./chat-input.util.js";
import { AGENT_SYSTEM_PROMPT, buildAgentContext, historyToTurns, parseAgentReply, type AgentRecords } from "./agent.prompt.js";
import type { OutMsg } from "./conversation.service.js";

export type ChatChannel = "whatsapp" | "web";

/** The Claude model the agent uses when the admin has not chosen a Claude model. */
export const DEFAULT_AGENT_MODEL = "claude-sonnet-5-5";
const MAX_TOOL_ROUNDS = 8;
const HISTORY_MESSAGES = 40;

/** Tools the agent may call. Each runs a normal application command for this landlord only. */
const TOOLS = [
  {
    name: "save_landlord_details",
    description: "Save or update details about the landlord you are talking to. Call it as soon as you learn any of these. Only include fields you learned; omitted fields are kept.",
    input_schema: {
      type: "object",
      properties: {
        full_name: { type: "string", description: "Their full name" },
        preferred_name: { type: "string", description: "How they like to be addressed, e.g. 'Mrs Adebisi', 'Chief', 'Tunde'" },
        phone: { type: "string", description: "Their phone number as given" },
        email: { type: "string" },
        email_declined: { type: "boolean", description: "True if they chose not to give an email" },
        residence: { type: "string", enum: ["nigeria", "diaspora"] },
        country: { type: "string", description: "Country they live in, if abroad" },
        city: { type: "string" },
        landlord_type: { type: "string", enum: ["individual", "company", "representative"], description: "Owns personally, through a company, or manages for someone else" },
        company_name: { type: "string" },
        represents: { type: "string", description: "Who they manage for, if a representative" },
        portfolio_size: { type: "string", description: "How many properties or units they have, as they describe it" },
        portfolio_complete: { type: "boolean", description: "True once they say they have no more properties to add for now" },
        needs: { type: "array", items: { type: "string" }, description: "What they want help with, e.g. rent collection, maintenance, renewals, finding tenants" },
        heard_about: { type: "string", description: "How they heard about Kiataker" },
        notes: { type: "string", description: "Anything else useful for the team" },
      },
    },
  },
  {
    name: "add_property",
    description: "Create a Property File for the landlord. Management starts at creation. Only call after the landlord confirmed the summary. For a building with several rentable units, list the units; each becomes its own Property File in one building.",
    input_schema: {
      type: "object",
      required: ["address", "property_type", "building_use"],
      properties: {
        address: { type: "string", description: "Full address including area and state" },
        property_type: { type: "string", description: "The type the landlord gave, with bedrooms for a home: e.g. '3-bedroom flat', '4-bedroom detached duplex', 'bungalow', 'shop', 'office'" },
        building_use: { type: "string", enum: ["RESIDENTIAL", "COMMERCIAL", "MIXED_USE"] },
        occupancy: { type: "string", enum: ["occupied", "vacant", "partly_occupied", "unknown"] },
        units: {
          type: "array",
          description: "Only for a building with 2 or more rentable units",
          items: {
            type: "object",
            required: ["label", "use"],
            properties: {
              label: { type: "string", description: "e.g. 'Flat 1 (2-bedroom)', 'Shop A'" },
              use: { type: "string", enum: ["RESIDENTIAL", "SHOP", "OFFICE", "WAREHOUSE", "OTHER_BUSINESS"] },
            },
          },
        },
        notes: { type: "string", description: "Features or anything else they mentioned" },
      },
    },
  },
  {
    name: "record_tenancy",
    description: "Record an existing tenancy on one of the landlord's properties, as the landlord states it. Only call after the landlord confirmed the summary.",
    input_schema: {
      type: "object",
      required: ["property_reference", "tenant_name", "rent_naira", "frequency", "start_date"],
      properties: {
        property_reference: { type: "string", description: "The property's reference, e.g. KT-2026-05A509" },
        tenant_name: { type: "string" },
        tenant_phone: { type: "string" },
        tenant_email: { type: "string" },
        rent_naira: { type: "number", description: "Rent per period in naira" },
        frequency: { type: "string", enum: ["monthly", "quarterly", "biannual", "annual"] },
        start_date: { type: "string", description: "Start of the current term, YYYY-MM-DD" },
        end_date: { type: "string", description: "End of the current term, YYYY-MM-DD. Omit if unknown" },
        caution_fee_naira: { type: "number" },
        service_charge_naira: { type: "number" },
        notice_period: { type: "string" },
        current_term_rent_paid: { type: "boolean", description: "True if the landlord says the tenant has already paid the rent for the current term" },
        notify_tenant: { type: "boolean", description: "True if the landlord agreed that Kiataker should message the tenant to confirm the details" },
      },
    },
  },
  {
    name: "report_issue",
    description: "Log a repair or maintenance problem on one of the landlord's properties, after they confirmed it.",
    input_schema: {
      type: "object",
      required: ["property_reference", "category", "description"],
      properties: {
        property_reference: { type: "string" },
        category: { type: "string", description: "e.g. Plumbing, Electrical, Roofing, Other" },
        description: { type: "string" },
        urgency: { type: "string", enum: ["NORMAL", "URGENT"] },
      },
    },
  },
  {
    name: "get_account_summary",
    description: "Money collected, settled and outstanding across the landlord's tenancies, and the items that need their decision.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "request_human",
    description: "Hand the conversation to the Kiataker support team when the landlord asks for a person or needs something you cannot do.",
    input_schema: { type: "object", required: ["reason"], properties: { reason: { type: "string" } } },
  },
] as const;

type ContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
type ApiMessage = { role: "user" | "assistant"; content: string | unknown[] };

/**
 * The conversational agent (PRD §24). Runs on Claude when an Anthropic key is configured in
 * /admin/ai or the environment; otherwise the deterministic engine in ConversationService keeps
 * the channel working. It reads the person's own records, collects onboarding details one
 * question at a time, and writes through the same services the app uses, so everything lands
 * in the admin. It never approves money, signatures or legal steps (WA-07, WA-12).
 */
@Injectable()
export class AgentService {
  private readonly logger = new Logger("AgentService");

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly ai: AiService,
    private readonly properties: PropertyService,
    private readonly buildings: BuildingService,
    private readonly tenancies: TenancyService,
    private readonly maintenance: MaintenanceService,
    private readonly statements: StatementService,
    private readonly actions: ActionService,
    private readonly rent: RentService,
  ) {}

  /** The Anthropic key and model to use, or null when the agent is not configured. */
  async config(): Promise<{ key: string; model: string } | null> {
    const key = (await this.ai.resolveKey("anthropic"))?.key;
    if (!key) return null;
    const cfg = await this.ai.getConfig();
    const model = cfg.provider === "anthropic" && cfg.model.startsWith("claude") ? cfg.model : DEFAULT_AGENT_MODEL;
    return { key, model };
  }

  /** Reply to the latest inbound message (already in the message log) for this conversation. */
  async reply(channel: ChatChannel, address: string): Promise<OutMsg[]> {
    const cfg = await this.config();
    if (!cfg) throw new Error("agent not configured");

    let participantId = await this.findParticipant(channel, address);
    const log = await this.prisma.messageLog.findMany({ where: { channel, address }, orderBy: { at: "desc" }, take: HISTORY_MESSAGES });
    const turns = historyToTurns(log.reverse());
    if (turns.length === 0) turns.push({ role: "user", content: "Hello" });

    const messages: ApiMessage[] = turns.map((t) => ({ role: t.role, content: t.content }));
    const ensure = async () => (participantId ??= await this.createParticipant(channel, address));

    // Built once per reply: the system prompt must not change between tool rounds, because the
    // model's signed thinking blocks are bound to it. Tool results report what was saved.
    const context = buildAgentContext(await this.records(channel, address, participantId), new Date());
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const res = await this.callClaude(cfg, context, messages);
      const content = res.content as ContentBlock[];
      const toolUses = content.filter((b): b is Extract<ContentBlock, { type: "tool_use" }> => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || toolUses.length === 0) {
        const text = content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n").trim();
        return this.toOut(text);
      }
      messages.push({ role: "assistant", content });
      const results: unknown[] = [];
      for (const use of toolUses) {
        const result = await this.runTool(use.name, use.input ?? {}, channel, address, () => ensure());
        results.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify(result), ...(("error" in result) ? { is_error: true } : {}) });
      }
      messages.push({ role: "user", content: results });
    }
    this.logger.warn("Agent hit the tool-round limit");
    return [{ type: "text", text: "Sorry, I got a little tangled there. Could you say that again?" }];
  }

  private toOut(raw: string): OutMsg[] {
    const { text, choices } = parseAgentReply(raw);
    const body = text || "Sorry, could you say that again?";
    if (choices.length === 0) return [{ type: "text", text: body }];
    return [{ type: "buttons", text: body, buttons: choices.map((c) => ({ id: `qr:${c}`, title: c })) }];
  }

  private async callClaude(cfg: { key: string; model: string }, context: string, messages: ApiMessage[]) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const res = await fetch(`${process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com"}/v1/messages`, {
        method: "POST",
        signal: controller.signal,
        headers: { "x-api-key": cfg.key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: 1024,
          system: [
            { type: "text", text: AGENT_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
            { type: "text", text: context },
          ],
          tools: TOOLS,
          messages,
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new Error(`anthropic responded ${res.status} ${detail.slice(0, 200)}`);
      }
      return (await res.json()) as { content: unknown[]; stop_reason: string };
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- Tools ----

  private async runTool(name: string, input: Record<string, unknown>, channel: ChatChannel, address: string, ensure: () => Promise<string>): Promise<Record<string, unknown>> {
    try {
      if (name === "save_landlord_details") return await this.saveDetails(await ensure(), channel, input);
      if (name === "add_property") return await this.addProperty(await ensure(), input);
      if (name === "record_tenancy") return await this.recordTenancy(await ensure(), channel, address, input);
      if (name === "report_issue") return await this.reportIssue(await ensure(), input);
      if (name === "get_account_summary") return await this.accountSummary(await this.findParticipant(channel, address));
      if (name === "request_human") return await this.requestHuman(await this.findParticipant(channel, address), channel, String(input.reason ?? ""));
      return { error: `Unknown tool ${name}` };
    } catch (e) {
      this.logger.warn(`Agent tool ${name} failed: ${(e as Error).message}`);
      return { error: (e as Error).message || "That did not work" };
    }
  }

  private async saveDetails(participantId: string, channel: ChatChannel, input: Record<string, unknown>) {
    const current = await this.profile(participantId);
    const next: Record<string, unknown> = { ...current };
    const str = (k: string) => (typeof input[k] === "string" && (input[k] as string).trim() ? (input[k] as string).trim() : undefined);
    const map: [string, string][] = [
      ["full_name", "fullName"], ["preferred_name", "preferredName"], ["residence", "residence"], ["country", "country"], ["city", "city"],
      ["landlord_type", "landlordType"], ["company_name", "companyName"], ["represents", "represents"], ["portfolio_size", "portfolioSize"],
      ["heard_about", "heardAbout"], ["notes", "notes"],
    ];
    for (const [from, to] of map) if (str(from)) next[to] = str(from);
    if (typeof input.email_declined === "boolean") next.emailDeclined = input.email_declined;
    if (typeof input.portfolio_complete === "boolean") next.portfolioComplete = input.portfolio_complete;
    if (Array.isArray(input.needs)) next.needs = (input.needs as unknown[]).map(String).slice(0, 10);
    const problems: string[] = [];
    if (str("email")) {
      const c = readContact(str("email")!);
      if (c && "email" in c) next.email = this.crypto.encrypt(c.email);
      else problems.push("That email address does not look valid");
    }
    if (str("phone")) {
      const phone = normalizePhone(str("phone")!);
      if (phone) next.phone = this.crypto.encrypt(phone);
      else problems.push("That phone number does not look valid");
    }
    await this.prisma.landlordProfile.upsert({
      where: { participantId },
      update: { data: next as object },
      create: { participantId, channel, data: next as object },
    });
    const name = (next.preferredName as string | undefined) ?? (next.fullName as string | undefined);
    if (name) await this.prisma.participant.update({ where: { id: participantId }, data: { displayName: (next.fullName as string | undefined) ?? name } });
    return problems.length ? { saved: true, problems } : { saved: true };
  }

  private async addProperty(participantId: string, input: Record<string, unknown>) {
    const address = String(input.address ?? "").trim();
    const use = String(input.building_use ?? "RESIDENTIAL") as "RESIDENTIAL" | "COMMERCIAL" | "MIXED_USE";
    const occupancy = { occupied: "Occupied", vacant: "Vacant", partly_occupied: "Partly occupied" }[String(input.occupancy ?? "")] ?? null;
    const type = typeof input.property_type === "string" ? input.property_type.slice(0, 120) : null;
    const units = Array.isArray(input.units) ? (input.units as { label?: string; use?: string }[]) : [];

    const created: { id: string; reference: string; address: string }[] = [];
    let buildingRef: string | undefined;
    if (units.length >= 2) {
      const b = await this.buildings.create(participantId, address);
      buildingRef = b.reference;
      for (const u of units.slice(0, 50)) {
        const res = await this.buildings.addUnit(participantId, b.id, { unitUse: (u.use ?? "RESIDENTIAL") as UnitUse, label: u.label });
        created.push({ id: res.unit.id, reference: res.unit.reference, address: res.unit.addressRaw });
      }
    } else {
      const p = await this.properties.create(participantId, { addressRaw: address, buildingUse: use, acceptMandate: true });
      created.push({ id: p.id, reference: p.reference, address: p.addressRaw });
    }
    await this.prisma.property.updateMany({ where: { id: { in: created.map((c) => c.id) } }, data: { type, operatingState: occupancy } });
    if (typeof input.notes === "string" && input.notes.trim()) {
      await this.prisma.propertyTimelineEvent.createMany({
        data: created.map((c) => ({ propertyId: c.id, eventType: "property.details_recorded", summary: `Details from the landlord: ${String(input.notes).slice(0, 500)}` })),
      });
    }
    return { created: created.map(({ reference, address }) => ({ reference, address })), ...(buildingRef ? { building: buildingRef } : {}) };
  }

  private async recordTenancy(participantId: string, channel: ChatChannel, address: string, input: Record<string, unknown>) {
    const ref = String(input.property_reference ?? "").trim().toUpperCase();
    const props = await this.properties.listForLandlord(participantId);
    const prop = props.find((p) => p.reference.toUpperCase() === ref);
    if (!prop) return { error: `No property with reference ${ref} on this landlord's account. Their properties: ${props.map((p) => p.reference).join(", ") || "none"}` };

    const naira = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? String(Math.round(v * 100)) : undefined);
    const rentKobo = naira(input.rent_naira);
    if (!rentKobo) return { error: "The rent amount is missing or invalid" };
    const start = new Date(String(input.start_date ?? ""));
    if (Number.isNaN(start.getTime())) return { error: "The start date is missing or invalid; use YYYY-MM-DD" };
    let end = input.end_date ? new Date(String(input.end_date)) : null;
    if (!end || Number.isNaN(end.getTime())) {
      end = new Date(start);
      end.setFullYear(end.getFullYear() + 1);
    }

    const tenant: { name: string; whatsapp?: string; email?: string } = { name: String(input.tenant_name ?? "").trim() };
    if (typeof input.tenant_phone === "string" && input.tenant_phone.trim()) {
      const phone = normalizePhone(input.tenant_phone);
      if (!phone) return { error: "The tenant's phone number does not look valid" };
      if (channel === "whatsapp" && phone === normalizePhone(address)) return { error: "That is the landlord's own number, not the tenant's" };
      tenant.whatsapp = phone;
    }
    if (typeof input.tenant_email === "string" && input.tenant_email.trim()) {
      const c = readContact(input.tenant_email);
      if (!c || !("email" in c)) return { error: "The tenant's email does not look valid" };
      tenant.email = c.email;
    }

    // The same tenant on the same property is already on file: never record it twice.
    const existing = await this.prisma.tenancy.findFirst({
      where: { propertyId: prop.id, status: { notIn: ["ENDED"] }, participants: { some: { tenantProfile: { name: { equals: tenant.name, mode: "insensitive" } } } } },
    });
    if (existing) return { error: `A tenancy for ${tenant.name} on ${prop.reference} is already recorded. Nothing new was saved.` };

    const tenancy = await this.tenancies.recordExisting(participantId, {
      propertyId: prop.id,
      tenant,
      terms: {
        rentKobo,
        frequency: input.frequency,
        cautionFeeKobo: naira(input.caution_fee_naira),
        serviceChargeKobo: naira(input.service_charge_naira),
        noticePeriod: typeof input.notice_period === "string" ? input.notice_period : undefined,
        commencementDate: start.toISOString(),
        expiryDate: end.toISOString(),
      },
      accuracyAcknowledged: true,
    });
    await this.prisma.property.update({ where: { id: prop.id }, data: { operatingState: "Occupied" } });
    // Rent the landlord says is already paid is recorded as off-platform and landlord-reported
    // (PAY-05: never shown as bank-verified), so the tenancy does not open as overdue.
    let rentPaid = "not stated";
    if (input.current_term_rent_paid === true) {
      await this.rent.recordOffPlatform(participantId, { tenancyId: tenancy.id, amountKobo: rentKobo, reference: "Reported paid by the landlord when the tenancy was recorded" });
      rentPaid = "current term recorded as paid (landlord-reported)";
    }
    let tenantNotified: string = "not requested";
    if (input.notify_tenant === true && (tenant.whatsapp || tenant.email)) {
      const out = await this.tenancies.notify(participantId, tenancy.id);
      tenantNotified = out.delivery.status === "sent" ? `sent by ${out.delivery.channel}` : out.delivery.status === "test_mode" ? "messaging is in test mode, so nothing was sent yet; the team will follow up" : "could not be sent; the team will follow up";
    }
    return { recorded: true, property: prop.reference, tenant: tenant.name, term: `${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`, rentPaid, tenantNotified };
  }

  private async reportIssue(participantId: string, input: Record<string, unknown>) {
    const ref = String(input.property_reference ?? "").trim().toUpperCase();
    const prop = (await this.properties.listForLandlord(participantId)).find((p) => p.reference.toUpperCase() === ref);
    if (!prop) return { error: `No property with reference ${ref} on this landlord's account` };
    await this.maintenance.report(participantId, {
      propertyId: prop.id,
      category: String(input.category ?? "Other"),
      description: String(input.description ?? ""),
      urgency: input.urgency === "URGENT" ? "URGENT" : "NORMAL",
    });
    return { logged: true, property: prop.reference, next: "The team will source quotes for the landlord to compare and accept" };
  }

  private async accountSummary(participantId: string | null) {
    if (!participantId) return { note: "Nothing on file yet" };
    const [s, summary] = await Promise.all([this.statements.forLandlord(participantId), this.actions.summary(participantId)]);
    const n = (k: string) => `₦${(BigInt(k) / 100n).toLocaleString("en-NG")}`;
    const items = summary.allClear ? [] : (await this.actions.list(participantId, "act")).items.map((a) => a.title);
    return {
      properties: s.totals.properties,
      tenancies: s.totals.tenancies,
      charged: n(s.totals.chargedKobo),
      collected: n(s.totals.collectedKobo),
      settledToLandlord: n(s.totals.netToLandlordKobo),
      outstanding: n(s.totals.outstandingKobo),
      needsDecision: items,
    };
  }

  /** Hand off to support. A visitor who is not a landlord (a tenant, a provider) gets no account. */
  private async requestHuman(participantId: string | null, channel: ChatChannel, reason: string) {
    this.logger.log(`Support handoff requested (${channel})`);
    if (!participantId) return { handedOff: true, note: "The support team sees this conversation in the admin inbox" };
    const current = await this.profile(participantId);
    const handoffs = Array.isArray(current.handoffs) ? (current.handoffs as unknown[]) : [];
    await this.prisma.landlordProfile.upsert({
      where: { participantId },
      update: { data: { ...current, handoffs: [...handoffs, { at: new Date().toISOString(), reason: reason.slice(0, 300) }] } as object },
      create: { participantId, channel, data: { handoffs: [{ at: new Date().toISOString(), reason: reason.slice(0, 300) }] } },
    });
    return { handedOff: true, note: "The support team sees this conversation in the admin inbox" };
  }

  // ---- Identity and records ----

  /** The landlord behind this conversation, if one exists yet. Never creates anything. */
  private async findParticipant(channel: ChatChannel, address: string): Promise<string | null> {
    if (channel === "whatsapp") {
      const contact = await this.prisma.contactPoint.findUnique({ where: { channel_valueHash: { channel: "WHATSAPP", valueHash: this.crypto.valueHash(address) } } });
      return contact?.participantId ?? null;
    }
    const session = await this.prisma.conversationSession.findUnique({ where: { channel_address: { channel, address } } });
    return session?.participantId ?? null;
  }

  /**
   * Create the landlord at the first thing worth recording (a greeting creates nothing, SI-WA-03).
   * On WhatsApp the verified number is the identity. On the web the browser session is: the
   * number they type is kept on the profile, unverified, and never claims a WhatsApp identity.
   */
  private async createParticipant(channel: ChatChannel, address: string): Promise<string> {
    const participant = await this.prisma.$transaction(async (tx) => {
      const p = await tx.participant.create({ data: { displayName: "Landlord", kind: "LANDLORD", status: "ACTIVE", phoneVerified: channel === "whatsapp" } });
      if (channel === "whatsapp") {
        await tx.contactPoint.create({ data: { participantId: p.id, channel: "WHATSAPP", valueHash: this.crypto.valueHash(address), valueEncrypted: this.crypto.encrypt(address), verifiedAt: new Date(), primary: true } });
      }
      // Combined acceptance of Terms, Mandate and Privacy (ACC-02), recorded with the channel.
      const docs = await tx.termsDocument.findMany({ include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
      const acc = await tx.termsAcceptance.create({ data: { participantId: p.id, channel } });
      for (const d of docs) for (const v of d.versions) await tx.termsAcceptanceVersion.create({ data: { acceptanceId: acc.id, termsVersionId: v.id } });
      await tx.landlordProfile.create({ data: { participantId: p.id, channel, data: {} } });
      await tx.conversationSession.upsert({
        where: { channel_address: { channel, address } },
        update: { participantId: p.id },
        create: { channel, address, participantId: p.id },
      });
      return p;
    });
    return participant.id;
  }

  private async profile(participantId: string): Promise<Record<string, unknown>> {
    const row = await this.prisma.landlordProfile.findUnique({ where: { participantId } });
    return (row?.data as Record<string, unknown> | undefined) ?? {};
  }

  /** What the agent knows: the landlord's details (contacts decrypted), properties and tenancies. */
  private async records(channel: ChatChannel, address: string, participantId: string | null): Promise<AgentRecords> {
    const base: AgentRecords = { channel, ...(channel === "whatsapp" ? { phone: address } : {}) };
    if (!participantId) return base;
    const [participant, profile, links] = await Promise.all([
      this.prisma.participant.findUnique({ where: { id: participantId } }),
      this.profile(participantId),
      this.prisma.propertyParticipant.findMany({
        where: { participantId },
        include: {
          property: {
            include: {
              buildingRecord: true,
              tenancies: { include: { terms: { orderBy: { version: "desc" }, take: 1 }, participants: { include: { tenantProfile: true } } }, orderBy: { createdAt: "desc" } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
    ]);
    const shown: Record<string, unknown> = { ...profile };
    for (const k of ["phone", "email"]) {
      if (typeof shown[k] === "string") {
        try {
          shown[k] = this.crypto.decrypt(shown[k] as string);
        } catch {
          delete shown[k];
        }
      }
    }
    delete shown.handoffs;
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    return {
      ...base,
      landlord: {
        displayName: participant?.displayName ?? "Landlord",
        profile: shown,
        properties: links.map(({ property: p }) => ({
          reference: p.reference,
          address: p.addressRaw,
          type: p.type,
          use: p.buildingUse,
          occupancy: p.operatingState,
          building: p.buildingRecord?.reference ?? null,
          tenancies: p.tenancies.map((t) => ({
            tenant: t.participants[0]?.tenantProfile.name ?? "Tenant",
            rentNaira: t.terms[0] ? Number(t.terms[0].rentKobo / 100n) : 0,
            frequency: t.terms[0]?.frequency ?? "",
            start: day(t.commencementDate),
            end: day(t.expiryDate),
            status: t.status,
          })),
        })),
      },
    };
  }
}
