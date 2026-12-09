/**
 * Round trip through the two exceljs calls the import flow uses in
 * production: `xlsx.writeBuffer()` (template) and `xlsx.load()` (upload).
 * exceljs is unmaintained and one of its transitive dependencies is
 * replaced through `overrides` in package.json (see TODO.md), so these
 * tests are what tells us the spreadsheet I/O still works after any
 * change in that chain.
 */
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import {
  TEMPLATE_COLUMNS,
  buildMembersTemplate,
  parseMembersWorkbook,
} from "./excel";

type CellInput = string | { text: string; hyperlink: string };

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

async function workbookWithRows(sheetRows: CellInput[][]): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Colaboradores");
  for (const cells of sheetRows) sheet.addRow(cells);
  return toArrayBuffer(Buffer.from(await workbook.xlsx.writeBuffer()));
}

describe("members workbook", () => {
  it("reads back the template it generates, with no rows", async () => {
    const template = await buildMembersTemplate();

    expect(await parseMembersWorkbook(toArrayBuffer(template))).toEqual({
      ok: true,
      rows: [],
    });
  });

  it("parses filled rows, trims cells and keeps the sheet row number", async () => {
    const data = await workbookWithRows([
      [...TEMPLATE_COLUMNS],
      ["  Ana Souza ", "ana@example.com", "Analista", "lider@example.com"],
      [],
      ["Bruno Lima", "bruno@example.com"],
    ]);

    expect(await parseMembersWorkbook(data)).toEqual({
      ok: true,
      rows: [
        {
          row: 2,
          name: "Ana Souza",
          email: "ana@example.com",
          jobTitle: "Analista",
          leaderEmail: "lider@example.com",
        },
        {
          row: 4,
          name: "Bruno Lima",
          email: "bruno@example.com",
          jobTitle: "",
          leaderEmail: "",
        },
      ],
    });
  });

  it("accepts the two-column template from before M0040", async () => {
    const data = await workbookWithRows([
      ["Nome", "E-mail"],
      ["Carla Dias", "carla@example.com"],
    ]);

    expect(await parseMembersWorkbook(data)).toEqual({
      ok: true,
      rows: [
        {
          row: 2,
          name: "Carla Dias",
          email: "carla@example.com",
          jobTitle: "",
          leaderEmail: "",
        },
      ],
    });
  });

  it("reads an e-mail that Excel turned into a hyperlink", async () => {
    const data = await workbookWithRows([
      [...TEMPLATE_COLUMNS],
      [
        "Dani Rocha",
        { text: "dani@example.com", hyperlink: "mailto:dani@example.com" },
      ],
    ]);

    const result = await parseMembersWorkbook(data);

    expect(result.ok && result.rows[0]?.email).toBe("dani@example.com");
  });

  it("refuses a sheet whose header was renamed", async () => {
    const data = await workbookWithRows([
      ["Nome", "Contato"],
      ["Eva Lima", "eva@example.com"],
    ]);

    const result = await parseMembersWorkbook(data);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("Cabeçalho inválido");
  });
});
