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
export type ChatOut =
  | { type: "text"; text: string }
  | { type: "buttons"; text: string; buttons: ChatButton[] }
  | { type: "list"; text: string; button: string; items: ChatItem[] };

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

export async function loadThread(sessionId: string): Promise<{ direction: string; body: string; at: string }[]> {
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
    body: JSON.stringify({ sessionId, ...input }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ChatError(res.status, (json as { message?: string }).message ?? `HTTP ${res.status}`);
  }
  const json = (await res.json()) as { messages?: ChatOut[] };
  return json.messages ?? [];
}
