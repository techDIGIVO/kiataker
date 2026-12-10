"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { WhatsAppSim } from "./whatsapp-sim";
import { CHAT_PANEL_EVENT, rememberVia } from "@/lib/chat";

// Links to the business WhatsApp number (header, CMS buttons) and "#chat" open the website chat.
const CHAT_LINK = /(wa\.me\/2349065009370|api\.whatsapp\.com\/send\?phone=2349065009370)|^#chat$/;

/**
 * The floating "Chat with Kiataker" panel. Until the WhatsApp number is live on the Meta Cloud
 * API, every "Chat with Kiataker" button on the site opens this chat (the real agent) instead of
 * WhatsApp. Set CHAT_OPENS_WHATSAPP=true on Vercel to send them to WhatsApp again.
 */
export function ChatLauncher() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [adminHost, setAdminHost] = useState(false);
  useEffect(() => {
    setAdminHost(window.location.hostname.startsWith("admin."));
    rememberVia();
  }, []);
  const enabled = process.env.CHAT_OPENS_WHATSAPP !== "true" && !adminHost && !pathname.startsWith("/admin") && pathname !== "/simulator";

  useEffect(() => {
    if (!enabled) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      const href = a?.getAttribute("href") ?? "";
      if (!a || a.dataset.waDirect === "true" || !CHAT_LINK.test(href)) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [enabled]);

  // Arriving at /#chat (the landing page QR code) opens the chat straight away.
  useEffect(() => {
    if (!enabled) return;
    const fromHash = () => window.location.hash === "#chat" && setOpen(true);
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [enabled]);

  // The inline chat on the page stops drawing the conversation while the panel is open (KO-RUL-26),
  // and any page element can ask for the panel ("Back to chat").
  useEffect(() => {
    document.body.classList.toggle("chat-open", open);
    window.dispatchEvent(new CustomEvent(CHAT_PANEL_EVENT, { detail: open ? "opened" : "closed" }));
  }, [open]);
  useEffect(() => {
    const onAsk = (e: Event) => (e as CustomEvent<string>).detail === "open" && setOpen(true);
    window.addEventListener(CHAT_PANEL_EVENT, onAsk);
    return () => window.removeEventListener(CHAT_PANEL_EVENT, onAsk);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!enabled) return null;

  return open ? (
    <div className="chat-panel-wrap" role="dialog" aria-label="Chat with Kiana from Kiataker">
      <WhatsAppSim variant="panel" onClose={() => setOpen(false)} />
    </div>
  ) : (
    <button className="chat-launcher-btn" onClick={() => setOpen(true)} aria-label="Chat with Kiataker">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.9-.9L3 20.5l1.6-4.7a8.3 8.3 0 0 1-1-4.3A8.5 8.5 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z" /></svg>
      <span>Chat with Kiataker</span>
    </button>
  );
}
