/**
 * Minimal XLSX reader: returns the first worksheet as rows of strings. Enough for
 * marketplace report exports (Amazon Ads console, Seller Central), which are flat
 * tables. Date-formatted cells are returned as YYYY-MM-DD.
 */
import { strFromU8, unzipSync } from "fflate";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e.toLowerCase()],
  );

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

/** Concatenated text of every <t> inside a fragment (rich text runs included). */
const textOf = (xml: string) => Array.from(xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g), (m) => decode(m[1])).join("");

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.toUpperCase().charCodeAt(0) - 64);
  return n - 1;
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

function dateStyles(stylesXml: string | undefined): Set<number> {
  const out = new Set<number>();
  if (!stylesXml) return out;
  const custom = new Map<number, string>();
  for (const m of stylesXml.matchAll(/<numFmt\s[^>]*>/g)) custom.set(Number(attr(m[0], "numFmtId")), decode(attr(m[0], "formatCode") ?? ""));
  const xfs = stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? "";
  let i = 0;
  for (const m of xfs.matchAll(/<xf\s[^>]*?\/?>/g)) {
    const id = Number(attr(m[0], "numFmtId") ?? 0);
    const code = (custom.get(id) ?? "").replace(/\[[^\]]*\]|"[^"]*"/g, "").toLowerCase();
    if (BUILTIN_DATE_FORMATS.has(id) || (/[dy]/.test(code) && !/^[#0.,%\s]*$/.test(code))) out.add(i);
    i++;
  }
  return out;
}

function serialToDate(serial: number): string {
  // Excel's day 0 is 1899-12-30 (accounting for the 1900 leap-year bug).
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86_400_000)).toISOString().slice(0, 10);
}

export function isXlsx(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function readXlsx(bytes: Uint8Array): string[][] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name.startsWith("xl/") });
  } catch {
    throw new Error("This file isn't a readable .xlsx workbook");
  }
  const read = (p: string) => (files[p] ? strFromU8(files[p]) : undefined);

  // First sheet in workbook order.
  let sheetPath = "xl/worksheets/sheet1.xml";
  const wb = read("xl/workbook.xml");
  const rels = read("xl/_rels/workbook.xml.rels");
  const firstSheet = wb?.match(/<sheet\s[^>]*>/)?.[0];
  const rid = firstSheet && (attr(firstSheet, "r:id") ?? attr(firstSheet, "id"));
  if (rid && rels) {
    const rel = Array.from(rels.matchAll(/<Relationship\s[^>]*>/g)).find((m) => attr(m[0], "Id") === rid)?.[0];
    const target = rel && attr(rel, "Target");
    if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  }
  const sheet = read(sheetPath) ?? Object.keys(files).filter((k) => k.startsWith("xl/worksheets/")).sort().map(read)[0];
  if (!sheet) throw new Error("The workbook has no worksheet");

  const shared = Array.from((read("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g), (m) => textOf(m[1]));
  const dates = dateStyles(read("xl/styles.xml"));

  const rows: string[][] = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = cm[1];
      const body = cm[2] ?? "";
      const ref = attr(head, "r");
      const idx = ref ? colIndex(ref) : row.length;
      const t = attr(head, "t");
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = "";
      if (t === "s") value = shared[Number(v)] ?? "";
      else if (t === "inlineStr") value = textOf(body);
      else if (t === "b") value = v === "1" ? "TRUE" : "FALSE";
      else if (v != null) {
        value = decode(v);
        const s = Number(attr(head, "s") ?? -1);
        if (t !== "str" && dates.has(s) && value !== "" && Number.isFinite(Number(value))) value = serialToDate(Number(value));
      }
      while (row.length < idx) row.push("");
      row[idx] = value;
    }
    if (row.some((c) => c !== "")) rows.push(row);
  }
  return rows;
}

/** Serialises rows as RFC 4180 CSV. */
export function toCsv(rows: string[][]): string {
  const q = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return rows.map((r) => r.map(q).join(",")).join("\n");
}

/** Text content of an uploaded report: XLSX is converted to CSV, everything else is read as UTF-8. */
export function reportText(bytes: Uint8Array): string {
  if (isXlsx(bytes)) return toCsv(readXlsx(bytes));
  return new TextDecoder("utf-8").decode(bytes);
}
