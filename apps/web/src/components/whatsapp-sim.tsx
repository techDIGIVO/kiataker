"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { LogoMark } from "./brand";
import { CHAT_PANEL_EVENT, CHAT_SYNC_EVENT, ChatError, chatOwner, chatSessionId, loadDocument, loadThread, resetChatSession, sendChat, type ChatButton, type ChatDoc, type ChatDocText, type ChatItem, type ChatOut } from "@/lib/chat";
import { LegalBody } from "./legal-text";

const WHATSAPP_LINK = "https://wa.me/2349065009370?text=" + encodeURIComponent("Hello Kiataker");
const STARTERS = ["Hello 👋", "What does Kiataker do?", "How much does it cost?"];

interface Msg { side: "in" | "out"; text: string; buttons?: ChatButton[]; items?: ChatItem[]; listLabel?: string; strict?: boolean; doc?: ChatDoc; time: string }

const clock = (d = new Date()) => d.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" });

/** A message from Kiana, with its options or document. */
function fromServer(r: ChatOut, time: string): Msg {
  if (r.type === "buttons") return { side: "in", text: r.text, buttons: r.buttons, strict: r.strict, time };
  if (r.type === "list") return { side: "in", text: r.text, items: r.items, listLabel: r.button, strict: r.strict, time };
  if (r.type === "document") return { side: "in", text: r.text, doc: r.doc, buttons: r.buttons, strict: true, time };
  return { side: "in", text: r.text, time };
}

/** The button that opens a document's acceptance screen (KO-FW-25, KO-FW-37, KO-FW-43). */
function reviewLabel(doc: ChatDoc): string {
  if (doc.kind === "TERMS_OF_USE") return "Review Terms of Use";
  return doc.title.startsWith("Letting") ? "Review and accept" : "Review Mandate";
}

/**
 * The acceptance screen for the Terms of Use, a Realty Mandate or the letting acceptance, as one
 * panel over the chat (KO-RUL-25, KO-FW-36): the short summary, the version line, a link to the
 * full text in sections with Back, the "I confirm I am 18 or over." tick, Not now, I'm under 18,
 * and Accept pinned at the bottom. Accept works as soon as the tick is on: nothing needs
 * scrolling, opening the full text or waiting. One tap records one acceptance.
 */
function AcceptancePanel({ doc, buttons, onChoose, onClose }: { doc: ChatDoc; buttons: ChatButton[]; onChoose: (b: ChatButton) => void; onClose: () => void }) {
  const [full, setFull] = useState(false);
  const [text, setText] = useState<ChatDocText | null>(null);
  const [failed, setFailed] = useState(false);
  const [section, setSection] = useState<number | null>(null);
  const [adult, setAdult] = useState(false);
  const [working, setWorking] = useState(false);
  const accept = buttons.find((b) => b.id.endsWith(":accept"));
  const others = buttons.filter((b) => b !== accept);
  const openFull = () => {
    setFull(true);
    setSection(null);
    if (!text) loadDocument(doc.kind).then(setText).catch(() => setFailed(true));
  };
  const sections = text
    ? [...(doc.privacy ? [{ heading: "Your privacy", body: doc.privacy }] : []), ...(text.preamble ? [{ heading: "About this document", body: text.preamble }] : []), ...text.sections]
    : [];
  const choose = (b: ChatButton) => {
    if (working) return;
    setWorking(true);
    onChoose(b);
  };
  return (
    <div className="wa-sheet" role="dialog" aria-modal="true" aria-label={doc.title}>
      <div className="wa-sheet-head">
        {full ? (
          <button type="button" className="wa-sheet-back" onClick={() => (section === null ? setFull(false) : setSection(null))}>&lsaquo; Back</button>
        ) : (
          <span />
        )}
        <strong className="wa-sheet-title">{full && section !== null ? sections[section]?.heading : doc.title}</strong>
        <button type="button" className="wa-sheet-close" aria-label="Close" onClick={onClose}>&times;</button>
      </div>
      <div className="wa-sheet-body">
        {!full && (
          <>
            <div className="wa-doc-summary">{doc.summary}</div>
            <div className="wa-doc-line">{doc.acceptLine}</div>
            <button type="button" className="wa-sheet-link" onClick={openFull}>{doc.link ?? "Read the full text"}</button>
          </>
        )}
        {full && section === null && (
          <>
            {failed && <p>Could not load the document. Please try again.</p>}
            {!text && !failed && <p>Loading...</p>}
            {text && sections.map((sec, i) => (
              <button type="button" key={`${sec.heading}-${i}`} className="wa-sheet-sec" onClick={() => setSection(i)}>
                {sec.heading}
                <span aria-hidden="true">&rsaquo;</span>
              </button>
            ))}
          </>
        )}
        {full && section !== null && sections[section] && <LegalBody text={sections[section]!.body} compact />}
      </div>
      <div className="wa-sheet-foot">
        <label className="wa-doc-tick">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> I confirm I am 18 or over.
        </label>
        <div className="wa-doc-links">
          {others.map((b) => (
            <button type="button" key={b.id} className="wa-doc-other" disabled={working} onClick={() => choose(b)}>{b.title}</button>
          ))}
        </div>
        {accept && (
          <button type="button" className="wa-doc-accept" disabled={!adult || working} onClick={() => choose(accept)}>
            {working ? "Working..." : accept.title}
          </button>
        )}
      </div>
    </div>
  );
}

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
export function WhatsAppSim({ maxWidth = 340, variant = "phone", onClose, inline = false }: { maxWidth?: number; variant?: "phone" | "panel"; onClose?: () => void; inline?: boolean }) {
  // The page shows one live conversation (KO-RUL-26): an inline chat steps aside while the panel
  // is open, and a second tab shows a line until it takes the conversation over.
  const [panelOpen, setPanelOpen] = useState(false);
  const [elsewhere, setElsewhere] = useState(false);
  useEffect(() => {
    if (!inline) return;
    const onPanel = (e: Event) => {
      const d = (e as CustomEvent<string>).detail;
      if (d === "opened" || d === "closed") setPanelOpen(d === "opened");
    };
    window.addEventListener(CHAT_PANEL_EVENT, onPanel);
    return () => window.removeEventListener(CHAT_PANEL_EVENT, onPanel);
  }, [inline]);
  useEffect(() => {
    const owner = chatOwner();
    if (owner.mine) owner.claim();
    else setElsewhere(true);
    const t = setInterval(() => {
      const o = chatOwner();
      if (o.mine) o.beat();
      setElsewhere(!o.mine);
    }, 3000);
    return () => clearInterval(t);
  }, []);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState("");
  const [offline, setOffline] = useState(false);
  const [openList, setOpenList] = useState<number | null>(null);
  const [sheet, setSheet] = useState<number | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const instance = useRef(Math.random().toString(36));

  async function refresh(id: string) {
    try {
      const thread = await loadThread(id);
      setMsgs(thread.map((m) => {
        const time = clock(new Date(m.at));
        if (m.direction === "in") return { side: "out" as const, text: m.body, time };
        return m.message ? fromServer(m.message, time) : { side: "in" as const, text: m.body, time };
      }));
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
    setSheet(null);
    setMsgs((m) => [...m, { side: "out", text: shown ?? input.text ?? "", time: clock() }]);
    try {
      const replies = await sendChat(session, input);
      for (const r of replies) {
        setMsgs((cur) => [...cur, fromServer(r, clock())]);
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
  // A fixed-choice question is open: it is answered by tapping an option, not by typing.
  const choosing = !busy && lastIn >= 0 && lastIn === msgs.length - 1 && Boolean(msgs[lastIn]!.strict);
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
            {i === lastIn && !busy && m.doc && m.buttons && (
              <div className="wa-row wa-row-in">
                <button className="wa-reply" onClick={() => setSheet(i)}>{reviewLabel(m.doc)}</button>
              </div>
            )}
            {/* Quick replies only on the latest message, so old ones can't be tapped out of turn. */}
            {i === lastIn && !busy && !m.doc && m.buttons?.map((b) => (
              <div className="wa-row wa-row-in" key={b.id}>
                <button className="wa-reply" onClick={() => send({ replyId: b.id, text: b.title }, b.title)}>{b.title}</button>
              </div>
            ))}
            {i === lastIn && !busy && m.items && (
              <div className="wa-row wa-row-in">
                {openList === i || m.strict ? (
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
      {sheet !== null && sheet === lastIn && !busy && msgs[sheet]?.doc && msgs[sheet]?.buttons && (
        <AcceptancePanel
          doc={msgs[sheet]!.doc!}
          buttons={msgs[sheet]!.buttons!}
          onChoose={(b) => send({ replyId: b.id, text: b.title }, b.title)}
          onClose={() => setSheet(null)}
        />
      )}
      <form className="wa-input" onSubmit={(e) => { e.preventDefault(); if (!offline && !busy && !choosing && text.trim()) { void send({ text: text.trim() }); setText(""); } }}>
        <input className="wa-input-live" value={choosing ? "" : text} onChange={(e) => setText(e.target.value)} placeholder={offline ? "Chat unavailable" : choosing ? "Choose an option above" : "Message"} disabled={offline || choosing} aria-label="Message" maxLength={1000} />
        <button type="submit" className="wa-send" aria-label="Send" disabled={offline || busy || choosing}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20l18-8L3 4v6l12 2-12 2z" /></svg>
        </button>
      </form>
    </>
  );

  const notice = elsewhere ? (
    <div className="wa-elsewhere">
      <p>Your chat is open in another tab or window.</p>
      <button className="wa-reply" onClick={() => { chatOwner().claim(); setElsewhere(false); const id = chatSessionId(); setSession(id); void refresh(id); }}>Continue here</button>
    </div>
  ) : inline && panelOpen ? (
    <div className="wa-elsewhere">
      <p>Your chat is open.</p>
      <button className="wa-reply" onClick={() => window.dispatchEvent(new CustomEvent(CHAT_PANEL_EVENT, { detail: "open" }))}>Back to chat</button>
    </div>
  ) : null;

  if (variant === "panel") return <div className="chat-panel">{notice ?? chat}</div>;

  return (
    <div className="iphone" style={{ maxWidth }}>
      <div className="iphone-btn iphone-btn-silence" />
      <div className="iphone-btn iphone-btn-vol1" />
      <div className="iphone-btn iphone-btn-vol2" />
      <div className="iphone-btn iphone-btn-power" />
      <div className="iphone-screen">
        <div className="iphone-notch" />
        <div className="wa-status"><span>9:41</span><span className="wa-status-icons" /></div>
        {notice ?? chat}
      </div>
    </div>
  );
}
