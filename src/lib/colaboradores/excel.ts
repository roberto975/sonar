/**
 * Excel (.xlsx) helpers for the colaboradores bulk import — template
 * generation + parsing. Server-only (pulls in exceljs): the import
 * action and the template route handler use these. Business
 * validation (name/email rules, capacity, duplicates) deliberately
 * lives in the action so it reuses CreateMemberSchema + the DB; this
 * module stays a thin, testable wrapper around the spreadsheet I/O.
 *
 * Columns are Nome + E-mail only — "papel" is intentionally absent:
 * role is never set through the UI (members only; admin promotion is
 * a SQL/migration operation, CLAUDE.md decision). An import that set
 * roles would reopen that decision.
 */
import ExcelJS from "exceljs";

export const TEMPLATE_COLUMNS = ["Nome", "E-mail"] as const;

export interface ParsedMemberRow {
  /** 1-based row number in the sheet (header is row 1) — for errors. */
  row: number;
  name: string;
  email: string;
}

export type ParseResult =
  | { ok: true; rows: ParsedMemberRow[] }
  | { ok: false; error: string };

/**
 * Normalize an exceljs cell value to trimmed text. A cell can be a
 * plain string/number, a hyperlink object (Excel auto-links e-mails),
 * rich text, or a formula result — all collapse to visible text.
 * Typed `unknown` + narrowed (not exceljs's CellValue) so a types
 * change in the lib can't break our build.
 */
function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (value instanceof Date) return "";
  if (typeof value === "object") {
    const v = value as {
      text?: unknown;
      richText?: unknown;
      result?: unknown;
    };
    if (typeof v.text === "string") return v.text.trim();
    if (Array.isArray(v.richText)) {
      return v.richText
        .map((part) => {
          const t = (part as { text?: unknown }).text;
          return typeof t === "string" ? t : "";
        })
        .join("")
        .trim();
    }
    if (v.result != null) return String(v.result).trim();
  }
  return "";
}

/** Canonical header form for tolerant comparison ("E-mail" == "email"). */
function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Build the blank import template: a "Colaboradores" sheet with the
 * two header columns (bold) plus an "Instruções" sheet. Returned as a
 * Buffer for the download route.
 */
export async function buildMembersTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Sonar";

  const sheet = workbook.addWorksheet("Colaboradores");
  sheet.columns = [
    { header: TEMPLATE_COLUMNS[0], key: "nome", width: 32 },
    { header: TEMPLATE_COLUMNS[1], key: "email", width: 40 },
  ];
  sheet.getRow(1).font = { bold: true };

  const guide = workbook.addWorksheet("Instruções");
  guide.columns = [{ width: 84 }];
  guide.addRow(["Preencha uma linha por colaborador na aba “Colaboradores”."]);
  guide.addRow([
    "Colunas obrigatórias: Nome e E-mail. Não inclua nem renomeie colunas.",
  ]);
  guide.addRow(["Todos são cadastrados como “Membro”."]);
  guide.addRow([
    "O limite de colaboradores contratado pela empresa é respeitado na importação.",
  ]);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/**
 * Parse an uploaded workbook's first sheet into raw rows. Validates
 * only the header shape here; field-level validation is the action's
 * job (it reuses CreateMemberSchema). Fully-blank rows are skipped so
 * trailing empty rows in a hand-edited sheet don't error.
 */
export async function parseMembersWorkbook(
  data: ArrayBuffer,
): Promise<ParseResult> {
  const workbook = new ExcelJS.Workbook();
  // exceljs types `load` as taking its own Buffer (aliased to ArrayBuffer);
  // pass the ArrayBuffer straight through — jszip accepts it at runtime.
  await workbook.xlsx.load(data);

  const sheet = workbook.worksheets[0];
  if (!sheet) {
    return { ok: false, error: "A planilha está vazia ou ilegível." };
  }

  const header = sheet.getRow(1);
  const h1 = normalizeHeader(cellText(header.getCell(1).value));
  const h2 = normalizeHeader(cellText(header.getCell(2).value));
  if (
    h1 !== normalizeHeader(TEMPLATE_COLUMNS[0]) ||
    h2 !== normalizeHeader(TEMPLATE_COLUMNS[1])
  ) {
    return {
      ok: false,
      error:
        "Cabeçalho inválido. As colunas devem ser exatamente “Nome” e “E-mail”. Baixe o modelo e preencha sobre ele.",
    };
  }

  const rows: ParsedMemberRow[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const name = cellText(row.getCell(1).value);
    const email = cellText(row.getCell(2).value);
    if (name === "" && email === "") continue; // skip blank rows
    rows.push({ row: r, name, email });
  }
  return { ok: true, rows };
}
