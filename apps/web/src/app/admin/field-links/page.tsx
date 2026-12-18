"use client";

import { useEffect, useState } from "react";
import { ACQUISITION_SOURCES, LAGOS_LCDAS, LAGOS_LGAS } from "@kiataker/contracts";
import { apiGet, apiSend } from "@/lib/admin-api";
import { AdminShell, Section, Table, Td, Tag, Banner, Empty } from "@/components/admin-ui";

interface Link {
  id: string;
  code: string;
  lga: string;
  source: string;
  place: string | null;
  note: string | null;
  active: boolean;
  createdAt: string;
  landlords: number;
}
interface EventBrief { active: boolean; title: string; lga: string; cda?: string }
interface CdaContact {
  landlordId: string;
  name: string;
  phone: string | null;
  member: boolean | null;
  cda: string | null;
  roles: string | null;
  visitRequested: boolean | null;
  visitNotes: string | null;
  at: string;
}
interface Board {
  links: Link[];
  byLga: { lga: string; landlords: number }[];
  event: EventBrief;
  cdaContacts: CdaContact[];
}

const DEFAULT_EVENT = "CDC meeting, Ifako-Ijaiye LCDA";

interface Coverage { communities: string[]; addresses: { reference: string; address: string; lga: string | null; lcda: string | null; requestedAt: string }[] }

/** Get a tenant (KO-GT-02): which communities Kiataker gets tenants in, and placing waiting addresses. */
function CoverageCard() {
  const [cov, setCov] = useState<Coverage | null>(null);
  const [text, setText] = useState("");
  const [place, setPlace] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const load = async () => {
    const c = await apiGet<Coverage>("/internal/letting/coverage");
    setCov(c);
    setText(c.communities.join("\n"));
  };
  useEffect(() => {
    void load().catch((e) => setNote((e as Error).message));
  }, []);
  const save = async () => {
    try {
      await apiSend("PUT", "/internal/letting/coverage", { communities: text.split("\n").map((l) => l.trim()).filter(Boolean) });
      setNote("Saved.");
      await load();
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  const placeOne = async (reference: string) => {
    try {
      await apiSend("PUT", `/internal/addresses/${reference}/community`, { community: place[reference] ?? "" });
      setNote(`Placed ${reference}.`);
      await load();
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  const field = { borderRadius: 8, border: "1px solid var(--k-border)", padding: "8px 10px", fontSize: 14 };
  return (
    <Section title="Get a tenant: communities covered" subtitle="Kiana takes Letting Instructions only for an address placed in a covered community. One community per line, as written on the address placement. Kiana never names a community to a landlord.">
      <div style={{ display: "grid", gap: 10, padding: 16 }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} style={{ ...field, fontFamily: "inherit" }} placeholder={"Ijaiye Ojokoro CDA\nAgbado Oke-Odo Progressive CDA"} />
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button className="btn" style={{ height: 40, fontSize: 14 }} onClick={() => void save()}>Save coverage</button>
          {note && <span style={{ fontSize: 13, color: "var(--k-text-muted)" }}>{note}</span>}
        </div>
      </div>
      {cov && cov.addresses.length > 0 && (
        <Table head={["Address waiting to be placed", "LG / LCDA", "Community", ""]}>
          {cov.addresses.map((a) => (
            <tr key={a.reference}>
              <Td>{a.address}<div style={{ fontSize: 11.5, color: "var(--k-text-muted)" }}>{a.reference}</div></Td>
              <Td>{[a.lcda, a.lga].filter(Boolean).join(", ")}</Td>
              <Td><input value={place[a.reference] ?? ""} onChange={(e) => setPlace({ ...place, [a.reference]: e.target.value })} style={{ ...field, width: "100%" }} placeholder="Community name" /></Td>
              <Td><button className="btn btn-outline" style={{ height: 36, fontSize: 13 }} onClick={() => void placeOne(a.reference)}>Place</button></Td>
            </tr>
          ))}
        </Table>
      )}
    </Section>
  );
}

/** Today's event: while it is on, Kiana welcomes everyone who chats to it and asks about their CDA. */
function EventCard({ current, onSaved }: { current: EventBrief; onSaved: () => void }) {
  const [title, setTitle] = useState(current.title || DEFAULT_EVENT);
  const [lga, setLga] = useState(current.lga || "Ifako-Ijaiye");
  const [cda, setCda] = useState(current.cda ?? "");
  const [note, setNote] = useState("");
  const save = async (active: boolean) => {
    setNote("");
    try {
      await apiSend("PUT", "/internal/acquisition/event", { active, title, lga, cda });
      setNote(active ? "Event mode is on." : "Event mode is off.");
      onSaved();
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  const field = { height: 40, borderRadius: 8, border: "1px solid var(--k-border)", padding: "0 10px", fontSize: 14 };
  return (
    <Section
      title={current.active ? "Event mode: ON" : "Event mode"}
      subtitle="While it is on, adding a property asks one more question: whether the property is within the CDA named below, or, with no CDA named, whether it is in an estate or street association. Kiana never mentions the event. Everyone who chats while it is on is recorded internally as met here. Turn it off after the event."
    >
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, padding: 16, alignItems: "end" }}>
        <label style={{ display: "grid", gap: 4, fontSize: 13, gridColumn: "1 / -1" }}>The event (internal name, never shown to landlords)
          <input value={title} onChange={(e) => setTitle(e.target.value)} style={field} />
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>LG or LCDA
          <input list="lagos-places" value={lga} onChange={(e) => setLga(e.target.value)} style={field} />
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>CDA name (optional)
          <input value={cda} onChange={(e) => setCda(e.target.value)} placeholder="e.g. Ijaiye Ojokoro CDA" style={field} />
        </label>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn" style={{ height: 40, fontSize: 14 }} onClick={() => save(true)} disabled={!title.trim() || !lga.trim()}>{current.active ? "Update" : "Turn on"}</button>
          {current.active && <button className="btn btn-outline" style={{ height: 40, fontSize: 14 }} onClick={() => save(false)}>Turn off</button>}
          {note && <span style={{ fontSize: 13, color: "var(--k-text-muted)" }}>{note}</span>}
        </div>
      </div>
    </Section>
  );
}

const WHATSAPP_NUMBER = "2349065009370";
const sourceLabel = (id: string) => ACQUISITION_SOURCES.find((x) => x.id === id)?.label ?? id;

/** The public site for links: admin.kiataker.ng links point at www.kiataker.ng; locally, this host. */
function siteBase(): string {
  if (typeof window === "undefined") return "https://www.kiataker.ng";
  const { protocol, hostname, origin } = window.location;
  return hostname.startsWith("admin.") ? `${protocol}//www.${hostname.slice("admin.".length)}` : origin;
}

/**
 * Field links (PRD §3.2: acquisition is LG and LCDA, then CDC, then CDA). The team creates one per
 * place and meeting; a landlord who scans its QR code or opens its link starts a chat with Kiana
 * that is recorded against that LG or LCDA.
 */
export default function FieldLinksPage() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [lga, setLga] = useState("");
  const [source, setSource] = useState("cda");
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState("");

  const load = () =>
    apiGet<Board>("/internal/acquisition/links")
      .then(setBoard)
      .catch((err) => {
        if (["UNAUTHENTICATED", "FORBIDDEN"].includes((err as Error).message)) window.location.href = "/admin/login";
        else setError((err as Error).message);
      });
  useEffect(() => {
    void load();
  }, []);

  const create = async () => {
    setError("");
    try {
      const r = await apiSend<{ code: string }>("POST", "/internal/acquisition/links", { lga, source, place, note });
      setLga("");
      setPlace("");
      setNote("");
      setShown(r.code);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toggle = async (l: Link) => {
    await apiSend("PUT", `/internal/acquisition/links/${l.id}`, { active: !l.active });
    await load();
  };

  const chatUrl = (code: string) => `${siteBase()}/?via=${code}#chat`;
  const waUrl = (code: string) => `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hello Kiataker 👋 (ref: ${code})`)}`;
  const qr = (url: string) => `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(url)}`;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
    } catch {
      setCopied("");
    }
  };

  const field = { height: 40, borderRadius: 8, border: "1px solid var(--k-border)", padding: "0 10px", fontSize: 14 };

  return (
    <AdminShell active="field-links" title="Field links" subtitle="Track landlords by the LG or LCDA where the team meets them. Create a link for each meeting; anyone who scans its QR code chats with Kiana and is recorded against that place.">
      {error && <Banner tone="warn">{error}</Banner>}

      <Section title="New field link">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, padding: 16, alignItems: "end" }}>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>LG or LCDA
            <input list="lagos-places" value={lga} onChange={(e) => setLga(e.target.value)} placeholder="Type or pick, e.g. Ojodu" style={field} />
          </label>
          <datalist id="lagos-places">{[...LAGOS_LGAS, ...LAGOS_LCDAS].map((x) => <option key={x} value={x} />)}</datalist>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>Meeting
            <select value={source} onChange={(e) => setSource(e.target.value)} style={field}>
              {ACQUISITION_SOURCES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>CDA, venue or community (optional)
            <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="e.g. Berger Estate CDA" style={field} />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>Note (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Monthly meeting, Dec" style={field} />
          </label>
          <button className="btn" style={{ height: 40, fontSize: 14 }} onClick={create} disabled={!lga.trim()}>Create link</button>
        </div>
      </Section>

      {shown && (
        <Section title={`Link ${shown}`} subtitle="Print the QR code or share the link. Until WhatsApp is live, use the website chat link.">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 24, padding: 16, alignItems: "center" }}>
            <img src={qr(chatUrl(shown))} alt={`QR code for field link ${shown}`} width={220} height={220} style={{ borderRadius: 8, border: "1px solid var(--k-border)" }} />
            <div style={{ display: "grid", gap: 10, minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13, color: "var(--k-text-muted)" }}>Website chat (works now)</div>
              <code style={{ wordBreak: "break-all", fontSize: 13 }}>{chatUrl(shown)}</code>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn btn-outline" style={{ height: 36, fontSize: 13, padding: "0 14px" }} onClick={() => copy(chatUrl(shown))}>{copied === chatUrl(shown) ? "Copied" : "Copy link"}</button>
                <a className="btn btn-outline" style={{ height: 36, fontSize: 13, padding: "0 14px" }} href={qr(chatUrl(shown))} target="_blank" rel="noreferrer">Open QR to print</a>
              </div>
              <div style={{ fontSize: 13, color: "var(--k-text-muted)", marginTop: 8 }}>WhatsApp (once the number is live)</div>
              <code style={{ wordBreak: "break-all", fontSize: 13 }}>{waUrl(shown)}</code>
            </div>
          </div>
        </Section>
      )}

      {board && <EventCard key={`${board.event.active}-${board.event.title}`} current={board.event} onSaved={() => void load()} />}

      {board && (
        <Section title={`CDA answers (${board.cdaContacts.length})`} subtitle="What people told Kiana about their CDA. Visit requests first to follow up.">
          {board.cdaContacts.length === 0 ? (
            <Empty>No CDA answers yet.</Empty>
          ) : (
            <Table head={["Name", "Phone", "CDA", "Role", "Visit?", "Notes", "When"]}>
              {[...board.cdaContacts].sort((a, b) => Number(Boolean(b.visitRequested)) - Number(Boolean(a.visitRequested))).map((c) => (
                <tr key={c.landlordId}>
                  <Td><a href={`/admin/landlords/${c.landlordId}`} style={{ fontWeight: 600 }}>{c.name}</a></Td>
                  <Td mono>{c.phone ?? "On WhatsApp"}</Td>
                  <Td>{c.member === false ? "Not in a CDA" : c.cda ?? "Not given"}</Td>
                  <Td>{c.roles ?? "Not given"}</Td>
                  <Td><Tag tone={c.visitRequested ? "ok" : "muted"}>{c.visitRequested ? "Yes, visit" : c.visitRequested === false ? "No" : "Not asked"}</Tag></Td>
                  <Td>{c.visitNotes ?? ""}</Td>
                  <Td>{new Date(c.at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}

      <CoverageCard />

      {!board && !error && <Banner>Loading field links...</Banner>}
      {board && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
          <Section title={`Field links (${board.links.length})`}>
            {board.links.length === 0 ? (
              <Empty>No field links yet. Create one for the next CDC or CDA meeting.</Empty>
            ) : (
              <Table head={["Code", "LG / LCDA", "Meeting", "Landlords", "Status", ""]}>
                {board.links.map((l) => (
                  <tr key={l.id}>
                    <Td mono>{l.code}</Td>
                    <Td>
                      {l.lga}
                      {(l.place || l.note) && <div style={{ fontSize: 12, color: "var(--k-text-muted)" }}>{[l.place, l.note].filter(Boolean).join(" · ")}</div>}
                    </Td>
                    <Td>{sourceLabel(l.source)}</Td>
                    <Td>{l.landlords}</Td>
                    <Td><Tag tone={l.active ? "ok" : "muted"}>{l.active ? "Active" : "Off"}</Tag></Td>
                    <Td>
                      <div style={{ display: "flex", gap: 10, whiteSpace: "nowrap" }}>
                        <button style={{ background: "none", border: "none", color: "var(--k-green-primary)", fontWeight: 600, cursor: "pointer", padding: 0 }} onClick={() => setShown(l.code)}>QR and link</button>
                        <button style={{ background: "none", border: "none", color: "var(--k-text-muted)", cursor: "pointer", padding: 0 }} onClick={() => toggle(l)}>{l.active ? "Turn off" : "Turn on"}</button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
          <Section title="Landlords by LG / LCDA" subtitle="From field links and what staff recorded on each landlord.">
            {board.byLga.length === 0 ? (
              <Empty>None recorded yet.</Empty>
            ) : (
              <Table head={["LG / LCDA", "Landlords"]}>
                {board.byLga.map((x) => (
                  <tr key={x.lga}>
                    <Td><a href={`/admin/landlords`} style={{ fontWeight: 600 }}>{x.lga}</a></Td>
                    <Td>{x.landlords}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </div>
      )}
    </AdminShell>
  );
}
