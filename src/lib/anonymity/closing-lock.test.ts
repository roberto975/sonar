import { type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { type Tx } from "@/db";

/**
 * The lock that orders submissions against the closing shuffle
 * (closing-lock.ts). The database is not involved: these pin WHICH lock
 * each side asks for and that the shuffle asks before it reads the buffer.
 * The waiting itself is Postgres behavior.
 */

vi.mock("@/db", () => ({}));

const { holdShuffleLock, holdSubmissionLock } = await import("./closing-lock");
const { runClosingShuffle } = await import("./shuffle");

/** A transaction that records what is asked of it and holds no rows. */
function recordingTransaction() {
  const steps: string[] = [];
  const emptyBuffer = {
    from: () => emptyBuffer,
    innerJoin: () => emptyBuffer,
    where: () => Promise.resolve([]),
  };
  const tx = {
    execute: (query: SQL) => {
      steps.push(new PgDialect().sqlToQuery(query).sql);
      return Promise.resolve({ rows: [] });
    },
    select: () => {
      steps.push("read buffer");
      return emptyBuffer;
    },
  };
  return { tx: tx as unknown as Tx, steps };
}

describe("closing lock", () => {
  it("a submission asks for the shared lock", async () => {
    const { tx, steps } = recordingTransaction();
    await holdSubmissionLock(tx);
    expect(steps).toEqual(["SELECT pg_advisory_xact_lock_shared($1::int, $2::int)"]);
  });

  it("the shuffle asks for the exclusive lock, on the same key", async () => {
    const submission = recordingTransaction();
    const shuffle = recordingTransaction();
    const executeOfSubmission = vi.spyOn(submission.tx, "execute");
    const executeOfShuffle = vi.spyOn(shuffle.tx, "execute");

    await holdSubmissionLock(submission.tx);
    await holdShuffleLock(shuffle.tx);

    expect(shuffle.steps).toEqual(["SELECT pg_advisory_xact_lock($1::int, $2::int)"]);
    const keysOf = (query: unknown) => new PgDialect().sqlToQuery(query as SQL).params;
    expect(keysOf(executeOfShuffle.mock.calls[0]?.[0])).toEqual(
      keysOf(executeOfSubmission.mock.calls[0]?.[0]),
    );
  });

  it("the closing shuffle takes the lock before it reads the buffer", async () => {
    const { tx, steps } = recordingTransaction();

    const result = await runClosingShuffle(tx);

    expect(steps).toEqual([
      "SELECT pg_advisory_xact_lock($1::int, $2::int)",
      "read buffer",
    ]);
    expect(result).toEqual({ shuffled: 0, omitted: 0, evaluatees: 0, metaWritten: 0 });
  });
});
