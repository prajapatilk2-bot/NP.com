import { ShippingZoneType } from "@nutropact/database";

/** One parsed CSV row, ready to upsert by name. Money in integer paise. */
export interface ZoneRow {
  name: string;
  zoneType: ShippingZoneType;
  pincodes: string[];
  states: string[];
  standardChargePaise: number | null;
  expressChargePaise: number | null;
  freeAbovePaise: number | null;
  etaText: string | null;
  expressEtaText: string | null;
  codAvailable: boolean;
  maxDeliveryDays: number;
  priority: number;
}

export interface ZoneCsvResult { rows: ZoneRow[]; errors: Array<{ line: number; message: string }> }

const COLUMNS = ["name", "zone_type", "pincodes", "states", "standard_charge", "express_charge", "free_above", "eta", "express_eta", "cod", "max_delivery_days", "priority"] as const;
const MAX_PINCODES_PER_ZONE = 20_000;

/** RFC-4180-ish: commas, double-quoted fields with "" escapes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = []; let field = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) out.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) out.push(row);
  return out;
}

function rupeesToPaise(v: string, label: string): number | null {
  const t = v.trim().replace(/[₹,\s]/g, "");
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) throw new Error(`${label} must be a rupee amount like 49 or 49.50`);
  return Math.round(Number(t) * 100);
}

function expandPincodes(v: string): string[] {
  const out = new Set<string>();
  for (const tok of v.split(/[;\s|]+/).map((x) => x.trim()).filter(Boolean)) {
    const range = /^(\d{6})-(\d{6})$/.exec(tok);
    if (range) {
      const from = Number(range[1]); const to = Number(range[2]);
      if (from > to) throw new Error(`pincode range ${tok} is reversed`);
      if (to - from + 1 > MAX_PINCODES_PER_ZONE) throw new Error(`pincode range ${tok} is too large (max ${MAX_PINCODES_PER_ZONE})`);
      for (let p = from; p <= to; p++) out.add(String(p).padStart(6, "0"));
    } else if (/^\d{6}$/.test(tok)) out.add(tok);
    else throw new Error(`"${tok}" is not a 6-digit pincode or range`);
  }
  if (out.size > MAX_PINCODES_PER_ZONE) throw new Error(`a zone can list at most ${MAX_PINCODES_PER_ZONE} pincodes`);
  return [...out];
}

/** Validates every row and reports each problem with its line number; valid rows are returned even when others fail. */
export function parseZoneCsv(text: string): ZoneCsvResult {
  const table = parseCsv(text.replace(/^\uFEFF/, ""));
  const errors: ZoneCsvResult["errors"] = []; const rows: ZoneRow[] = [];
  if (!table.length) return { rows, errors: [{ line: 1, message: "The file is empty" }] };
  const header = table[0]!.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const missing = ["name", "pincodes", "states"].filter((c) => !header.includes(c));
  if (missing.length === 2 && missing.includes("pincodes")) return { rows, errors: [{ line: 1, message: `Header must include name and pincodes and/or states. Columns: ${COLUMNS.join(",")}` }] };
  if (!header.includes("name")) return { rows, errors: [{ line: 1, message: `Header must include a name column. Columns: ${COLUMNS.join(",")}` }] };
  const col = (r: string[], c: (typeof COLUMNS)[number]) => { const i = header.indexOf(c); return i >= 0 ? (r[i] ?? "").trim() : ""; };
  const seen = new Set<string>();

  table.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    try {
      const name = col(r, "name");
      if (!name) throw new Error("name is required");
      if (name.length > 80) throw new Error("name is longer than 80 characters");
      if (seen.has(name.toLowerCase())) throw new Error(`"${name}" appears more than once`);
      seen.add(name.toLowerCase());
      const typeRaw = (col(r, "zone_type") || "REST").toUpperCase();
      if (!(typeRaw in ShippingZoneType)) throw new Error(`zone_type must be one of ${Object.keys(ShippingZoneType).join(", ")}`);
      const pincodes = expandPincodes(col(r, "pincodes"));
      const states = col(r, "states").split(/[;|]+/).map((s) => s.trim()).filter(Boolean);
      if (!pincodes.length && !states.length) throw new Error("give pincodes and/or states");
      const codRaw = col(r, "cod").toLowerCase();
      if (codRaw && !["yes", "no", "true", "false", "y", "n", "1", "0"].includes(codRaw)) throw new Error("cod must be yes or no");
      const days = col(r, "max_delivery_days") ? Number(col(r, "max_delivery_days")) : 7;
      if (!Number.isInteger(days) || days < 1 || days > 60) throw new Error("max_delivery_days must be a whole number 1-60");
      const priority = col(r, "priority") ? Number(col(r, "priority")) : 0;
      if (!Number.isInteger(priority) || priority < 0 || priority > 1000) throw new Error("priority must be a whole number 0-1000");
      rows.push({
        name, zoneType: typeRaw as ShippingZoneType, pincodes, states,
        standardChargePaise: rupeesToPaise(col(r, "standard_charge"), "standard_charge"),
        expressChargePaise: rupeesToPaise(col(r, "express_charge"), "express_charge"),
        freeAbovePaise: rupeesToPaise(col(r, "free_above"), "free_above"),
        etaText: col(r, "eta").slice(0, 80) || null, expressEtaText: col(r, "express_eta").slice(0, 80) || null,
        codAvailable: !["no", "false", "n", "0"].includes(codRaw), maxDeliveryDays: days, priority,
      });
    } catch (e) {
      errors.push({ line, message: (e as Error).message });
    }
  });
  return { rows, errors };
}
