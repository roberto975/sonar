/**
 * Sonar — accounts table (Auth.js OAuth, unused in V1).
 *
 * This table exists ONLY to satisfy the `@auth/drizzle-adapter`
 * contract. Sonar V1 uses the Credentials provider exclusively — no
 * OAuth, no SSO — so this table is created empty and stays empty.
 *
 * If a future version adds OAuth (Google, etc.), the adapter will
 * populate this table automatically on first sign-in. The schema
 * shape matches the adapter's expected layout (composite PK on
 * provider + providerAccountId, FK to users.id with CASCADE).
 *
 * RLS is NOT enabled on this table (consistent with sessions and
 * verification_tokens). Rationale documented in
 * docs/ANONYMITY.md §3.8.1 "Exceção: tabela sessions sem RLS".
 * Empty + no RLS in V1 = no exposure surface; if OAuth ever lands,
 * the migration that introduces it MUST revisit RLS for this table.
 */

import {
  integer,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

// Note on naming: the OAuth-specific fields below use snake_case TS
// names (refresh_token, access_token, etc.) — NOT the project's
// usual camelCase — because the @auth/drizzle-adapter accesses these
// fields literally via `account.refresh_token` at runtime. Renaming
// to camelCase would break adapter integration silently (undefined
// reads in OAuth flows). userId / providerAccountId stay camelCase
// because the adapter spells them that way; verified against
// @auth/drizzle-adapter source. (No lint suppression needed — the
// project's ESLint config has no camelcase rule; the 2026-06-11 audit
// removed a stale disable directive here.)
export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.providerAccountId] }),
  ],
);
