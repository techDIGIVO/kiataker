import { Injectable, Logger } from "@nestjs/common";
import { createHash } from "node:crypto";
import { LETTING_MANDATE, TERMS_OF_USE, legalPlainText, type LegalText } from "@kiataker/contracts";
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
import {
  BEDROOM_TYPES, CHOICE_KEYS, CHOICE_QUESTIONS, COMMERCIAL_TYPES, buildingUseFor, choiceReplyId, matchTypedOption, optionLabel, parseChoiceReplyId, propertyTypeLabel,
  type ChoiceKey, type ChoiceOption, type FixedChoiceKey,
} from "./agent-choices.js";
import type { OutMsg } from "./conversation.service.js";

export type ChatChannel = "whatsapp" | "web";

/** Who is on the other end of an acceptance: recorded with it as evidence (ACC-02). */
export interface ChatMeta {
  ip?: string;
  device?: string;
}

/** The agent's state for one conversation, kept on its ConversationSession. */
interface AgentState {
  /** The fixed-choice question waiting for an answer; nothing typed is accepted until it is answered. */
  pending?: { key: ChoiceKey; options: ChoiceOption[] };
  /** Answers given by tapping an option, used by the next add_property, record_tenancy or letting request. */
  draft?: Record<string, string>;
}

export const REALTY_COMPANY = "KIATAKER REALTY LTD";
const ACCEPT = "accept";
const NOT_NOW = "not_now";
const PROPERTY_KEYS = ["property_type", "bedrooms", "property_use", "occupancy", "participant_basis"];
const LETTING_KEYS = ["which_property", "letting_availability", "tenant_preference", "asking_rent", "letting_notes"];
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** The Claude model the agent uses when the admin has not chosen a Claude model. */
export const DEFAULT_AGENT_MODEL = "claude-sonnet-5-5";
const MAX_TOOL_ROUNDS = 8;
const HISTORY_MESSAGES = 60;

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
        country: { type: "string", description: "Country they live in, if abroad" },
        city: { type: "string" },
        company_name: { type: "string", description: "The company, if they add properties for a company" },
        represents: { type: "string", description: "Who they act for, if they act for the owner" },
        portfolio_size: { type: "string", description: "How many properties or units they have, as they describe it" },
        portfolio_complete: { type: "boolean", description: "True once they say they have no more properties to add for now" },
        needs: { type: "array", items: { type: "string" }, description: "What they want help with, e.g. rent collection, maintenance, renewals, finding tenants" },
        notes: { type: "string", description: "Anything else useful for the team" },
      },
    },
  },
  {
    name: "ask_choice",
    description:
      "Ask a fixed-choice question. The landlord sees the options as buttons and must tap one; typed answers are refused, and the answer is recorded from the option tapped. Use it for every question listed under Fixed-choice questions; never ask those as open questions or list their options in text. Only `message` is shown to the landlord, so put everything you want to say in it, ending with the question. Calling it ends your turn.",
    input_schema: {
      type: "object",
      required: ["question", "message"],
      properties: {
        question: { type: "string", enum: CHOICE_KEYS },
        message: { type: "string", description: "What the landlord reads above the options: any acknowledgement, then the question. Do not list the options." },
      },
    },
  },
  {
    name: "add_property",
    description:
      "Create a Property File for the landlord, after they accepted the Terms of Use, answered the fixed-choice property questions and confirmed your summary. The type, use, occupancy and basis are taken from the options they tapped. Creating a Property File does not appoint anyone to manage or let it. For a building with several rentable units, list the units; each becomes its own Property File in one building.",
    input_schema: {
      type: "object",
      required: ["address"],
      properties: {
        address: { type: "string", description: "Full address including area and state" },
        units: {
          type: "array",
          description: "Only for a building with 2 or more rentable units",
          items: {
            type: "object",
            required: ["label", "use"],
            properties: {
              label: { type: "string", description: "What the unit is, e.g. '4-bedroom duplex', 'Flat 1 (2-bedroom)', 'Shop A'" },
              use: { type: "string", enum: ["RESIDENTIAL", "SHOP", "OFFICE", "WAREHOUSE", "OTHER_BUSINESS"] },
              occupied: { type: "boolean", description: "Whether this unit has a tenant now, if the landlord said" },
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
      required: ["property_reference", "tenant_name", "rent_naira", "start_date"],
      properties: {
        property_reference: { type: "string", description: "The property's reference, e.g. KT-2026-05A509" },
        tenant_name: { type: "string" },
        tenant_phone: { type: "string" },
        tenant_email: { type: "string" },
        rent_naira: { type: "number", description: "Rent per period in naira" },
        frequency: { type: "string", enum: ["monthly", "quarterly", "biannual", "annual"], description: "Taken from the rent_frequency option they tapped when there is one" },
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
    name: "save_letting_request",
    description: "Save the open details of a request to find a tenant (letting): the asking rent and anything else they said. The property, availability and tenant preference are fixed-choice questions.",
    input_schema: {
      type: "object",
      required: ["asking_rent_naira"],
      properties: {
        asking_rent_naira: { type: "number", description: "The rent they want per period, in naira" },
        notes: { type: "string", description: "Anything else they want the team to know" },
      },
    },
  },
  {
    name: "request_property_management",
    description: "Record a request for bespoke property management on one of the landlord's properties. The team prepares a proposal with its own scope, fees and Mandate; nothing is accepted in chat.",
    input_schema: {
      type: "object",
      required: ["property_reference", "details"],
      properties: {
        property_reference: { type: "string" },
        details: { type: "string", description: "What they want managed, in their words" },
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
  async reply(channel: ChatChannel, address: string, input: { text?: string; replyId?: string } = {}, meta: ChatMeta = {}): Promise<OutMsg[]> {
    const cfg = await this.config();
    if (!cfg) throw new Error("agent not configured");

    let participantId = await this.findParticipant(channel, address);
    const ensure = async () => (participantId ??= await this.createParticipant(channel, address));
    const state = await this.loadState(channel, address);
    let justRecorded: string | undefined;

    // A fixed-choice question is open: only one of its options answers it. Anything else gets the
    // options again, without calling the model, so the answer is always one of the listed values.
    if (state.pending) {
      const tapped = parseChoiceReplyId(input.replyId);
      const picked = tapped
        ? tapped.key === state.pending.key ? state.pending.options.find((o) => o.id === tapped.optionId) : undefined
        : matchTypedOption(state.pending.options, input.text ?? "");
      if (!picked) return [this.choiceMessage(channel, state.pending.key, "Please choose one of the options below 👇", state.pending.options)];
      const key = state.pending.key;
      delete state.pending;
      justRecorded = await this.recordChoice(key, picked, state, channel, ensure, meta);
      await this.saveState(channel, address, state);
    }

    const log = await this.prisma.messageLog.findMany({ where: { channel, address }, orderBy: { at: "desc" }, take: HISTORY_MESSAGES });
    const turns = historyToTurns(log.reverse());
    if (turns.length === 0) turns.push({ role: "user", content: "Hello" });
    const messages: ApiMessage[] = turns.map((t) => ({ role: t.role, content: t.content }));

    // Built once per reply: the system prompt must not change between tool rounds, because the
    // model's signed thinking blocks are bound to it. Tool results report what was saved.
    const context = buildAgentContext({ ...(await this.records(channel, address, participantId, state)), justRecorded }, new Date());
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
      let question: OutMsg[] | null = null;
      for (const use of toolUses) {
        let result: Record<string, unknown>;
        if (use.name === "ask_choice" && !question) {
          const asked = await this.askChoice(use.input ?? {}, channel, address, participantId, state);
          if ("out" in asked) question = asked.out as OutMsg[];
          result = "out" in asked ? { shown: true } : asked;
        } else {
          result = await this.runTool(use.name, use.input ?? {}, channel, address, () => ensure(), state);
        }
        results.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify(result), ...(("error" in result) ? { is_error: true } : {}) });
      }
      await this.saveState(channel, address, state);
      // The question ends the turn: the landlord's tap is the next message.
      if (question) return question;
      messages.push({ role: "user", content: results });
    }
    this.logger.warn("Agent hit the tool-round limit");
    return [{ type: "text", text: "Sorry, I got a little tangled there. Could you say that again?" }];
  }

  /** The label of a tapped option, for the message log (WhatsApp sends only the option's id). */
  async choiceLabel(channel: ChatChannel, address: string, replyId: string): Promise<string | undefined> {
    const tapped = parseChoiceReplyId(replyId);
    if (!tapped) return undefined;
    const { pending } = await this.loadState(channel, address);
    return pending?.key === tapped.key ? pending.options.find((o) => o.id === tapped.optionId)?.label : undefined;
  }

  /**
   * Record the field link (LG or LCDA, channel, place) a conversation started from. The first link
   * wins: a landlord met at a CDA keeps that tag even if they later open another link.
   */
  async tagAcquisition(channel: ChatChannel, address: string, code: string): Promise<void> {
    const link = await this.prisma.acquisitionLink.findUnique({ where: { code: code.toUpperCase() } });
    if (!link?.active) return;
    const acquisition = { code: link.code, lga: link.lga, source: link.source, place: link.place, at: new Date().toISOString() };
    const row = await this.prisma.conversationSession.findUnique({ where: { channel_address: { channel, address } } });
    const data = (row?.data as Record<string, unknown> | null) ?? {};
    if (!data.acquisition) {
      await this.prisma.conversationSession.upsert({
        where: { channel_address: { channel, address } },
        update: { data: { ...data, acquisition } as object },
        create: { channel, address, data: { acquisition } },
      });
    }
    const participantId = await this.findParticipant(channel, address);
    if (participantId) {
      const profile = await this.profile(participantId);
      if (!profile.acquisition) await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...profile, acquisition } as object } });
    }
  }

  // ---- Fixed-choice questions ----

  /** Show a fixed-choice question, or say why it is not needed (the model then carries on). */
  private async askChoice(input: Record<string, unknown>, channel: ChatChannel, address: string, participantId: string | null, state: AgentState): Promise<{ out: OutMsg[] } | Record<string, unknown>> {
    const key = String(input.question ?? "") as ChoiceKey;
    if (!(CHOICE_KEYS as readonly string[]).includes(key)) return { error: `Unknown question ${key}` };
    const message = (typeof input.message === "string" && input.message.trim()) || (key in CHOICE_QUESTIONS ? CHOICE_QUESTIONS[key as FixedChoiceKey].prompt : "Please choose:");
    const draft = (state.draft ??= {});

    let options: ChoiceOption[];
    let doc: LegalText | undefined;
    if (key === "terms") {
      if (participantId && (await this.hasAccepted(participantId, TERMS_OF_USE))) return { skipped: "They already accepted the current Terms of Use. Carry on." };
      options = [{ id: ACCEPT, label: "I accept" }, { id: NOT_NOW, label: "Not now" }];
      doc = TERMS_OF_USE;
    } else if (key === "letting_mandate") {
      const missing = [];
      if (!participantId || !(await this.hasAccepted(participantId, TERMS_OF_USE))) missing.push("ask_choice terms");
      if (!draft.which_property) missing.push("ask_choice which_property");
      if (!draft.letting_availability) missing.push("ask_choice letting_availability");
      if (!draft.asking_rent) missing.push("save_letting_request with the asking rent");
      if (!draft.tenant_preference) missing.push("ask_choice tenant_preference");
      if (missing.length) return { error: `Before the Mandate: ${missing.join(", ")}` };
      options = [{ id: ACCEPT, label: "I accept the Mandate" }, { id: NOT_NOW, label: "Not now" }];
      doc = LETTING_MANDATE;
    } else if (key === "which_property") {
      const props = participantId ? await this.properties.listForLandlord(participantId) : [];
      if (props.length === 0) return { error: "They have no property on file yet. Add the property first." };
      if (props.length === 1) {
        draft.which_property = props[0]!.reference;
        return { selected: props[0]!.addressRaw, note: "Their only property was selected. Carry on." };
      }
      options = props.slice(0, 10).map((p) => ({ id: p.reference, label: p.addressRaw.slice(0, 72) }));
    } else {
      const q = CHOICE_QUESTIONS[key as FixedChoiceKey];
      if (key === "bedrooms" && draft.property_type && !BEDROOM_TYPES.has(draft.property_type)) return { skipped: "No bedroom count is needed for this type. Carry on." };
      if (key === "property_use" && draft.property_type && COMMERCIAL_TYPES.has(draft.property_type)) return { skipped: "Business premises: recorded as business use. Carry on." };
      options = q.options;
    }

    state.pending = { key, options };
    return { out: doc ? this.documentMessages(channel, key, message, doc, options) : [this.choiceMessage(channel, key, message, options)] };
  }

  /**
   * Record a tapped option where it belongs. Acceptances are written at once, with their evidence.
   * Returns what was recorded, for the model to acknowledge (it must not ask the question again).
   */
  private async recordChoice(key: ChoiceKey, picked: ChoiceOption, state: AgentState, channel: ChatChannel, ensure: () => Promise<string>, meta: ChatMeta): Promise<string> {
    const draft = (state.draft ??= {});
    if (key === "terms") {
      if (picked.id !== ACCEPT) return "They tapped Not now on the Terms of Use. Nothing was accepted and no property can be added yet.";
      await this.accept(await ensure(), channel, meta, TERMS_OF_USE);
      return "They accepted the Terms of Use just now. Thank them briefly and ask for the property's full address.";
    }
    if (key === "letting_mandate") {
      const done = picked.id === ACCEPT ? await this.acceptLettingMandate(await ensure(), channel, meta, draft) : null;
      for (const k of LETTING_KEYS) delete draft[k];
      if (!done) return "They tapped Not now on the letting Mandate. Nothing was started and the letting answers were cleared.";
      return `They accepted the letting Mandate just now. It is active for ${done}. The letting request is complete: confirm it and say the team will be in touch about viewings. Do not ask any letting question again.`;
    }
    if (key === "residence") {
      await this.saveDetails(await ensure(), channel, { residence: picked.id });
    } else if (key === "heard_about") {
      await this.saveDetails(await ensure(), channel, { heard_about: picked.label });
    } else {
      if (key === "property_type") for (const k of PROPERTY_KEYS) delete draft[k];
      draft[key] = picked.id;
    }
    return `They tapped "${picked.label}" for ${key}. It is saved. Acknowledge it and move on; do not ask ${key} again.`;
  }

  /** A question with its options as buttons (up to 3) or a list. Strict: the input waits for a tap. */
  private choiceMessage(channel: ChatChannel, key: ChoiceKey, text: string, options: ChoiceOption[]): OutMsg {
    const ids = options.map((o) => ({ id: choiceReplyId(key, o.id), title: o.label }));
    if (options.length <= 3) return { type: "buttons", text, buttons: ids, strict: true };
    return { type: "list", text, button: "Choose", items: ids, strict: true };
  }

  /**
   * A document to accept. On the website it is a card the landlord reads to the end before
   * "accept" works. WhatsApp has no such card, so the text comes first, then the buttons.
   */
  private documentMessages(channel: ChatChannel, key: ChoiceKey, text: string, doc: LegalText, options: ChoiceOption[]): OutMsg[] {
    const buttons = options.map((o) => ({ id: choiceReplyId(key, o.id), title: o.label }));
    if (channel === "web") return [{ type: "document", text, doc, buttons }];
    const chunks: string[] = [];
    let cur = "";
    for (const part of legalPlainText(doc).split("\n\n")) {
      if (cur && cur.length + part.length > 3500) {
        chunks.push(cur);
        cur = "";
      }
      cur = cur ? `${cur}\n\n${part}` : part;
    }
    if (cur) chunks.push(cur);
    return [...chunks.map((c) => ({ type: "text" as const, text: c })), { type: "buttons", text, buttons, strict: true }];
  }

  private async loadState(channel: ChatChannel, address: string): Promise<AgentState> {
    const row = await this.prisma.conversationSession.findUnique({ where: { channel_address: { channel, address } } });
    const data = (row?.data as Record<string, unknown> | null) ?? {};
    return ((data.agent as AgentState | undefined) ?? {}) as AgentState;
  }

  private async saveState(channel: ChatChannel, address: string, state: AgentState) {
    const row = await this.prisma.conversationSession.findUnique({ where: { channel_address: { channel, address } } });
    const data = { ...((row?.data as Record<string, unknown> | null) ?? {}), agent: state };
    await this.prisma.conversationSession.upsert({
      where: { channel_address: { channel, address } },
      update: { data: data as object },
      create: { channel, address, data: data as object },
    });
  }

  // ---- Terms and Mandates: separate documents, separate acceptances ----

  /** The organisation a document belongs to: the Terms to KIA TAKER LTD, the letting Mandate to KIATAKER REALTY LTD. */
  private async organisationFor(doc: LegalText): Promise<string> {
    if (doc.company === REALTY_COMPANY) {
      const org = await this.prisma.organisation.findFirst({ where: { legalName: REALTY_COMPANY } });
      return (org ?? (await this.prisma.organisation.create({ data: { legalName: REALTY_COMPANY, kind: "PROPERTY_MANAGER", active: true, createdBy: "agent" } }))).id;
    }
    const org = await this.prisma.organisation.findFirst({ where: { kind: "PLATFORM_OPERATOR" } });
    if (!org) throw new Error("Platform organisation not seeded");
    return org.id;
  }

  /** The stored version of the text shown now. A changed text becomes the next version. */
  private async currentVersion(doc: LegalText): Promise<{ id: string; organisationId: string }> {
    const hash = sha256(legalPlainText(doc));
    const organisationId = await this.organisationFor(doc);
    const where = doc.kind === "MANDATE" ? { kind: doc.kind, organisationId } : { kind: doc.kind };
    const document = (await this.prisma.termsDocument.findFirst({ where, include: { versions: true } }))
      ?? { ...(await this.prisma.termsDocument.create({ data: { kind: doc.kind, organisationId } })), versions: [] };
    const same = document.versions.find((v) => v.contentHash === hash);
    if (same) return { id: same.id, organisationId };
    const next = Math.max(0, ...document.versions.map((v) => v.version)) + 1;
    try {
      const v = await this.prisma.termsVersion.create({ data: { termsDocumentId: document.id, version: next, contentHash: hash, effectiveFrom: new Date() } });
      return { id: v.id, organisationId };
    } catch {
      // Another conversation recorded this version at the same moment.
      const v = await this.prisma.termsVersion.findFirstOrThrow({ where: { termsDocumentId: document.id, contentHash: hash } });
      return { id: v.id, organisationId };
    }
  }

  private async hasAccepted(participantId: string, doc: LegalText): Promise<boolean> {
    const hash = sha256(legalPlainText(doc));
    const n = await this.prisma.termsAcceptanceVersion.count({ where: { acceptance: { participantId }, termsVersion: { contentHash: hash } } });
    return n > 0;
  }

  /** Record an acceptance of one document, with channel, time, IP and device (ACC-02). */
  private async accept(participantId: string, channel: ChatChannel, meta: ChatMeta, doc: LegalText): Promise<{ acceptanceId: string; termsVersionId: string; organisationId: string }> {
    const version = await this.currentVersion(doc);
    const acc = await this.prisma.termsAcceptance.create({
      data: { participantId, channel, ip: meta.ip?.slice(0, 64), device: meta.device?.slice(0, 300), versions: { create: { termsVersionId: version.id } } },
    });
    return { acceptanceId: acc.id, termsVersionId: version.id, organisationId: version.organisationId };
  }

  /** The letting Mandate for one property: accepted on its own, scoped to that property and service. */
  private async acceptLettingMandate(participantId: string, channel: ChatChannel, meta: ChatMeta, draft: Record<string, string>): Promise<string | null> {
    const prop = (await this.properties.listForLandlord(participantId)).find((p) => p.reference === draft.which_property);
    if (!prop) return null;
    const acc = await this.accept(participantId, channel, meta, LETTING_MANDATE);
    const scope = {
      availability: optionLabel("letting_availability", draft.letting_availability) ?? null,
      tenantPreference: optionLabel("tenant_preference", draft.tenant_preference) ?? null,
      askingRentNaira: draft.asking_rent ? Number(draft.asking_rent) : null,
      notes: draft.letting_notes ?? null,
    };
    await this.prisma.$transaction([
      this.prisma.mandate.create({
        data: { propertyId: prop.id, organisationId: acc.organisationId, termsVersionId: acc.termsVersionId, acceptanceId: acc.acceptanceId, service: "LETTING", scope, status: "ACTIVE", effectiveFrom: new Date(), createdBy: participantId },
      }),
      this.prisma.propertyTimelineEvent.create({
        data: { propertyId: prop.id, eventType: "mandate.accepted", summary: `Letting Mandate accepted (${REALTY_COMPANY}): find a tenant, ${scope.availability ?? "availability not stated"}, asking ₦${(scope.askingRentNaira ?? 0).toLocaleString("en-NG")}` },
      }),
    ]);
    return `${prop.addressRaw} (${scope.availability ?? "availability not stated"}, asking ₦${(scope.askingRentNaira ?? 0).toLocaleString("en-NG")}, ${scope.tenantPreference ?? "no preference"})`;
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

  private async runTool(name: string, input: Record<string, unknown>, channel: ChatChannel, address: string, ensure: () => Promise<string>, state: AgentState): Promise<Record<string, unknown>> {
    const draft = (state.draft ??= {});
    try {
      if (name === "ask_choice") return { error: "Ask one fixed-choice question at a time" };
      if (name === "save_landlord_details") return await this.saveDetails(await ensure(), channel, input);
      if (name === "add_property") return await this.addProperty(await ensure(), input, draft);
      if (name === "record_tenancy") return await this.recordTenancy(await ensure(), channel, address, input, draft);
      if (name === "save_letting_request") return this.saveLettingRequest(input, draft);
      if (name === "request_property_management") return await this.requestPropertyManagement(await ensure(), channel, input);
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

  private async addProperty(participantId: string, input: Record<string, unknown>, draft: Record<string, string>) {
    const address = String(input.address ?? "").trim();
    if (!address) return { error: "The address is missing" };
    if (!(await this.hasAccepted(participantId, TERMS_OF_USE))) return { error: "They have not accepted the Terms of Use. Show them with ask_choice question=terms first." };
    // The scoping answers come only from the options the landlord tapped.
    const missing = ["property_type", "occupancy", "participant_basis"].filter((k) => !draft[k]);
    if (draft.property_type && !COMMERCIAL_TYPES.has(draft.property_type) && !draft.property_use) missing.push("property_use");
    if (missing.length) return { error: `Ask these with ask_choice first: ${missing.join(", ")}` };
    const use = buildingUseFor(draft.property_type!, draft.property_use);
    const occupancy = { occupied: "Occupied", vacant: "Vacant", partly: "Partly occupied" }[draft.occupancy!] ?? null;
    const type = propertyTypeLabel(draft.property_type!, draft.bedrooms);
    const basis = draft.participant_basis!;
    const useLabel = draft.property_use ? optionLabel("property_use", draft.property_use) : null;
    const units = Array.isArray(input.units) ? (input.units as { label?: string; use?: string; occupied?: boolean }[]) : [];

    // Each unit keeps its own type and occupancy: a vacant shop in a let duplex is a vacant shop.
    const created: { id: string; reference: string; address: string; type: string; occupancy: string | null }[] = [];
    let buildingRef: string | undefined;
    if (units.length >= 2) {
      const b = await this.buildings.create(participantId, address);
      buildingRef = b.reference;
      for (const u of units.slice(0, 50)) {
        const res = await this.buildings.addUnit(participantId, b.id, { unitUse: (u.use ?? "RESIDENTIAL") as UnitUse, label: u.label });
        const unitType = u.label?.trim().slice(0, 120) || (u.use && u.use !== "RESIDENTIAL" ? u.use.charAt(0) + u.use.slice(1).toLowerCase().replace("_", " ") : type);
        const unitOccupancy = typeof u.occupied === "boolean" ? (u.occupied ? "Occupied" : "Vacant") : occupancy;
        created.push({ id: res.unit.id, reference: res.unit.reference, address: res.unit.addressRaw, type: unitType, occupancy: unitOccupancy });
      }
    } else {
      const p = await this.properties.create(participantId, { addressRaw: address, buildingUse: use });
      created.push({ id: p.id, reference: p.reference, address: p.addressRaw, type, occupancy });
    }
    const ids = created.map((c) => c.id);
    for (const c of created) await this.prisma.property.update({ where: { id: c.id }, data: { type: c.type, operatingState: c.occupancy } });
    await this.prisma.propertyParticipant.updateMany({ where: { propertyId: { in: ids }, participantId }, data: { basis } });
    const details = [
      `Type: ${type}`,
      useLabel ? `Use: ${useLabel}` : null,
      `Basis: ${optionLabel("participant_basis", basis) ?? basis}`,
      typeof input.notes === "string" && input.notes.trim() ? `Details from the landlord: ${input.notes.trim().slice(0, 500)}` : null,
    ].filter(Boolean).join(". ");
    await this.prisma.propertyTimelineEvent.createMany({ data: ids.map((propertyId) => ({ propertyId, eventType: "property.details_recorded", summary: details })) });
    for (const k of PROPERTY_KEYS) delete draft[k];
    return {
      created: created.map(({ reference, address, type: t, occupancy: o }) => ({ reference, address, type: t, occupancy: o })),
      ...(buildingRef ? { building: buildingRef } : {}),
      recorded: { type, use: useLabel ?? "Business use", occupancy, basis: optionLabel("participant_basis", basis) },
      note: "No letting or management Mandate was created. Only mention that if they ask.",
    };
  }

  private saveLettingRequest(input: Record<string, unknown>, draft: Record<string, string>) {
    const rent = typeof input.asking_rent_naira === "number" && Number.isFinite(input.asking_rent_naira) && input.asking_rent_naira > 0 ? Math.round(input.asking_rent_naira) : null;
    if (!rent) return { error: "The asking rent is missing or invalid" };
    draft.asking_rent = String(rent);
    if (typeof input.notes === "string" && input.notes.trim()) draft.letting_notes = input.notes.trim().slice(0, 500);
    return { saved: true };
  }

  /** Property management is bespoke: the team prepares its scope, fees and Mandate. Nothing is accepted in chat. */
  private async requestPropertyManagement(participantId: string, channel: ChatChannel, input: Record<string, unknown>) {
    const ref = String(input.property_reference ?? "").trim().toUpperCase();
    const prop = (await this.properties.listForLandlord(participantId)).find((p) => p.reference.toUpperCase() === ref);
    if (!prop) return { error: `No property with reference ${ref} on this landlord's account` };
    const details = String(input.details ?? "").slice(0, 500);
    await this.prisma.propertyTimelineEvent.create({ data: { propertyId: prop.id, eventType: "service.requested", summary: `Property management requested: ${details}` } });
    const current = await this.profile(participantId);
    const requests = Array.isArray(current.serviceRequests) ? (current.serviceRequests as unknown[]) : [];
    await this.prisma.landlordProfile.upsert({
      where: { participantId },
      update: { data: { ...current, serviceRequests: [...requests, { service: "property_management", property: prop.addressRaw, details, at: new Date().toISOString() }] } as object },
      create: { participantId, channel, data: { serviceRequests: [{ service: "property_management", property: prop.addressRaw, details, at: new Date().toISOString() }] } },
    });
    return { recorded: true, next: `The team will prepare a property management proposal for ${prop.addressRaw}, with its scope, fees and a separate Mandate from ${REALTY_COMPANY}, and reach out.` };
  }

  private async recordTenancy(participantId: string, channel: ChatChannel, address: string, input: Record<string, unknown>, draft: Record<string, string>) {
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
        frequency: draft.rent_frequency ?? input.frequency,
        cautionFeeKobo: naira(input.caution_fee_naira),
        serviceChargeKobo: naira(input.service_charge_naira),
        noticePeriod: typeof input.notice_period === "string" ? input.notice_period : undefined,
        commencementDate: start.toISOString(),
        expiryDate: end.toISOString(),
      },
      accuracyAcknowledged: true,
    });
    await this.prisma.property.update({ where: { id: prop.id }, data: { operatingState: "Occupied" } });
    delete draft.rent_frequency;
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
   * Nothing is accepted here: the Terms of Use are accepted in chat, on their own (ask_choice terms).
   * A field link the conversation started from is copied to the profile.
   */
  private async createParticipant(channel: ChatChannel, address: string): Promise<string> {
    const session = await this.prisma.conversationSession.findUnique({ where: { channel_address: { channel, address } } });
    const acquisition = ((session?.data as Record<string, unknown> | null) ?? {}).acquisition;
    const participant = await this.prisma.$transaction(async (tx) => {
      const p = await tx.participant.create({ data: { displayName: "Landlord", kind: "LANDLORD", status: "ACTIVE", phoneVerified: channel === "whatsapp" } });
      if (channel === "whatsapp") {
        await tx.contactPoint.create({ data: { participantId: p.id, channel: "WHATSAPP", valueHash: this.crypto.valueHash(address), valueEncrypted: this.crypto.encrypt(address), verifiedAt: new Date(), primary: true } });
      }
      await tx.landlordProfile.create({ data: { participantId: p.id, channel, data: (acquisition ? { acquisition } : {}) as object } });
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
  private async records(channel: ChatChannel, address: string, participantId: string | null, state: AgentState): Promise<AgentRecords> {
    const draft = Object.fromEntries(
      Object.entries(state.draft ?? {}).map(([k, v]) => [k, k in CHOICE_QUESTIONS ? optionLabel(k as FixedChoiceKey, v) ?? v : v]),
    );
    const base: AgentRecords = { channel, ...(channel === "whatsapp" ? { phone: address } : {}), termsAccepted: false, draft };
    if (!participantId) return base;
    const [participant, profile, links, termsAccepted] = await Promise.all([
      this.prisma.participant.findUnique({ where: { id: participantId } }),
      this.profile(participantId),
      this.prisma.propertyParticipant.findMany({
        where: { participantId },
        include: {
          property: {
            include: {
              buildingRecord: true,
              mandates: { where: { status: "ACTIVE", service: { not: null } } },
              tenancies: { include: { terms: { orderBy: { version: "desc" }, take: 1 }, participants: { include: { tenantProfile: true } } }, orderBy: { createdAt: "desc" } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      this.hasAccepted(participantId, TERMS_OF_USE),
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
      termsAccepted,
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
          mandates: p.mandates.map((m) => m.service ?? "MANDATE"),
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
