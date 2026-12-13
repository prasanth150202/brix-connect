import "server-only";
import { z } from "zod";
import { ContactError, saveContact, type ContactInput } from "./contacts";

export const MAX_IMPORT_ROWS = 2000;

/** Parse CSV text (comma, semicolon or tab separated; quoted cells may hold delimiters, quotes and newlines). */
export function parseCsv(input: string): { header: string[]; rows: string[][] } {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [",", ";", "\t"].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ",");

  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== "")) records.push(row.map((c) => c.trim()));
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\n") endRow();
    else if (ch !== "\r") cell += ch;
  }
  if (cell !== "" || row.length) endRow();
  const [header = [], ...rows] = records;
  return { header, rows };
}

export type ImportResult = {
  created: number;
  updated: number;
  skipped: number;
  /** `line` counts the header as line 1. */
  errors: { line: number; message: string }[];
};

const MAX_ERRORS = 20;

const NAME_COLUMNS = ["name", "full_name", "fullname"];
const PHONE_COLUMNS = ["phone", "mobile", "phone_number", "whatsapp"];
const ID_COLUMNS = ["id", "channel_user_id", "user_id", "username"];
const TAG_COLUMNS = ["tags", "tag"];

/**
 * Create or update contacts from CSV text. Columns: name, phone, email, tags (split on ; or |),
 * id (for channels other than WhatsApp); every other column becomes a custom field.
 * Bad rows are skipped and reported; the plan's contact limit stops the run.
 */
export async function importContacts(
  workspace: Parameters<typeof saveContact>[0],
  opts: { text: string; channel: ContactInput["channel"]; tags?: string[] },
): Promise<ImportResult> {
  const { header, rows } = parseCsv(opts.text);
  if (rows.length === 0) throw new Error("The file has no rows below the header.");
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Import up to ${MAX_IMPORT_ROWS.toLocaleString("en")} contacts at a time. This file has ${rows.length.toLocaleString("en")}.`);

  const lower = header.map((h) => h.toLowerCase());
  const find = (names: string[]) => lower.findIndex((h) => names.includes(h));
  const nameCol = find(NAME_COLUMNS);
  const phoneCol = find(PHONE_COLUMNS);
  const idCol = find(ID_COLUMNS);
  const emailCol = find(["email", "e-mail"]);
  const tagCol = find(TAG_COLUMNS);
  const whatsapp = opts.channel === "whatsapp";
  if (whatsapp && phoneCol < 0) throw new Error("Add a “phone” column with numbers in international format, e.g. +919876543210.");
  if (!whatsapp && idCol < 0) throw new Error(`Add an “id” column with each contact's ${opts.channel} id.`);

  const known = new Set([nameCol, phoneCol, idCol, emailCol, tagCol]);
  const result: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };
  const skip = (line: number, message: string) => {
    result.skipped++;
    if (result.errors.length < MAX_ERRORS) result.errors.push({ line, message });
  };

  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i];
    const line = i + 2;
    const cell = (c: number) => (c >= 0 ? (cells[c] ?? "").trim() : "");

    const externalId = whatsapp ? cell(phoneCol).replace(/\D/g, "") : cell(idCol);
    if (!externalId) {
      skip(line, whatsapp ? "No phone number." : "No id.");
      continue;
    }
    if (whatsapp && !/^\d{7,15}$/.test(externalId)) {
      skip(line, `“${cell(phoneCol)}” isn't a phone number in international format.`);
      continue;
    }
    const email = cell(emailCol);
    if (email && !z.email().safeParse(email).success) {
      skip(line, `“${email}” isn't a valid email address.`);
      continue;
    }

    const fields: Record<string, string> = {};
    header.forEach((h, c) => {
      const v = (cells[c] ?? "").trim();
      if (!known.has(c) && h && v && h.length <= 60) fields[h] = v.slice(0, 1000);
    });
    const tags = [...(opts.tags ?? []), ...cell(tagCol).split(/[;|]/)].map((t) => t.trim().slice(0, 100)).filter(Boolean).slice(0, 20);

    try {
      const { created } = await saveContact(workspace, {
        channel: opts.channel,
        externalId,
        name: cell(nameCol) || undefined,
        email: email || undefined,
        phone: whatsapp ? undefined : cell(phoneCol) || undefined,
        fields,
        tags,
      });
      if (created) result.created++;
      else result.updated++;
    } catch (e) {
      if (!(e instanceof ContactError)) throw e;
      if (e.code === "limit") {
        const left = rows.length - i;
        result.skipped += left;
        if (result.errors.length < MAX_ERRORS) result.errors.push({ line, message: `${e.message} The remaining ${left} row${left === 1 ? " was" : "s were"} not imported.` });
        return result;
      }
      throw new Error(e.message);
    }
  }
  return result;
}
