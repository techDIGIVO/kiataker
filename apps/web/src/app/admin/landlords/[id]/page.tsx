"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { apiGet } from "@/lib/admin-api";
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
  tenancies: Tenancy[];
}
interface Landlord360 {
  id: string;
  displayName: string;
  status: string;
  channel: string;
  joinedAt: string;
  termsAcceptedAt: string | null;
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
  heardAbout: "Heard about us",
  notes: "Notes",
  emailDeclined: "Declined to give email",
  handoffs: "Asked for a person",
};

function show(key: string, v: unknown): string {
  if (Array.isArray(v)) {
    if (key === "handoffs") return v.map((h) => `${new Date((h as { at: string }).at).toLocaleString("en-NG")}: ${(h as { reason: string }).reason}`).join("\n");
    return v.join(", ");
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (key === "residence") return v === "diaspora" ? "Abroad (diaspora)" : "In Nigeria";
  return String(v);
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

  const details = l ? Object.entries(l.profile).filter(([k, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0) && k in LABELS) : [];

  return (
    <AdminShell
      active="landlords"
      title={l ? l.displayName : "Landlord"}
      subtitle={l ? `Came in by ${l.channel === "web" ? "the website chat" : "WhatsApp"} on ${new Date(l.joinedAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}. Terms and Mandate accepted ${l.termsAcceptedAt ? new Date(l.termsAcceptedAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : "not yet"}.` : "Landlord 360"}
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

          <Section title={`Properties (${l.properties.length})`} subtitle="Each rentable unit is its own Property File. Management started when it was created.">
            {l.properties.length === 0 ? (
              <Empty>No properties yet.</Empty>
            ) : (
              <Table head={["Reference", "Address", "Type", "Use", "Occupancy", "Created"]}>
                {l.properties.map((p) => (
                  <tr key={p.id}>
                    <Td mono>{p.reference}{p.building ? <div style={{ fontSize: 11.5, color: "var(--k-text-muted)" }}>in {p.building}</div> : null}</Td>
                    <Td>
                      {p.address}
                      {p.notes.map((n, i) => <div key={i} style={{ fontSize: 12.5, color: "var(--k-text-muted)", marginTop: 4 }}>{n}</div>)}
                    </Td>
                    <Td>{p.type ?? (p.unitUse ? p.unitUse.toLowerCase() : "Not given")}</Td>
                    <Td>{p.use.replace("_", " ").toLowerCase()}</Td>
                    <Td><Tag tone={p.occupancy === "Occupied" ? "ok" : "muted"}>{p.occupancy ?? "Not given"}</Tag></Td>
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
