/**
 * The chat screen's rules, kept apart from the UI so they are tested: which message's options can
 * still be tapped, when the text box waits for a tap, where the channel changes in a merged thread,
 * and Kiana's WhatsApp-style formatting (*bold* and links).
 */
import type { ChatButton, ChatDoc, ChatItem, ChatOut, ThreadRow } from "./kiana";

export interface ChatMsg {
  key: string;
  side: "kiana" | "me";
  text: string;
  at: string;
  /** app | whatsapp | web */
  channel: string;
  /** Said in this chat: its options can still be tapped. */
  here: boolean;
  buttons?: ChatButton[];
  items?: ChatItem[];
  listLabel?: string;
  strict?: boolean;
  doc?: ChatDoc;
}

let seq = 0;
const nextKey = () => `m${++seq}`;

/** A message from Kiana, with its options or document. */
export function fromReply(r: ChatOut, at: string, channel = "app"): ChatMsg {
  const base = { key: nextKey(), side: "kiana" as const, text: r.text, at, channel, here: true };
  if (r.type === "buttons") return { ...base, buttons: r.buttons, strict: r.strict };
  if (r.type === "list") return { ...base, items: r.items, listLabel: r.button, strict: r.strict };
  if (r.type === "document") return { ...base, doc: r.doc, buttons: r.buttons, strict: true };
  return base;
}

export function mine(text: string, at: string): ChatMsg {
  return { key: nextKey(), side: "me", text, at, channel: "app", here: true };
}

export function fromThread(rows: ThreadRow[]): ChatMsg[] {
  return rows.map((r) => {
    if (r.direction === "in") return { key: nextKey(), side: "me", text: r.body, at: r.at, channel: r.channel, here: r.here };
    if (r.message) return { ...fromReply(r.message, r.at, r.channel), here: r.here };
    return { key: nextKey(), side: "kiana", text: r.body, at: r.at, channel: r.channel, here: r.here };
  });
}

/**
 * The message whose options can be tapped: Kiana's latest, when nothing came after it and it was
 * said in this chat. Old options can't be tapped out of turn, and a question asked on WhatsApp is
 * answered on WhatsApp. -1 when there is none.
 */
export function openIndex(msgs: ChatMsg[]): number {
  const last = msgs.length - 1;
  const m = msgs[last];
  if (!m || m.side !== "kiana" || !m.here) return -1;
  return m.buttons?.length || m.items?.length || m.doc ? last : -1;
}

/** A fixed-choice question is open: it is answered by tapping an option, not by typing. */
export function waitingForTap(msgs: ChatMsg[]): boolean {
  const i = openIndex(msgs);
  return i >= 0 && Boolean(msgs[i]!.strict);
}

export function channelLabel(channel: string): string {
  if (channel === "whatsapp") return "On WhatsApp";
  if (channel === "web") return "On the website";
  return "In the app";
}

/** Show where the conversation moved between WhatsApp, the website and the app. */
export function channelBreak(msgs: ChatMsg[], i: number): string | null {
  const m = msgs[i];
  if (!m) return null;
  if (i === 0) return msgs.some((x) => x.channel !== m.channel) ? channelLabel(m.channel) : null;
  return msgs[i - 1]!.channel !== m.channel ? channelLabel(m.channel) : null;
}

export type TextPart = { text: string; bold?: boolean; url?: string };

/** WhatsApp-style text: *bold* and tappable links (kiataker.ng/... opens the website). */
export function textParts(text: string): TextPart[] {
  return text
    .split(/(\*[^*\n]+\*|https?:\/\/[^\s]+|kiataker\.ng\/[\w/-]+)/g)
    .filter((p) => p !== "")
    .map((p) => {
      if (/^\*[^*\n]+\*$/.test(p)) return { text: p.slice(1, -1), bold: true };
      if (/^https?:\/\//.test(p)) return { text: p, url: p.replace(/[.,)]+$/, "") };
      if (/^kiataker\.ng\//.test(p)) return { text: p, url: `https://${p}` };
      return { text: p };
    });
}

/** The button that opens a document's acceptance screen (KO-FW-25, KO-FW-37, KO-FW-43). */
export function reviewLabel(doc: ChatDoc): string {
  if (doc.kind === "TERMS_OF_USE") return "Review Terms of Use";
  return doc.title.startsWith("Letting") ? "Review and accept" : "Review Mandate";
}

export function clock(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
