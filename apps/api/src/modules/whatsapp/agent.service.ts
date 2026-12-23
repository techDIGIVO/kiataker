import { Injectable, Logger } from "@nestjs/common";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { LAGOS_LCDAS_BY_LGA, REALTY_MANDATE, REALTY_MANDATE_LETTING, TERMS_OF_USE, fillLegal, legalPlainText, type LegalText } from "@kiataker/contracts";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { CryptoService } from "../../common/crypto/crypto.service.js";
import { AiService } from "./ai.service.js";
import { PropertyService } from "../property/property.service.js";
import { BuildingService, type UnitUse } from "../property/building.service.js";
import { TenancyService } from "../tenancy/tenancy.service.js";
import { StatementService } from "../information/statement.service.js";
import { ActionService } from "../action/action.service.js";
import { RentService } from "../rent/rent.service.js";
import { NoticesService } from "../notices/notices.service.js";
import { DecisionService, LAYERS, LAYER_NOTES, decisionsMessage, menuRows, nextSteps, type Decision, type Layer } from "./decisions.service.js";
import { OutboundService } from "../../common/messaging/outbound.service.js";
import { env } from "../../common/config/env.js";
import { normalizePhone, readContact } from "./chat-input.util.js";
import { AGENT_SYSTEM_PROMPT, buildAgentContext, historyToTurns, parseAgentReply, type AgentRecords } from "./agent.prompt.js";
import {
  ANOTHER_LGA, CHOICE_KEYS, CHOICE_QUESTIONS, DOC_KEYS, usesFor, LETTING_KEYS, OUTSIDE_LAGOS, PROPERTY_KEYS, TENANCY_KEYS, UNIT_KEYS, bedroomsFor, choiceReplyId, lcdaOptions, lgaOptions,
  matchTypedOption, optionLabel, parseChoiceReplyId, unitUseFor, useFromBuilding, type ChoiceKey, type ChoiceOption, type FixedChoiceKey,
} from "./agent-choices.js";
import type { OutMsg } from "./conversation.service.js";

export type ChatChannel = "whatsapp" | "web" | "app";

/** Who is on the other end of an acceptance: recorded with it as evidence (ACC-02). */
export interface ChatMeta {
  ip?: string;
  device?: string;
}

/** The agent's state for one conversation, kept on its ConversationSession. */
interface AgentState {
  /** The fixed-choice question waiting for an answer; nothing typed is accepted until it is answered. */
  pending?: { key: ChoiceKey; options: ChoiceOption[]; out?: OutMsg[]; retries?: number };
  /**
   * The property, tenancy or letting being put together: tapped answers by question, plus the typed
   * parts saved by prepare_property, prepare_unit and prepare_tenancy (as JSON under "property",
   * "unit" and "tenancy"). Nothing is created until the Terms or the Mandate is accepted.
   */
  draft?: Record<string, string>;
}

/** The unit a tenancy is for: one on record, or a new one described in chat (KO-TN-02 to KO-TN-05). */
interface DraftUnit {
  /** An existing unit's Property id, when the tenancy is for a unit on record. */
  propertyId?: string;
  addressFileId: string;
  address: string;
  label: string;
  /** The named building at the address, and its type (asked once per building). */
  building?: string;
  buildingType?: string;
  use?: "home" | "business";
  unitType?: string;
  bedrooms?: number | null;
  facilities?: string;
}

/**
 * Event mode (KO-PR-07): a backend setting staff turn on for some onboardings. While it is on,
 * adding a property asks one more question: whether the property is in an estate or street
 * association, or, where the event names a CDA, "Is the property within [CDA name]?". Kiana never
 * mentions the event itself (KO-RUL-19). Landlords who chat while it is on are tagged internally
 * as met there.
 */
export interface EventBrief {
  active: boolean;
  /** The event's internal name, recorded as where these landlords were met. Never said to a landlord. */
  title: string;
  /** The LG or LCDA it is held in. */
  lga: string;
  /** The CDA the event names, if any; it fills "Is the property within [CDA name]?". */
  cda?: string;
}
export const EVENT_SETTING = "agent.event";

export const REALTY_COMPANY = "KIATAKER REALTY LTD";
const ACCEPT = "accept";
const NOT_NOW = "not_now";
const UNDER_18 = "under_18";
const DOC_OPTIONS: ChoiceOption[] = [{ id: ACCEPT, label: "Accept" }, { id: NOT_NOW, label: "Not now" }, { id: UNDER_18, label: "I'm under 18" }];
/** Bases that name other people or an organisation: these get a review before the Terms (KO-PR-09) and have a document our team collects (KO-PR-05). */
const NAMED_BASES = new Set(["PB_11_CO_OWNED_JOINT", "PB_05_FAMILY", "PB_04_CORPORATE", "PB_07_PROPERTY_MANAGEMENT_COMPANY", "PB_08_AUTHORISED_REPRESENTATIVE", "PB_09_DEVELOPER_HOLDING", "PB_10_RELIGIOUS_CHARITABLE_INSTITUTIONAL"]);
const ACTED_FOR_BASES = new Set(["PB_07_PROPERTY_MANAGEMENT_COMPANY", "PB_08_AUTHORISED_REPRESENTATIVE"]);
const TENANT_LIMIT = 6;
/** The footer on every message with buttons, a list or a screen (KO-FW-18). */
const FOOTER = "Type BACK, MENU or HELP";
const json = <T>(v: string | undefined, fallback: T): T => {
  try {
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** "A", "A and B", "A, B and C" (the brief's [Tenant names]). */
const names = (list: string[]) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
/** A date in words, Lagos time: "8 December 2026". */
const inWords = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "long", year: "numeric" });
const lagosTime = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });
const PERIOD_WORDS: Record<string, string> = { annual: "a year", biannual: "every 6 months", quarterly: "a quarter", monthly: "a month", weekly: "a week" };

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
        full_name: { type: "string", description: "Their full name (KO-SU-04)" },
        preferred_name: { type: "string", description: "How they would like to be addressed, as they said it (e.g. Chief Ade, Mrs Okafor, Tunde)" },
        email_declined: { type: "boolean", description: "True if they chose not to give an email" },
        notes: { type: "string", description: "Anything else useful for our team" },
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
        suggested_lga: { type: "string", description: "lga only: the Lagos LGA the typed address points to, if you can tell. The landlord still taps to confirm it." },
      },
    },
  },
  {
    name: "prepare_property",
    description:
      "Save the typed parts of the property being added (KO-PR-02 to KO-PR-09): the address and the basis follow-ups. The tapped answers (basis, LGA, LCDA, association) are already saved. Call it before the review, or before the Terms where there is no review. Then ask_choice terms: accepting the Terms of Use creates the Property File for the address.",
    input_schema: {
      type: "object",
      required: ["address"],
      properties: {
        address: { type: "string", description: "The property address as one line: house, plot or building, and the street or estate, e.g. 12 Adeola Street or Plot 5, Lekki Gardens Estate" },
        estate_association_name: { type: "string", description: "Event mode only: the association's name, after Yes" },
        other_landlords: { type: "array", items: { type: "object", properties: { full_name: { type: "string" }, whatsapp: { type: "string" } } }, description: "Multiple Landlords: each other landlord, up to 10" },
        family_name: { type: "string", description: "Family Landlord, The whole family: the family name as the family writes it" },
        family_members: { type: "array", items: { type: "string" }, description: "Family Landlord: each person's full name, up to 10" },
        organisation_name: { type: "string", description: "Company or organisation (Corporate, Developer, Religious or charitable, Management company)" },
        acting_for_landlord_name: { type: "string", description: "Management company or Representative: the landlord they act for" },
        acting_for_landlord_whatsapp: { type: "string" },
      },
    },
  },
  {
    name: "prepare_unit",
    description:
      "Save the unit a tenancy is for, after the unit questions (KO-TN-02 to KO-TN-05). For a unit on record chosen with which_unit, nothing else is needed and you need not call this. For a new unit: the building answers (building_type or same_building), unit_use where asked, the unit type, facilities for Face-me-I-face-you, then call this with the unit's name, and bedrooms only when the type does not state them.",
    input_schema: {
      type: "object",
      required: ["unit_name"],
      properties: {
        address_reference: { type: "string", description: "The address's Property File reference (KT-BLD-...) from Records. Needed only when they hold more than one" },
        unit_name: { type: "string", description: "What the landlord calls the unit, e.g. Flat 1, Shop A, Main house (up to 160 characters)" },
        building_name: { type: "string", description: "Only for Another building: the new building's name, e.g. Back building (up to 40 characters)" },
        bedrooms: { type: "number", description: "Only for 4+ bedroom flat, Whole house and Boys' quarters: a whole number from 1 to 20" },
      },
    },
  },
  {
    name: "prepare_tenancy",
    description:
      "Save the tenancy being recorded, before the review (KO-TN-06 to KO-TN-13). The route, tenant count, consent, length, charges, agreement and notice period come from taps. Call it once the typed answers are in; it returns the review lines, or what is still missing. After the landlord confirms the review, ask_choice tenancy_mandate: accepting the Realty Mandate puts the tenancy on record and notifies the tenants.",
    input_schema: {
      type: "object",
      required: ["tenants", "start_date", "rent_naira", "landlord_address"],
      properties: {
        tenants: {
          type: "array",
          description: "Each tenant, in the order asked. A business tenant has business_name and contact_name",
          items: {
            type: "object",
            properties: {
              full_name: { type: "string" },
              business_name: { type: "string" },
              registration_number: { type: "string" },
              contact_name: { type: "string" },
              whatsapp: { type: "string" },
              email: { type: "string" },
            },
          },
        },
        start_date: { type: "string", description: "The start of the current term, YYYY-MM-DD, read day first from what they typed" },
        first_start_date: { type: "string", description: "Only after Renewed: when the tenant first started living there, YYYY-MM-DD" },
        length_months: { type: "number", description: "Only after Other: the length typed, in months" },
        no_fixed_end: { type: "boolean", description: "Only after Other: true for a tenancy with no fixed end" },
        rent_naira: { type: "number", description: "The rent per period in naira, in full (5m is 5000000)" },
        rent_period: { type: "string", enum: ["annual", "biannual", "quarterly", "monthly", "weekly"], description: "How often the rent is paid, as read from their typed answer (or tapped with rent_period)" },
        service_charge_naira: { type: "number" },
        caution_fee_naira: { type: "number", description: "Tenant agreed but not moved in yet only" },
        landlord_address: { type: "string", description: "The address shown as the landlord's on this tenancy's agreement and rent receipts (5 to 300 characters)" },
      },
    },
  },
  {
    name: "send_email_code",
    description:
      "Add your email (KO-PR-08), only after a Property File exists: send a 6-digit code to the email they typed. The email is saved only once the code is right (check_email_code). Never tell them another account uses an email.",
    input_schema: { type: "object", required: ["email"], properties: { email: { type: "string" } } },
  },
  {
    name: "check_email_code",
    description: "The 6-digit code they typed for their email. Wrong, expired and used codes all get the same reply (KO-FW-07).",
    input_schema: { type: "object", required: ["code"], properties: { code: { type: "string" } } },
  },
  {
    name: "update_tenant_contact",
    description:
      "Tenant contact details (KO-TN-16): the tenant's new WhatsApp number and/or email, as the landlord types them. After a new number, ask_choice whatsapp_consent first. The tenant is notified again with a fresh link. Values a tenant supplied are never shown to the landlord.",
    input_schema: {
      type: "object",
      required: ["tenant_name"],
      properties: {
        tenant_name: { type: "string", description: "The tenant, as named in Records" },
        whatsapp: { type: "string" },
        email: { type: "string" },
      },
    },
  },
  {
    name: "prepare_notice",
    description:
      "Issue a notice (Notices & Agreements, KO-NA-03): the tenancy it is for, by tenant name or unit from Records, and the reason in the landlord's words. Then ask_choice notice_type, then ask_choice notice_confirm with KO-FW-62. Kiataker prepares and serves it; the landlord approves it on a secure page.",
    input_schema: { type: "object", required: ["tenant_or_unit", "reason"], properties: { tenant_or_unit: { type: "string" }, reason: { type: "string" } } },
  },
  {
    name: "save_rent_paid",
    description: "After Part paid on the rent position decision (KO-FW-109): how much of the rent for the period the landlord says the tenant has paid, in naira.",
    input_schema: { type: "object", required: ["paid_naira"], properties: { paid_naira: { type: "number" } } },
  },
  {
    name: "report_payment",
    description: "After Confirm payment on an overdue rent decision (KO-TN-19): the amount the tenant paid the landlord directly and the date, as the landlord states them. Recorded as reported; our team checks it before it counts as paid.",
    input_schema: { type: "object", required: ["amount_naira", "paid_on"], properties: { amount_naira: { type: "number" }, paid_on: { type: "string", description: "YYYY-MM-DD, read day first" } } },
  },
  {
    name: "check_letting_area",
    description: "Get a tenant (KO-GT-02): place the property in its community internally and check Kiataker covers it, before any Letting Instructions. Ask the landlord nothing about it. Send its \"say\" words exactly.",
    input_schema: { type: "object", properties: { address_reference: { type: "string", description: "Only when they hold more than one Property File and the unit is new" } } },
  },
  {
    name: "prepare_letting",
    description:
      "Get a tenant: save the typed parts of the Letting Instructions once the taps are in (KO-GT-03 to KO-GT-09). It returns what is still to ask, or the review lines. After Confirm, ask_choice letting_mandate.",
    input_schema: {
      type: "object",
      required: ["yearly_rent_naira", "start_date", "landlord_address"],
      properties: {
        yearly_rent_naira: { type: "number" },
        lowest_rent_naira: { type: "number", description: "Only when the rent is negotiable" },
        start_date: { type: "string", description: "Proposed start, YYYY-MM-DD, today or later" },
        caution_fee_naira: { type: "number" },
        service_charge_naira: { type: "number", description: "Each time it is paid" },
        bill_amounts: { type: "object", description: "Approximate unpaid amounts in naira for bills answered Yes: electricity, water, waste, service", properties: { electricity: { type: "number" }, water: { type: "number" }, waste: { type: "number" }, service: { type: "number" } } },
        works_other: { type: "string", description: "After Other in works_needed: what it is (up to 200 characters)" },
        association_name: { type: "string", description: "After Yes to letting_association" },
        other_conditions: { type: "string", description: "One message, 3 to 500 characters, or None" },
        door_person: { type: "string", description: "After Someone else: who opens the door (name only; our team takes the number later)" },
        landlord_address: { type: "string", description: "The address on the agreement and rent receipts; pre-filled from their latest tenancy when on record" },
      },
    },
  },
  {
    name: "request_property_management",
    description: "Record a request for bespoke property management on one of the landlord's properties. Our team prepares a proposal with its own scope, fees and Mandate; nothing is accepted in chat.",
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
    description: "Money collected and outstanding across the landlord's tenancies, and the items that need their decision.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "open_case",
    description:
      "Open an Operations case for our team to follow up off-chat (KO-RUL-17): something you cannot handle, Yes to the offer of help, a report, a document to collect, or an urgent property issue (fire, flood, collapse, break-in, no water or power in the whole building). Nobody joins the chat.",
    input_schema: { type: "object", required: ["reason"], properties: { reason: { type: "string" }, urgent: { type: "boolean" } } },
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
    private readonly statements: StatementService,
    private readonly actions: ActionService,
    private readonly rent: RentService,
    private readonly outbound: OutboundService,
    private readonly decisions: DecisionService,
    private readonly notices: NoticesService,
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

    // MENU, HELP and the Menu's own rows are handled before anything else and never answer a
    // question; MENU keeps every draft (KO-RUL-02, KO-DB-01).
    if (participantId) {
      const routed = await this.route(participantId, channel, address, input, state);
      if (routed.out) return routed.out;
      if (routed.text) {
        input = { text: routed.text };
        justRecorded = routed.note;
      }
    }

    // A fixed-choice question is open: only one of its options answers it. Anything else gets the
    // options again, without calling the model, so the answer is always one of the listed values.
    if (state.pending) {
      const tapped = parseChoiceReplyId(input.replyId);
      const picked = tapped
        ? tapped.key === state.pending.key ? state.pending.options.find((o) => o.id === tapped.optionId) : undefined
        : matchTypedOption(state.pending.options, input.text ?? "");
      if (!picked) {
        // A document is accepted only by tapping Accept on its screen: typing accepts nothing (KO-FW-50).
        if (state.pending.out?.length) return [{ type: "text", text: "Thank you. To accept, please tap Accept at the bottom of the screen. Here it is again." }, ...state.pending.out];
        // Typed text never answers a tap question; the second time, point to HELP (KO-RUL-02).
        const retries = (state.pending.retries ?? 0) + 1;
        state.pending.retries = retries;
        await this.saveState(channel, address, state);
        const lead = tapped ? "That option is from an earlier message. Here's where we are now." : retries > 1 ? "Sorry, I need a tap for this one. Please choose from the options below, or type HELP to see what I can do." : "Sorry, I need a tap for this one. Please choose from the options below.";
        return [this.choiceMessage(channel, state.pending.key, lead, state.pending.options)];
      }
      const key = state.pending.key;
      delete state.pending;
      justRecorded = await this.recordChoice(key, picked, state, channel, ensure, meta);
      await this.saveState(channel, address, state);
    }

    else if (parseChoiceReplyId(input.replyId)) justRecorded = "They tapped an option from an earlier message. It recorded nothing. Say \"That option is from an earlier message. Here's where we are now.\" and carry on.";

    // One conversation per landlord: what they said on WhatsApp, the website or the app is all remembered.
    const threads = participantId ? await this.conversations(participantId, { channel, address }) : [{ channel, address }];
    const log = await this.prisma.messageLog.findMany({ where: { OR: threads }, orderBy: { at: "desc" }, take: HISTORY_MESSAGES });
    const turns = historyToTurns(log.reverse());
    if (turns.length === 0) turns.push({ role: "user", content: "Hello" });
    const messages: ApiMessage[] = turns.map((t) => ({ role: t.role, content: t.content }));

    // Built once per reply: the system prompt must not change between tool rounds, because the
    // model's signed thinking blocks are bound to it. Tool results report what was saved.
    const event = await this.event();
    if (event) await this.setAcquisition(channel, address, { lga: event.lga, source: "cdc", place: event.title, event: true, at: new Date().toISOString() });
    const context = buildAgentContext({ ...(await this.records(channel, address, participantId, state)), justRecorded, ...(threads.length > 1 ? { elsewhere: true } : {}), ...(event ? { event: { ...(event.cda ? { cda: event.cda } : {}) } } : {}) }, new Date());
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

  // ---- The Menu, the layers and the decisions (KO-DB-01 to KO-DB-05) ----

  /**
   * Answer MENU, HELP, a Menu row, a layer's list row or Review from the record, without the
   * model, so the Menu always reads the same and every decision opens with its own buttons. A
   * row that starts a guided flow is handed to the model as the landlord's request.
   */
  private async route(participantId: string, channel: ChatChannel, address: string, input: { text?: string; replyId?: string }, state: AgentState): Promise<{ out?: OutMsg[]; text?: string; note?: string }> {
    const word = (input.text ?? "").trim().toLowerCase().replace(/[.!]+$/, "");
    const id = input.replyId ?? "";
    const isMenu = (!id && (word === "menu" || word === "help")) || /^qr:menu$/i.test(id);
    const isReview = id === "dec:review" || /^qr:review$/i.test(id);
    if (!isMenu && !isReview && !/^(menu|act|dec):/.test(id)) return {};
    // MENU keeps every draft; an open question is asked again when its flow is picked up (KO-RUL-02).
    if (state.pending) {
      delete state.pending;
      await this.saveState(channel, address, state);
    }
    const items = await this.decisions.open(participantId);
    const profile = await this.profile(participantId);
    const first = String(profile.fullName ?? "").split(/\s+/)[0] ?? "";

    if (isMenu) {
      const facts = await this.decisions.facts(participantId);
      return { out: [...this.decisionsOut(items), this.menuOut(first, facts, items, profile)] };
    }
    if (isReview || id === "act:decisions") {
      if (items.length === 0) return { out: [{ type: "text", text: "Nothing needs your decision right now." }] };
      if (items.length === 1) return { out: await this.openDecision(items[0]!, channel, address, state) };
      return { out: [{ type: "list", text: `${this.listFooter("Your decisions, most pressing first:")}`, button: "Your decisions", items: items.slice(0, 10).map((d) => ({ id: `dec:${d.key}`, title: d.title.slice(0, 24), description: `${d.layer}. Due ${d.due.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" })}` })) }] };
    }
    if (id.startsWith("dec:")) {
      const d = items.find((x) => x.key === id.slice(4));
      if (!d) return { out: [{ type: "text", text: "That option is from an earlier message. Here's where we are now." }, ...this.decisionsOut(items)] };
      return { out: await this.openDecision(d, channel, address, state) };
    }
    if (id.startsWith("menu:")) {
      const row = id.slice(5);
      if (row === "how") return { text: "How it works", note: "They chose How it works from the Menu. Send KO-FW-02." };
      const facts = await this.decisions.facts(participantId);
      if (row === "more") return { out: [this.moreServicesOut(facts, items, profile)] };
      if (!(LAYERS as readonly string[]).includes(row)) return { out: [{ type: "text", text: "That option is from an earlier message. Here's where we are now." }] };
      await this.noteLayerUse(participantId, profile, row as Layer);
      return { out: await this.layerOut(participantId, row as Layer, facts, items) };
    }
    return this.actOut(participantId, channel, id.slice(4), items);
  }

  private listFooter(text: string): string {
    return `${text}\n\n${FOOTER}`;
  }

  /** The decisions message on its own, with Review (KO-FW-105); nothing when nothing is open. */
  private decisionsOut(items: Decision[], layer?: Layer): OutMsg[] {
    const mine = layer ? items.filter((d) => d.layer === layer) : items;
    if (!mine.length) return [];
    const text = layer ? `${mine.length === 1 ? "1 thing needs" : `${mine.length} things need`} your decision here.` : decisionsMessage(mine);
    return [{ type: "buttons", text: this.listFooter(text), buttons: [{ id: "dec:review", title: "Review" }] }];
  }

  private menuOut(first: string, facts: Awaited<ReturnType<DecisionService["facts"]>>, items: Decision[], profile: Record<string, unknown>): OutMsg {
    const rows = menuRows(facts, items, this.layerUse(profile));
    return { type: "list", text: this.listFooter(first ? `How can I help, ${first}?` : "How can I help?"), button: "Menu", items: rows };
  }

  /** More services: every layer not in the Menu (switched On), then every service the record can start (KO-DB-01). */
  private moreServicesOut(facts: Awaited<ReturnType<DecisionService["facts"]>>, items: Decision[], profile: Record<string, unknown>): OutMsg {
    const inMenu = new Set(menuRows(facts, items, this.layerUse(profile)).map((r) => r.id));
    const hasFile = facts.addressFiles > 0 || facts.units > 0;
    const layers = LAYERS.filter((l) => !["Maintenance", "Requests"].includes(l) && !inMenu.has(`menu:${l}`) && (l !== "Dashboard" || hasFile));
    const count = (l: Layer) => (l === "Dashboard" ? items.length : items.filter((d) => d.layer === l).length);
    const rows = [
      ...layers.map((l) => ({ id: `menu:${l}`, title: l, description: count(l) ? `${count(l)} ${count(l) === 1 ? "decision" : "decisions"} waiting` : LAYER_NOTES[l] })),
      { id: "act:add_property", title: "Add a property", description: "A new address" },
      ...(hasFile ? [{ id: "act:record_tenancy", title: "Record a tenancy", description: "For a unit with no tenancy, or a new unit" }, { id: "act:get_tenant", title: "Get a tenant", description: "For a vacant unit" }] : []),
      { id: "act:report", title: "Report something", description: "Our team will follow up" },
      ...(hasFile ? [{ id: "act:settings", title: "Settings", description: "Contacts, notifications, quiet hours" }] : []),
    ].slice(0, 10);
    return { type: "list", text: this.listFooter("More services:"), button: "More services", items: rows };
  }

  /** A layer: its own decisions first, on their own, then its short list (KO-DB-02). */
  private async layerOut(participantId: string, layer: Layer, facts: Awaited<ReturnType<DecisionService["facts"]>>, items: Decision[]): Promise<OutMsg[]> {
    const head = this.decisionsOut(items, layer);
    const list = (title: string, rows: { id: string; title: string; description?: string }[]): OutMsg => ({ type: "list", text: this.listFooter(title), button: layer, items: [...rows, { id: "menu:more", title: "More services", description: "Everything else you can do" }] });
    switch (layer) {
      case "Dashboard": {
        const text = `Dashboard: ${facts.addressFiles} ${facts.addressFiles === 1 ? "property" : "properties"}, ${facts.units} ${facts.units === 1 ? "unit" : "units"}, ${facts.tenancies} ${facts.tenancies === 1 ? "tenancy" : "tenancies"} on record, ${facts.vacantUnits} vacant ${facts.vacantUnits === 1 ? "unit" : "units"}.`;
        return [...head, list(text, [{ id: "act:decisions", title: "Your decisions", description: "Everything that needs your decision" }, { id: "act:settings", title: "Settings", description: "Contacts, notifications, quiet hours" }])];
      }
      case "Properties":
        return [...head, list("Properties: what would you like to do?", [
          ...(facts.units || facts.addressFiles ? [{ id: "act:my_properties", title: "My properties", description: "Your Property Files" }] : []),
          { id: "act:add_property", title: "Add a property or unit", description: "A new address, or a unit at one" },
          ...(facts.tenancies ? [{ id: "act:records", title: "Your tenancy records", description: "Our team collects them" }] : []),
        ])];
      case "Tenancies":
        return [...head, list("Tenancies: what would you like to do?", [
          ...(facts.tenancies ? [{ id: "act:rent", title: "Rent", description: "Rent status" }, { id: "act:contacts", title: "Tenant contact details", description: "Update a WhatsApp number or email" }] : []),
          { id: "act:record_tenancy", title: "Record a tenancy", description: "For a unit with no tenancy, or a new unit" },
          ...(facts.vacantUnits ? [{ id: "act:get_tenant", title: "Get a tenant", description: "For a vacant unit" }] : []),
        ])];
      case "Notices & Agreements":
        return [...head, list("Notices & Agreements: what would you like to do?", [
          { id: "act:issue_notice", title: "Issue a notice", description: "A notice costs ₦1,000, shown before you confirm" },
          { id: "act:agreements", title: "Tenancy agreements", description: "Each tenancy's agreement and where it stands" },
        ])];
      case "Condition Checks":
        return [...head, ...(await this.actOut(participantId, "web", "condition", items)).out!];
      case "Information": {
        const rows = [
          ...(facts.financialRecords ? [{ id: "act:financials", title: "Financials", description: "Rent received and outstanding" }] : []),
          ...(facts.acceptances ? [{ id: "act:accepted_terms", title: "Accepted terms", description: "The Terms and Mandates you've accepted" }] : []),
          { id: "act:privacy", title: "Privacy notice", description: "How we handle your data" },
        ];
        return [{ type: "list", text: this.listFooter("Information: what would you like to see?"), button: "Information", items: rows }];
      }
      default:
        return [{ type: "text", text: layer === "Maintenance" ? "Repairs through Kiataker aren't available yet. We'll tell you when they are." : "That service isn't available through Kiataker yet. We'll tell you when it is." }];
    }
  }

  /** A layer list row: shown from the record where it is a view, or handed to the model as the landlord's request. */
  private async actOut(participantId: string, channel: ChatChannel, act: string, items: Decision[]): Promise<{ out?: OutMsg[]; text?: string; note?: string }> {
    const d = (x: Date) => x.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" });
    const flows: Record<string, string> = {
      add_property: "Add a property", record_tenancy: "Record a tenancy", get_tenant: "Get a tenant", records: "Your tenancy records",
      contacts: "Update a tenant's contact details", issue_notice: "Issue a notice", agreements: "Tenancy agreements", report: "Report something",
    };
    if (flows[act]) return { text: flows[act], note: `They chose ${flows[act]} from the Menu. Start that guided flow.` };
    if (act === "settings") {
      await this.requestHuman(participantId, channel, "The landlord asked to change their settings");
      return { out: [{ type: "text", text: "Your contacts, notification preferences and quiet hours are changed on a secure page. Our team will contact you to update them." }] };
    }
    if (act === "privacy") return { out: [{ type: "text", text: "You can read our privacy notice here: kiataker.ng/privacy" }] };
    const links = await this.prisma.propertyParticipant.findMany({
      where: { participantId },
      include: { property: { include: { buildingRecord: true, tenancies: { where: { status: { notIn: ["ENDED"] } }, include: { terms: { orderBy: { version: "desc" }, take: 1 }, participants: { include: { tenantProfile: true } } } } } } },
      orderBy: { createdAt: "asc" },
    });
    const where = (p: (typeof links)[number]["property"]) => `${p.unit ?? "Unit"}, ${p.buildingRecord?.addressRaw ?? p.addressRaw}`;
    if (act === "my_properties") {
      const files = await this.prisma.building.findMany({ where: { landlordId: participantId, termsAcceptanceId: { not: null } } });
      const lines = [
        ...links.map(({ property: p }) => `${where(p)}: ${p.tenancies.length ? `${names(p.tenancies[0]!.participants.map((x) => x.tenantProfile.name))}, tenancy on Kiataker` : "No tenancy recorded yet"}`),
        ...files.filter((f) => !links.some((l) => l.property.buildingId === f.id)).map((f) => `${f.addressRaw}: No unit yet`),
      ];
      return { out: [{ type: "text", text: lines.length ? `Here are your Property Files:\n${lines.join("\n")}` : "You have no Property File yet." }] };
    }
    if (act === "rent") {
      const lines: string[] = [];
      for (const { property: p } of links) {
        for (const t of p.tenancies) {
          const term = t.terms[0];
          const rent = `₦${Number((term?.rentKobo ?? 0n) / 100n).toLocaleString("en-NG")} ${PERIOD_WORDS[term?.frequency ?? "annual"] ?? ""}`;
          await this.rent.generateCharges(t.id);
          const charges = await this.prisma.rentCharge.findMany({ where: { tenancyId: t.id }, orderBy: { periodStart: "asc" } });
          const lastPaid = await this.prisma.payment.findFirst({ where: { tenancyId: t.id, status: "SUCCESS" }, orderBy: { createdAt: "desc" } });
          const next = charges.find((c) => c.status === "DUE" && c.dueDate > new Date()) ?? charges.find((c) => c.status === "DUE");
          const head = `${p.unit ?? "Unit"}, ${names(t.participants.map((x) => x.tenantProfile.name))}: rent ${rent}.`;
          if (t.rentPosition === "PENDING") lines.push(`${head} Rent for the current period: not confirmed.${next ? ` Next due: ${d(next.dueDate)}.` : ""}`);
          else lines.push(`${head} Last payment: ${lastPaid ? `₦${Number(lastPaid.amountKobo / 100n).toLocaleString("en-NG")} on ${d(lastPaid.createdAt)}` : "none on record yet"}.${next ? ` Next due: ${d(next.dueDate)}.` : ""}`);
        }
      }
      return { out: [...(lines.length ? [{ type: "text" as const, text: lines.join("\n") }] : [{ type: "text" as const, text: "No tenancy is on record yet." }]), ...this.decisionsOut(items, "Tenancies")] };
    }
    if (act === "accepted_terms") {
      const acc = await this.prisma.termsAcceptance.findMany({ where: { participantId }, orderBy: { acceptedAt: "asc" } });
      const lines = acc.map((a) => {
        const r = (a.record as Record<string, unknown> | null) ?? {};
        return `${String(r.document ?? "Accepted")} ${String(r.version ?? "")}, accepted on ${d(a.acceptedAt)}${r.address ? `, for ${String(r.address)}${r.unit ? `, ${String(r.unit)}` : ""}` : ""}`;
      });
      return { out: [{ type: "text", text: lines.length ? `Accepted terms:\n${lines.join("\n")}\n\nThe full texts are at kiataker.ng/terms and kiataker.ng/mandate.` : "You haven't accepted anything yet." }] };
    }
    if (act === "financials") {
      const s = await this.statements.forLandlord(participantId);
      const n = (k: string) => `₦${(BigInt(k) / 100n).toLocaleString("en-NG")}`;
      return { out: [{ type: "text", text: `Rent received on Kiataker: ${n(s.totals.collectedKobo)}. Outstanding: ${n(s.totals.outstandingKobo)}. Rent whose position you haven't confirmed is not counted.` }] };
    }
    if (act === "condition") {
      const pending = links.flatMap(({ property: p }) => p.tenancies.map((t) => `${where(p)}: condition record not done yet`));
      if (pending.length) await this.requestHuman(participantId, channel, "Arrange the condition records for the landlord's tenancies");
      return { out: [{ type: "text", text: pending.length ? `${pending.join("\n")}\n\nOur team will contact you to arrange the condition records.` : "No condition check is due." }] };
    }
    return { out: [{ type: "text", text: "That option is from an earlier message. Here's where we are now." }] };
  }

  /** Open one decision in one message with its own buttons (KO-DB-05, KO-FW-108, KO-FW-113). */
  private async openDecision(d: Decision, channel: ChatChannel, address: string, state: AgentState): Promise<OutMsg[]> {
    const draft = (state.draft ??= {});
    const key: ChoiceKey = d.kind === "RENT_POSITION" ? "rent_position" : d.kind === "WORKS_DONE" ? "works_done" : "overdue_rent";
    if (d.kind === "RENT_POSITION") draft.rent_position_tenancy = d.tenancyId;
    else if (d.kind === "WORKS_DONE") draft.works_mandate = d.mandateId!;
    else draft.overdue_charge = d.chargeId!;
    const options = CHOICE_QUESTIONS[key].options;
    state.pending = { key, options };
    await this.saveState(channel, address, state);
    return [this.choiceMessage(channel, key, await this.decisions.question(d), options)];
  }

  /** How often the landlord opened each layer in the last 90 days (`menu.historyDays`). */
  private layerUse(profile: Record<string, unknown>): Partial<Record<Layer, number>> {
    const since = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const use = (profile.layerUse as Record<string, number[]> | undefined) ?? {};
    return Object.fromEntries(Object.entries(use).map(([l, ts]) => [l, ts.filter((t) => t > since).length]));
  }

  private async noteLayerUse(participantId: string, profile: Record<string, unknown>, layer: Layer) {
    const use = { ...((profile.layerUse as Record<string, number[]> | undefined) ?? {}) };
    use[layer] = [...(use[layer] ?? []).filter((t) => t > Date.now() - 90 * 24 * 60 * 60 * 1000), Date.now()].slice(-50);
    await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...profile, layerUse: use } as object } });
  }

  // ---- Fixed-choice questions ----

  /** Show a fixed-choice question, or say why it is not needed (the model then carries on). */
  private async askChoice(input: Record<string, unknown>, channel: ChatChannel, address: string, participantId: string | null, state: AgentState): Promise<{ out: OutMsg[] } | Record<string, unknown>> {
    const key = String(input.question ?? "") as ChoiceKey;
    if (!(CHOICE_KEYS as readonly string[]).includes(key)) return { error: `Unknown question ${key}` };
    let message = (typeof input.message === "string" && input.message.trim()) || (key in CHOICE_QUESTIONS ? CHOICE_QUESTIONS[key as FixedChoiceKey].prompt : "Please choose:");
    const draft = (state.draft ??= {});

    let options: ChoiceOption[];
    let doc: LegalText | undefined;
    if (key === "terms_update" || key === "mandate_update") {
      const pending = participantId ? await this.versionUpdates(participantId) : null;
      const covers = key === "terms_update" ? pending?.terms : pending?.mandate;
      if (!covers?.length) return { skipped: "There is no new version to accept. Carry on." };
      doc = this.updateScreen(key, covers);
      options = DOC_OPTIONS;
    } else if (key === "terms") {
      const prepared = json<Record<string, unknown> | null>(draft.property, null);
      if (!prepared) return { error: "Call prepare_property with the address (and any basis follow-ups) before the Terms." };
      doc = fillLegal(TERMS_OF_USE, this.termsValues(prepared, draft.participant_basis));
      options = DOC_OPTIONS;
    } else if (key === "tenancy_mandate") {
      const t = json<Record<string, unknown> | null>(draft.tenancy, null);
      if (!t) return { error: "Call prepare_tenancy and have the landlord confirm the review before the Mandate." };
      doc = fillLegal(REALTY_MANDATE, await this.mandateValues(t));
      options = DOC_OPTIONS;
    } else if (key === "letting_mandate") {
      const review = json<string[] | null>(draft.letting_review, null);
      const unit = json<DraftUnit | null>(draft.unit, null);
      if (!review || !unit) return { error: "Call prepare_letting and have the landlord confirm the review before the letting screen." };
      doc = fillLegal(REALTY_MANDATE_LETTING, {
        "Payment line": "Rent and the caution fee go straight to your account.",
        "Letting answers": review.join("\n"),
        "Unit label": unit.label,
        Payer: "you",
        "Visit charge line": "",
        "No agency fees": "you pay no",
      });
      options = DOC_OPTIONS;
    } else if (key === "letting_unit") {
      const fit = participantId ? (await this.unitsThatCanTakeATenancy(participantId)) : [];
      const vacant: typeof fit = [];
      for (const u of fit) if ((await this.prisma.property.findUnique({ where: { id: u.propertyId } }))?.operatingState !== "Occupied") vacant.push(u);
      if (vacant.length === 0) {
        draft.which_unit = "new";
        return { skipped: "No vacant unit is on record. Call check_letting_area first (ask which property, by address, only if they hold more than one), then the new-unit questions." };
      }
      if (vacant.length === 1 && !draft.unit_list_wanted) {
        this.takeUnit(draft, vacant[0]!);
        return { selected: `${vacant[0]!.label}, ${vacant[0]!.address}`, note: "Their only vacant unit was taken. Call check_letting_area, then name the unit in the first question: \"Is [Unit label] ready to let as it is?\"" };
      }
      options = [...vacant.slice(0, 9).map((u) => ({ id: u.propertyId, label: u.label.slice(0, 24), description: u.address.slice(0, 72) })), { id: "new", label: "A unit not listed yet" }];
    } else if (key === "works_needed") {
      const ticked = json<string[]>(draft.works, []);
      options = CHOICE_QUESTIONS.works_needed.options.filter((o) => !ticked.includes(o.id) && (o.id !== "DONE" || ticked.length > 0));
    } else if (key === "meter_shared") {
      const unit = json<DraftUnit | null>(draft.unit, null);
      if (draft.meter === "NONE_ESTIMATED" || unit?.unitType === "UT-08") return { skipped: "Not asked for a Whole house or No meter. Carry on." };
      options = CHOICE_QUESTIONS.meter_shared.options;
    } else if (key === "permitted_use") {
      const unit = json<DraftUnit | null>(draft.unit, null);
      const uses = unit ? usesFor(unit.propertyId ? await this.unitFacts(unit.propertyId) : unit) : [];
      if (uses.length === 1) {
        draft.permitted_use = uses[0]!;
        return { skipped: `Only one use fits: ${optionLabel("permitted_use", uses[0])}. It is recorded; name it in your next message.` };
      }
      options = CHOICE_QUESTIONS.permitted_use.options.filter((o) => uses.includes(o.id));
    } else if (key === "letting_association") {
      const unit = json<DraftUnit | null>(draft.unit, null);
      const file = await this.prisma.building.findUnique({ where: { id: unit?.addressFileId || draft.address_file || "" } });
      if (((file?.details as Record<string, unknown> | null) ?? {}).association) return { skipped: "The association answer is already on the Property File: it is a line in the review. Carry on." };
      options = CHOICE_QUESTIONS.letting_association.options;
    } else if (key === "notice_type") {
      if (!draft.notice_tenancy) return { error: "Call prepare_notice first." };
      const templates = await this.notices.listTemplates();
      if (!templates.length) return { skipped: "No notice can be issued here yet: send KO-FW-60 and open_case." };
      options = templates.slice(0, 10).map((t) => ({ id: t.templateVersionId, label: t.name.slice(0, 24), ...(t.name.length > 24 ? { description: t.name.slice(0, 72) } : {}) }));
    } else if (key === "works_done") {
      const item = participantId ? (await this.decisions.open(participantId)).find((d) => d.kind === "WORKS_DONE") : undefined;
      if (!item) return { skipped: "No works are waiting to be confirmed." };
      draft.works_mandate = item.mandateId!;
      message = await this.decisions.question(item);
      options = CHOICE_QUESTIONS.works_done.options;
    } else if (key === "which_property") {
      const props = participantId ? await this.properties.listForLandlord(participantId) : [];
      if (props.length === 0) return { error: "They have no unit on record yet. A unit is added when they record a tenancy." };
      if (props.length === 1) {
        draft.which_property = props[0]!.reference;
        return { selected: props[0]!.addressRaw, note: "Their only unit was taken. Name it in your next question and carry on." };
      }
      options = props.slice(0, 10).map((p) => ({ id: p.reference, label: p.addressRaw.slice(0, 24), description: p.addressRaw.slice(0, 72) }));
    } else if (key === "which_unit") {
      const fit = participantId ? await this.unitsThatCanTakeATenancy(participantId) : [];
      if (fit.length === 0) return { skipped: "No unit on record can take a tenancy. Go straight to the new-unit questions: ask_choice building_type with \"Let's add the unit at [Property address]. What kind of building is it?\" (KO-FW-125)." };
      if (fit.length === 1 && !draft.unit_list_wanted) {
        this.takeUnit(draft, fit[0]!);
        return { selected: `${fit[0]!.label}, ${fit[0]!.address}`, note: "Their only unit that can take a tenancy was taken. Name it in the route question (KO-FW-100) and carry on." };
      }
      options = [...fit.slice(0, 9).map((u) => ({ id: u.propertyId, label: u.label.slice(0, 24), description: u.address.slice(0, 72) })), { id: "new", label: "A unit not listed yet" }];
    } else if (key === "same_building") {
      const file = participantId ? await this.addressFileForDraft(participantId, draft) : null;
      const structures = (file?.structures as { name: string; type: string }[] | null) ?? [];
      if (structures.length === 0) return { skipped: "No building is on record at this address yet. ask_choice building_type instead." };
      options = [...structures.slice(0, 9).map((s) => ({ id: s.name, label: s.name.slice(0, 24) })), { id: "another", label: "Another building" }];
      if (structures.length === 1) options = [{ id: structures[0]!.name, label: "Yes" }, { id: "another", label: "Another building" }];
    } else if (key === "lga") {
      options = draft.lga_full ? CHOICE_QUESTIONS.lga.options : lgaOptions(typeof input.suggested_lga === "string" ? input.suggested_lga : undefined);
    } else if (key === "lcda") {
      const lcdas = LAGOS_LCDAS_BY_LGA[draft.lga as keyof typeof LAGOS_LCDAS_BY_LGA];
      if (!lcdas?.length) return { skipped: "This LGA has no LCDAs, so the LCDA is not asked. Carry on." };
      options = lcdaOptions(lcdas);
    } else if (key === "estate_association" || key === "cda_within") {
      const event = await this.event();
      if (!event) return { skipped: "Not asked: the association is asked only in event mode. Carry on." };
      if (key === "cda_within" && !event.cda) return { skipped: "No CDA is named for this event: ask_choice estate_association instead." };
      if (key === "estate_association" && event.cda) return { skipped: "This event names a CDA: ask_choice cda_within instead." };
      if (key === "cda_within") message = `Is the property within ${event.cda}?`;
      options = CHOICE_QUESTIONS[key].options;
    } else if (key === "rent_position") {
      const pending = draft.rent_position_tenancy && participantId ? (await this.decisions.open(participantId)).find((d) => d.kind === "RENT_POSITION" && d.tenancyId === draft.rent_position_tenancy) : undefined;
      if (!pending) return { skipped: "No rent position is waiting for an answer." };
      message = await this.decisions.question(pending);
      options = CHOICE_QUESTIONS.rent_position.options;
    } else if (key === "overdue_rent") {
      const item = participantId ? (await this.decisions.open(participantId)).find((d) => d.kind === "OVERDUE_RENT" && (!draft.overdue_charge || d.chargeId === draft.overdue_charge)) : undefined;
      if (!item) return { skipped: "No overdue rent is waiting for a decision." };
      draft.overdue_charge = item.chargeId!;
      message = await this.decisions.question(item);
      options = CHOICE_QUESTIONS.overdue_rent.options;
    } else if (key === "tenancy_route") {
      const unit = json<DraftUnit | null>(draft.unit, null);
      const occupied = unit?.propertyId ? (await this.prisma.property.findUnique({ where: { id: unit.propertyId } }))?.operatingState === "Occupied" : false;
      options = occupied ? CHOICE_QUESTIONS.tenancy_route.options.filter((o) => o.id !== "get_tenant") : CHOICE_QUESTIONS.tenancy_route.options;
      if (occupied) message = message.replace(/\s*Still looking for a tenant\? Tap Get a tenant\.\s*$/, "");
    } else if (key === "notice_period") {
      // A tenant already living there: the period the agreement gives, or Not stated. A new tenancy:
      // an uploaded agreement's period or Not stated; otherwise the period they'd like, or Standard period.
      const fromAgreement = draft.tenancy_route !== "new" || draft.agreement_route === "upload";
      options = CHOICE_QUESTIONS.notice_period.options.filter((o) => o.id !== (fromAgreement ? "standard" : "not_stated"));
    } else {
      options = CHOICE_QUESTIONS[key as FixedChoiceKey].options;
    }

    const out = doc ? this.documentMessages(channel, key, message, doc, options) : [this.choiceMessage(channel, key, message, options)];
    state.pending = { key, options, ...(doc ? { out } : {}) };
    return { out };
  }

  /**
   * Record a tapped option where it belongs. Accepting the Terms creates the Property File for the
   * address; accepting the Realty Mandate puts the tenancy on record. Returns what was recorded, for
   * the model to acknowledge (it must not ask the question again).
   */
  private async recordChoice(key: ChoiceKey, picked: ChoiceOption, state: AgentState, channel: ChatChannel, ensure: () => Promise<string>, meta: ChatMeta): Promise<string> {
    const draft = (state.draft ??= {});
    const saved = `They tapped "${picked.label}" for ${key}. It is saved. Do not ask ${key} again; ask the next question.`;
    if (picked.id === UNDER_18 && DOC_KEYS.includes(key)) {
      const participantId = await ensure();
      const profile = await this.profile(participantId);
      await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...profile, under18DeclaredAt: new Date().toISOString() } as object } });
      await this.requestHuman(participantId, channel, "Declared under 18 at the Terms or Mandate step");
      return "They tapped I'm under 18. Nothing was accepted and the draft is on hold; a case is open. Send KO-FW-53 word for word, with a Menu quick reply.";
    }
    if (key === "terms_update" || key === "mandate_update") {
      const label = key === "terms_update" ? "Kiataker's Terms of Use" : "Kiataker Realty Mandate";
      if (picked.id !== ACCEPT) return `They tapped Not now on the new version of ${label}. The version they last accepted keeps applying, and steps that depend on the new version wait. Say so in one line, with CHOICES: Review | Menu.`;
      const participantId = await ensure();
      const covers = (await this.versionUpdates(participantId))[key === "terms_update" ? "terms" : "mandate"];
      if (!covers.length) return "Nothing was waiting for the new version. Carry on.";
      const acc = await this.accept(participantId, channel, meta, key === "terms_update" ? TERMS_OF_USE : REALTY_MANDATE, { address: covers.map((c) => c.address).join("; "), covers });
      return `They accepted the new version of ${label} just now, once for everything it covers (${covers.length}). Send "Thank you. Accepted on ${acc.dated}. Your copy is in Information." Then carry on with what they were doing.`;
    }
    if (key === "terms") {
      if (picked.id !== ACCEPT) return "They tapped Not now on the Terms of Use. No Property File exists and every answer is kept. Reassure them as KO-FW-47 does, with Review Terms of Use and Menu quick replies.";
      const done = await this.createPropertyFromDraft(await ensure(), channel, meta, draft);
      return `They accepted the Terms of Use just now. ${done}`;
    }
    if (key === "tenancy_mandate") {
      if (picked.id !== ACCEPT) return "They tapped Not now on the Realty Mandate. The tenancy stays a draft and no tenant was contacted. Reassure them as KO-FW-48 does, with Review Mandate and Menu quick replies.";
      return `They accepted the Realty Mandate just now. ${await this.recordTenancyFromDraft(await ensure(), channel, meta, draft)}`;
    }
    if (key === "letting_mandate") {
      if (picked.id !== ACCEPT) return "They tapped Not now on the Letting Instructions and Mandate. Nothing is listed; the answers are kept. Reassure them as KO-FW-49 does, with Review and accept and Menu quick replies.";
      const done = await this.acceptLettingMandate(await ensure(), channel, meta, draft);
      return done
        ? `They accepted the Letting Instructions, the Agency fees and the Realty Mandate for letting just now, for ${done.what}. Send: "Thank you, [First name]. Your Letting Instructions for [Unit label] are approved. Accepted on ${done.dated}. Your copy is in Information." Then: before the listing goes live, a Kiataker inspector visits to take photos so prospective tenants can see what the property looks like${done.works ? ", once the works are done (please arrange the work, then tap Confirm when it's done)" : ""}, and our team will arrange to meet them to confirm their details.${done.works ? "" : " Then \"Our team will contact you to agree a day for the inspector's visit.\""} Then the next steps. Never ask a letting question again.`
        : "The letting draft was incomplete. Apologise and start Get a tenant again.";
    }
    if (key === "letting_unit") {
      for (const k of [...LETTING_KEYS, "letting_area_ok", "letting_waiting", "letting_review"]) delete draft[k];
      if (picked.id === "new") {
        draft.which_unit = "new";
        return "They chose A unit not listed yet. Call check_letting_area first (ask which property, by address, only if they hold more than one), then the new-unit questions; occupied or vacant is never asked.";
      }
      const participantId = await ensure();
      const unit = (await this.unitsThatCanTakeATenancy(participantId)).find((u) => u.propertyId === picked.id);
      if (!unit) return "That unit can no longer be let. Ask which unit again.";
      this.takeUnit(draft, unit);
      return `They chose ${unit.label}, ${unit.address}. Call check_letting_area, then "Is ${unit.label} ready to let as it is?" (ask_choice ready_to_let).`;
    }
    if (key === "works_needed") {
      if (picked.id === "DONE") return "They tapped Done. The works are saved. Ask the next letting question.";
      const ticked = json<string[]>(draft.works, []);
      draft.works = JSON.stringify([...ticked, picked.id]);
      return picked.id === "OTHER"
        ? "They chose Other: ask what it is (typed, up to 200 characters; pass it later as works_other), then ask_choice works_needed again for more, or Done."
        : `They added ${picked.label}. ask_choice works_needed again ("Any other work? Choose another, or Done.").`;
    }
    if (key === "works_done") {
      const mandateId = draft.works_mandate;
      delete draft.works_mandate;
      if (!mandateId || picked.id !== "confirm") return "They tapped Not yet. The item stays open. Confirm in one line.";
      const participantId = await ensure();
      const m = await this.prisma.mandate.findUniqueOrThrow({ where: { id: mandateId }, include: { property: true } });
      await this.prisma.mandate.update({ where: { id: mandateId }, data: { scope: { ...((m.scope as Record<string, unknown>) ?? {}), worksDone: true, worksDoneAt: new Date().toISOString() } as object } });
      await this.requestHuman(participantId, channel, `Works done: agree a day for the pre-listing inspection of ${m.property.unit ?? m.property.addressRaw}`);
      return "They confirmed the works are done. Say: \"Thank you. Our team will contact you to agree a day for the inspector's visit.\" Then any other decisions, or the calm state.";
    }
    if (key === "lga") {
      if (picked.id === OUTSIDE_LAGOS) {
        const participantId = await ensure();
        const profile = await this.profile(participantId);
        await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...profile, outsideLagosInterest: new Date().toISOString() } as object } });
        for (const k of [...PROPERTY_KEYS, "lga_full"]) delete draft[k];
        return "They chose Outside Lagos. Nothing is created and the interest is recorded. Tell them kindly, as KO-FW-61 does: \"We operate in Lagos at this time. We've noted your interest.\" Promise nothing later.";
      }
      if (picked.id === ANOTHER_LGA) {
        draft.lga_full = "1";
        return "They tapped Another LGA. Now ask_choice lga again (it shows the full list), with the same question.";
      }
      draft.lga = picked.id;
      delete draft.lcda;
      delete draft.lga_full;
      return saved;
    }
    if (key === "which_unit") {
      for (const k of TENANCY_KEYS) delete draft[k];
      delete draft.consents;
      if (picked.id === "new") {
        draft.which_unit = "new";
        return "They chose A unit not listed yet. Ask which property it is at only if they hold more than one address, then the new-unit questions: same_building or building_type first.";
      }
      const participantId = await ensure();
      const unit = (await this.unitsThatCanTakeATenancy(participantId)).find((u) => u.propertyId === picked.id);
      if (!unit) return "That unit can no longer take a tenancy. Ask which unit again.";
      this.takeUnit(draft, unit);
      return `They chose ${unit.label}, ${unit.address}. It is saved. Now the route question (KO-FW-100), naming ${unit.label}.`;
    }
    if (key === "same_building") {
      draft.same_building = picked.id;
      return picked.id === "another"
        ? "They chose Another building. Ask the new building's name (typed, up to 40 characters, e.g. Back building), then ask_choice building_type."
        : `They chose the building ${picked.id}; its type is already on record. Ask the unit questions that apply (unit_use only for House with shops or Other, then the unit type).`;
    }
    if (key === "tenancy_route") {
      if (picked.id === "get_tenant") {
        const unit = json<DraftUnit | null>(draft.unit, null);
        const keep = draft.unit;
        for (const k of TENANCY_KEYS) delete draft[k];
        delete draft.consents;
        if (keep) draft.unit = keep;
        return `They tapped Get a tenant${unit ? ` for ${unit.label}` : ""}. No tenancy draft is kept; the unit and its answers move to the letting. Call check_letting_area, then go straight into the Letting Instructions (ask_choice ready_to_let), with nothing re-asked.`;
      }
      draft.tenancy_route = picked.id;
      return saved;
    }
    if (key === "whatsapp_consent") {
      const consents = json<string[]>(draft.consents, []);
      consents.push(picked.id);
      draft.consents = JSON.stringify(consents);
      return `${saved} (Consent recorded for tenant ${consents.length}.)`;
    }
    if (key === "route_switch") {
      if (picked.id === "switch") {
        draft.tenancy_route = draft.tenancy_route === "new" ? "existing" : "new";
        delete draft.route_keep;
        return `They switched the route to ${draft.tenancy_route === "new" ? "Agreed, not moved in" : "Already living there"}. Every answer that still applies is kept. Ask only what the new route still needs, then call prepare_tenancy again.`;
      }
      draft.route_keep = "1";
      return draft.tenancy_route === "new"
        ? "They chose Keep as is: the start date is recorded as they confirmed it. Call prepare_tenancy again."
        : "They chose Keep as is. Ask the start date again.";
    }
    if (key === "rent_position") {
      const tenancyId = draft.rent_position_tenancy;
      if (!tenancyId) return "No rent position was waiting. Carry on.";
      const participantId = await ensure();
      const period = await this.periodWords(tenancyId);
      if (picked.id === "PART") {
        draft.rent_part = tenancyId;
        return `They tapped Part paid. Send KO-FW-109: "How much of the ${period.rent} ${period.have} ${period.tenants} paid for this period? For example, 3,000,000." (typed), then call save_rent_paid.`;
      }
      await this.rent.confirmRentPosition(participantId, tenancyId, picked.id as "PAID" | "UNPAID");
      delete draft.rent_position_tenancy;
      return picked.id === "PAID"
        ? `They tapped Paid in full. Send KO-FW-111: "Thank you. We've recorded the rent for ${period.range} as paid before Kiataker, as reported by you. The next rent is due on ${period.next}." Then the decisions message if any remain, otherwise the calm state and the next steps.`
        : `They tapped Not paid. Send KO-FW-118: "Thank you. We've recorded ${period.rent} outstanding for ${period.range}, as reported by you. ${period.tenants} will see this when they review the tenancy details." Then the decisions message (the overdue rent is now a decision).`;
    }
    if (key === "overdue_rent") {
      const chargeId = draft.overdue_charge;
      if (!chargeId) return "No overdue rent was waiting. Carry on.";
      const participantId = await ensure();
      const charge = await this.prisma.rentCharge.findUnique({ where: { id: chargeId } });
      const tenancy = charge ? await this.prisma.tenancy.findUnique({ where: { id: charge.tenancyId }, include: { property: { include: { buildingRecord: true } }, participants: { include: { tenantProfile: true } } } }) : null;
      const tenants = names((tenancy?.participants ?? []).map((p) => p.tenantProfile.name));
      if (picked.id === "more_time") {
        const until = await this.decisions.giveMoreTime(chargeId);
        delete draft.overdue_charge;
        return `They tapped Give more time; the item waits 7 days. Send KO-FW-115: "Thank you. We'll ask you again on ${until.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" })}, unless ${tenants} ${(tenancy?.participants.length ?? 1) > 1 ? "pay" : "pays"} first." Then any other decisions, or the calm state and the next steps.`;
      }
      if (picked.id === "confirm_payment") {
        draft.payment_charge = chargeId;
        return "They tapped Confirm payment. Ask the amount the tenant paid them directly (typed). Then lead the next question with it in full: \"₦[amount] received. On what date? For example, 05/12/2026.\" Then call report_payment.";
      }
      const template = (await this.notices.listTemplates()).find((t) => /rent arrears/i.test(t.name));
      if (!template) {
        await this.decisions.waitForNotice(chargeId);
        await this.requestHuman(participantId, channel, `Prepare a Rent Arrears Demand to ${tenants} at ${tenancy?.property.unit ?? "the unit"}, ${tenancy?.property.addressRaw ?? ""}`);
        delete draft.overdue_charge;
        return "They tapped Issue a notice, but no Rent Arrears Demand can be issued here yet; a case is open. Tell them, as KO-FW-60 does: \"That notice can't be issued here yet. Our team will contact you about it.\" Then any other decisions, or the calm state.";
      }
      draft.notice_template = template.templateVersionId;
      return `They tapped Issue a notice. Now ask_choice notice_confirm with KO-FW-62: "Rent Arrears Demand to ${tenants}, ${tenancy?.property.unit ?? "the unit"}. Reason: rent of ₦${Number((charge?.amountKobo ?? 0n) / 100n).toLocaleString("en-NG")} outstanding. A notice costs ₦1,000, paid by you when it is issued. We prepare it, work out its dates, and send it to you to approve before it's issued."`;
    }
    if (key === "notice_type") {
      draft.notice_template = picked.id;
      return `They chose ${picked.label}. Now ask_choice notice_confirm with KO-FW-62: "${picked.label} to [Tenant names], [Unit label]. Reason: [reason]. A notice costs ₦1,000, paid by you when it is issued. We prepare it, work out its dates, and send it to you to approve before it's issued."`;
    }
    if (key === "notice_confirm") {
      const chargeId = draft.overdue_charge;
      const tenancyId = chargeId ? (await this.prisma.rentCharge.findUnique({ where: { id: chargeId } }))?.tenancyId : draft.notice_tenancy;
      if (picked.id !== "confirm" || !tenancyId || !draft.notice_template) {
        delete draft.notice_template;
        delete draft.notice_tenancy;
        return chargeId ? "They tapped Not now. Nothing was prepared and the overdue rent decision stays open. Confirm in one line." : "They tapped Not now. Nothing was prepared. Confirm in one line.";
      }
      const participantId = await ensure();
      const template = (await this.notices.listTemplates()).find((t) => t.templateVersionId === draft.notice_template);
      const out = await this.notices.instruct(participantId, { tenancyId, templateVersionId: draft.notice_template });
      if (chargeId) await this.decisions.waitForNotice(chargeId);
      for (const k of ["notice_template", "notice_tenancy", "overdue_charge"]) delete draft[k];
      return `They confirmed the notice; it waits for their approval on a secure page. Send KO-FW-114: "Thank you. We're preparing the ${template?.name ?? "notice"} for [Tenant names]. You'll approve it on a secure page before it's issued." and give the secure page link ${env.WEB_BASE_URL}/t/${out.secureTaskToken}. Then any other decisions, or the calm state.`;
    }
    if ((key === "service_charge" || key === "other_charges") && picked.id === "change_rent") {
      return "They tapped Change rent. Ask only the rent again (typed, with how often it is paid), keep every other answer, then ask this question again leading with the new rent.";
    }
    if (key === "lives_outside_nigeria") {
      const participantId = await ensure();
      const profile = await this.profile(participantId);
      await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...profile, livesOutsideNigeria: picked.id === "yes" } as object } });
      return saved;
    }
    // The basis is the first question of a new property: it starts a fresh draft.
    if (key === "participant_basis") for (const k of [...PROPERTY_KEYS, "lga_full"]) delete draft[k];
    draft[key] = picked.id;
    return saved;
  }

  /** A question with its options as buttons (up to 3) or a list. Strict: the input waits for a tap. */
  private choiceMessage(channel: ChatChannel, key: ChoiceKey, question: string, options: ChoiceOption[]): OutMsg {
    const text = `${question}

${FOOTER}`;
    if (options.length <= 3 && options.every((o) => !o.description && o.label.length <= 20)) return { type: "buttons", text, buttons: options.map((o) => ({ id: choiceReplyId(key, o.id), title: o.label })), strict: true };
    return { type: "list", text, button: "Choose one", items: options.map((o) => ({ id: choiceReplyId(key, o.id), title: o.label, ...(o.description ? { description: o.description } : {}) })), strict: true };
  }

  /**
   * A document to accept, on its acceptance screen (KO-RUL-11, KO-FW-36). On the website and in the
   * app it is one panel over the chat: the summary, the version line, a link to the full text in sections, the
   * 18-or-over tick, Not now, I'm under 18 and Accept, enabled by the tick alone. The full text is
   * fetched by the panel (GET chat/web/document/:kind). WhatsApp will use a WhatsApp Flow; until
   * then it gets the summary, the page with the full text, and the buttons.
   */
  private documentMessages(channel: ChatChannel, key: ChoiceKey, text: string, doc: LegalText, options: ChoiceOption[]): OutMsg[] {
    const buttons = options.map((o) => ({ id: choiceReplyId(key, o.id), title: o.label }));
    const link = key === "terms" || key === "terms_update" ? "Read the full Terms of Use" : key === "tenancy_mandate" || key === "mandate_update" ? "Read the full Realty Mandate" : "Read the full Letting Instructions and Mandate";
    const card = { kind: doc.kind, title: doc.title, version: doc.version, company: doc.company, summary: doc.summary, acceptLine: doc.acceptLine, privacy: doc.privacy ?? null, link };
    if (channel !== "whatsapp") return [{ type: "document", text, doc: card, buttons }];
    const page = doc.kind === "TERMS_OF_USE" ? "kiataker.ng/terms" : "kiataker.ng/mandate";
    return [
      { type: "text", text: `*${doc.title}*\n\n${doc.summary}\n\n${link}: ${page}` },
      { type: "buttons", text: `${text}\n\n${doc.acceptLine}\nBy tapping Accept you confirm you are 18 or over.`, buttons, strict: true },
    ];
  }

  /** The Terms summary's variant lines for the basis (KO-FW-27, with the KO-FW-20 payment variants). */
  private termsValues(prepared: Record<string, unknown>, basis: string | undefined): Record<string, string> {
    const others = ((prepared.otherLandlords as { full_name?: string }[] | undefined) ?? []).map((o) => o.full_name).filter(Boolean) as string[];
    const actedFor = typeof prepared.actingForLandlordName === "string" ? prepared.actingForLandlordName : "";
    let payment = "Rent goes straight to your account. We record each payment.";
    let accepting = "";
    if (basis === "PB_11_CO_OWNED_JOINT") {
      payment = "Rent goes straight to the account you choose for the landlords. We record each payment.";
      accepting = `You're accepting for yourself and for ${names(others)}.`;
    } else if (basis && ACTED_FOR_BASES.has(basis) && actedFor) {
      payment = `Rent goes straight to ${actedFor}'s account. We record each payment.`;
      accepting = `You're accepting these Terms for your own use of Kiataker, acting for ${actedFor}.`;
    }
    return { "Payment line": payment, "Accepting for": accepting, "Property address": String(prepared.address ?? "") };
  }

  /** The Mandate summary's lines for this tenancy (KO-FW-38 to KO-FW-42), with the maintenance switch. */
  private async mandateValues(t: Record<string, unknown>): Promise<Record<string, string>> {
    const repairs = (await this.switches()).maintenance;
    const tenants = (t.tenantNames as string[] | undefined) ?? [];
    const basis = String(t.basisCode ?? "");
    const actedFor = typeof t.actedFor === "string" ? t.actedFor : "";
    const others = (t.otherLandlords as string[] | undefined) ?? [];
    const acted = ACTED_FOR_BASES.has(basis) && actedFor;
    const unitAt = `${names(tenants)} at ${t.unit}, ${t.address}`;
    let opening = `This Mandate is between you and KIATAKER REALTY LTD, for one tenancy: ${unitAt}.\nYou're adding it as: ${t.basis}.`;
    if (acted) opening = `This Mandate is between ${actedFor}, for whom you act, and KIATAKER REALTY LTD, for one tenancy: ${unitAt}.\nYou're adding it as: ${t.basis}.`;
    else if (basis === "PB_11_CO_OWNED_JOINT" && others.length) opening += `\nYou're accepting for yourself and for ${names(others)}.`;
    const payment = basis === "PB_11_CO_OWNED_JOINT" ? "Rent goes straight to the account you choose for the landlords. We record each payment." : acted ? `Rent goes straight to ${actedFor}'s account. We record each payment.` : "Rent goes straight to your account. We record each payment.";
    const channels = String(t.channels ?? "");
    return {
      "Mandate opening": opening,
      "Repairs point": repairs ? "• Coordinates repairs through Konnect, only with your approval\n" : "",
      "Payment line": payment,
      "Acted for line": acted ? ` ${actedFor} will confirm your appointment and their own address through a secure link before the agreement is prepared or a rent account is used.` : "",
      Payer: acted ? "the landlord" : "you",
      "Price line": acted ? "the landlord sees the price before confirming" : "you see the price before you confirm",
      "Repairs fee": repairs ? `\n• Repairs through Konnect: ${acted ? "the landlord pays the Quote price approved" : "you pay the Quote price you approved"}, and nothing is added to it` : "",
      "Tenant names": names(tenants),
      "Unit label": String(t.unit ?? ""),
      "Notify line": channels ? `When you're ready, tap Accept and we'll notify ${names(tenants)} by ${channels}.` : `When you're ready, tap Accept, and our team will follow up on how to reach ${names(tenants)}.`,
    };
  }

  /** Service switches (KO-RUL-14). Off by default; staff set them in the "agent.switches" setting. */
  private async switches(): Promise<{ maintenance: boolean }> {
    const row = await this.prisma.setting.findUnique({ where: { key: "agent.switches" } });
    const v = (row?.value as Record<string, unknown> | undefined) ?? {};
    return { maintenance: v["layer.maintenance"] === true };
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

  /** The organisation a document belongs to: the Terms to KIA TAKER LTD, the Mandate to KIATAKER REALTY LTD. */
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

  /**
   * Record an acceptance of one document, with channel, time, IP and device (ACC-02), and its
   * Acceptance Record: generated now, never typed by the landlord and never changed by staff.
   */
  private async accept(
    participantId: string,
    channel: ChatChannel,
    meta: ChatMeta,
    doc: LegalText,
    particulars: { address: string; unit?: string; tenants?: string[]; otherLandlords?: string[]; acceptedBy?: string; covers?: { address: string; unit?: string; tenants?: string[] }[] },
  ): Promise<{ acceptanceId: string; termsVersionId: string; organisationId: string; dated: string }> {
    const version = await this.currentVersion(doc);
    const now = new Date();
    const landlord = (await this.prisma.participant.findUnique({ where: { id: participantId } }))?.displayName ?? "Landlord";
    const record = {
      landlord,
      ...(particulars.acceptedBy ? { acceptedBy: particulars.acceptedBy } : {}),
      ...(particulars.otherLandlords?.length ? { otherLandlords: particulars.otherLandlords } : {}),
      issuedBy: doc.company,
      document: doc.title,
      version: doc.version,
      dated: `${inWords(now)} at ${lagosTime(now)} Lagos time`,
      channel: channel === "web" ? "Website chat" : channel === "app" ? "Kiataker app" : "WhatsApp",
      address: particulars.address,
      ...(particulars.unit ? { unit: particulars.unit } : {}),
      ...(particulars.tenants ? { tenants: particulars.tenants } : {}),
      ...(particulars.covers ? { covers: particulars.covers } : {}),
    };
    const acc = await this.prisma.termsAcceptance.create({
      data: {
        participantId,
        channel: channel === "web" ? "WEBSITE_CHAT" : channel === "app" ? "APP_CHAT" : "WHATSAPP",
        ip: meta.ip?.slice(0, 64),
        device: meta.device?.slice(0, 300),
        record,
        versions: { create: { termsVersionId: version.id } },
      },
    });
    return { acceptanceId: acc.id, termsVersionId: version.id, organisationId: version.organisationId, dated: inWords(now) };
  }

  /**
   * What a new version of the Terms or the Mandate would cover for this landlord (KO-RUL-18,
   * LEG-04): every property whose Terms they accepted, or every tenancy and letting under the
   * Mandate, while their latest acceptance is of an earlier text. Nothing is waiting for a
   * landlord who has never accepted the document.
   */
  async versionUpdates(participantId: string): Promise<{ terms: { address: string }[]; mandate: { address: string; unit?: string; tenants?: string[] }[] }> {
    const acceptances = await this.prisma.termsAcceptance.findMany({ where: { participantId }, include: { versions: { include: { termsVersion: { include: { document: true } } } } } });
    const hashes = (kind: string) => acceptances.flatMap((a) => a.versions.filter((v) => v.termsVersion.document.kind === kind).map((v) => v.termsVersion.contentHash));
    const outdated = (kind: string, doc: LegalText) => {
      const h = hashes(kind);
      return h.length > 0 && !h.includes(sha256(legalPlainText(doc)));
    };
    const terms = outdated("TERMS_OF_USE", TERMS_OF_USE)
      ? [
          ...(await this.prisma.building.findMany({ where: { landlordId: participantId, termsAcceptanceId: { not: null } } })).map((b) => ({ address: b.addressRaw })),
          ...(await this.prisma.propertyParticipant.findMany({ where: { participantId, property: { buildingId: null } }, include: { property: true } })).map((l) => ({ address: l.property.addressRaw })),
        ]
      : [];
    const mandate = outdated("MANDATE", REALTY_MANDATE)
      ? (await this.prisma.mandate.findMany({ where: { status: "ACTIVE", service: { in: ["TENANCY_MANAGEMENT", "LETTING"] }, property: { participants: { some: { participantId } } } }, include: { property: { include: { buildingRecord: true } } } })).map((m) => ({
          address: m.property.buildingRecord?.addressRaw ?? m.property.addressRaw,
          ...(m.property.unit ? { unit: m.property.unit } : {}),
          ...(Array.isArray((m.scope as { tenants?: unknown } | null)?.tenants) ? { tenants: (m.scope as { tenants: string[] }).tenants } : (m.scope as { tenant?: string } | null)?.tenant ? { tenants: [(m.scope as { tenant: string }).tenant] } : {}),
        }))
      : [];
    return { terms, mandate };
  }

  /** The acceptance screen for a new version: the same layout, listing everything it covers. */
  private updateScreen(key: "terms_update" | "mandate_update", covers: { address: string; unit?: string; tenants?: string[] }[]): LegalText {
    const base = key === "terms_update" ? TERMS_OF_USE : REALTY_MANDATE;
    const list = covers.map((c) => `• ${[c.unit, c.address].filter(Boolean).join(", ")}${c.tenants?.length ? ` (${names(c.tenants)})` : ""}`).join("\n");
    const what = key === "terms_update" ? "all your properties" : "all your tenancies and lettings";
    return {
      ...base,
      summary: `There's a new version of ${key === "mandate_update" ? "the " : ""}${base.title}. Accepting it once covers ${what}:\n${list}\n\nIt applies from the day you accept it. Until then, the version you accepted before keeps applying. Rent goes straight to your account. We record each payment.`,
      acceptLine: `${base.title}, version ${base.version}. When you're ready, tap Accept and it will cover ${what}.`,
    };
  }

  // ---- Getting a tenant (KO-GT-01 to KO-GT-12) ----

  /** The community an address is placed in: set by our team, or by a Yes in event mode (KO-GT-02, KO-PR-07). */
  private communityOf(file: { details: unknown }): string | null {
    const d = (file.details as Record<string, unknown> | null) ?? {};
    if (typeof d.community === "string" && d.community) return d.community;
    const cda = d.cdaWithin as { cda?: string; answer?: string } | null | undefined;
    return cda?.answer === "Yes" && cda.cda ? cda.cda : null;
  }

  /**
   * Place the property in its community, internally, and check Kiataker covers it (KO-GT-02):
   * covered goes straight into the Letting Instructions; not covered records the interest; not yet
   * placed opens a case for our team, and Get a tenant waits. Nothing about it is asked.
   */
  private async checkLettingArea(participantId: string, channel: ChatChannel, input: Record<string, unknown>, draft: Record<string, string>) {
    const unit = json<DraftUnit | null>(draft.unit, null);
    let fileId = unit?.addressFileId || draft.address_file || "";
    if (!fileId) {
      const files = await this.prisma.building.findMany({ where: { landlordId: participantId, termsAcceptanceId: { not: null } } });
      const ref = typeof input.address_reference === "string" ? input.address_reference.trim().toUpperCase() : "";
      const f = ref ? files.find((x) => x.reference.toUpperCase() === ref) : files.length === 1 ? files[0] : undefined;
      if (!f) return { error: files.length ? "Ask which property, by address, and pass its address_reference." : "To get a tenant, you'll need a property on Kiataker first. Shall we add one?" };
      fileId = f.id;
      draft.address_file = f.id;
    }
    const file = await this.prisma.building.findUnique({ where: { id: fileId } });
    if (!file) return { error: "That address is not on their account." };
    const community = this.communityOf(file);
    const covered = ((await this.prisma.setting.findUnique({ where: { key: "letting.coverage" } }))?.value as { communities?: string[] } | undefined)?.communities ?? [];
    const details = (file.details as Record<string, unknown> | null) ?? {};
    if (!community) {
      if (!details.placementRequested) {
        await this.prisma.building.update({ where: { id: file.id }, data: { details: { ...details, placementRequested: new Date().toISOString() } as object } });
        await this.requestHuman(participantId, channel, `Place ${file.addressRaw} in its community for Get a tenant`);
      }
      draft.letting_waiting = file.id;
      return { outcome: "not_placed", say: "We'll check this address and let you know shortly.", note: "Get a tenant waits: take no Letting Instructions now. The unit stays chosen." };
    }
    if (!covered.some((c) => c.toLowerCase() === community.toLowerCase())) {
      await this.prisma.building.update({ where: { id: file.id }, data: { details: { ...details, lettingInterest: new Date().toISOString() } as object } });
      for (const k of LETTING_KEYS) delete draft[k];
      return { outcome: "not_covered", say: "We can't get a tenant for this property yet. We've noted your interest.", note: "Never name the community or say why. Then the next steps." };
    }
    delete draft.letting_waiting;
    draft.letting_area_ok = file.id;
    return { outcome: "covered", note: unit ? "Go straight into the Letting Instructions: ask_choice ready_to_let first." : "Now the new-unit questions (same_building or building_type, unit type), then prepare_unit, then ask_choice ready_to_let." };
  }

  /** The typed parts of the Letting Instructions, checked against the taps, then the review (KO-GT-03 to KO-GT-10). */
  private async prepareLetting(participantId: string, input: Record<string, unknown>, draft: Record<string, string>) {
    const unit = json<DraftUnit | null>(draft.unit, null);
    if (!unit) return { error: "Choose the unit first: ask_choice letting_unit, or the new-unit questions and prepare_unit." };
    if (!draft.letting_area_ok) return { error: "Call check_letting_area first." };
    const need = (k: string, q = k) => (!draft[k] ? `ask_choice ${q}` : null);
    const missing = [
      need("ready_to_let"),
      draft.ready_to_let === "NEEDS_WORK" && !json<string[]>(draft.works, []).length ? "ask_choice works_needed" : null,
      need("meter"),
      need("bill_electricity"), need("bill_water"), need("bill_waste"), need("bill_service"),
      need("letting_length"), need("letting_frequency"), need("rent_negotiable"), need("caution_required"), need("letting_service_charge"),
      draft.letting_service_charge === "yes" && !draft.service_charge_frequency ? "ask_choice service_charge_frequency" : null,
      need("letting_agreement"), need("door_opener"), need("viewing_days"),
    ].filter(Boolean);
    const uses = usesFor(unit.propertyId ? await this.unitFacts(unit.propertyId) : unit);
    if (uses.length === 1) draft.permitted_use = uses[0]!;
    else if (!draft.permitted_use) missing.push("ask_choice permitted_use");
    const file = await this.prisma.building.findUnique({ where: { id: unit.addressFileId || draft.address_file || "" } });
    const fileDetails = (file?.details as Record<string, unknown> | null) ?? {};
    const assocOnFile = (fileDetails.association as { answer: string; name?: string | null } | undefined) ?? null;
    if (!assocOnFile && !draft.letting_association) missing.push("ask_choice letting_association");
    if (missing.length) return { error: `Still to ask: ${missing.join(", ")}` };

    const naira = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
    const rent = naira(input.yearly_rent_naira);
    if (!rent || rent < 1000) return { error: "Ask the yearly rent in naira." };
    const lowest = naira(input.lowest_rent_naira);
    if (draft.rent_negotiable === "yes" && (!lowest || lowest > rent)) return { error: "Ask the lowest yearly rent they'd accept (no more than the yearly rent). Only Kiataker sees it." };
    const start = new Date(`${String(input.start_date ?? "")}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || start < new Date(new Date().toDateString())) return { error: "Ask the proposed start date (today or later)." };
    const caution = draft.caution_required === "yes" ? naira(input.caution_fee_naira) : undefined;
    if (draft.caution_required === "yes" && !caution) return { error: "Ask how much the caution fee is." };
    const serviceCharge = draft.letting_service_charge === "yes" ? naira(input.service_charge_naira) : undefined;
    if (draft.letting_service_charge === "yes" && !serviceCharge) return { error: "Ask how much the service charge is each time." };
    const bills = ["electricity", "water", "waste", "service"].map((b) => ({ bill: b, answer: draft[`bill_${b}`]!, amount: naira((input.bill_amounts as Record<string, unknown> | undefined)?.[b]) }));
    const conditions = typeof input.other_conditions === "string" && input.other_conditions.trim() && !/^none$/i.test(input.other_conditions.trim()) ? input.other_conditions.trim().slice(0, 500) : null;
    if (conditions && conditions.length < 3) return { error: "Other conditions must be 3 to 500 characters, or None." };
    const landlordAddress = typeof input.landlord_address === "string" ? input.landlord_address.trim().slice(0, 300) : "";
    if (landlordAddress.length < 5) return { error: "Ask: \"What address should we show as yours on the tenancy agreement and rent receipts? Your tenant sees it only there.\"" };
    const works = json<string[]>(draft.works, []);
    const worksOther = typeof input.works_other === "string" ? input.works_other.trim().slice(0, 200) : "";
    const association = assocOnFile ?? { answer: draft.letting_association!, name: typeof input.association_name === "string" ? input.association_name.trim().slice(0, 160) : null };
    const door = draft.door_opener === "NOMINEE" ? (typeof input.door_person === "string" ? input.door_person.trim().slice(0, 160) : "the person you name") : "You";
    const label = (k: FixedChoiceKey, v?: string) => optionLabel(k, v) ?? v ?? "";
    const letting = {
      unit: unit.label, address: unit.address, ready: draft.ready_to_let, works: works.map((w) => (w === "OTHER" && worksOther ? `OTHER: ${worksOther}` : w)),
      meter: draft.meter, meterShared: draft.meter_shared ?? null, bills, rentYearlyNaira: rent, negotiable: draft.rent_negotiable === "yes", lowestRentNaira: lowest ?? null,
      length: draft.letting_length, startDate: start.toISOString(), use: draft.permitted_use, frequency: draft.letting_frequency, cautionNaira: caution ?? null,
      serviceChargeNaira: serviceCharge ?? null, serviceChargeFrequency: draft.service_charge_frequency ?? null, association, conditions, agreement: draft.letting_agreement,
      door: draft.door_opener, doorPerson: draft.door_opener === "NOMINEE" ? door : null, viewingDays: draft.viewing_days, landlordAddress,
    };
    draft.letting = JSON.stringify(letting);
    const workLine = works.length ? works.map((w) => (w === "OTHER" ? worksOther || "Other" : label("works_needed", w))).join(", ") : "";
    const review = [
      `Ready to let: ${label("ready_to_let", draft.ready_to_let)}${workLine ? ` (${workLine})` : ""}`,
      `Meter: ${label("meter", draft.meter)}${draft.meter_shared ? `, ${label("meter_shared", draft.meter_shared).toLowerCase()}` : ""}`,
      `Unpaid bills: ${bills.map((b) => `${b.bill === "service" ? "service charge" : b.bill} ${b.answer === "YES" ? `yes${b.amount ? ` (about ₦${b.amount.toLocaleString("en-NG")})` : ""}` : b.answer === "NO" ? "no" : "not sure"}`).join(", ")}`,
      `Rent: ₦${rent.toLocaleString("en-NG")} a year, paid ${label("letting_frequency", draft.letting_frequency).toLowerCase()}${draft.rent_negotiable === "yes" ? `, negotiable (lowest ₦${lowest!.toLocaleString("en-NG")}, seen only by Kiataker)` : ", not negotiable"}`,
      `Length and start: ${label("letting_length", draft.letting_length)}, from ${inWords(start)}`,
      `Permitted use: ${label("permitted_use", draft.permitted_use)}`,
      `Move-in charges: caution fee ${caution ? `₦${caution.toLocaleString("en-NG")}` : "none"}; service charge ${serviceCharge ? `₦${serviceCharge.toLocaleString("en-NG")}, ${label("service_charge_frequency", draft.service_charge_frequency).toLowerCase()}` : "none"}; association: ${association.answer === "YES" ? association.name || "yes" : label("letting_association", association.answer).toLowerCase()}`,
      `Other conditions: ${conditions ?? "None"}`,
      `Agreement: ${label("letting_agreement", draft.letting_agreement)}`,
      `Viewings: ${door === "You" ? "you open the door" : `${door} opens the door`}, ${label("viewing_days", draft.viewing_days).toLowerCase()}`,
      `Address on your documents: ${landlordAddress}. Your tenant sees it only on the agreement and receipts.`,
      "Your listing shows: No history on Kiataker yet.",
    ];
    draft.letting_review = JSON.stringify(review);
    const anyBill = bills.some((b) => b.answer !== "NO");
    return {
      ready: true,
      review,
      next: `Send "Here are your Letting Instructions for ${unit.label}, ${unit.address}:" with the review lines as one message, then "Is this right?" with CHOICES: Confirm | Not quite right.${anyBill ? " Before the review, say once: \"Thank you. Unpaid bills are settled by you before move-in, so your new tenant never takes on an old bill. Our team will follow up.\"" : ""} On Confirm, ask_choice letting_mandate with KO-FW-43.`,
    };
  }

  /** What a unit on record is, for the permitted use. */
  private async unitFacts(propertyId: string): Promise<{ use?: string; unitType?: string; buildingType?: string }> {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId } });
    const d = (p?.details as Record<string, unknown> | null) ?? {};
    return { use: p?.unitUse && p.unitUse !== "RESIDENTIAL" ? "business" : "home", unitType: d.unitType as string | undefined, buildingType: d.buildingType as string | undefined };
  }

  /** A unit described in chat gets its own Property File under the address (KO-TN-04, KO-GT-11). */
  private async ensureUnit(participantId: string, unit: DraftUnit, state: string): Promise<string> {
    if (unit.propertyId) return unit.propertyId;
    const file = await this.prisma.building.findUniqueOrThrow({ where: { id: unit.addressFileId } });
    const structures = (file.structures as { name: string; type: string }[] | null) ?? [];
    if (!structures.some((s) => s.name === unit.building)) await this.prisma.building.update({ where: { id: file.id }, data: { structures: [...structures, { name: unit.building!, type: unit.buildingType! }] } });
    const res = await this.buildings.addUnit(participantId, file.id, { unitUse: unitUseFor(unit.use, unit.unitType) as UnitUse, label: unit.label });
    await this.prisma.property.update({
      where: { id: res.unit.id },
      data: {
        type: optionLabel(unit.use === "business" ? "unit_type_business" : "unit_type_home", unit.unitType) ?? null,
        building: unit.building,
        operatingState: state,
        details: { buildingType: unit.buildingType, buildingTypeLabel: optionLabel("building_type", unit.buildingType), unitType: unit.unitType, bedrooms: unit.bedrooms ?? null, facilities: unit.facilities ?? null },
      },
    });
    await this.prisma.propertyParticipant.updateMany({ where: { propertyId: res.unit.id, participantId }, data: { basis: file.basis ?? "PB_01_INDIVIDUAL_RESIDENTIAL", authorityEvidence: (file.authorityEvidence ?? undefined) as object | undefined } });
    return res.unit.id;
  }

  /**
   * One Accept on the letting screen (KO-GT-11): the Letting Instructions approved and locked, the
   * Agency fees approved with consent to collection, and the Realty Mandate for letting accepted,
   * for this unit and this version. A new unit's Property File is created now. Then the
   * pre-listing inspection: a day is agreed with our team, after the works where work is needed.
   */
  private async acceptLettingMandate(participantId: string, channel: ChatChannel, meta: ChatMeta, draft: Record<string, string>): Promise<{ what: string; dated: string; works: boolean } | null> {
    const unit = json<DraftUnit | null>(draft.unit, null);
    const l = json<Record<string, unknown> | null>(draft.letting, null);
    if (!unit || !l) return null;
    const acc = await this.accept(participantId, channel, meta, REALTY_MANDATE_LETTING, { address: unit.address, unit: unit.label });
    const propertyId = await this.ensureUnit(participantId, unit, "Vacant");
    const works = (l.works as string[]).length > 0;
    await this.prisma.$transaction([
      this.prisma.mandate.create({
        data: {
          propertyId, organisationId: acc.organisationId, termsVersionId: acc.termsVersionId, acceptanceId: acc.acceptanceId, service: "LETTING",
          scope: { ...l, agencyFees: { rate: "5% of the rent", payer: "the new tenant", approved: true, consentToCollection: true }, worksDone: !works, version: 1, lockedAt: new Date().toISOString() } as object,
          status: "ACTIVE", effectiveFrom: new Date(), createdBy: participantId,
        },
      }),
      this.prisma.propertyTimelineEvent.create({ data: { propertyId, eventType: "mandate.accepted", summary: `Letting Instructions approved and Realty Mandate for letting accepted (${REALTY_COMPANY}): ₦${Number(l.rentYearlyNaira).toLocaleString("en-NG")} a year` } }),
    ]);
    const file = await this.prisma.building.findUnique({ where: { id: unit.addressFileId || draft.address_file || "" } });
    if (file && !((file.details as Record<string, unknown> | null) ?? {}).association) {
      await this.prisma.building.update({ where: { id: file.id }, data: { details: { ...((file.details as Record<string, unknown> | null) ?? {}), association: l.association } as object } });
    }
    const bills = (l.bills as { bill: string; answer: string }[]).filter((b) => b.answer !== "NO");
    if (bills.length) await this.requestHuman(participantId, channel, `Unpaid bills to settle before move-in at ${unit.label}, ${unit.address}: ${bills.map((b) => `${b.bill} (${b.answer.toLowerCase()})`).join(", ")}`);
    if (!works) await this.requestHuman(participantId, channel, `Agree a day for the pre-listing inspection of ${unit.label}, ${unit.address}`);
    await this.requestHuman(participantId, channel, `Meet the landlord to confirm their details for the letting of ${unit.label}, ${unit.address}`);
    for (const k of [...LETTING_KEYS, "letting_area_ok", "letting_waiting", "letting_review", "address_file"]) delete draft[k];
    return { what: `${unit.label}, ${unit.address}`, dated: acc.dated, works };
  }

  private toOut(raw: string): OutMsg[] {
    const { text, choices } = parseAgentReply(raw);
    const body = text || "Sorry, could you say that again?";
    if (choices.length === 0) return [{ type: "text", text: body }];
    return [{ type: "buttons", text: `${body}

${FOOTER}`, buttons: choices.map((c) => ({ id: `qr:${c}`, title: c })) }];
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
      if (name === "prepare_property") return await this.prepareProperty(await this.findParticipant(channel, address), input, draft);
      if (name === "prepare_unit") return await this.prepareUnit(await ensure(), input, draft);
      if (name === "prepare_tenancy") return await this.prepareTenancy(await ensure(), channel, address, input, draft);
      if (name === "send_email_code") return await this.sendEmailCode(await ensure(), channel, String(input.email ?? ""));
      if (name === "check_email_code") return await this.checkEmailCode(await ensure(), String(input.code ?? ""));
      if (name === "update_tenant_contact") return await this.updateTenantContact(await ensure(), channel, address, input, draft);
      if (name === "prepare_notice") return await this.prepareNotice(await ensure(), input, draft);
      if (name === "save_rent_paid") return await this.saveRentPaid(await ensure(), input, draft);
      if (name === "report_payment") return await this.reportPayment(await ensure(), input, draft);
      if (name === "check_letting_area") return await this.checkLettingArea(await ensure(), channel, input, draft);
      if (name === "prepare_letting") return await this.prepareLetting(await ensure(), input, draft);
      if (name === "request_property_management") return await this.requestPropertyManagement(await ensure(), channel, input);
      if (name === "get_account_summary") return await this.accountSummary(await this.findParticipant(channel, address));
      if (name === "open_case") return await this.requestHuman(await ensure(), channel, `${input.urgent === true ? "URGENT: " : ""}${String(input.reason ?? "")}`);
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

  /**
   * The typed parts of the property, kept in the draft until the Terms are accepted (KO-PR-02 to
   * KO-PR-09). Only the basis, its follow-ups, the address, the LGA and the LCDA are asked: never
   * the building, its units, occupancy or an email.
   */
  private async prepareProperty(participantId: string | null, input: Record<string, unknown>, draft: Record<string, string>) {
    const missing = [];
    if (!draft.participant_basis) missing.push("participant_basis");
    if (!draft.lga) missing.push("lga");
    else if (LAGOS_LCDAS_BY_LGA[draft.lga as keyof typeof LAGOS_LCDAS_BY_LGA]?.length && !draft.lcda) missing.push("lcda");
    if (missing.length) return { error: `Ask these with ask_choice first: ${missing.join(", ")}` };
    const str = (k: string, max = 200) => (typeof input[k] === "string" && (input[k] as string).trim() ? (input[k] as string).trim().slice(0, max) : undefined);
    const line = str("address", 300);
    if (!line || line.length < 5) return { error: "The property address is missing. Ask for it as one typed answer, e.g. 12 Adeola Street, or Plot 5, Lekki Gardens Estate." };
    const lcda = draft.lcda && draft.lcda !== "not_sure" ? draft.lcda : null;
    const address = `${line}, ${draft.lga}`;
    if (participantId) {
      const mine = await this.prisma.building.findMany({ where: { landlordId: participantId, termsAcceptanceId: { not: null } }, select: { addressRaw: true } });
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (mine.some((b) => norm(b.addressRaw) === norm(address)) && draft.duplicate_ok !== address) {
        draft.duplicate_ok = address;
        return {
          duplicate: true,
          say: `You already have ${address} on Kiataker. New units there are added when you record a tenancy or get a tenant. Is this a different property?`,
          choices: "Different property | Change address | Close this draft",
          next: "Different property: call prepare_property again with the same address. Change address: ask the address again. Close this draft: say it is closed and offer the Menu.",
        };
      }
    }
    const people = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 10);
    draft.property = JSON.stringify({
      address, line, lga: draft.lga, lcda,
      estateAssociation: str("estate_association_name") ?? null,
      otherLandlords: people(input.other_landlords),
      familyName: str("family_name") ?? null,
      familyMembers: people(input.family_members),
      organisationName: str("organisation_name") ?? null,
      actingForLandlordName: str("acting_for_landlord_name") ?? null,
      actingForLandlordWhatsapp: str("acting_for_landlord_whatsapp") ?? null,
    });
    const review = NAMED_BASES.has(draft.participant_basis!);
    return {
      ready: true,
      address,
      next: review
        ? "Show the review (KO-PR-09): the basis with the names given (for Multiple Landlords the line \"You operate it on Kiataker for all the landlords.\"), the address, and the association answer where asked, then \"Is everything right?\" with CHOICES: Confirm | Not quite right. On Confirm, ask_choice terms with KO-FW-25."
        : "No separate review for this basis: ask_choice terms now with KO-FW-25 exactly (the Terms screen shows the basis and the address).",
    };
  }

  /** Accepting the Terms puts the address on record as its Property File, with no units yet (KO-PR-10). */
  private async createPropertyFromDraft(participantId: string, channel: ChatChannel, meta: ChatMeta, draft: Record<string, string>): Promise<string> {
    const prop = json<Record<string, unknown> | null>(draft.property, null);
    if (!prop) return "Nothing was created: the draft was incomplete. Ask for the address again.";
    const address = String(prop.address);
    const basis = draft.participant_basis ?? "PB_01_INDIVIDUAL_RESIDENTIAL";
    const otherLandlords = ((prop.otherLandlords as { full_name?: string }[] | undefined) ?? []).map((o) => o.full_name).filter(Boolean) as string[];
    const acc = await this.accept(participantId, channel, meta, TERMS_OF_USE, { address, otherLandlords });
    const authority = {
      basis: optionLabel("participant_basis", basis),
      familyActingWith: optionLabel("family_acting_with", draft.family_acting_with) ?? null,
      actingRole: optionLabel("acting_role", draft.acting_role) ?? null,
      otherLandlords: prop.otherLandlords, familyName: prop.familyName, familyMembers: prop.familyMembers,
      organisationName: prop.organisationName, actingForLandlordName: prop.actingForLandlordName, actingForLandlordWhatsapp: prop.actingForLandlordWhatsapp,
    };
    const event = await this.event();
    await this.prisma.building.create({
      data: {
        reference: `KT-BLD-${randomBytes(3).toString("hex").toUpperCase()}`,
        landlordId: participantId,
        addressRaw: address,
        basis,
        authorityEvidence: authority as object,
        lga: String(prop.lga ?? ""),
        lcda: (prop.lcda as string | null) ?? null,
        details: {
          line: prop.line,
          estateAssociation: draft.estate_association ? { answer: optionLabel("estate_association", draft.estate_association), name: prop.estateAssociation ?? null } : null,
          cdaWithin: draft.cda_within && event?.cda ? { cda: event.cda, answer: optionLabel("cda_within", draft.cda_within) } : null,
        } as object,
        structures: [],
        termsAcceptanceId: acc.acceptanceId,
      },
    });
    const hasDocument = NAMED_BASES.has(basis);
    if (hasDocument) await this.requestHuman(participantId, channel, `Collect the documents for the basis (${authority.basis}) at ${address}`);
    for (const k of [...PROPERTY_KEYS, "lga_full", "duplicate_ok"]) delete draft[k];
    return [
      `The Property File for ${address} is on record, with no units yet; no Realty Mandate was accepted.`,
      `Send: "Thank you, [First name]. The Property File for ${address} is ready. Accepted on ${acc.dated}. Your copy is in Information."`,
      "Then say in one line that units are added when they record a tenancy or get a tenant.",
      hasDocument ? "Then say once: \"Our team will contact you to collect the documents for your basis, by email or a visit.\"" : "",
      "Then ask what's next with CHOICES: Record a tenancy | Get a tenant | Later.",
    ].filter(Boolean).join(" ");
  }

  /** Units on record that can take a tenancy: Property Files with no current tenancy (TEN-20). */
  private async unitsThatCanTakeATenancy(participantId: string): Promise<{ propertyId: string; addressFileId: string; address: string; label: string }[]> {
    const links = await this.prisma.propertyParticipant.findMany({
      where: { participantId },
      include: { property: { include: { buildingRecord: true, tenancies: { where: { status: { notIn: ["ENDED"] } }, select: { id: true } } } } },
      orderBy: { createdAt: "asc" },
    });
    return links
      .filter((l) => l.property.tenancies.length === 0)
      .map(({ property: p }) => ({ propertyId: p.id, addressFileId: p.buildingId ?? "", address: p.buildingRecord?.addressRaw ?? p.addressRaw, label: p.unit ?? p.addressRaw }));
  }

  private takeUnit(draft: Record<string, string>, unit: { propertyId: string; addressFileId: string; address: string; label: string }) {
    draft.which_unit = unit.propertyId;
    draft.unit = JSON.stringify({ propertyId: unit.propertyId, addressFileId: unit.addressFileId, address: unit.address, label: unit.label } satisfies DraftUnit);
  }

  /** The address's Property File the unit being added belongs to. */
  private async addressFileForDraft(participantId: string, draft: Record<string, string>) {
    const unit = json<DraftUnit | null>(draft.unit, null);
    if (unit?.addressFileId) return this.prisma.building.findUnique({ where: { id: unit.addressFileId } });
    if (draft.address_file) return this.prisma.building.findUnique({ where: { id: draft.address_file } });
    const files = await this.prisma.building.findMany({ where: { landlordId: participantId, termsAcceptanceId: { not: null } }, take: 2 });
    return files.length === 1 ? files[0]! : null;
  }

  /** A new unit, from the building and unit answers tapped and its typed name (KO-TN-03 to KO-TN-05). */
  private async prepareUnit(participantId: string, input: Record<string, unknown>, draft: Record<string, string>) {
    const updates = await this.versionUpdates(participantId);
    if (updates.terms.length) return { error: "A new version of the Terms of Use is waiting: ask_choice terms_update first (\"There's a new version of Kiataker's Terms of Use. Accepting it once covers all your properties.\"), then carry on." };
    if (draft.which_unit && draft.which_unit !== "new" && draft.unit) return { ready: true, note: "The unit on record is already chosen. Ask the route question." };
    const files = await this.prisma.building.findMany({ where: { landlordId: participantId, termsAcceptanceId: { not: null } }, orderBy: { createdAt: "asc" } });
    if (files.length === 0) return { error: "They have no Property File yet: a property comes first (KO-TN-01). Say so and offer Add a property." };
    const ref = typeof input.address_reference === "string" ? input.address_reference.trim().toUpperCase() : "";
    const file = ref ? files.find((f) => f.reference.toUpperCase() === ref) : files.length === 1 ? files[0] : undefined;
    if (!file) return { error: "Ask which property the unit is at, by address (from Records), then pass its address_reference." };
    draft.address_file = file.id;
    const structures = (file.structures as { name: string; type: string }[] | null) ?? [];
    let building: string;
    let buildingType: string;
    if (draft.same_building && draft.same_building !== "another") {
      const s = structures.find((x) => x.name === draft.same_building);
      if (!s) return { error: "That building is not on record at this address. ask_choice same_building again." };
      building = s.name;
      buildingType = s.type;
    } else {
      if (structures.length && !draft.same_building) return { error: "There is already a building at this address: ask_choice same_building first." };
      if (!draft.building_type) return { error: "ask_choice building_type first." };
      buildingType = draft.building_type;
      const typed = typeof input.building_name === "string" ? input.building_name.trim().slice(0, 40) : "";
      if (draft.same_building === "another") {
        if (!typed) return { error: "Ask the new building's name (typed, up to 40 characters)." };
        if (structures.some((s) => s.name.toLowerCase() === typed.toLowerCase())) return { error: `${typed} is already a building at this address. Ask for another name.` };
        building = typed;
      } else building = typed || "Main building";
    }
    const use = useFromBuilding(buildingType) ?? (draft.unit_use as "home" | "business" | undefined);
    if (!use) return { error: "ask_choice unit_use first (House with shops and Other only)." };
    const unitType = use === "business" ? draft.unit_type_business : draft.unit_type_home;
    if (!unitType) return { error: `ask_choice ${use === "business" ? "unit_type_business" : "unit_type_home"} first.` };
    if (buildingType === "BLD-04" && !draft.facilities) return { error: "ask_choice facilities first (Face-me-I-face-you)." };
    const bed = bedroomsFor(unitType);
    let bedrooms = bed.bedrooms;
    if (bed.ask) {
      const n = typeof input.bedrooms === "number" ? Math.round(input.bedrooms) : NaN;
      if (!(n >= 1 && n <= 20)) return { error: "Ask \"How many bedrooms?\" (a whole number from 1 to 20) and pass bedrooms." };
      bedrooms = n;
    }
    let label = typeof input.unit_name === "string" ? input.unit_name.trim().slice(0, 160) : "";
    if (!label) return { error: "Ask what they call this unit, e.g. Flat 1, Shop A or Main house." };
    if (label === label.toUpperCase()) label = label.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    const taken = await this.prisma.property.findFirst({ where: { buildingId: file.id, unit: { equals: label, mode: "insensitive" } } });
    if (taken) return { error: `${label} is already a unit at this address. Ask for a different name.` };
    const count = await this.prisma.property.count({ where: { buildingId: file.id } });
    draft.unit = JSON.stringify({ addressFileId: file.id, address: file.addressRaw, label, building, buildingType, use, unitType, bedrooms, ...(draft.facilities ? { facilities: draft.facilities } : {}) } satisfies DraftUnit);
    return {
      ready: true,
      unit: label,
      address: file.addressRaw,
      next: "Now the route question (KO-FW-100), naming the unit.",
      ...(count >= 20 ? { note: "They have added 20 units here in chat: offer our team's help to add the rest (never call it concierge), and carry on with this one." } : {}),
    };
  }

  /** The tenancy to record, checked now and kept in the draft until the Realty Mandate is accepted (KO-TN-06 to KO-TN-13). */
  private async prepareTenancy(participantId: string, channel: ChatChannel, address: string, input: Record<string, unknown>, draft: Record<string, string>) {
    const updates = await this.versionUpdates(participantId);
    if (updates.terms.length) return { error: "A new version of the Terms of Use is waiting: ask_choice terms_update first, then carry on." };
    const unit = json<DraftUnit | null>(draft.unit, null);
    if (!unit) return { error: "Find the unit first: ask_choice which_unit, or the new-unit questions and prepare_unit." };
    const route = draft.tenancy_route;
    if (route !== "existing" && route !== "new") return { error: "ask_choice tenancy_route first." };
    const count = draft.tenant_count === "one" ? 1 : draft.tenant_count === "several" ? (draft.tenant_number === "more" ? TENANT_LIMIT : Number(draft.tenant_number) || 0) : 0;
    if (!count) return { error: draft.tenant_count === "several" ? "ask_choice tenant_number first." : "ask_choice tenant_count first." };

    // The tenants, each with at least one way to notify them (KO-TN-07).
    const raw = (Array.isArray(input.tenants) ? input.tenants : []) as Record<string, unknown>[];
    if (raw.length !== count) return { error: `${count} tenant${count === 1 ? "" : "s"} expected; ${raw.length} given. Ask for the rest, one at a time ("Tenant 2 of ${count}").` };
    const consents = json<string[]>(draft.consents, []);
    const own = channel === "whatsapp" ? normalizePhone(address) : null;
    let numbered = 0;
    const tenants: { name: string; whatsapp?: string; email?: string; consent: boolean; business?: Record<string, string> }[] = [];
    for (const t of raw) {
      const s = (k: string) => (typeof t[k] === "string" && (t[k] as string).trim() ? (t[k] as string).trim().slice(0, 160) : undefined);
      const businessName = s("business_name");
      const name = businessName ?? s("full_name");
      if (!name || name.length < 2) return { error: "A tenant's full name is missing." };
      if (businessName && !s("contact_name")) return { error: `Ask the full name of ${businessName}'s contact person.` };
      const tenant: (typeof tenants)[number] = { name, consent: false, ...(businessName ? { business: { name: businessName, contact: s("contact_name")!, registration: s("registration_number") ?? "Not available" } } : {}) };
      if (s("whatsapp")) {
        const phone = normalizePhone(s("whatsapp")!);
        if (!phone) return { error: `${name}'s WhatsApp number does not look valid. Ask again.` };
        if (phone === own) return { error: "That is the landlord's own number, not the tenant's. Ask again." };
        tenant.whatsapp = phone;
        const consent = consents[numbered++];
        if (!consent) return { error: `ask_choice whatsapp_consent for ${businessName ? s("contact_name") : name} (KO-FW-54).` };
        tenant.consent = consent === "yes";
      }
      if (s("email")) {
        const c = readContact(s("email")!);
        if (!c || !("email" in c)) return { error: `${name}'s email does not look valid. Ask again.` };
        tenant.email = c.email;
      }
      if (!tenant.email && !(tenant.whatsapp && tenant.consent)) {
        return { error: tenant.whatsapp ? `Send KO-FW-55: "Until ${name} agrees to WhatsApp messages, we need an email address to notify them. Please type one."` : `Send KO-FW-55: "We need one way to notify ${name}: a WhatsApp number or an email address. Please type one."` };
      }
      tenants.push(tenant);
    }

    // The length, then the start date; Kiana works out the end date (KO-TN-08).
    if (!draft.tenancy_length) return { error: "ask_choice tenancy_length first." };
    const noFixedEnd = draft.tenancy_length === "other" && input.no_fixed_end === true;
    const months = draft.tenancy_length === "other" ? (typeof input.length_months === "number" ? Math.round(input.length_months) : NaN) : Number(draft.tenancy_length);
    if (!noFixedEnd && !(months >= 1 && months <= 600)) return { error: "Ask the length typed (e.g. 6 months, 18 months, 3 years, or no fixed end) and pass length_months or no_fixed_end." };
    const start = new Date(`${String(input.start_date ?? "")}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || start.getUTCFullYear() < 1950) return { error: "The start date is missing or invalid. Ask again (day/month/year)." };
    const today = new Date();
    if (route === "existing" && start > today && !draft.route_keep) return { mismatch: true, next: `Send KO-FW-102 with ${unit.label} ("If you've agreed to let ${unit.label} to someone who hasn't moved in yet, I'll set up a new tenancy instead. Shall I switch?") as ask_choice route_switch.` };
    if (route === "new" && start < new Date(today.toDateString()) && !draft.route_keep) return { mismatch: true, next: "Send KO-FW-101 (\"If your tenant is already living there, I'll record the existing tenancy instead. Shall I switch?\") as ask_choice route_switch." };
    let end: Date | null = null;
    if (!noFixedEnd) {
      end = new Date(start);
      end.setUTCMonth(end.getUTCMonth() + months);
      end.setUTCDate(end.getUTCDate() - 1);
    }
    let firstStart: Date | null = null;
    if (route === "existing" && end && end < today) {
      if (!draft.renewed) return { endPassed: true, ends: inWords(end), next: "ask_choice renewed (\"That end date has passed. Was the tenancy renewed after it?\")." };
      if (draft.renewed === "wrong_date") {
        delete draft.renewed;
        delete draft.tenancy_length;
        return { error: "Wrong date: ask the length (ask_choice tenancy_length) and the start date again." };
      }
      if (draft.renewed === "renewed") {
        const f = new Date(`${String(input.first_start_date ?? "")}T00:00:00Z`);
        if (Number.isNaN(f.getTime())) return { error: "After Renewed: keep the first start date as when the tenant started living there (first_start_date), and ask the current term's length and start date (start_date)." };
        if (start < f) return { error: "The current term cannot start before the tenant first moved in. Ask the current term's start date again." };
        firstStart = f;
      }
    }

    // The rent and charges (KO-TN-10).
    const naira = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
    const rent = naira(input.rent_naira);
    if (!rent || rent < 1000) return { error: "The rent is missing or cannot be right. Ask again." };
    const period = (typeof input.rent_period === "string" && PERIOD_WORDS[input.rent_period] ? input.rent_period : undefined) ?? draft.rent_period;
    if (!period) return { error: "The rent period is unclear: ask_choice rent_period." };
    let serviceCharge: number | undefined;
    let caution: number | undefined;
    if (route === "existing") {
      if (!draft.service_charge) return { error: `ask_choice service_charge, leading with "Rent: ₦${rent.toLocaleString("en-NG")} ${PERIOD_WORDS[period]}. Does your tenant pay a service charge?" (KO-FW-126).` };
      if (draft.service_charge === "yes") serviceCharge = naira(input.service_charge_naira);
    } else {
      if (!draft.other_charges) return { error: `ask_choice other_charges, leading with "Rent: ₦${rent.toLocaleString("en-NG")} ${PERIOD_WORDS[period]}. Any other charges?" (KO-FW-127).` };
      if (draft.other_charges === "caution" || draft.other_charges === "both") {
        caution = naira(input.caution_fee_naira);
        if (!caution) return { error: "Ask how much the caution fee is." };
      }
      if (draft.other_charges === "service" || draft.other_charges === "both") serviceCharge = naira(input.service_charge_naira);
    }
    const wantsService = route === "existing" ? draft.service_charge === "yes" : draft.other_charges === "service" || draft.other_charges === "both";
    if (wantsService && !serviceCharge) return { error: "Ask how much the service charge is each time it is paid." };
    if (wantsService && !draft.service_charge_frequency) return { error: "ask_choice service_charge_frequency." };

    // The agreement, the notice period and the landlord's address for the documents (KO-TN-09 to KO-TN-11).
    if (route === "existing") {
      if (!draft.agreement_copy) return { error: "ask_choice agreement_copy (straight after the charges)." };
      if (draft.agreement_copy === "yes" && !draft.notice_period) return { error: "ask_choice notice_period (the period the agreement gives, or Not stated)." };
    } else {
      if (!draft.guarantor) return { error: "ask_choice guarantor." };
      if (!draft.agreement_route) return { error: "ask_choice agreement_route." };
      if (!draft.notice_period) return { error: "ask_choice notice_period." };
    }
    const landlordAddress = typeof input.landlord_address === "string" ? input.landlord_address.trim().slice(0, 300) : "";
    if (landlordAddress.length < 5) return { error: "Ask: \"What address should we show as yours on this tenancy's agreement and rent receipts? Your tenant sees it only there.\"" };
    const notice = draft.notice_period && !["not_stated", "standard"].includes(draft.notice_period) ? draft.notice_period : null;

    const fileId = unit.addressFileId || null;
    const file = fileId ? await this.prisma.building.findUnique({ where: { id: fileId } }) : null;
    const legacy = !file && unit.propertyId ? await this.prisma.propertyParticipant.findFirst({ where: { propertyId: unit.propertyId, participantId } }) : null;
    const basisCode = file?.basis ?? legacy?.basis ?? "PB_01_INDIVIDUAL_RESIDENTIAL";
    const authority = ((file?.authorityEvidence ?? legacy?.authorityEvidence) as Record<string, unknown> | null) ?? {};
    const channels = [tenants.some((t) => t.whatsapp && t.consent) && "WhatsApp", tenants.some((t) => t.email) && "email"].filter(Boolean).join(" and ");
    const tenantNames = tenants.map((t) => t.name);
    draft.tenancy = JSON.stringify({
      route, tenants, tenantNames, channels,
      unit: unit.label, address: unit.address,
      basis: optionLabel("participant_basis", basisCode) ?? "Individual Landlord", basisCode,
      actedFor: authority.actingForLandlordName ?? null,
      otherLandlords: ((authority.otherLandlords as { full_name?: string }[] | undefined) ?? []).map((o) => o.full_name).filter(Boolean),
      start: start.toISOString(), end: end?.toISOString() ?? null, firstStart: firstStart?.toISOString() ?? null, notRenewed: draft.renewed === "not_renewed",
      lengthMonths: noFixedEnd ? null : months, rent, period, serviceCharge: serviceCharge ?? null, serviceChargeFrequency: draft.service_charge_frequency ?? null, caution: caution ?? null,
      notice, agreementCopy: draft.agreement_copy ?? null, guarantor: draft.guarantor ?? null, agreementRoute: draft.agreement_route ?? null,
      landlordAddress, moreTenants: draft.tenant_number === "more",
    });

    const payment = basisCode === "PB_11_CO_OWNED_JOINT" ? "Rent goes straight to the account you choose for the landlords. We record each payment." : ACTED_FOR_BASES.has(basisCode) && authority.actingForLandlordName ? `Rent goes straight to ${authority.actingForLandlordName}'s account. We record each payment.` : "Rent goes straight to your account. We record each payment.";
    const describeUnit = unit.propertyId
      ? `${unit.label}, ${unit.address}`
      : `${unit.label}, ${unit.address} (${[optionLabel(unit.use === "business" ? "unit_type_business" : "unit_type_home", unit.unitType), unit.bedrooms ? `${unit.bedrooms} bedroom${unit.bedrooms === 1 ? "" : "s"}` : null, unit.facilities ? `kitchen and toilet: ${optionLabel("facilities", unit.facilities)?.toLowerCase()}` : null, `${unit.building}, ${optionLabel("building_type", unit.buildingType)}`].filter(Boolean).join(", ")})`;
    const review = [
      `Unit: ${describeUnit}`,
      ...tenants.map((t, i) => `${count > 1 ? `Tenant ${i + 1}` : "Tenant"}: ${t.business ? `${t.name} (contact: ${t.business.contact}, registration: ${t.business.registration})` : t.name}. WhatsApp: ${t.whatsapp ?? "None"}. Email: ${t.email ?? "None"}`),
      count > 1 ? `They are together responsible for the full rent and charges.${draft.tenant_number === "more" ? " Our team is adding the others." : ""}` : null,
      `Route: ${route === "existing" ? "Already living there" : "Agreed, not moved in"}`,
      `Term: ${end ? `${inWords(start)} to ${inWords(end)}` : `from ${inWords(start)}, no fixed end`}${draft.renewed === "not_renewed" ? " (ended, not renewed)" : ""}${firstStart ? ` (living there since ${inWords(firstStart)})` : ""}`,
      `Rent: ₦${rent.toLocaleString("en-NG")} ${PERIOD_WORDS[period]}`,
      caution ? `Caution fee: ₦${caution.toLocaleString("en-NG")}` : null,
      `Service charge: ${serviceCharge ? `₦${serviceCharge.toLocaleString("en-NG")}, ${optionLabel("service_charge_frequency", draft.service_charge_frequency)?.toLowerCase()}` : "None"}`,
      `Notice period: ${notice ?? "Not stated (the standard period applies)"}`,
      "Condition check: every 4 months",
      route === "new" ? `Guarantor: ${draft.guarantor === "yes" ? "Yes" : "No"}. Agreement: ${optionLabel("agreement_route", draft.agreement_route)}` : `Tenancy agreement copy: ${draft.agreement_copy === "yes" ? "Yes, our team collects it" : "No agreement"}`,
      `Address on your documents: ${landlordAddress}. Your tenant sees it only on the agreement and receipts.`,
      payment,
    ].filter(Boolean);
    return {
      ready: true,
      review,
      next: `Send the review lines as one message, then a second message: "${count > 1 ? `Are ${names(tenantNames)} the tenants you know at this unit?` : `Is ${tenantNames[0]} the tenant you know at this unit?`} Tap Confirm: I've checked these against the agreement and receipts." with CHOICES: Confirm | Not quite right. On Confirm, ask_choice tenancy_mandate with KO-FW-37 (channels: ${channels || "none: our team will follow up on how to reach them"}).`,
    };
  }

  /** Accepting the Realty Mandate adds a new unit, puts the tenancy on record and notifies the tenants (KO-TN-14). */
  private async recordTenancyFromDraft(participantId: string, channel: ChatChannel, meta: ChatMeta, draft: Record<string, string>): Promise<string> {
    const t = json<Record<string, unknown> | null>(draft.tenancy, null);
    const unit = json<DraftUnit | null>(draft.unit, null);
    if (!t || !unit) return "The tenancy draft was missing; ask them to record it again.";
    const tenants = t.tenants as { name: string; whatsapp?: string; email?: string; consent: boolean; business?: Record<string, string> }[];
    const acc = await this.accept(participantId, channel, meta, REALTY_MANDATE, { address: unit.address, unit: unit.label, tenants: t.tenantNames as string[], otherLandlords: t.otherLandlords as string[] });
    const existing = t.route === "existing";

    // A unit described in chat gets its own Property File under the address now (KO-TN-04).
    let propertyId = unit.propertyId;
    if (!propertyId) {
      const file = await this.prisma.building.findUniqueOrThrow({ where: { id: unit.addressFileId } });
      const structures = (file.structures as { name: string; type: string }[] | null) ?? [];
      if (!structures.some((s) => s.name === unit.building)) await this.prisma.building.update({ where: { id: file.id }, data: { structures: [...structures, { name: unit.building!, type: unit.buildingType! }] } });
      const res = await this.buildings.addUnit(participantId, file.id, { unitUse: unitUseFor(unit.use, unit.unitType) as UnitUse, label: unit.label });
      propertyId = res.unit.id;
      await this.prisma.property.update({
        where: { id: propertyId },
        data: {
          type: optionLabel(unit.use === "business" ? "unit_type_business" : "unit_type_home", unit.unitType) ?? null,
          building: unit.building,
          details: { buildingType: unit.buildingType, buildingTypeLabel: optionLabel("building_type", unit.buildingType), unitType: unit.unitType, bedrooms: unit.bedrooms ?? null, facilities: unit.facilities ?? null },
        },
      });
      await this.prisma.propertyParticipant.updateMany({ where: { propertyId, participantId }, data: { basis: file.basis ?? "PB_01_INDIVIDUAL_RESIDENTIAL", authorityEvidence: (file.authorityEvidence ?? undefined) as object | undefined } });
    }

    const kobo = (n: unknown) => (typeof n === "number" ? String(Math.round(n * 100)) : undefined);
    const tenancy = await this.tenancies.recordExisting(participantId, {
      propertyId,
      route: existing ? "EXISTING" : "ORIGINATION",
      tenants: tenants.map((x) => ({ name: x.name, ...(x.whatsapp && x.consent ? { whatsapp: x.whatsapp } : {}), ...(x.email ? { email: x.email } : {}) })),
      terms: {
        rentKobo: kobo(t.rent),
        frequency: t.period,
        cautionFeeKobo: kobo(t.caution ?? undefined),
        serviceChargeKobo: kobo(t.serviceCharge ?? undefined),
        noticePeriod: (t.notice as string | null) ?? undefined,
        commencementDate: String(t.start),
        ...(t.end ? { expiryDate: String(t.end) } : {}),
      },
      ...(existing ? { rentPosition: "PENDING" as const } : {}),
      accuracyAcknowledged: true,
    });
    await this.prisma.property.update({ where: { id: propertyId }, data: { operatingState: existing ? "Occupied" : "Let, not moved in" } });
    await this.prisma.mandate.create({
      data: {
        propertyId, organisationId: acc.organisationId, termsVersionId: acc.termsVersionId, acceptanceId: acc.acceptanceId,
        service: "TENANCY_MANAGEMENT", scope: { tenancyId: tenancy.id, tenants: t.tenantNames as string[] }, status: "ACTIVE", effectiveFrom: new Date(), createdBy: participantId,
      },
    });
    const facts = [
      `Realty Mandate accepted (${REALTY_COMPANY}) for the tenancy of ${names(t.tenantNames as string[])}`,
      `Address on the landlord's documents: ${t.landlordAddress}`,
      t.firstStart ? `Living there since ${inWords(new Date(String(t.firstStart)))}` : null,
      t.notRenewed ? "The term ended and was not renewed: a renewal decision is due" : null,
      t.agreementRoute ? `Agreement: ${optionLabel("agreement_route", String(t.agreementRoute))}; guarantor: ${t.guarantor === "yes" ? "yes" : "no"}` : null,
      t.serviceChargeFrequency ? `Service charge paid ${optionLabel("service_charge_frequency", String(t.serviceChargeFrequency))?.toLowerCase()}` : null,
      ...tenants.filter((x) => x.business).map((x) => `${x.name}: contact ${x.business!.contact}, registration ${x.business!.registration}`),
    ].filter(Boolean).join(". ");
    await this.prisma.propertyTimelineEvent.create({ data: { propertyId, eventType: "mandate.accepted", summary: facts } });
    if (t.agreementCopy === "yes" || t.agreementRoute === "upload") await this.requestHuman(participantId, channel, `Collect the tenancy agreement for ${unit.label}, ${unit.address}`);
    if (t.moreTenants) await this.requestHuman(participantId, channel, `Add the other tenants (more than 6) for ${unit.label}, ${unit.address}; nobody is notified until the landlord confirms the full list`);

    let notified = `Our team will follow up on how to reach ${names(t.tenantNames as string[])}.`;
    if (t.channels && !t.moreTenants) {
      // Each tenant is notified on their own channel; one without any is followed up by our team.
      const out = await this.tenancies.notify(participantId, tenancy.id);
      const reached = out.deliveries.filter((d) => d.delivery.status !== "no_contact").map((d) => d.tenant);
      const missed = out.deliveries.filter((d) => d.delivery.status === "no_contact").map((d) => d.tenant);
      const sent = out.deliveries.some((d) => d.delivery.status === "sent");
      notified = `${sent ? "We're notifying" : "We'll notify"} ${names(reached)} by ${t.channels}.${missed.length ? ` Our team will follow up on how to reach ${names(missed)}.` : ""}`;
      if (missed.length) await this.requestHuman(participantId, channel, `No way to notify ${names(missed)} at ${unit.label}, ${unit.address}`);
    }
    for (const k of [...TENANCY_KEYS, "consents", "route_keep", "address_file", "unit_list_wanted"]) delete draft[k];
    if (existing) draft.rent_position_tenancy = tenancy.id;
    return [
      `The tenancy for ${names(t.tenantNames as string[])} at ${unit.label}, ${unit.address} is on record.`,
      `Send: "Thank you, [First name]. The tenancy for ${names(t.tenantNames as string[])} at ${unit.label} is on record. Accepted on ${acc.dated}. Your copy is in Information." and "${notified}"`,
      `Then "Is there another unit at this address?" with CHOICES: Record a tenancy | Get a tenant | No.`,
      existing ? "Then the decisions message (the rent position is their first decision), then the next steps." : "Then the next steps.",
    ].join(" ");
  }

  /**
   * Add your email (KO-PR-08): a 6-digit code by email that works for 10 minutes, for 5 attempts,
   * once; a newer code replaces an older one; at most 1 a minute and 5 an hour (KO-FW-06 to
   * KO-FW-08). The email is saved, and verified, only when the code is right.
   */
  private async sendEmailCode(participantId: string, channel: ChatChannel, typed: string) {
    const c = readContact(typed.trim());
    if (!c || !("email" in c)) return { error: "That email address does not look valid. Ask for it again." };
    const email = c.email.toLowerCase();
    const emailHash = this.crypto.valueHash(email);
    const other = await this.prisma.landlordProfile.findFirst({ where: { participantId: { not: participantId }, data: { path: ["emailHash"], equals: emailHash } } });
    if (other) {
      await this.requestHuman(participantId, channel, "An email already verified on another account was offered");
      return { refused: true, say: "That email can't be used here. Our team will follow up.", note: "Never say another account exists." };
    }
    const profile = await this.profile(participantId);
    const now = Date.now();
    const sent = ((profile.emailCodeSends as number[] | undefined) ?? []).filter((t) => now - t < 60 * 60 * 1000);
    if (sent.some((t) => now - t < 60 * 1000)) return { limited: true, say: "Please wait a minute before asking for another code." };
    if (sent.length >= 5) return { limited: true, say: "You've asked for several codes. Please try again in an hour." };
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await this.prisma.landlordProfile.update({
      where: { participantId },
      data: {
        data: {
          ...profile,
          emailCode: { hash: this.crypto.valueHash(`${email}:${code}`), email: this.crypto.encrypt(email), expiresAt: now + 10 * 60 * 1000, attempts: 0 },
          emailCodeSends: [...sent, now],
        } as object,
      },
    });
    const delivery = await this.outbound.email(email, "Your Kiataker code", `Your Kiataker code is ${code}. It works for 10 minutes. If you didn't ask for it, you can ignore this email.`);
    return {
      sent: true,
      say: `I've sent a 6-digit code to ${email}. Please type it here. It works for 10 minutes.`,
      ...(delivery.status !== "sent" && env.DEV_TOOLS ? { devCode: code, devNote: "Email is in test mode on this server. Never show this code to the person." } : {}),
    };
  }

  private async checkEmailCode(participantId: string, typed: string) {
    const profile = await this.profile(participantId);
    const pending = profile.emailCode as { hash: string; email: string; expiresAt: number; attempts: number } | undefined;
    const wrong = { ok: false, say: "That code didn't work. Please check it and type it again, or tap below for a new one.", choices: "New code" };
    if (!pending) return wrong;
    const email = this.crypto.decrypt(pending.email);
    const code = typed.replace(/\D/g, "");
    if (Date.now() > pending.expiresAt || pending.attempts >= 5) return wrong;
    if (this.crypto.valueHash(`${email}:${code}`) !== pending.hash) {
      await this.prisma.landlordProfile.update({ where: { participantId }, data: { data: { ...profile, emailCode: { ...pending, attempts: pending.attempts + 1 } } as object } });
      return wrong;
    }
    const { emailCode: _used, ...rest } = profile;
    await this.prisma.landlordProfile.update({
      where: { participantId },
      data: { data: { ...rest, email: this.crypto.encrypt(email), emailHash: this.crypto.valueHash(email), emailVerifiedAt: new Date().toISOString(), emailDeclined: false } as object },
    });
    // The confirmed email is also how they sign in to the Kiataker app (an email contact point).
    const hash = this.crypto.valueHash(email);
    const held = await this.prisma.contactPoint.findUnique({ where: { channel_valueHash: { channel: "EMAIL", valueHash: hash } } });
    if (!held || held.participantId === participantId) {
      await this.prisma.$transaction([
        this.prisma.contactPoint.deleteMany({ where: { participantId, channel: "EMAIL", valueHash: { not: hash } } }),
        this.prisma.contactPoint.upsert({
          where: { channel_valueHash: { channel: "EMAIL", valueHash: hash } },
          update: { verifiedAt: new Date() },
          create: { participantId, channel: "EMAIL", valueHash: hash, valueEncrypted: this.crypto.encrypt(email), verifiedAt: new Date() },
        }),
      ]);
    }
    return { ok: true, say: `Thank you. ${email} is confirmed.` };
  }

  /** The landlord's current tenancies with their tenants, to find the one a request names. */
  private async findTenancy(participantId: string, named: string) {
    const links = await this.prisma.propertyParticipant.findMany({
      where: { participantId },
      include: { property: { include: { tenancies: { where: { status: { notIn: ["ENDED"] } }, include: { participants: { include: { tenantProfile: true } } } } } } },
    });
    const n = named.trim().toLowerCase();
    for (const { property: p } of links) {
      for (const t of p.tenancies) {
        const tenant = t.participants.find((x) => x.tenantProfile.name.toLowerCase().includes(n) || n.includes(x.tenantProfile.name.toLowerCase()));
        if (tenant || (p.unit && p.unit.toLowerCase() === n)) return { tenancy: t, property: p, tenant: tenant ?? t.participants[0]! };
      }
    }
    return null;
  }

  /** Tenant contact details (KO-TN-16): a new number asks consent again; the tenant gets a fresh link. */
  private async updateTenantContact(participantId: string, channel: ChatChannel, address: string, input: Record<string, unknown>, draft: Record<string, string>) {
    const found = await this.findTenancy(participantId, String(input.tenant_name ?? ""));
    if (!found) return { error: "That tenant is not on their tenancies. Ask which tenant, by name." };
    let whatsapp: string | undefined;
    if (typeof input.whatsapp === "string" && input.whatsapp.trim()) {
      const phone = normalizePhone(input.whatsapp);
      if (!phone) return { error: "That WhatsApp number does not look valid. Ask again." };
      if (channel === "whatsapp" && phone === normalizePhone(address)) return { error: "That is the landlord's own number, not the tenant's. Ask again." };
      const consents = json<string[]>(draft.consents, []);
      if (!consents.length) return { error: `ask_choice whatsapp_consent for ${found.tenant.tenantProfile.name} first (KO-FW-54).` };
      if (consents[consents.length - 1] === "yes") whatsapp = phone;
    }
    let email: string | undefined;
    if (typeof input.email === "string" && input.email.trim()) {
      const c = readContact(input.email);
      if (!c || !("email" in c)) return { error: "That email does not look valid. Ask again." };
      email = c.email;
    }
    if (!whatsapp && !email) return { error: `We need one way to notify ${found.tenant.tenantProfile.name}: a WhatsApp number they agreed to, or an email address.` };
    await this.tenancies.updateTenantContact(participantId, found.tenancy.id, found.tenant.tenantProfileId, { ...(whatsapp ? { whatsapp } : {}), ...(email ? { email } : {}) });
    delete draft.consents;
    const via = [whatsapp && "WhatsApp", email && "email"].filter(Boolean).join(" and ");
    return { updated: true, say: `Thank you. We'll notify ${found.tenant.tenantProfile.name} again by ${via}, with a fresh link.` };
  }

  /** Issue a notice from Notices & Agreements (KO-NA-03): the tenancy and reason, then the notice and KO-FW-62. */
  private async prepareNotice(participantId: string, input: Record<string, unknown>, draft: Record<string, string>) {
    const found = await this.findTenancy(participantId, String(input.tenant_or_unit ?? ""));
    if (!found) return { error: "That tenancy is not on their account. Ask which tenancy, by tenant or unit." };
    draft.notice_tenancy = found.tenancy.id;
    draft.notice_reason = String(input.reason ?? "").slice(0, 300);
    delete draft.overdue_charge;
    return { ready: true, tenants: names(found.tenancy.participants.map((x) => x.tenantProfile.name)), unit: found.property.unit ?? found.property.addressRaw, next: "ask_choice notice_type (\"Which notice?\")." };
  }

  /** The words a rent position answer is confirmed in: the rent, the period, the next due date. */
  private async periodWords(tenancyId: string) {
    const c = await this.prisma.rentCharge.findFirst({ where: { tenancyId, status: "UNCONFIRMED" }, orderBy: { periodStart: "desc" } });
    const t = await this.prisma.tenancy.findUnique({ where: { id: tenancyId }, include: { participants: { include: { tenantProfile: true } } } });
    const d = (x: Date) => x.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" });
    const tenants = names((t?.participants ?? []).map((p) => p.tenantProfile.name));
    return {
      rentKobo: c?.amountKobo ?? 0n,
      rent: `₦${Number((c?.amountKobo ?? 0n) / 100n).toLocaleString("en-NG")}`,
      range: c ? `${d(c.periodStart)} to ${d(new Date(c.periodEnd.getTime() - 24 * 60 * 60 * 1000))}` : "the current period",
      next: c ? d(c.periodEnd) : "",
      tenants,
      have: (t?.participants.length ?? 1) > 1 ? "have" : "has",
    };
  }

  /** After Part paid: how much the landlord says was paid; the rest is outstanding as they reported (KO-FW-110, KO-FW-111). */
  private async saveRentPaid(participantId: string, input: Record<string, unknown>, draft: Record<string, string>) {
    const tenancyId = draft.rent_part;
    if (!tenancyId) return { error: "No Part paid answer is waiting." };
    const p = await this.periodWords(tenancyId);
    const paid = typeof input.paid_naira === "number" ? Math.round(input.paid_naira) : 0;
    const rent = Number(p.rentKobo / 100n);
    if (!(paid > 0) || paid > rent) return { error: `The amount must be more than 0 and no more than the rent, ${p.rent}. Ask again.` };
    delete draft.rent_part;
    delete draft.rent_position_tenancy;
    if (paid === rent) {
      await this.rent.confirmRentPosition(participantId, tenancyId, "PAID");
      return { recorded: "paid in full", say: `${p.rent} is the full rent for this period. We've recorded the rent for ${p.range} as paid before Kiataker, as reported by you. The next rent is due on ${p.next}.`, choices: "Change" };
    }
    const unpaid = rent - paid;
    await this.rent.confirmRentPosition(participantId, tenancyId, "PART", BigInt(unpaid) * 100n);
    return { recorded: true, say: `Thank you. We've recorded ₦${paid.toLocaleString("en-NG")} paid before Kiataker, as reported by you, and ₦${unpaid.toLocaleString("en-NG")} outstanding for ${p.range}. ${p.tenants} will see this when they review the tenancy details.`, next: "Then the decisions message: the outstanding rent is now a decision." };
  }

  /** Confirm payment on an overdue rent item: recorded as reported, checked by our team (KO-TN-19, KO-FW-24). */
  private async reportPayment(participantId: string, input: Record<string, unknown>, draft: Record<string, string>) {
    const chargeId = draft.payment_charge;
    if (!chargeId) return { error: "No Confirm payment is waiting." };
    const amount = typeof input.amount_naira === "number" && input.amount_naira > 0 ? Math.round(input.amount_naira) : 0;
    const paidOn = new Date(`${String(input.paid_on ?? "")}T00:00:00Z`);
    if (!amount) return { error: "The amount is missing or invalid. Ask again." };
    if (Number.isNaN(paidOn.getTime()) || paidOn > new Date()) return { error: "The date is missing, invalid or in the future. Ask again." };
    await this.decisions.reportPayment(participantId, chargeId, BigInt(amount) * 100n, paidOn);
    delete draft.payment_charge;
    delete draft.overdue_charge;
    return { recorded: true, say: "Thank you. We've recorded it as reported by you. Our team will check it before it counts as paid.", note: "A photo of the receipt or transfer is collected by our team." };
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
    if (participantId) await this.decisions.openCase(participantId, reason);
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
   * Every conversation this landlord has had with Kiana, on any channel: the chat sessions that
   * belong to them and their WhatsApp number. `current` is always included.
   */
  async conversations(participantId: string, current?: { channel: ChatChannel; address: string }): Promise<{ channel: ChatChannel; address: string }[]> {
    const [sessions, numbers] = await Promise.all([
      this.prisma.conversationSession.findMany({ where: { participantId }, select: { channel: true, address: true } }),
      this.prisma.contactPoint.findMany({ where: { participantId, channel: "WHATSAPP" }, select: { valueEncrypted: true } }),
    ]);
    const out = new Map<string, { channel: ChatChannel; address: string }>();
    const add = (channel: ChatChannel, address: string) => out.set(`${channel} ${address}`, { channel, address });
    for (const s of sessions) add(s.channel as ChatChannel, s.address);
    for (const n of numbers) {
      try {
        add("whatsapp", this.crypto.decrypt(n.valueEncrypted));
      } catch {
        /* an unreadable number has no conversation to add */
      }
    }
    if (current) add(current.channel, current.address);
    return [...out.values()];
  }

  /**
   * Create the landlord at the first thing worth recording (a greeting creates nothing, SI-WA-03).
   * On WhatsApp the verified number is the identity. On the web, and in the app before sign-in, the
   * chat session is: the number they type is kept on the profile, unverified, and never claims a
   * WhatsApp identity.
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
      Object.entries(state.draft ?? {})
        .filter(([k]) => !["consents", "lga_full", "duplicate_ok", "address_file", "route_keep", "tenancy", "property"].includes(k))
        .map(([k, v]) => [k, k === "unit" ? `${json<DraftUnit | null>(v, null)?.label ?? "?"} at ${json<DraftUnit | null>(v, null)?.address ?? "?"}` : k in CHOICE_QUESTIONS ? optionLabel(k as FixedChoiceKey, v) ?? v : v]),
    );
    const base: AgentRecords = { channel, ...(channel === "whatsapp" ? { phone: address } : {}), ...(address.startsWith("app:u:") ? { signedIn: true } : {}), draft };
    if (!participantId) return base;
    const [participant, profile, links, files] = await Promise.all([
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
      this.prisma.building.findMany({ where: { landlordId: participantId, termsAcceptanceId: { not: null } }, orderBy: { createdAt: "asc" }, take: 30 }),
    ]);
    // Decisions first (KO-RUL-05): the rent position after recording a tenant already living
    // there (TEN-22) and overdue rent (KO-TN-23), most pressing first; then the calm state and
    // the next steps, all from the record (KO-DB-06, KO-DB-07).
    const [open, facts] = await Promise.all([this.decisions.open(participantId), this.decisions.facts(participantId)]);
    for (const item of open) {
      const d = (state.draft ??= {});
      if (item.kind === "RENT_POSITION" && !d.rent_position_tenancy && !d.rent_part) d.rent_position_tenancy = item.tenancyId;
    }
    const first = String(profile.fullName ?? "").split(/\s+/)[0] ?? "";
    const waiting = await this.prisma.rentCharge.findMany({ where: { tenancyId: { in: links.flatMap((l) => l.property.tenancies.map((t) => t.id)) }, status: "OVERDUE" } });
    const owed = waiting.reduce((sum, c) => sum + c.amountKobo, 0n);
    const owedUnit = waiting.length ? links.find((l) => l.property.tenancies.some((t) => t.id === waiting[0]!.tenancyId))?.property.unit ?? "a unit" : "";
    const calm = owed > 0n
      ? `Nothing else needs your decision right now. I can't confirm everything is clear: rent of ₦${Number(owed / 100n).toLocaleString("en-NG")} is outstanding for ${owedUnit}.`
      : `All clear${first ? `, ${first}` : ""}. Nothing needs your decision right now.`;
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
    delete shown.emailCode;
    delete shown.emailCodeSends;
    delete shown.emailHash;
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    return {
      ...base,
      landlord: {
        displayName: participant?.displayName ?? "Landlord",
        profile: shown,
        addresses: files.map((f) => ({
          reference: f.reference,
          address: f.addressRaw,
          basis: optionLabel("participant_basis", f.basis ?? undefined) ?? "Individual Landlord",
          buildings: ((f.structures as { name: string; type: string }[] | null) ?? []).map((x) => `${x.name} (${optionLabel("building_type", x.type) ?? x.type})`),
          units: links.filter((l) => l.property.buildingId === f.id).length,
        })),
        versionUpdates: await this.versionUpdates(participantId).then((u) => [
          ...(u.terms.length ? [`Kiataker's Terms of Use: ask_choice terms_update ("There's a new version of Kiataker's Terms of Use. Accepting it once covers all your properties.")`] : []),
          ...(u.mandate.length ? [`Kiataker Realty Mandate: ask_choice mandate_update ("There's a new version of the Kiataker Realty Mandate. Accepting it once covers all your tenancies and lettings.")`] : []),
        ]),
        decisions: open.map((d) => `${d.title} (${d.layer})`),
        decisionsMessage: open.length ? decisionsMessage(open) : undefined,
        calm,
        nextSteps: nextSteps(facts).map((s) => `${s.label} (${s.layer})`),
        properties: links.map(({ property: p }) => ({
          reference: p.reference,
          address: p.buildingRecord?.addressRaw ?? p.addressRaw,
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
