// CSV reading and writing with proper quote handling (RFC 4180 style).

export interface ParsedFeedbackRow {
  customerName: string;
  feedbackText: string;
  createdAt?: string;
  rating?: number;
}

/** Splits CSV text into rows of fields. Handles quoted fields with commas, doubled quotes and line breaks. */
export function parseCSVRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, ""); // strip UTF-8 BOM from Excel exports

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows
    .map((r) => r.map((f) => f.trim()))
    .filter((r) => r.some((f) => f !== ""));
}

const FEEDBACK_HEADERS = ["feedback", "review", "comment", "comments", "text", "message", "feedback text", "review text", "body"];
const NAME_HEADERS = ["customer", "customer name", "name", "user", "username", "author", "reviewer"];
const DATE_HEADERS = ["date", "created", "created at", "createdat", "timestamp", "submitted", "review date"];
const RATING_HEADERS = ["rating", "stars", "score"];

function findColumn(header: string[], names: string[]): number {
  return header.findIndex((h) => names.includes(h.toLowerCase().replace(/[_-]+/g, " ").trim()));
}

function toISODate(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  if (isNaN(d.getTime())) return undefined;
  return d.toISOString().slice(0, 10);
}

/**
 * Reads customer feedback from CSV text. Columns are matched by header name (any order).
 * Without a recognised header, a 1-column file is treated as feedback only and a 2+ column file as
 * name,feedback. Single-row files are supported.
 */
export function parseFeedbackCSV(text: string): ParsedFeedbackRow[] {
  const rows = parseCSVRows(text);
  if (rows.length === 0) return [];

  const header = rows[0];
  let fbCol = findColumn(header, FEEDBACK_HEADERS);
  let nameCol = findColumn(header, NAME_HEADERS);
  const dateCol = findColumn(header, DATE_HEADERS);
  const ratingCol = findColumn(header, RATING_HEADERS);
  const hasHeader = fbCol >= 0 || nameCol >= 0;
  const body = hasHeader ? rows.slice(1) : rows;

  if (fbCol < 0) {
    if (hasHeader) {
      // Header present but no feedback column name we know: use the longest-text column.
      const avgLen = header.map((_, c) => body.reduce((s, r) => s + (r[c]?.length || 0), 0));
      fbCol = avgLen.indexOf(Math.max(...avgLen));
    } else {
      fbCol = header.length >= 2 ? 1 : 0;
      nameCol = header.length >= 2 ? 0 : -1;
    }
  }

  const out: ParsedFeedbackRow[] = [];
  body.forEach((r, idx) => {
    const feedbackText = (r[fbCol] || "").trim();
    if (!feedbackText) return;
    const ratingRaw = ratingCol >= 0 ? Number(r[ratingCol]) : NaN;
    out.push({
      customerName: (nameCol >= 0 && r[nameCol]) || `Customer #${idx + 1}`,
      feedbackText,
      createdAt: dateCol >= 0 ? toISODate(r[dateCol]) : undefined,
      rating: Number.isFinite(ratingRaw) && ratingRaw >= 1 && ratingRaw <= 5 ? Math.round(ratingRaw) : undefined,
    });
  });
  return out;
}

/**
 * Makes a value safe for a CSV cell: quotes it, doubles inner quotes, and prefixes values that a
 * spreadsheet would run as a formula (=, +, -, @, tab, CR) with an apostrophe.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCSV(headers: string[], rows: unknown[][]): string {
  return [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n");
}
