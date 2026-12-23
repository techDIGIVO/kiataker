"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { LAGOS_LCDAS, LAGOS_LGAS, ACQUISITION_SOURCES } from "@kiataker/contracts";
import { apiGet, apiSend } from "@/lib/admin-api";
import { AdminShell, Section, Table, Td, Tag, Banner, Empty, statusTone } from "@/components/admin-ui";

interface Tenancy {
  id: string;
  tenant: string;
  tenantWhatsapp: string | null;
  tenantEmail: string | null;
  rentNaira: number | null;
  frequency: string | null;
  cautionFeeNaira: number | null;
  serviceChargeNaira: number | null;
  start: string | null;
  end: string | null;
  status: string;
}
interface Property {
  id: string;
  reference: string;
  address: string;
  type: string | null;
  use: string;
  unitUse: string | null;
  unit: string | null;
  building: string | null;
  occupancy: string | null;
  state: string;
  createdAt: string;
  notes: string[];
  mandates: { service: string | null; company: string; status: string; scope: Record<string, unknown> | null; from: string | null }[];
  tenancies: Tenancy[];
}
interface Acquisition { lga?: string; source?: string; place?: string | null; code?: string; at?: string; setBy?: string }
interface Landlord360 {
  id: string;
  displayName: string;
  status: string;
  channel: string;
  joinedAt: string;
  termsAcceptedAt: string | null;
  acceptances: { at: string; channel: string; ip: string | null; documents: { kind: string; version: number }[]; record: Record<string, unknown> | null }[];
  addressFiles?: { reference: string; address: string; basis: string | null; lga: string | null; lcda: string | null; details: Record<string, unknown> | null; buildings: { name: string; type: string }[] | null; units: string[]; createdAt: string }[];
  contacts: { channel: string; value: string | null; verified: boolean }[];
  profile: Record<string, unknown>;
  properties: Property[];
  conversations: { address: string; channel: string; messages: { direction: string; body: string; at: string }[] }[];
}

const LABELS: Record<string, string> = {
  fullName: "Full name",
  preferredName: "Likes to be called",
  residence: "Lives",
  country: "Country",
  city: "City",
  landlordType: "Owns as",
  companyName: "Company",
  represents: "Manages for",
  portfolioSize: "Portfolio",
  portfolioComplete: "All properties added",
  needs: "Wants help with",
  heardAbout: "How they found us",
  livesOutsideNigeria: "Lives outside Nigeria",
  cda: "Their CDA",
  acquisitionSelfReport: "How they first heard (their answer)",
  under18DeclaredAt: "Said they are under 18",
  serviceRequests: "Service requests",
  notes: "Notes",
  emailDeclined: "Declined to give email",
  handoffs: "Asked for a person",
};

function show(key: string, v: unknown): string {
  if (Array.isArray(v)) {
    if (key === "handoffs") return v.map((h) => `${new Date((h as { at: string }).at).toLocaleString("en-NG")}: ${(h as { reason: string }).reason}`).join("\n");
    if (key === "serviceRequests") return v.map((r) => { const x = r as { service: string; property: string; details: string }; return `${x.service === "property_management" ? "Property management" : x.service} at ${x.property}: ${x.details}`; }).join("\n");
    return v.join(", ");
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (key === "cda" && v && typeof v === "object") {
    const c = v as { member?: boolean; name?: string; roles?: string; visitRequested?: boolean; visitNotes?: string };
    if (c.member === false) return "Not in a CDA";
    return [c.name, c.roles && `role: ${c.roles}`, c.visitRequested === true ? "wants a team visit" : c.visitRequested === false ? "no visit for now" : null, c.visitNotes].filter(Boolean).join(", ");
  }
  if (key === "acquisitionSelfReport" && v && typeof v === "object") {
    const r = v as { source?: string; cdcName?: string; cdaName?: string; lgOrLcda?: string; skips?: number };
    return [r.source?.replace(/_/g, " ").toLowerCase(), r.cdcName && `CDC: ${r.cdcName}`, r.cdaName && `CDA: ${r.cdaName}`, r.lgOrLcda && `in ${r.lgOrLcda}`, !r.source && r.skips ? `skipped ${r.skips}x` : null].filter(Boolean).join(", ");
  }
  if (key === "residence") return v === "diaspora" ? "Abroad (diaspora)" : "In Nigeria";
  return String(v);
}

const BASIS_LABELS: Record<string, string> = {
  PB_01_INDIVIDUAL_RESIDENTIAL: "Individual Landlord",
  PB_11_CO_OWNED_JOINT: "Multiple Landlords",
  PB_05_FAMILY: "Family Landlord",
  PB_04_CORPORATE: "Corporate Landlord",
  PB_06_ESTATE_PORTFOLIO: "Estate portfolio",
  PB_07_PROPERTY_MANAGEMENT_COMPANY: "Management company",
  PB_08_AUTHORISED_REPRESENTATIVE: "Representative",
  PB_09_DEVELOPER_HOLDING: "Developer holding",
  PB_10_RELIGIOUS_CHARITABLE_INSTITUTIONAL: "Religious or charitable",
};
const DOC_NAMES: Record<string, string> = { TERMS_OF_USE: "Terms of Use", MANDATE: "Mandate", PRIVACY_NOTICE: "Privacy notice" };
const SERVICE_NAMES: Record<string, string> = { TENANCY_MANAGEMENT: "Realty Mandate (tenancy)", LETTING: "Realty Mandate (letting)", PROPERTY_MANAGEMENT: "Property management" };
const useLabel = (u: string) => (u === "MIXED_USE" ? "with shops or open space" : u === "COMMERCIAL" ? "business" : "homes");
const sourceLabel = (id?: string) => ACQUISITION_SOURCES.find((x) => x.id === id)?.label ?? id ?? "";

/** Where the team met this landlord: any LG or LCDA name (the list only suggests). */
function WhereWeMet({ id, current, onSaved }: { id: string; current: Acquisition | null; onSaved: (a: Acquisition) => void }) {
  const [lga, setLga] = useState(current?.lga ?? "");
  const [source, setSource] = useState(current?.source ?? "cda");
  const [place, setPlace] = useState(current?.place ?? "");
  const [note, setNote] = useState("");
  const save = async () => {
    setNote("");
    try {
      const r = await apiSend<{ acquisition: Acquisition }>("PUT", `/internal/landlords/${id}/acquisition`, { lga, source, place });
      onSaved(r.acquisition);
      setNote("Saved.");
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  const field = { height: 38, borderRadius: 8, border: "1px solid var(--k-border)", padding: "0 10px", fontSize: 14 };
  return (
    <Section title="Where we met them" subtitle={current?.code ? `Came in through field link ${current.code}.` : "The LG or LCDA, and the meeting, where the team met this landlord."}>
      <div style={{ display: "grid", gap: 10, padding: 16 }}>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>LG or LCDA
          <input list="lagos-lgas" value={lga} onChange={(e) => setLga(e.target.value)} placeholder="Type or pick, e.g. Ikosi-Isheri" style={field} />
        </label>
        <datalist id="lagos-lgas">{[...LAGOS_LGAS, ...LAGOS_LCDAS].map((x) => <option key={x} value={x} />)}</datalist>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>Met at
          <select value={source} onChange={(e) => setSource(e.target.value)} style={field}>
            {ACQUISITION_SOURCES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>CDA, venue or community (optional)
          <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="e.g. Ojodu Berger CDA" style={field} />
        </label>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="btn" style={{ height: 38, fontSize: 14, padding: "0 16px" }} onClick={save} disabled={!lga.trim()}>Save</button>
          {note && <span style={{ fontSize: 13, color: "var(--k-text-muted)" }}>{note}</span>}
        </div>
      </div>
    </Section>
  );
}

const naira = (n: number | null) => (n == null ? "None" : `₦${n.toLocaleString("en-NG")}`);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-NG", { dateStyle: "medium" }) : "?");

/** Landlord 360: everything the agent collected and everything on file, in one place. */
export default function Landlord360Page() {
  const { id } = useParams<{ id: string }>();
  const [l, setL] = useState<Landlord360 | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiGet<Landlord360>(`/internal/landlords/${id}`)
      .then(setL)
      .catch((err) => {
        if (["UNAUTHENTICATED", "FORBIDDEN"].includes((err as Error).message)) window.location.href = "/admin/login";
        else setError((err as Error).message);
      });
  }, [id]);

  const acquisition = (l?.profile.acquisition as Acquisition | undefined) ?? null;
  const details = l ? Object.entries(l.profile).filter(([k, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0) && k in LABELS) : [];

  return (
    <AdminShell
      active="landlords"
      title={l ? l.displayName : "Landlord"}
      subtitle={l ? `Came in by ${l.channel === "web" ? "the website chat" : "WhatsApp"} on ${new Date(l.joinedAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}. Terms of Use accepted ${l.termsAcceptedAt ? new Date(l.termsAcceptedAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : "not yet"}.${acquisition?.lga ? ` Met in ${acquisition.lga}${acquisition.source ? ` (${sourceLabel(acquisition.source)})` : ""}.` : ""}` : "Landlord 360"}
      actions={<a className="btn btn-outline" style={{ height: 42, fontSize: 14, padding: "0 16px" }} href="/admin/landlords">All landlords</a>}
    >
      {error && <Banner tone="warn">{error}</Banner>}
      {!l && !error && <Banner>Loading...</Banner>}
      {l && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
            <Section title="Contact">
              {l.contacts.length === 0 ? (
                <Empty>No contact details yet.</Empty>
              ) : (
                <Table head={["Channel", "Value", ""]}>
                  {l.contacts.map((c, i) => (
                    <tr key={i}>
                      <Td>{c.channel === "WHATSAPP" ? "WhatsApp" : c.channel === "EMAIL" ? "Email" : "Phone"}</Td>
                      <Td mono>{c.value ?? "(unreadable)"}</Td>
                      <Td><Tag tone={c.verified ? "ok" : "muted"}>{c.verified ? "Verified" : "As given"}</Tag></Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>
            <Section title="What they told us">
              {details.length === 0 ? (
                <Empty>Nothing recorded yet.</Empty>
              ) : (
                <Table head={["Detail", "Answer"]}>
                  {details.map(([k, v]) => (
                    <tr key={k}>
                      <Td>{LABELS[k]}</Td>
                      <Td><span style={{ whiteSpace: "pre-wrap" }}>{show(k, v)}</span></Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
            <WhereWeMet id={l.id} current={acquisition} onSaved={(a) => setL({ ...l, profile: { ...l.profile, acquisition: a } })} />
            <Section title="Agreements" subtitle="Each acceptance is recorded on its own. The Terms of Use never include a service Mandate.">
              {l.acceptances.length === 0 ? (
                <Empty>Nothing accepted yet.</Empty>
              ) : (
                <Table head={["Accepted", "Documents", "Channel"]}>
                  {l.acceptances.map((a, i) => (
                    <tr key={i}>
                      <Td>{new Date(a.at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</Td>
                      <Td>
                        {a.documents.map((d) => `${DOC_NAMES[d.kind] ?? d.kind} v${d.version}`).join(", ")}
                        {a.record ? (
                          <div style={{ fontSize: 12, color: "var(--k-text-muted)", marginTop: 4 }}>
                            Acceptance Record: {String(a.record.version ?? "")}, dated {String(a.record.dated ?? "")}, {String(a.record.address ?? "")}
                            {a.record.unit ? `, ${String(a.record.unit)}` : ""}
                            {Array.isArray(a.record.tenants) ? `, tenants: ${(a.record.tenants as string[]).join(", ")}` : ""}
                            {Array.isArray(a.record.otherLandlords) ? `, for: ${(a.record.otherLandlords as string[]).join(", ")}` : ""}
                          </div>
                        ) : null}
                      </Td>
                      <Td>{a.channel === "web" || a.channel === "WEBSITE_CHAT" ? "Website chat" : a.channel === "APP_CHAT" ? "Kiataker app" : a.channel === "whatsapp" || a.channel === "WHATSAPP" ? "WhatsApp" : a.channel}{a.ip ? <div style={{ fontSize: 11.5, color: "var(--k-text-muted)" }}>{a.ip}</div> : null}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>
          </div>

          {l.addressFiles && l.addressFiles.length > 0 && (
            <Section title={`Addresses (${l.addressFiles.length})`} subtitle="Each address is put on record when the Terms of Use are accepted. Its units are added when a tenancy is recorded or a tenant is sought.">
              <Table head={["Reference", "Address", "Basis", "Buildings", "Units", "Added"]}>
                {l.addressFiles.map((a) => {
                  const cda = (a.details?.cdaWithin ?? null) as { cda?: string; answer?: string } | null;
                  const assoc = (a.details?.estateAssociation ?? null) as { answer?: string; name?: string | null } | null;
                  return (
                    <tr key={a.reference}>
                      <Td mono>{a.reference}</Td>
                      <Td>
                        {a.address}
                        <div style={{ fontSize: 12, color: "var(--k-text-muted)" }}>{[a.lcda, a.lga].filter(Boolean).join(", ")}</div>
                        {cda ? <div style={{ fontSize: 12, color: "var(--k-text-muted)" }}>Within {cda.cda}: {cda.answer}</div> : null}
                        {assoc ? <div style={{ fontSize: 12, color: "var(--k-text-muted)" }}>Association: {assoc.name ?? assoc.answer}</div> : null}
                      </Td>
                      <Td>{BASIS_LABELS[a.basis ?? ""] ?? a.basis ?? "Individual Landlord"}</Td>
                      <Td>{(a.buildings ?? []).map((b) => b.name).join(", ") || "None yet"}</Td>
                      <Td>{a.units.length ? a.units.join(", ") : "No unit yet"}</Td>
                      <Td>{new Date(a.createdAt).toLocaleDateString("en-NG", { dateStyle: "medium" })}</Td>
                    </tr>
                  );
                })}
              </Table>
            </Section>
          )}

          <Section title={`Units (${l.properties.length})`} subtitle="Each rentable unit is its own Property File, added when a tenancy is recorded for it. Each tenancy and each letting has its own Realty Mandate (KIATAKER REALTY LTD).">
            {l.properties.length === 0 ? (
              <Empty>No properties yet.</Empty>
            ) : (
              <Table head={["Reference", "Address", "Type", "Use", "Occupancy", "Realty Mandate", "Created"]}>
                {l.properties.map((p) => (
                  <tr key={p.id}>
                    <Td mono>{p.reference}{p.building ? <div style={{ fontSize: 11.5, color: "var(--k-text-muted)" }}>in {p.building}</div> : null}</Td>
                    <Td>
                      {p.address}
                      {p.notes.map((n, i) => <div key={i} style={{ fontSize: 12.5, color: "var(--k-text-muted)", marginTop: 4 }}>{n}</div>)}
                    </Td>
                    <Td>{p.type ?? (p.unitUse ? p.unitUse.toLowerCase() : "Not given")}</Td>
                    <Td>{useLabel(p.use)}</Td>
                    <Td><Tag tone={p.occupancy === "Occupied" ? "ok" : "muted"}>{p.occupancy ?? "Not given"}</Tag></Td>
                    <Td>
                      {p.mandates.length === 0 && <span style={{ color: "var(--k-text-muted)" }}>None yet</span>}
                      {p.mandates.map((m, i) => (
                        <div key={i} style={{ marginTop: 4 }}>
                          <Tag tone={m.status === "ACTIVE" ? "ok" : "muted"}>{SERVICE_NAMES[m.service ?? ""] ?? m.service}</Tag>
                          <div style={{ fontSize: 11.5, color: "var(--k-text-muted)" }}>{m.company}, {m.status === "ACTIVE" ? `since ${day(m.from)}` : m.status.toLowerCase().replace("_", " ")}</div>
                        </div>
                      ))}
                    </Td>
                    <Td>{day(p.createdAt)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>

          <Section title="Tenancies" subtitle="Recorded as the landlord stated them. The tenant confirms separately.">
            {l.properties.every((p) => p.tenancies.length === 0) ? (
              <Empty>No tenancies recorded yet.</Empty>
            ) : (
              <Table head={["Property", "Tenant", "Rent", "Term", "Caution fee", "Service charge", "Status"]}>
                {l.properties.flatMap((p) =>
                  p.tenancies.map((t) => (
                    <tr key={t.id}>
                      <Td mono>{p.reference}</Td>
                      <Td>
                        {t.tenant}
                        <div style={{ fontSize: 12.5, color: "var(--k-text-muted)" }}>{[t.tenantWhatsapp, t.tenantEmail].filter(Boolean).join(" · ") || "No contact"}</div>
                      </Td>
                      <Td>{naira(t.rentNaira)} {t.frequency}</Td>
                      <Td>{day(t.start)} to {day(t.end)}</Td>
                      <Td>{naira(t.cautionFeeNaira)}</Td>
                      <Td>{naira(t.serviceChargeNaira)}</Td>
                      <Td><Tag tone={statusTone(t.status)}>{t.status}</Tag></Td>
                    </tr>
                  )),
                )}
              </Table>
            )}
          </Section>

          {l.conversations.map((c) => (
            <Section key={c.address} title={c.channel === "web" ? "Website chat" : `WhatsApp ${c.address}`} subtitle={`${c.messages.length} messages. Reply from the Support inbox.`}>
              {c.messages.length === 0 ? (
                <Empty>No messages.</Empty>
              ) : (
                <div style={{ display: "grid", gap: 8, padding: 16, maxHeight: 520, overflowY: "auto", background: "#efeae2" }}>
                  {c.messages.map((m, i) => (
                    <div key={i} style={{ display: "flex", justifyContent: m.direction === "in" ? "flex-start" : "flex-end" }}>
                      <div style={{ maxWidth: "75%", background: m.direction === "in" ? "#fff" : "#dcf8c6", borderRadius: 8, padding: "8px 11px", fontSize: 13.5, whiteSpace: "pre-wrap", boxShadow: "0 1px 1px rgba(0,0,0,.08)" }}>
                        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--k-text-muted)", marginBottom: 2 }}>{m.direction === "in" ? l.displayName : "Kiataker"} · {new Date(m.at).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" })}</div>
                        {m.body}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          ))}
        </>
      )}
    </AdminShell>
  );
}
