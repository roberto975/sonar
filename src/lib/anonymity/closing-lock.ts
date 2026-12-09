import { sql } from "drizzle-orm";

import { type Tx } from "@/db";

/**
 * Sonar — the lock that orders submissions against the closing shuffle.
 * PRIVACY-CRITICAL (docs/ANONYMITY.md §3.10).
 *
 * The shuffle applies the grouping ONCE, over the final set of respondents,
 * and stamps the result on immutable rows. Two interleavings broke that
 * (review of 09/12/2026):
 *
 *   1. A submission that read the cycle as active and committed just after
 *      the shuffle had read the buffer. Its rows stayed behind and the NEXT
 *      run processed them alone: they could land in a bucket holding one
 *      person, and that person's score overwrote the evaluatee's final
 *      score.
 *   2. Two drains at the same moment (two manual closes, or a manual close
 *      and the cron) both reading the same buffered rows and both writing
 *      them: duplicated rows in `responses`, which nobody can delete.
 *
 * One Postgres advisory lock closes both. A submission holds it SHARED for
 * its whole transaction (submissions never wait for each other); the
 * shuffle takes it EXCLUSIVE before reading the buffer. So the shuffle
 * waits for every submission already in flight, and a submission that
 * arrives during a shuffle waits for it to commit, then sees the cycle
 * closed and is refused normally. Nobody gets an error for waiting: the
 * request just takes as long as the other transaction, a moment.
 *
 * Transaction-scoped (`pg_advisory_xact_lock`): released at commit or
 * rollback by Postgres itself, with nothing to clean up and nothing held
 * across pooled connections. It relies on READ COMMITTED, the default: the
 * statement that runs after the wait sees what the other side committed.
 */

/** Arbitrary constant, unique to this lock in this database (the two-key
 *  form keeps it apart from any single-key lock a library might take). */
const LOCK_NAMESPACE = 736_601;
const CLOSING_LOCK = 1;

/**
 * First statement of a submission's transaction. Shared: it only conflicts
 * with a shuffle in progress, which it waits for.
 */
export async function holdSubmissionLock(tx: Tx): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock_shared(${LOCK_NAMESPACE}::int, ${CLOSING_LOCK}::int)`,
  );
}

/**
 * Taken by the closing shuffle before it reads the buffer (and by the cron
 * before it closes cycles). Exclusive: waits for in-flight submissions and
 * for any other shuffle. Taking it twice in one transaction is harmless.
 */
export async function holdShuffleLock(tx: Tx): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(${LOCK_NAMESPACE}::int, ${CLOSING_LOCK}::int)`,
  );
}
