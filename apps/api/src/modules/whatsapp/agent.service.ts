import { Injectable, Logger } from "@nestjs/common";
import { createHash } from "node:crypto";
import { LAGOS_LCDAS_BY_LGA, REALTY_MANDATE, REALTY_MANDATE_LETTING, TERMS_OF_USE, fillLegal, legalPlainText, type LegalText } from "@kiataker/contracts";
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
  CHOICE_KEYS, CHOICE_QUESTIONS, LETTING_KEYS, PROPERTY_KEYS, TENANCY_KEYS, UNIT_KEYS, buildingUseFor, choiceReplyId, lcdaOptions, matchTypedOption, optionLabel,
  parseChoiceReplyId, unitUseFor, type ChoiceKey, type ChoiceOption, type FixedChoiceKey,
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
  pending?: { key: ChoiceKey; options: ChoiceOption[]; out?: OutMsg[] };
  /**
   * The property, tenancy or letting being put together: tapped answers by question, plus the typed
   * parts saved by prepare_property, save_unit and prepare_tenancy (as JSON under "property",
   * "units" and "tenancy"). Nothing is created until the Terms or the Mandate is accepted.
   */
  draft?: Record<string, string>;
}

/** A unit described in chat (script P2.43 to P2.47). */
interface DraftUnit {
  name: string;
  use: string;
  type: string;
  occupancy: string;
}

/**
 * A live event (e.g. a CDC meeting) the team switches on in the admin (Field links). While it is
 * on, new conversations are welcomed to it and Kiana pursues its objectives in conversation.
 */
export interface EventBrief {
  active: boolean;
  /** How Kiana names it, e.g. "the Kiataker meeting with the Community Development Council of the Ifako-Ijaiye LCDA". */
  title: string;
  /** The LG or LCDA it is held in, recorded as where these landlords were met. */
  lga: string;
}
export const EVENT_SETTING = "agent.event";

export const REALTY_COMPANY = "KIATAKER REALTY LTD";
const ACCEPT = "accept";
const NOT_NOW = "not_now";
const UNDER_18 = "under_18";
const DOC_OPTIONS: ChoiceOption[] = [{ id: ACCEPT, label: "Accept" }, { id: NOT_NOW, label: "Not now" }, { id: UNDER_18, label: "I'm under 18" }];
const json = <T>(v: string | undefined, fallback: T): T => {
  try {
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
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
        full_name: { type: "string", description: "Their full name (P1.04)" },
        heard_about_cdc_name: { type: "string", description: "The CDC's name, after they tapped CDC meeting (P6.02)" },
        heard_about_cda_name: { type: "string", description: "The CDA's name, after they tapped CDA meeting (P6.03)" },
        cda_member: { type: "boolean", description: "Whether they belong to a Community Development Association (CDA)" },
        cda_name: { type: "string", description: "The CDA they belong to, as they name it" },
        cda_roles: { type: "string", description: "The roles or positions they hold in their CDA, in their words (e.g. Chairman, Secretary, member)" },
        cda_visit_requested: { type: "boolean", description: "Whether they would like the Kiataker team to visit their CDA" },
        cda_visit_notes: { type: "string", description: "Anything about the visit: best day or time, who to contact, the CDA's meeting place" },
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
    name: "prepare_property",
    description:
      "Save the typed parts of the property being added, after the landlord confirmed your review (script P2.60). The tapped answers (basis, state, LGA, LCDA, estate association, type, units) are already saved. Then call ask_choice terms: accepting the Terms of Use is what creates the Property File(s).",
    input_schema: {
      type: "object",
      required: ["street", "building"],
      properties: {
        street: { type: "string", description: "Street or estate name (P2.24)" },
        building: { type: "string", description: "House or plot number, or building name (P2.25)" },
        state_name: { type: "string", description: "Only when the state is not Lagos" },
        lga_name: { type: "string", description: "Only when the state is not Lagos: the LGA as typed" },
        estate_association_name: { type: "string" },
        other_landlords: { type: "array", items: { type: "object", properties: { full_name: { type: "string" }, whatsapp: { type: "string" } } }, description: "Multiple Landlords" },
        family_name: { type: "string" },
        family_members: { type: "array", items: { type: "string" } },
        organisation_name: { type: "string", description: "Company or organisation (Corporate, Developer, Religious, Management company)" },
        acting_for_landlord_name: { type: "string", description: "Management company or Representative: the landlord they act for" },
        acting_for_landlord_whatsapp: { type: "string" },
      },
    },
  },
  {
    name: "save_unit",
    description:
      "Save one unit after asking its name (typed) and tapping unit_use, unit_type_home or unit_type_business, and unit_occupancy. Call once per unit, in order. For one unit let whole, the name is 'Whole property'.",
    input_schema: { type: "object", required: ["name"], properties: { name: { type: "string", description: "What the landlord calls the unit, e.g. Flat 1, Shop A" } } },
  },
  {
    name: "prepare_tenancy",
    description:
      "Save the tenancy being recorded, after the landlord confirmed your review (script P3.60). The route, rent frequency and notice period come from their taps. Then call ask_choice tenancy_mandate: accepting the Realty Mandate is what puts the tenancy on record and notifies the tenant.",
    input_schema: {
      type: "object",
      required: ["property_reference", "tenant_name", "rent_naira", "start_date"],
      properties: {
        property_reference: { type: "string", description: "The unit's reference from Records" },
        tenant_name: { type: "string" },
        tenant_phone: { type: "string", description: "The tenant's WhatsApp number" },
        tenant_email: { type: "string" },
        rent_naira: { type: "number", description: "Rent per period in naira" },
        start_date: { type: "string", description: "Start of the current term, YYYY-MM-DD" },
        end_date: { type: "string", description: "End of the current term, YYYY-MM-DD. Omit if unknown" },
        caution_fee_naira: { type: "number" },
        service_charge_naira: { type: "number" },
        current_term_rent_paid: { type: "boolean", description: "True if the landlord says the tenant has already paid the rent for the current term" },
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
      if (!picked) {
        // A document is accepted only by tapping Accept on it: typing accepts nothing (script P5.42).
        if (state.pending.out?.length) return [{ type: "text", text: "Thank you. To accept, please tap Accept at the end of the screen. Here it is again." }, ...state.pending.out];
        return [this.choiceMessage(channel, state.pending.key, "Please choose one of the options below 👇", state.pending.options)];
      }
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
    const event = await this.event();
    if (event) await this.setAcquisition(channel, address, { lga: event.lga, source: "cdc", place: event.title, event: true, at: new Date().toISOString() });
    const context = buildAgentContext({ ...(await this.records(channel, address, participantId, state)), justRecorded, ...(event ? { event } : {}) }, new Date());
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
    await this.setAcquisition(channel, address, { code: link.code, lga: link.lga, source: link.source, place: link.place, at: new Date().toISOString() });
  }

  /** The event switched on in the admin, if any. */
  async event(): Promise<EventBrief | null> {
    const row = await this.prisma.setting.findUnique({ where: { key: EVENT_SETTING } });
    const e = row?.value as EventBrief | undefined;
    return e?.active && e.title ? e : null;
  }

  /** Where this conversation's landlord was met. The first tag wins. */
  private async setAcquisition(channel: ChatChannel, address: string, acquisition: Record<string, unknown>): Promise<void> {
    const row = await this.prisma.conversationSession.findUnique({ where: { channel_address: { channel, address } } });
    const data = (row?.data as Record<string, unknown> | null) ?? {};
    if (!data.acquisition) {
      await this.prisma.conversationSession.upsert({
        where: { channel_address: { channel, address } },
        update: { data: { ...data, acquisition } as object },
        create: { channel, address, data: { acquisition } as object },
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
      const prepared = json<Record<string, unknown> | null>(draft.property, null);
      if (!prepared) return { error: "Collect the property, review it with the landlord, then call prepare_property before the Terms." };
      const units = json<DraftUnit[]>(draft.units, []);
      const where = String(prepared.address ?? "");
      doc = fillLegal(TERMS_OF_USE, { "Files for the property": units.length > 1 ? `a Property File for each of the ${units.length} units at ${where}` : `the Property File for ${where}` });
      options = DOC_OPTIONS;
    } else if (key === "tenancy_mandate") {
      const t = json<Record<string, string> | null>(draft.tenancy, null);
      if (!t) return { error: "Collect the tenancy, review it with the landlord, then call prepare_tenancy before the Mandate." };
      doc = fillLegal(REALTY_MANDATE, { "Tenant names": String(t.tenant ?? ""), "Unit label": String(t.unit ?? ""), "Property address": String(t.address ?? ""), "Basis label": String(t.basis ?? "") });
      options = DOC_OPTIONS;
    } else if (key === "letting_mandate") {
      const missing = [];
      if (!draft.which_property) missing.push("ask_choice which_property");
      if (!draft.letting_availability) missing.push("ask_choice letting_availability");
      if (!draft.asking_rent) missing.push("save_letting_request with the asking rent");
      if (!draft.tenant_preference) missing.push("ask_choice tenant_preference");
      if (missing.length) return { error: `Before the Mandate: ${missing.join(", ")}` };
      const prop = participantId ? (await this.properties.listForLandlord(participantId)).find((p) => p.reference === draft.which_property) : undefined;
      const answers = [
        `Unit: ${prop?.addressRaw ?? draft.which_property}`,
        `Ready: ${optionLabel("letting_availability", draft.letting_availability)}`,
        `Yearly rent: ₦${Number(draft.asking_rent).toLocaleString("en-NG")}`,
        `Preferred tenant: ${optionLabel("tenant_preference", draft.tenant_preference)}`,
        draft.letting_notes ? `Other conditions: ${draft.letting_notes}` : null,
      ].filter(Boolean).join("\n");
      doc = fillLegal(REALTY_MANDATE_LETTING, { "Letting answers": answers, "Unit label": prop?.addressRaw ?? "the unit" });
      options = DOC_OPTIONS;
    } else if (key === "which_property") {
      const props = participantId ? await this.properties.listForLandlord(participantId) : [];
      if (props.length === 0) return { error: "They have no property on file yet. Add the property first." };
      if (props.length === 1) {
        draft.which_property = props[0]!.reference;
        return { selected: props[0]!.addressRaw, note: "Their only unit was selected. Carry on." };
      }
      options = props.slice(0, 10).map((p) => ({ id: p.reference, label: p.addressRaw.slice(0, 72) }));
    } else if (key === "lcda") {
      const lcdas = LAGOS_LCDAS_BY_LGA[draft.lga as keyof typeof LAGOS_LCDAS_BY_LGA];
      if (!lcdas) return { skipped: "LCDAs are only asked for a Lagos LGA. Carry on." };
      options = lcdaOptions(lcdas);
    } else {
      if (key === "lga" && draft.state !== "lagos") return { skipped: "Outside Lagos, ask the LGA as a typed question and pass it to prepare_property. Carry on." };
      if (key === "heard_about" && participantId) {
        const asked = (await this.profile(participantId)).acquisitionSelfReport as { source?: string; skips?: number } | undefined;
        if (asked?.source || (asked?.skips ?? 0) >= 2) return { skipped: "Already answered. Never ask it again." };
      }
      options = CHOICE_QUESTIONS[key as FixedChoiceKey].options;
    }

    const out = doc ? this.documentMessages(channel, key, message, doc, options) : [this.choiceMessage(channel, key, message, options)];
    state.pending = { key, options, ...(doc ? { out } : {}) };
    return { out };
  }

  /**
   * Record a tapped option where it belongs. Accepting the Terms creates the Property File(s);
   * accepting the Realty Mandate puts the tenancy on record. Returns what was recorded, for the
   * model to acknowledge (it must not ask the question again).
   */
  private async recordChoice(key: ChoiceKey, picked: ChoiceOption, state: AgentState, channel: ChatChannel, ensure: () => Promise<string>, meta: ChatMeta): Promise<string> {
    const draft = (state.draft ??= {});
    if (picked.id === UNDER_18 && (key === "terms" || key === "tenancy_mandate" || key === "letting_mandate")) {
      const participantId = await ensure();
      const profile = await this.profile(participantId);
      await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...profile, under18DeclaredAt: new Date().toISOString() } as object } });
      await this.requestHuman(participantId, channel, "Declared under 18 at the Terms or Mandate step");
      return "They tapped I'm under 18. Nothing was accepted and the draft is on hold. Send script P5.45 exactly, with a Menu quick reply.";
    }
    if (key === "terms") {
      if (picked.id !== ACCEPT) return "They tapped Not now on the Terms of Use. No Property File exists. Send script P5.40, with Review Terms of Use and Menu quick replies.";
      const created = await this.createPropertyFromDraft(await ensure(), channel, meta, draft);
      return `They accepted the Terms of Use just now, and the Property File(s) were created: ${created}. Send script P2.71, then the next steps (P4.15).`;
    }
    if (key === "tenancy_mandate") {
      if (picked.id !== ACCEPT) return "They tapped Not now on the Realty Mandate. The tenancy stays a draft and no tenant was contacted. Send script P5.41, with Review Mandate and Menu quick replies.";
      const done = await this.recordTenancyFromDraft(await ensure(), channel, meta, draft);
      return `They accepted the Realty Mandate just now. ${done} Send script P4.01, then the next steps (P4.15).`;
    }
    if (key === "letting_mandate") {
      if (picked.id !== ACCEPT) return "They tapped Not now on the Letting Instructions and Mandate. Nothing is listed; the answers are kept. Send script G1.41.";
      const done = await this.acceptLettingMandate(await ensure(), channel, meta, draft);
      for (const k of LETTING_KEYS) delete draft[k];
      return done
        ? `They accepted the Letting Instructions and the Realty Mandate for letting just now, for ${done}. Send script G1.50. Do not ask any letting question again.`
        : "The unit for the letting could not be found. Apologise and ask which unit again.";
    }
    if (key === "lives_outside_nigeria") {
      await this.saveDetails(await ensure(), channel, { lives_outside_nigeria: picked.id === "yes" });
    } else if (key === "heard_about" || key === "heard_about_area") {
      const participantId = await ensure();
      const profile = await this.profile(participantId);
      const report = { ...((profile.acquisitionSelfReport as Record<string, unknown> | undefined) ?? {}) };
      if (key === "heard_about_area") report.lgOrLcda = picked.id === "not_sure" ? null : picked.id;
      else if (picked.id === "SKIP") report.skips = Number(report.skips ?? 0) + 1;
      else report.source = picked.id;
      report.at = new Date().toISOString();
      await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...profile, acquisitionSelfReport: report } as object } });
    } else {
      // The basis is the first question of a new property: it starts a fresh draft.
      if (key === "participant_basis") for (const k of [...PROPERTY_KEYS, ...UNIT_KEYS]) delete draft[k];
      if (key === "tenancy_route") for (const k of TENANCY_KEYS) delete draft[k];
      draft[key] = picked.id;
    }
    return `They tapped "${picked.label}" for ${key}. It is saved. Acknowledge it only if helpful and ask the next question; do not ask ${key} again.`;
  }

  /** A question with its options as buttons (up to 3) or a list. Strict: the input waits for a tap. */
  private choiceMessage(channel: ChatChannel, key: ChoiceKey, text: string, options: ChoiceOption[]): OutMsg {
    if (options.length <= 3 && options.every((o) => !o.description)) return { type: "buttons", text, buttons: options.map((o) => ({ id: choiceReplyId(key, o.id), title: o.label })), strict: true };
    return { type: "list", text, button: "Choose one", items: options.map((o) => ({ id: choiceReplyId(key, o.id), title: o.label, ...(o.description ? { description: o.description } : {}) })), strict: true };
  }

  /**
   * A document to accept (script P2.70, P3.70, G1.40). On the website it is a card: the summary,
   * the full text to read to the end, the privacy summary, an 18-or-over tick and Accept. The full
   * text is fetched by the card (GET chat/web/document/:kind), not sent with every message.
   * WhatsApp will use a WhatsApp Flow; until then it gets the summary, the page with the full
   * text, and the buttons.
   */
  private documentMessages(channel: ChatChannel, key: ChoiceKey, text: string, doc: LegalText, options: ChoiceOption[]): OutMsg[] {
    const buttons = options.map((o) => ({ id: choiceReplyId(key, o.id), title: o.label }));
    const card = { kind: doc.kind, title: doc.title, version: doc.version, company: doc.company, summary: doc.summary, acceptLine: doc.acceptLine, privacy: doc.privacy ?? null };
    if (channel === "web") return [{ type: "document", text, doc: card, buttons }];
    const page = doc.kind === "TERMS_OF_USE" ? "kiataker.ng/terms" : "kiataker.ng/mandate";
    return [
      { type: "text", text: `*${doc.title}* (version ${doc.version})\n\n${doc.summary}\n\nThe full text: ${page}` },
      { type: "buttons", text: `${text}\n\n${doc.acceptLine}\nBy tapping Accept you confirm you are 18 or over.`, buttons, strict: true },
    ];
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
    const acc = await this.accept(participantId, channel, meta, REALTY_MANDATE_LETTING);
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

  /**
   * One model call, retried when Anthropic is rate limiting or overloaded (429, 529, 5xx), so a
   * burst of people at an event waits a few seconds instead of getting an apology.
   */
  private async callClaude(cfg: { key: string; model: string }, context: string, messages: ApiMessage[]) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.callClaudeOnce(cfg, context, messages);
      } catch (e) {
        const retryAfter = (e as { retryAfter?: number }).retryAfter;
        if (retryAfter === undefined || attempt >= 4) throw e;
        this.logger.warn(`Claude busy (attempt ${attempt}), retrying in ${retryAfter}s`);
        await new Promise((r) => setTimeout(r, retryAfter * 1000));
      }
    }
  }

  private async callClaudeOnce(cfg: { key: string; model: string }, context: string, messages: ApiMessage[]) {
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
        const error = new Error(`anthropic responded ${res.status} ${detail.slice(0, 200)}`);
        if (res.status === 429 || res.status >= 500) {
          const header = Number(res.headers.get("retry-after"));
          Object.assign(error, { retryAfter: Math.min(Number.isFinite(header) && header > 0 ? header : 2, 15) });
        }
        throw error;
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
      if (name === "prepare_property") return this.prepareProperty(input, draft);
      if (name === "save_unit") return this.saveUnit(input, draft);
      if (name === "prepare_tenancy") return await this.prepareTenancy(await ensure(), channel, address, input, draft);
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
    if (typeof input.lives_outside_nigeria === "boolean") {
      next.livesOutsideNigeria = input.lives_outside_nigeria;
      next.residence = input.lives_outside_nigeria ? "diaspora" : "nigeria";
    }
    const cda = { ...((current.cda as Record<string, unknown> | undefined) ?? {}) };
    if (typeof input.cda_member === "boolean") cda.member = input.cda_member;
    if (typeof input.cda_visit_requested === "boolean") cda.visitRequested = input.cda_visit_requested;
    for (const [from, to] of [["cda_name", "name"], ["cda_roles", "roles"], ["cda_visit_notes", "visitNotes"]] as const) if (str(from)) cda[to] = str(from)!.slice(0, 300);
    if (Object.keys(cda).length) next.cda = { ...cda, at: new Date().toISOString() };
    for (const [from, to] of [["heard_about_cdc_name", "cdcName"], ["heard_about_cda_name", "cdaName"]] as const) {
      if (str(from)) next.acquisitionSelfReport = { ...((next.acquisitionSelfReport as Record<string, unknown> | undefined) ?? {}), [to]: str(from)!.slice(0, 100) };
    }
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

  /** The typed parts of the property, kept in the draft until the Terms are accepted. */
  private prepareProperty(input: Record<string, unknown>, draft: Record<string, string>) {
    const missing = ["participant_basis", "state", "property_type", "units_layout"].filter((k) => !draft[k]);
    if (draft.state === "lagos" && !draft.lga) missing.push("lga");
    if (missing.length) return { error: `Ask these with ask_choice first: ${missing.join(", ")}` };
    const units = json<DraftUnit[]>(draft.units, []);
    if (units.length === 0) return { error: "Describe each unit first: name, then ask_choice unit_use, unit type and unit_occupancy, then save_unit." };
    if (draft.units_layout === "several" && units.length < 2) return { error: "Several units were chosen: describe each one with save_unit." };
    const str = (k: string) => (typeof input[k] === "string" && (input[k] as string).trim() ? (input[k] as string).trim().slice(0, 200) : undefined);
    const street = str("street");
    const building = str("building");
    if (!street || !building) return { error: "The street (or estate) and the house number (or building name) are both needed." };
    const state = draft.state === "lagos" ? "Lagos" : str("state_name") ?? "";
    const lga = draft.state === "lagos" ? draft.lga! : str("lga_name") ?? "";
    const lcda = draft.lcda && draft.lcda !== "not_sure" ? draft.lcda : null;
    const address = [building, street, lcda, lga, state].filter(Boolean).join(", ");
    const people = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 10);
    draft.property = JSON.stringify({
      address, state, lga, lcda, street, building,
      estateAssociation: str("estate_association_name") ?? null,
      otherLandlords: people(input.other_landlords),
      familyName: str("family_name") ?? null,
      familyMembers: people(input.family_members),
      organisationName: str("organisation_name") ?? null,
      actingForLandlordName: str("acting_for_landlord_name") ?? null,
      actingForLandlordWhatsapp: str("acting_for_landlord_whatsapp") ?? null,
    });
    return { ready: true, address, units: units.length, next: "Now ask_choice terms. Accepting the Terms creates the Property File(s)." };
  }

  /** One described unit, from its typed name and the options tapped for it. */
  private saveUnit(input: Record<string, unknown>, draft: Record<string, string>) {
    const name = typeof input.name === "string" ? input.name.trim().slice(0, 160) : "";
    if (!name) return { error: "The unit's name is missing" };
    const use = draft.unit_use;
    const type = use === "business" ? draft.unit_type_business : draft.unit_type_home;
    const missing = [!use && "unit_use", !type && (use === "business" ? "unit_type_business" : "unit_type_home"), !draft.unit_occupancy && "unit_occupancy"].filter(Boolean);
    if (missing.length) return { error: `Ask these for this unit with ask_choice first: ${missing.join(", ")}` };
    const units = json<DraftUnit[]>(draft.units, []);
    if (units.some((u) => u.name.toLowerCase() === name.toLowerCase())) return { error: `There is already a unit called ${name} here. Ask for a different name.` };
    units.push({ name, use: use!, type: type!, occupancy: draft.unit_occupancy! });
    draft.units = JSON.stringify(units);
    for (const k of UNIT_KEYS) delete draft[k];
    const expected = draft.units_layout === "several" ? Number(draft.unit_count) || null : 1;
    return { saved: name, unitsSoFar: units.length, ...(expected ? { unitsExpected: expected } : {}) };
  }

  /** Accepting the Terms creates the Property File(s) for the draft (script P2.70, P2.71). */
  private async createPropertyFromDraft(participantId: string, channel: ChatChannel, meta: ChatMeta, draft: Record<string, string>): Promise<string> {
    const prop = json<Record<string, unknown> | null>(draft.property, null);
    const units = json<DraftUnit[]>(draft.units, []);
    if (!prop || units.length === 0) return "nothing: the draft was incomplete (ask them to start the property again)";
    await this.accept(participantId, channel, meta, TERMS_OF_USE);
    const address = String(prop.address);
    const typeLabel = optionLabel("property_type", draft.property_type) ?? "Property";
    const use = buildingUseFor(draft.property_type ?? "", units.map((u) => u.use));
    const basis = draft.participant_basis ?? "PB_01_INDIVIDUAL_RESIDENTIAL";
    const unitTypeLabel = (u: DraftUnit) => optionLabel(u.use === "business" ? "unit_type_business" : "unit_type_home", u.type) ?? u.type;
    const occupancy = (u: DraftUnit) => (u.occupancy === "occupied" ? "Occupied" : "Vacant");

    const created: { id: string; label: string }[] = [];
    if (units.length > 1) {
      const b = await this.buildings.create(participantId, address);
      for (const u of units) {
        const res = await this.buildings.addUnit(participantId, b.id, { unitUse: unitUseFor(u.use, u.type) as UnitUse, label: u.name });
        await this.prisma.property.update({ where: { id: res.unit.id }, data: { type: unitTypeLabel(u), unit: u.name, operatingState: occupancy(u) } });
        created.push({ id: res.unit.id, label: u.name });
      }
    } else {
      const u = units[0]!;
      const p = await this.properties.create(participantId, { addressRaw: address, buildingUse: use, unitUse: unitUseFor(u.use, u.type) });
      await this.prisma.property.update({ where: { id: p.id }, data: { type: typeLabel, unit: u.name, operatingState: occupancy(u) } });
      created.push({ id: p.id, label: u.name });
    }
    const ids = created.map((c) => c.id);
    const authority = {
      basis: optionLabel("participant_basis", basis),
      familyActingWith: optionLabel("family_acting_with", draft.family_acting_with) ?? null,
      actingRole: optionLabel("acting_role", draft.acting_role) ?? null,
      basisDocument: draft.basis_document ?? null,
      otherLandlords: prop.otherLandlords, familyName: prop.familyName, familyMembers: prop.familyMembers,
      organisationName: prop.organisationName, actingForLandlordName: prop.actingForLandlordName, actingForLandlordWhatsapp: prop.actingForLandlordWhatsapp,
    };
    await this.prisma.propertyParticipant.updateMany({ where: { propertyId: { in: ids }, participantId }, data: { basis, authorityEvidence: authority as object } });
    const details = [
      `Type: ${typeLabel}`,
      `Basis: ${authority.basis}`,
      `Area: ${[prop.lcda, prop.lga, prop.state].filter(Boolean).join(", ")}`,
      `Estate association: ${prop.estateAssociation ?? optionLabel("estate_association", draft.estate_association) ?? "Not asked"}`,
      `Units: ${units.map((u) => `${u.name} (${u.use === "business" ? "Business" : "Home"}, ${unitTypeLabel(u)}, ${occupancy(u)})`).join("; ")}`,
    ].join(". ");
    await this.prisma.propertyTimelineEvent.createMany({ data: ids.map((propertyId) => ({ propertyId, eventType: "property.details_recorded", summary: details })) });
    if (draft.basis_document === "have_one") await this.requestHuman(participantId, channel, `Collect the basis document for ${address} (${authority.basis})`);
    for (const k of [...PROPERTY_KEYS, ...UNIT_KEYS]) delete draft[k];
    return `${created.length > 1 ? `${created.length} units at` : ""} ${address} (${created.map((c) => c.label).join(", ")}). No Realty Mandate was accepted and no tenancy is managed yet`;
  }

  /** The tenancy to record, checked now and kept in the draft until the Realty Mandate is accepted. */
  private async prepareTenancy(participantId: string, channel: ChatChannel, address: string, input: Record<string, unknown>, draft: Record<string, string>) {
    if (draft.tenancy_route === "moving_in") return { error: "Moving-in tenancies are set up with our team for now: tell them so and call request_human with the details." };
    if (!draft.tenancy_route) return { error: "Ask ask_choice tenancy_route first." };
    if (!draft.rent_frequency) return { error: "Ask ask_choice rent_frequency first." };
    const ref = String(input.property_reference ?? "").trim().toUpperCase();
    const links = await this.prisma.propertyParticipant.findMany({ where: { participantId }, include: { property: true } });
    const link = links.find((l) => l.property.reference.toUpperCase() === ref);
    if (!link) return { error: `No unit with reference ${ref} on this landlord's account.` };
    const prop = link.property;

    const naira = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
    const rent = naira(input.rent_naira);
    if (!rent) return { error: "The rent amount is missing or invalid" };
    const start = new Date(String(input.start_date ?? ""));
    if (Number.isNaN(start.getTime())) return { error: "The start date is missing or invalid; use YYYY-MM-DD" };
    let end = input.end_date ? new Date(String(input.end_date)) : null;
    if (!end || Number.isNaN(end.getTime())) {
      end = new Date(start);
      end.setFullYear(end.getFullYear() + 1);
    }
    const tenantName = String(input.tenant_name ?? "").trim();
    if (!tenantName) return { error: "The tenant's name is missing" };
    let phone: string | undefined;
    if (typeof input.tenant_phone === "string" && input.tenant_phone.trim()) {
      phone = normalizePhone(input.tenant_phone) ?? undefined;
      if (!phone) return { error: "The tenant's phone number does not look valid" };
      if (channel === "whatsapp" && phone === normalizePhone(address)) return { error: "That is the landlord's own number, not the tenant's" };
    }
    let email: string | undefined;
    if (typeof input.tenant_email === "string" && input.tenant_email.trim()) {
      const c = readContact(input.tenant_email);
      if (!c || !("email" in c)) return { error: "The tenant's email does not look valid" };
      email = c.email;
    }
    const existing = await this.prisma.tenancy.findFirst({
      where: { propertyId: prop.id, status: { notIn: ["ENDED"] }, participants: { some: { tenantProfile: { name: { equals: tenantName, mode: "insensitive" } } } } },
    });
    if (existing) return { error: `A tenancy for ${tenantName} on this unit is already recorded. Nothing new was saved.` };

    draft.tenancy = JSON.stringify({
      propertyId: prop.id, reference: prop.reference, unit: prop.unit ?? "the property", address: prop.addressRaw,
      basis: optionLabel("participant_basis", link.basis) ?? "Individual Landlord",
      tenant: tenantName, phone, email, rent,
      start: start.toISOString(), end: end.toISOString(),
      caution: naira(input.caution_fee_naira), serviceCharge: naira(input.service_charge_naira),
      paid: input.current_term_rent_paid === true,
    });
    return { ready: true, next: "Now ask_choice tenancy_mandate. Accepting the Realty Mandate puts the tenancy on record and notifies the tenant." };
  }

  /** Accepting the Realty Mandate puts the tenancy on record and notifies the tenant (script P3.70, P4.01). */
  private async recordTenancyFromDraft(participantId: string, channel: ChatChannel, meta: ChatMeta, draft: Record<string, string>): Promise<string> {
    const t = json<Record<string, unknown> | null>(draft.tenancy, null);
    if (!t) return "The tenancy draft was missing; ask them to record it again.";
    const acc = await this.accept(participantId, channel, meta, REALTY_MANDATE);
    const kobo = (n: unknown) => (typeof n === "number" ? String(Math.round(n * 100)) : undefined);
    const tenancy = await this.tenancies.recordExisting(participantId, {
      propertyId: String(t.propertyId),
      tenant: { name: String(t.tenant), ...(t.phone ? { whatsapp: String(t.phone) } : {}), ...(t.email ? { email: String(t.email) } : {}) },
      terms: {
        rentKobo: kobo(t.rent),
        frequency: draft.rent_frequency,
        cautionFeeKobo: kobo(t.caution),
        serviceChargeKobo: kobo(t.serviceCharge),
        noticePeriod: draft.notice_period && draft.notice_period !== "not_stated" ? draft.notice_period : undefined,
        commencementDate: String(t.start),
        expiryDate: String(t.end),
      },
      accuracyAcknowledged: true,
    });
    await this.prisma.property.update({ where: { id: String(t.propertyId) }, data: { operatingState: "Occupied" } });
    await this.prisma.mandate.create({
      data: {
        propertyId: String(t.propertyId), organisationId: acc.organisationId, termsVersionId: acc.termsVersionId, acceptanceId: acc.acceptanceId,
        service: "TENANCY_MANAGEMENT", scope: { tenancyId: tenancy.id, tenant: String(t.tenant) }, status: "ACTIVE", effectiveFrom: new Date(), createdBy: participantId,
      },
    });
    await this.prisma.propertyTimelineEvent.create({ data: { propertyId: String(t.propertyId), eventType: "mandate.accepted", summary: `Realty Mandate accepted (${REALTY_COMPANY}) for the tenancy of ${t.tenant}` } });
    // Rent the landlord says is already paid is recorded as off-platform and landlord-reported
    // (PAY-05: never shown as bank-verified), so the tenancy does not open as overdue.
    if (t.paid === true) {
      await this.rent.recordOffPlatform(participantId, { tenancyId: tenancy.id, amountKobo: kobo(t.rent)!, reference: "Reported paid by the landlord when the tenancy was recorded" });
    }
    let notified = "Their tenant has no WhatsApp number or email, so our team will be in touch about how to reach them.";
    if (t.phone || t.email) {
      const out = await this.tenancies.notify(participantId, tenancy.id);
      const via = [t.phone && "WhatsApp", t.email && "email"].filter(Boolean).join(" and ");
      notified = out.delivery.status === "sent" ? `${t.tenant} is being notified by ${via}.` : `${t.tenant} will be notified by ${via} (messaging is in test mode, so our team follows up).`;
    }
    for (const k of TENANCY_KEYS) delete draft[k];
    return `The tenancy for ${t.tenant} at ${t.unit}, ${t.address} is on record. ${notified}`;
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
    const base: AgentRecords = { channel, ...(channel === "whatsapp" ? { phone: address } : {}), draft };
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
              mandates: { where: { status: "ACTIVE", service: { not: null } } },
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
          unit: p.unit,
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
