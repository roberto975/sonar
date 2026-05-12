/**
 * Sonar — verification_tokens table (Auth.js email verification, unused in V1).
 *
 * This table exists ONLY to satisfy the `@auth/drizzle-adapter`
 * contract. Sonar V1 has no email verification flow (admin is the
 * authoritative source of user identity; users prove email by
 * receiving the onboarding email). This table is created empty and
 * stays empty.
 *
 * Note: this is NOT the same as `onboarding_tokens` (M0004). The
 * onboarding flow is Sonar-specific and uses its own table + RLS +
 * SECURITY DEFINER (planned for Sprint 1). `verification_tokens`
 * here is the Auth.js mechanism for "click this link to verify your
 * email" / "click this link to sign in" magic links — neither of
 * which we use.
 *
 * Composite PK on (identifier, token) per adapter spec. RLS is NOT
 * enabled — same rationale as sessions (see docs/ANONYMITY.md
 * §3.8.1 "Exceção: tabela sessions sem RLS"). If V1.1 adds magic
 * link login, the migration that introduces it MUST revisit RLS.
 */

import {
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

// `expires` uses mode: "date" to match Auth.js adapter expectations
// (Date object, not ISO string). See sessions.ts for the same note.
export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { withTimezone: true, mode: "date" })
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.identifier, table.token] }),
  ],
);
