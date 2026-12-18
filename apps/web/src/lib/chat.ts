"use client";

/**
 * The website chat's connection to the API (POST /v1/chat/web/message). The browser keeps a
 * random session id; that id, not a phone number, is the visitor's identity, so the chat on the
 * landing page and the floating "Chat with Kiataker" panel share one conversation.
 */

const API_BASE = process.env.API_BASE_URL ?? "http://localhost:4000";
const SESSION_KEY = "kt_chat_session";
export const CHAT_SYNC_EVENT = "kt-chat-sync";

export interface ChatButton { id: string; title: string }
export interface ChatItem { id: string; title: string; description?: string }
/** A document to accept, as the chat card shows it; the full text is loaded when the card is opened. */
export interface ChatDoc { kind: "TERMS_OF_USE" | "MANDATE"; title: string; version: string; company: string; summary: string; acceptLine: string; privacy: string | null; link?: string }
export interface ChatDocText { title: string; version: string; company: string; preamble: string; sections: { heading: string; body: string }[] }

export async function loadDocument(kind: ChatDoc["kind"]): Promise<ChatDocText> {
  const res = await fetch(`${API_BASE}/v1/chat/web/document/${kind}`);
  if (!res.ok) throw new Error("Could not load the document");
  return res.json();
}
/** `strict`: a fixed-choice question. Only a tap answers it, so the text box waits. */
export type ChatOut =
  | { type: "text"; text: string }
  | { type: "buttons"; text: string; buttons: ChatButton[]; strict?: boolean }
  | { type: "list"; text: string; button: string; items: ChatItem[]; strict?: boolean }
  | { type: "document"; text: string; doc: ChatDoc; buttons: ChatButton[] };

const VIA_KEY = "kt_chat_via";

/** The floating chat panel says "opened" or "closed"; anything on the page can ask it to "open". */
export const CHAT_PANEL_EVENT = "kt:chat-panel";
const OWNER_KEY = "kt_chat_owner";
const TAB_ID = Math.random().toString(36).slice(2);

/**
 * One live conversation per browser (KO-RUL-26): the tab showing the chat keeps a heartbeat, and
 * another tab shows "Your chat is open in another tab or window." until it takes over.
 */
export function chatOwner(): { mine: boolean; claim: () => void; beat: () => void } {
  const read = (): { tab: string; at: number } | null => {
    try {
      return JSON.parse(localStorage.getItem(OWNER_KEY) ?? "null");
    } catch {
      return null;
    }
  };
  const write = () => {
    try {
      localStorage.setItem(OWNER_KEY, JSON.stringify({ tab: TAB_ID, at: Date.now() }));
    } catch {
      /* storage blocked: every tab shows the chat */
    }
  };
  const cur = read();
  const mine = !cur || cur.tab === TAB_ID || Date.now() - cur.at > 8000;
  return { mine, claim: write, beat: () => (read()?.tab === TAB_ID || !read() ? write() : undefined) };
}

/**
 * A field link (kiataker.ng/?via=CODE) tells us which LG or LCDA meeting a visitor came from.
 * The code is kept for this browser and sent with its messages; the API records it once.
 */
export function rememberVia(): void {
  try {
    const code = new URLSearchParams(window.location.search).get("via");
    if (code && /^[A-Za-z0-9]{6}$/.test(code)) localStorage.setItem(VIA_KEY, code.toUpperCase());
  } catch {
    /* storage unavailable: the visit is simply not tagged */
  }
}

function via(): string | undefined {
  try {
    return localStorage.getItem(VIA_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function newSessionId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function chatSessionId(): string {
  try {
    const existing = localStorage.getItem(SESSION_KEY);
    if (existing && /^[a-f0-9]{32}$/.test(existing)) return existing;
    const id = newSessionId();
    localStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return newSessionId();
  }
}

export function resetChatSession(): string {
  const id = newSessionId();
  try {
    localStorage.setItem(SESSION_KEY, id);
  } catch {
    /* private mode: the id lives for this page only */
  }
  return id;
}

export async function loadThread(sessionId: string): Promise<{ direction: string; body: string; at: string; message?: ChatOut }[]> {
  const res = await fetch(`${API_BASE}/v1/chat/web/thread/${sessionId}`);
  if (!res.ok) return [];
  return res.json();
}

export class ChatError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function sendChat(sessionId: string, input: { text?: string; replyId?: string }): Promise<ChatOut[]> {
  const res = await fetch(`${API_BASE}/v1/chat/web/message`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId, ...input, via: via() }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ChatError(res.status, (json as { message?: string }).message ?? `HTTP ${res.status}`);
  }
  const json = (await res.json()) as { messages?: ChatOut[] };
  return json.messages ?? [];
}
