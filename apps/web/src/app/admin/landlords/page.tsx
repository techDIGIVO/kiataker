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
  joinedAt: string;
}

/** Every landlord, newest first, with where they came in. Opens the Landlord 360. */
export default function LandlordsBoard() {
  const [rows, setRows] = useState<Landlord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiGet<Landlord[]>("/internal/landlords")
      .then((r) => { setRows(r); setLoading(false); })
      .catch((err) => {
        if (["UNAUTHENTICATED", "FORBIDDEN"].includes((err as Error).message)) window.location.href = "/admin/login";
        else { setError((err as Error).message); setLoading(false); }
      });
  }, []);

  return (
    <AdminShell active="landlords" title="Landlords" subtitle="Everyone who has started with Kiataker on WhatsApp or the website chat, newest first. Open a landlord to see what they told the agent.">
      {error && <Banner tone="warn">{error}</Banner>}
      {loading ? (
        <Banner>Loading landlords...</Banner>
      ) : (
        <Section title={`Landlords (${rows.length})`}>
          {rows.length === 0 ? (
            <Empty>No landlords yet. They appear here as soon as they give the agent their first detail.</Empty>
          ) : (
            <Table head={["Landlord", "Came in by", "Joined", "Status", "Properties", "Tenancies"]}>
              {rows.map((l) => (
                <tr key={l.id}>
                  <Td><a href={`/admin/landlords/${l.id}`} style={{ fontWeight: 600 }}>{l.displayName}</a></Td>
                  <Td><Tag tone="muted">{l.channel === "web" ? "Website chat" : "WhatsApp"}</Tag></Td>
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
