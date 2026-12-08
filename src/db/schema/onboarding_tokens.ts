/**
 * Sonar — onboarding_tokens table.
 *
 * Holds the single-use, time-bounded tokens issued the first time a
 * user is included in a cycle (PRODUCT.md §2.1, §3.1). The raw token
 * goes out by email; the database stores only its hash. Consuming the
 * token (`POST /onboarding` with the user's chosen password) sets
 * `consumed_at` and creates the user's first session.
 *
 * **The raw token NEVER touches the database.** The application hashes
 * the raw token (SHA-256, hex-encoded) at creation time before
 * inserting, and at consume time before lookup. Storing the hash
 * means:
 *   - A UNIQUE_VIOLATION (23505) error log cannot leak a valid token.
 *   - A SECURITY DEFINER function that errors mid-lookup cannot
 *     expose the raw value in its error context.
 *   - A DB leak does not retroactively grant access — hashes are
 *     irreversible against the 32+ char URL-safe entropy of the
 *     original token (~190 bits).
 *
 * `purpose` (M0044): the same machinery serves two flows — 'onboarding'
 * (the first password, 72h link) and 'password_reset' ("Esqueci minha
 * senha", 1h link). A token only works for its own purpose: every function
 * takes the purpose and checks it, so an onboarding link cannot reset a
 * password and vice versa. A new token invalidates the user's earlier
 * unconsumed tokens of the same purpose.
 *
 * Subordinate to users: `ON DELETE CASCADE` on `user_id`. Tokens have
 * no value independent of the user they were issued to — when a user
 * is hard-deleted (rare; V1 uses soft delete via `users.is_active`),
 * their pending tokens go with them.
 *
 * RLS enabled and forced. Policies admit SELECT only (super_admin
 * across all rows; admin within their own company via a subquery on
 * users). Members have no access. **All writes go through SECURITY
 * DEFINER functions** (Sprint 1: `create_onboarding_token` at cycle
 * start, `consume_onboarding_token` at the /onboarding handler) —
 * sonar_app holds no INSERT/UPDATE/DELETE privilege on this table.
 * See docs/ANONYMITY.md §3.8.1 "Login: bypass controlado".
 */

import { sql } from "drizzle-orm";
import {
  check,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

export const onboardingTokens = pgTable(
  "onboarding_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // Renamed from used_at in M0010 (no semantic change). Single-use
    // marker: NULL = consumable; set atomically by
    // consume_onboarding_token. See docs/ANONYMITY.md §3.8.1.
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    // 'onboarding' | 'password_reset' (M0044). See header.
    purpose: text("purpose").notNull().default("onboarding"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "onboarding_tokens_expires_after_created",
      sql`${table.expiresAt} > ${table.createdAt}`,
    ),
    check(
      "onboarding_tokens_purpose_valid",
      sql`${table.purpose} IN ('onboarding', 'password_reset')`,
    ),
  ],
);
