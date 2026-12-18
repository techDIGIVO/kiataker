/** Money + date formatting for the UI. Amounts from the API are integer kobo as strings. */

function nairaBigint(kobo: string | number | bigint): bigint {
  try {
    if (typeof kobo === "bigint") return kobo / 100n;
    if (typeof kobo === "number") return BigInt(Math.round(kobo)) / 100n;
    return BigInt(kobo || "0") / 100n;
  } catch {
    return 0n;
  }
}

/** Full naira with thousands separators, e.g. "₦2,850,000". */
export function fmtNaira(kobo: string | number | bigint): string {
  const naira = nairaBigint(kobo).toString();
  return "₦" + naira.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Compact naira for stat tiles, e.g. "₦2.85m", "₦450k". */
export function fmtNairaShort(kobo: string | number | bigint): string {
  const n = Number(nairaBigint(kobo));
  if (n >= 1_000_000) return "₦" + trim(n / 1_000_000) + "m";
  if (n >= 1_000) return "₦" + trim(n / 1_000) + "k";
  return "₦" + n.toString();
}

function trim(n: number): string {
  return Number(n.toFixed(n < 10 ? 2 : 1)).toString();
}

/** "annual" -> "/yr", "monthly" -> "/mo". */
export function fmtFrequency(frequency: string | null): string {
  if (!frequency) return "";
  const f = frequency.toLowerCase();
  if (f.startsWith("ann") || f.startsWith("year")) return "/yr";
  if (f.startsWith("month")) return "/mo";
  if (f.startsWith("quarter")) return "/qtr";
  return `/${f}`;
}

/** "14 Jan 2027". */
export function fmtDate(iso: string | null): string {
  if (!iso) return "–";
  try {
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "–";
  }
}

/** Human label for a record status enum (e.g. TENANT_CONFIRMED -> "Tenant confirmed"). */
export function humanStatus(status: string): string {
  const s = status.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
