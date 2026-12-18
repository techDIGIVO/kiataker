"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/admin-api";
import { AdminShell, StatCard, Section, Table, Td, Tag, Banner, Empty } from "@/components/admin-ui";

interface Row {
  id: string;
  reference: string;
  address: string;
  type: string | null;
  category: string;
  use: string;
  unit: string | null;
  building: { reference: string; address: string } | null;
  occupancy: string | null;
  landlord: { id: string; name: string } | null;
  tenant: string | null;
  createdAt: string;
}

const KINDS: { key: string; label: string }[] = [
  { key: "Flat", label: "Flats" },
  { key: "Duplex", label: "Duplexes" },
  { key: "Bungalow", label: "Bungalows" },
  { key: "Terrace", label: "Terraces" },
  { key: "House", label: "Houses" },
  { key: "Room", label: "Rooms" },
  { key: "Short-let", label: "Short-lets" },
  { key: "Shop", label: "Shops" },
  { key: "Office", label: "Offices" },
  { key: "Warehouse", label: "Warehouses" },
  { key: "Other", label: "Other" },
];

/** Every property on Kiataker, by kind. Multi-unit buildings have their own sub-tab. */
export default function PropertiesBoard() {
  const [rows, setRows] = useState<Row[]>([]);
  const [tab, setTab] = useState("All");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiGet<Row[]>("/internal/board/properties")
      .then((r) => { setRows(r); setLoading(false); })
      .catch((err) => {
        if (["UNAUTHENTICATED", "FORBIDDEN"].includes((err as Error).message)) window.location.href = "/admin/login";
        else { setError((err as Error).message); setLoading(false); }
      });
  }, []);

  const count = (k: string) => rows.filter((r) => r.category === k).length;
  const shown = tab === "All" ? rows : rows.filter((r) => r.category === tab);
  const occupied = rows.filter((r) => r.occupancy === "Occupied").length;
  const tabStyle = (active: boolean) => ({
    height: 34, padding: "0 14px", borderRadius: 999, fontSize: 13.5, fontWeight: 600, cursor: "pointer",
    border: `1px solid ${active ? "var(--k-green-primary)" : "var(--k-border)"}`,
    background: active ? "var(--k-green-primary)" : "#fff", color: active ? "#fff" : "var(--k-text-secondary)",
  });

  return (
    <AdminShell active="properties" title="Properties" subtitle="Every property on Kiataker, from WhatsApp, the website chat or concierge onboarding. Each rentable unit is its own Property File.">
      {error && <Banner tone="warn">{error}</Banner>}
      {loading ? (
        <Banner>Loading properties...</Banner>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 16, marginBottom: 22 }}>
            <StatCard label="Properties" value={rows.length} />
            <StatCard label="Occupied" value={occupied} />
            <StatCard label="Vacant or not stated" value={rows.length - occupied} />
            <StatCard label="In multi-unit buildings" value={rows.filter((r) => r.building).length} />
          </div>

          <div role="tablist" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
            <button role="tab" aria-selected={tab === "All"} style={tabStyle(tab === "All")} onClick={() => setTab("All")}>All ({rows.length})</button>
            {KINDS.filter((k) => count(k.key) > 0 || k.key === "Flat" || k.key === "Duplex").map((k) => (
              <button key={k.key} role="tab" aria-selected={tab === k.key} style={tabStyle(tab === k.key)} onClick={() => setTab(k.key)}>
                {k.label} ({count(k.key)})
              </button>
            ))}
            <a href="/admin/buildings" style={{ ...tabStyle(false), display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Buildings (multi-unit) →</a>
          </div>

          <Section title={tab === "All" ? "All properties" : KINDS.find((k) => k.key === tab)?.label ?? tab}>
            {shown.length === 0 ? (
              <Empty>No properties here yet.</Empty>
            ) : (
              <Table head={["Address", "Type", "Landlord", "Occupancy", "Tenant", "Added"]}>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <Td>
                      {r.address}
                      {r.building && <div style={{ fontSize: 12, color: "var(--k-text-muted)" }}>In building {r.building.address}</div>}
                      <div style={{ fontSize: 11.5, color: "var(--k-text-muted)", fontFamily: "var(--k-font-mono)" }}>{r.reference}</div>
                    </Td>
                    <Td>{r.type ?? "Not given"}<div style={{ fontSize: 12, color: "var(--k-text-muted)" }}>{r.use === "MIXED_USE" ? "with shops or open space" : r.use === "COMMERCIAL" ? "business" : "homes"}</div></Td>
                    <Td>{r.landlord ? <a href={`/admin/landlords/${r.landlord.id}`} style={{ fontWeight: 600 }}>{r.landlord.name}</a> : "None"}</Td>
                    <Td><Tag tone={r.occupancy === "Occupied" ? "ok" : "muted"}>{r.occupancy ?? "Not stated"}</Tag></Td>
                    <Td>{r.tenant ?? "None recorded"}</Td>
                    <Td>{new Date(r.createdAt).toLocaleDateString("en-NG", { dateStyle: "medium" })}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </>
      )}
    </AdminShell>
  );
}
