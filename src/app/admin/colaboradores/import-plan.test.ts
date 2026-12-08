import { describe, expect, it } from "vitest";

import {
  planMemberImport,
  type ExistingCompanyUser,
  type ImportSheetRow,
} from "./import-plan";

function row(
  n: number,
  name: string,
  email: string,
  jobTitle = "",
  leaderEmail = "",
): ImportSheetRow {
  return { row: n, name, email, jobTitle, leaderEmail };
}

const ANA: ExistingCompanyUser = { id: "u-ana", email: "ana@jobin.com", role: "member" };
const BOSS: ExistingCompanyUser = { id: "u-boss", email: "boss@jobin.com", role: "admin" };

function existing(...users: ExistingCompanyUser[]) {
  return new Map(users.map((u) => [u.email, u]));
}

describe("planMemberImport — new and existing people", () => {
  it("inserts new e-mails and updates existing ones", () => {
    const plan = planMemberImport(
      [
        row(2, "Ana Souza", "ANA@jobin.com", "Analista"),
        row(3, "Bruno", "bruno@jobin.com", "Designer"),
      ],
      existing(ANA),
      "admin",
    );
    expect(plan.rowErrors).toEqual([]);
    expect(plan.updates).toEqual([
      { row: 2, id: "u-ana", name: "Ana Souza", jobTitle: "Analista" },
    ]);
    expect(plan.inserts).toEqual([
      { row: 3, name: "Bruno", email: "bruno@jobin.com", jobTitle: "Designer" },
    ]);
  });

  it("keeps the current title when the cell is blank (null = keep)", () => {
    const plan = planMemberImport([row(2, "Ana", "ana@jobin.com")], existing(ANA), "admin");
    expect(plan.updates[0]!.jobTitle).toBeNull();
    expect(plan.leaderLinks).toEqual([]);
  });

  it("does not let an admin change another admin, but lets super_admin", () => {
    const asAdmin = planMemberImport([row(2, "Boss", "boss@jobin.com")], existing(BOSS), "admin");
    expect(asAdmin.rowErrors.map((e) => e.row)).toEqual([2]);
    expect(asAdmin.updates).toEqual([]);

    const asSuper = planMemberImport(
      [row(2, "Boss", "boss@jobin.com")],
      existing(BOSS),
      "super_admin",
    );
    expect(asSuper.rowErrors).toEqual([]);
    expect(asSuper.updates).toHaveLength(1);
  });

  it("rejects an e-mail repeated in the sheet", () => {
    const plan = planMemberImport(
      [row(2, "Bruno", "bruno@jobin.com"), row(5, "Bruno B", "bruno@jobin.com")],
      existing(),
      "admin",
    );
    expect(plan.rowErrors).toEqual([
      { row: 5, message: "E-mail repetido na planilha (já aparece na linha 2)." },
    ]);
  });

  it("rejects a title over 100 characters", () => {
    const plan = planMemberImport(
      [row(2, "Bruno", "bruno@jobin.com", "x".repeat(101))],
      existing(),
      "admin",
    );
    expect(plan.rowErrors.map((e) => e.row)).toEqual([2]);
  });
});

describe("planMemberImport — direct leader", () => {
  it("links to a leader already in the company or in the same sheet", () => {
    const plan = planMemberImport(
      [
        row(2, "Bruno", "bruno@jobin.com", "", "ana@jobin.com"),
        row(3, "Carla", "carla@jobin.com", "", "BRUNO@jobin.com"),
      ],
      existing(ANA),
      "admin",
    );
    expect(plan.rowErrors).toEqual([]);
    expect(plan.leaderLinks).toEqual([
      { email: "bruno@jobin.com", leaderEmail: "ana@jobin.com" },
      { email: "carla@jobin.com", leaderEmail: "bruno@jobin.com" },
    ]);
  });

  it("rejects an unknown leader, a self-leader and a malformed leader e-mail", () => {
    const plan = planMemberImport(
      [
        row(2, "Bruno", "bruno@jobin.com", "", "ghost@jobin.com"),
        row(3, "Carla", "carla@jobin.com", "", "carla@jobin.com"),
        row(4, "Davi", "davi@jobin.com", "", "not-an-email"),
      ],
      existing(),
      "admin",
    );
    expect(plan.rowErrors.map((e) => e.row)).toEqual([2, 3, 4]);
    expect(plan.leaderLinks).toEqual([]);
  });
});
