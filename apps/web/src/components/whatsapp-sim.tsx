"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { LogoMark } from "./brand";
import { CHAT_SYNC_EVENT, ChatError, chatSessionId, loadThread, resetChatSession, sendChat, type ChatButton, type ChatItem } from "@/lib/chat";

const WHATSAPP_LINK = "https://wa.me/2349065009370?text=" + encodeURIComponent("Hello Kiataker");
const STARTERS = ["Hello 👋", "What does Kiataker do?", "How much does it cost?"];

interface Msg { side: "in" | "out"; text: string; buttons?: ChatButton[]; items?: ChatItem[]; listLabel?: string; time: string }

const clock = (d = new Date()) => d.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" });

/** WhatsApp-style text: *bold* and clickable links. */
function WaText({ text }: { text: string }) {
  const parts = text.split(/(\*[^*\n]+\*|https?:\/\/[^\s]+|kiataker\.ng\/[\w/-]+)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (/^\*[^*\n]+\*$/.test(p)) return <strong key={i}>{p.slice(1, -1)}</strong>;
        if (/^https?:\/\//.test(p) || /^kiataker\.ng\//.test(p)) {
          const href = p.startsWith("http") ? p.replace(/[.,)]+$/, "") : `/${p.split("/").slice(1).join("/")}`;
          return <a key={i} href={href} target="_blank" rel="noreferrer" style={{ color: "#027eb5", wordBreak: "break-all" }}>{p}</a>;
        }
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

/**
 * The Kiataker chat, as it will look on WhatsApp. Talks to the real conversation agent through
 * the website chat endpoint, so what a visitor tells it lands in the admin. `variant="phone"`
 * draws it inside a phone (landing page); `variant="panel"` fills its container (floating chat).
 */
export function WhatsAppSim({ maxWidth = 340, variant = "phone", onClose }: { maxWidth?: number; variant?: "phone" | "panel"; onClose?: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState("");
  const [offline, setOffline] = useState(false);
  const [openList, setOpenList] = useState<number | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const instance = useRef(Math.random().toString(36));

  async function refresh(id: string) {
    try {
      const thread = await loadThread(id);
      setMsgs(thread.map((m) => ({ side: m.direction === "in" ? "out" : "in", text: m.body, time: clock(new Date(m.at)) })));
    } catch {
      /* the first message will surface any connection problem */
    }
  }

  useEffect(() => {
    const id = chatSessionId();
    setSession(id);
    void refresh(id);
    // Another chat on this page (hero phone or floating panel) sent a message: catch up.
    const onSync = (e: Event) => {
      const from = (e as CustomEvent<string>).detail;
      if (from !== instance.current) {
        const current = chatSessionId();
        setSession(current);
        void refresh(current);
      }
    };
    window.addEventListener(CHAT_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CHAT_SYNC_EVENT, onSync);
  }, []);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [msgs, busy, openList]);

  async function send(input: { text?: string; replyId?: string }, shown?: string) {
    if (busy || !session) return;
    setBusy(true);
    setOpenList(null);
    setMsgs((m) => [...m, { side: "out", text: shown ?? input.text ?? "", time: clock() }]);
    try {
      const replies = await sendChat(session, input);
      for (const r of replies) {
        setMsgs((cur) => [
          ...cur,
          r.type === "buttons"
            ? { side: "in", text: r.text, buttons: r.buttons, time: clock() }
            : r.type === "list"
              ? { side: "in", text: r.text, items: r.items, listLabel: r.button, time: clock() }
              : { side: "in", text: r.text, time: clock() },
        ]);
        await new Promise((res) => setTimeout(res, 250));
      }
      window.dispatchEvent(new CustomEvent(CHAT_SYNC_EVENT, { detail: instance.current }));
    } catch (e) {
      if (e instanceof ChatError && e.status === 404) {
        setOffline(true);
        setMsgs([{ side: "in", text: "Hello 👋 The live chat isn't available right now. Chat with Kiataker on WhatsApp instead.", time: clock() }]);
      } else {
        const note = e instanceof ChatError && e.status === 429 ? e.message : "Could not reach Kiataker right now. Please try again.";
        setMsgs((m) => [...m, { side: "in", text: note, time: clock() }]);
      }
    }
    setBusy(false);
  }

  function reset() {
    const id = resetChatSession();
    setSession(id);
    setMsgs([]);
    setOpenList(null);
    window.dispatchEvent(new CustomEvent(CHAT_SYNC_EVENT, { detail: instance.current }));
  }

  const lastIn = msgs.map((m) => m.side).lastIndexOf("in");
  const chat = (
    <>
      <div className="wa-header">
        <span className="wa-avatar"><LogoMark size={20} color="#075E54" /></span>
        <span className="wa-peer"><span className="wa-name">Kiana · Kiataker</span><span className="wa-online">{busy ? "typing…" : "online"}</span></span>
        {!offline && msgs.length > 0 && <button className="wa-hbtn" onClick={reset}>New chat</button>}
        {onClose && (
          <button className="wa-hbtn" aria-label="Close chat" onClick={onClose}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        )}
      </div>
      <div className="wa-chat" ref={chatRef} style={{ justifyContent: "flex-start", overflowY: "auto" }}>
        {msgs.length === 0 && !busy && (
          <div className="wa-intro">
            <div className="wa-intro-note">Say hello to Kiana from Kiataker 👋<br />Tap a message below to send it, or type your own.</div>
            {STARTERS.map((s) => (
              <button key={s} className="wa-starter" onClick={() => send({ text: s })}>{s}</button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i}>
            <div className={`wa-row ${m.side === "in" ? "wa-row-in" : "wa-row-out"}`}>
              <div className={`wa-bubble ${m.side === "in" ? "wa-in" : "wa-out"}`} style={{ whiteSpace: "pre-wrap" }}>
                <WaText text={m.text} />
                <span className="wa-time">{m.time}</span>
              </div>
            </div>
            {/* Quick replies only on the latest message, so old ones can't be tapped out of turn. */}
            {i === lastIn && !busy && m.buttons?.map((b) => (
              <div className="wa-row wa-row-in" key={b.id}>
                <button className="wa-reply" onClick={() => send({ replyId: b.id, text: b.title }, b.title)}>{b.title}</button>
              </div>
            ))}
            {i === lastIn && !busy && m.items && (
              <div className="wa-row wa-row-in">
                {openList === i ? (
                  <div className="wa-bubble wa-in" style={{ padding: 0, maxWidth: "88%" }}>
                    {m.items.map((it) => (
                      <button key={it.id} className="wa-listopt" onClick={() => send({ replyId: it.id, text: it.title }, it.title)}>
                        <span>{it.title}</span>
                        {it.description && <small>{it.description}</small>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <button className="wa-reply" onClick={() => setOpenList(i)}>☰ {m.listLabel ?? "Options"}</button>
                )}
              </div>
            )}
          </div>
        ))}
        {offline && (
          <div className="wa-row wa-row-in">
            <a className="wa-reply" href={WHATSAPP_LINK} target="_blank" rel="noreferrer" data-wa-direct="true" style={{ textDecoration: "none" }}>Open WhatsApp</a>
          </div>
        )}
        {busy && (
          <div className="wa-row wa-row-in">
            <div className="wa-bubble wa-in wa-typing"><span className="wa-dot" /><span className="wa-dot" /><span className="wa-dot" /></div>
          </div>
        )}
      </div>
      <form className="wa-input" onSubmit={(e) => { e.preventDefault(); if (!offline && !busy && text.trim()) { void send({ text: text.trim() }); setText(""); } }}>
        <input className="wa-input-live" value={text} onChange={(e) => setText(e.target.value)} placeholder={offline ? "Chat unavailable" : "Message"} disabled={offline} aria-label="Message" maxLength={1000} />
        <button type="submit" className="wa-send" aria-label="Send" disabled={offline || busy}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20l18-8L3 4v6l12 2-12 2z" /></svg>
        </button>
      </form>
    </>
  );

  if (variant === "panel") return <div className="chat-panel">{chat}</div>;

  return (
    <div className="iphone" style={{ maxWidth }}>
      <div className="iphone-btn iphone-btn-silence" />
      <div className="iphone-btn iphone-btn-vol1" />
      <div className="iphone-btn iphone-btn-vol2" />
      <div className="iphone-btn iphone-btn-power" />
      <div className="iphone-screen">
        <div className="iphone-notch" />
        <div className="wa-status"><span>9:41</span><span className="wa-status-icons" /></div>
        {chat}
      </div>
    </div>
  );
}
