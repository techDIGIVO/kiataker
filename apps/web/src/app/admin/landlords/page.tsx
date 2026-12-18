"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/admin-api";
import { AdminShell, Section, Table, Td, Tag, Banner, Empty, statusTone } from "@/components/admin-ui";

interface Landlord {
  id: string;
  displayName: string;
  status: string;
  properties: number;
  tenancies: number;
  channel: string;
  lga: string | null;
  place: string | null;
  heardAbout: string | null;
  joinedAt: string;
}

/** Every landlord, newest first, with where they came in. Opens the Landlord 360. */
export default function LandlordsBoard() {
  const [rows, setRows] = useState<Landlord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [lga, setLga] = useState("");

  useEffect(() => {
    apiGet<Landlord[]>("/internal/landlords")
      .then((r) => { setRows(r); setLoading(false); })
      .catch((err) => {
        if (["UNAUTHENTICATED", "FORBIDDEN"].includes((err as Error).message)) window.location.href = "/admin/login";
        else { setError((err as Error).message); setLoading(false); }
      });
  }, []);

  const lgas = [...new Set(rows.map((r) => r.lga).filter((x): x is string => Boolean(x)))].sort();
  const shown = lga === "" ? rows : lga === "-" ? rows.filter((r) => !r.lga) : rows.filter((r) => r.lga === lga);

  return (
    <AdminShell active="landlords" title="Landlords" subtitle="Everyone who has started with Kiataker on WhatsApp or the website chat, newest first. Open a landlord to see what they told the agent.">
      {error && <Banner tone="warn">{error}</Banner>}
      {loading ? (
        <Banner>Loading landlords...</Banner>
      ) : (
        <Section title={`Landlords (${shown.length})`}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13.5, marginBottom: 14 }}>
            LG / LCDA
            <select value={lga} onChange={(e) => setLga(e.target.value)} style={{ height: 34, borderRadius: 8, border: "1px solid var(--k-border)", padding: "0 10px" }}>
              <option value="">All</option>
              {lgas.map((x) => <option key={x} value={x}>{x} ({rows.filter((r) => r.lga === x).length})</option>)}
              <option value="-">Not recorded</option>
            </select>
          </label>
          {shown.length === 0 ? (
            <Empty>No landlords here yet. They appear as soon as they give the agent their first detail.</Empty>
          ) : (
            <Table head={["Landlord", "Came in by", "LG / LCDA", "How they found us", "Joined", "Status", "Properties", "Tenancies"]}>
              {shown.map((l) => (
                <tr key={l.id}>
                  <Td><a href={`/admin/landlords/${l.id}`} style={{ fontWeight: 600 }}>{l.displayName}</a></Td>
                  <Td><Tag tone="muted">{l.channel === "web" ? "Website chat" : l.channel === "concierge" ? "Staff" : "WhatsApp"}</Tag></Td>
                  <Td>{l.lga ?? "Not recorded"}{l.place && <div style={{ fontSize: 12, color: "var(--k-text-muted)" }}>{l.place}</div>}</Td>
                  <Td>{l.heardAbout ?? (l.lga ? "Field link" : "Not asked yet")}</Td>
                  <Td>{new Date(l.joinedAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</Td>
                  <Td><Tag tone={statusTone(l.status)}>{l.status}</Tag></Td>
                  <Td>{l.properties}</Td>
                  <Td>{l.tenancies}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}
    </AdminShell>
  );
}
