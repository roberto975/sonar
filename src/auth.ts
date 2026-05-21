/**
 * Sonar — NextAuth v5 configuration.
 *
 * Wires the credentials provider to find_user_for_login (M0007), the
 * one SECURITY DEFINER bypass planned for V1. The Drizzle adapter
 * persists sessions in the `sessions` table and reads the user via
 * the Auth.js tables. The full schema is passed to the adapter (not
 * only the four Auth.js tables) because adapter operations can reach
 * into related tables when loading the user.
 *
 * Privacy anchors:
 *   - docs/ANONYMITY.md §3.8.1 (login via SECURITY DEFINER; the
 *     timing-side-channel defense and its CONTRACT WITH THE CALLING
 *     APP). Read M0007 before changing `authorize` below — the
 *     contract is reproduced in the SQL function's COMMENT ON
 *     FUNCTION and is non-negotiable.
 *   - CLAUDE.md §7 (Logging): never log identity + content together.
 *     This module emits via authLog (events.ts), which redacts emails
 *     and allow-lists payload fields per event kind.
 *
 * The `authorize` callback honors M0007's four-clause contract:
 *
 *   1. ALWAYS call find_user_for_login(email) — one query.
 *   2. ALWAYS call verify(password, row.password_hash) — no early
 *      return on missing user / inactive flags. The SQL function
 *      returns a constant fake hash when the email does not exist;
 *      compare() consumes the same ~250ms either way. Skipping or
 *      moving any field check above this line undoes the defense.
 *   3. Only AFTER verify, check id presence, user_is_active and
 *      company_is_active (per role). Any failure -> authLog +
 *      return null. NextAuth converts null into a single generic
 *      error to the HTTP caller (no field-level message leaks).
 *   4. Rate limiting at the route layer is OUT OF SCOPE here and
 *      lands in TODO.md (Upstash @upstash/ratelimit, Sprint 1 or 2).
 *
 * pages.signIn -> /login. The page itself is created in passo 7 of
 * Sprint 0; pointing here now means unauthenticated requests to
 * protected routes redirect to the right place once the page exists.
 */

import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { sql } from "drizzle-orm";
import NextAuth from "next-auth";
import type { Adapter, AdapterUser } from "next-auth/adapters";
import Credentials from "next-auth/providers/credentials";

import { dbPublic } from "@/db";
import * as schema from "@/db/schema";
import type { UserRole } from "@/lib/auth/context";
import {
  authLog,
  redactEmail,
  type LoginFailureReason,
} from "@/lib/auth/events";
import { verify } from "@/lib/auth/hash";

/**
 * Shape returned by the `find_user_for_login(text)` SQL function
 * (M0007). On LEFT JOIN miss (email not in users), the function
 * leaves id / role / company_id NULL but COALESCEs password_hash to
 * the constant fake hash and user_is_active to false, so the
 * non-null columns stay non-null.
 */
type FindUserForLoginRow = {
  id: string | null;
  name: string | null;
  password_hash: string;
  role: UserRole | null;
  company_id: string | null;
  user_is_active: boolean;
  company_is_active: boolean;
};

async function findUserForLogin(
  email: string,
): Promise<FindUserForLoginRow> {
  const result = await dbPublic.execute(
    sql`SELECT id, name, password_hash, role, company_id, user_is_active, company_is_active FROM find_user_for_login(${email})`,
  );
  // M0007 contract: the function always returns exactly one row. The
  // cast is at the system boundary (raw Postgres function result);
  // the column types match the function signature in the SQL.
  return result.rows[0] as unknown as FindUserForLoginRow;
}

/**
 * Shape returned by the `find_session_user(text)` SQL function (M0009).
 * Empty result (no row) means the session token does not exist; the
 * adapter override below converts that to `null` per the Auth.js
 * adapter contract.
 */
type FindSessionUserRow = {
  session_token: string;
  expires: Date;
  user_id: string;
  user_email: string;
  user_name: string;
  user_role: UserRole;
  user_company_id: string | null;
  user_is_active: boolean;
};

/**
 * Drizzle adapter with `getSessionAndUser` overridden to call the
 * `find_session_user` SECURITY DEFINER function (M0009). All other
 * adapter methods retain the default implementation.
 *
 * STANDBY in V1: the session strategy below is `jwt`, not `database`,
 * because NextAuth v5 beta 31 throws `UnsupportedStrategy` for
 * Credentials + database sessions (smoke-tested 13/05/2026, see
 * TODO.md). With JWT, NextAuth never calls `getSessionAndUser` —
 * session data lives in the signed cookie, not in the `sessions`
 * table. The override is kept in place anyway, ready to activate the
 * moment we flip `session.strategy` back to `"database"` (when the
 * v5 stable release lifts the restriction, or earlier if we decide
 * to invest in the custom-session workaround).
 *
 * Why the override exists at all: when `database` strategy IS used,
 * `getSessionAndUser` runs on EVERY authenticated request to resolve
 * the session cookie, BEFORE the app has any tenant context to set
 * on the session variables. Without the SECURITY DEFINER bypass, RLS
 * returns zero rows and proxy/layouts silently treat every request
 * as anonymous. Full rationale in docs/ANONYMITY.md §3.8.1,
 * subsection "Hidratação de sessão: segunda porta SECURITY DEFINER".
 */
const sonarAdapter: Adapter = (() => {
  const base = DrizzleAdapter(dbPublic, {
    usersTable: schema.users,
    accountsTable: schema.accounts,
    sessionsTable: schema.sessions,
    verificationTokensTable: schema.verificationTokens,
  });

  return {
    ...base,
    async getSessionAndUser(sessionToken: string) {
      const result = await dbPublic.execute(
        sql`SELECT session_token, expires, user_id, user_email, user_name, user_role, user_company_id, user_is_active FROM find_session_user(${sessionToken})`,
      );
      const row = result.rows[0] as unknown as
        | FindSessionUserRow
        | undefined;
      if (!row) return null;

      // role, companyId and isActive are required on AdapterUser via
      // the module augmentation in `src/lib/auth/context.ts`. The
      // adapter populates all three on every authenticated request;
      // getCompanyContext() at the read end re-asserts the shape
      // and throws if anything drifts.
      const user: AdapterUser = {
        id: row.user_id,
        email: row.user_email,
        name: row.user_name,
        emailVerified: null,
        role: row.user_role,
        companyId: row.user_company_id,
        isActive: row.user_is_active,
      };

      return {
        session: {
          sessionToken: row.session_token,
          userId: row.user_id,
          expires: row.expires,
        },
        user,
      };
    },
  };
})();

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: sonarAdapter,
  // JWT strategy as Plan B: Credentials + database sessions throws
  // UnsupportedStrategy in v5 beta 31 (smoke-tested 13/05/2026).
  // Trade-off: revocation is not instantaneous — a deactivated user
  // keeps a valid token until `maxAge` elapses. The 1h ceiling
  // bounds that window to a value acceptable for V1 (employees, not
  // public users); a forced logout via session sweep is therefore
  // unnecessary in the current threat model. When the upstream
  // restriction lifts, flip `strategy` back to `"database"` and the
  // adapter override above takes over without further code changes.
  session: { strategy: "jwt", maxAge: 60 * 60 },
  pages: { signIn: "/login" },
  // Trust the Host header behind Vercel's proxy. Without this NextAuth
  // can reject the request host in production.
  trustHost: true,
  callbacks: {
    // `user` is populated only on the first call (right after
    // authorize() returns). On subsequent requests `user` is
    // undefined and `token` carries the values we copy here. The
    // module augmentation in src/lib/auth/context.ts (declare module
    // "next-auth/jwt") makes these fields typed on `token`.
    async jwt({ token, user }) {
      if (user) {
        token.name = user.name;
        token.role = user.role;
        token.companyId = user.companyId;
        token.isActive = user.isActive;
      }
      return token;
    },
    // Project the token onto `session.user` so the rest of the app
    // (getCompanyContext, proxy, layouts) reads from a stable shape
    // regardless of whether we are on JWT today or database sessions
    // tomorrow. `token.sub` is the standard JWT subject claim, set
    // by NextAuth to the user id — guaranteed at runtime; `!` is the
    // type-level acknowledgement.
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub!;
        session.user.name = token.name ?? null;
        session.user.role = token.role;
        session.user.companyId = token.companyId;
        session.user.isActive = token.isActive;
      }
      return session;
    },
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Senha", type: "password" },
      },
      async authorize(credentials) {
        // NextAuth passes `credentials` as Record<string, unknown> —
        // narrow defensively. Form-level shape validation belongs in
        // the /login route (passo 7); this is the security gate, not
        // the UX layer.
        const email =
          typeof credentials?.email === "string"
            ? credentials.email.trim().toLowerCase()
            : "";
        const password =
          typeof credentials?.password === "string"
            ? credentials.password
            : "";

        const fail = (reason: LoginFailureReason) => {
          authLog.event("login_failure", {
            emailRedacted: redactEmail(email),
            reason,
          });
          return null;
        };

        // Empty input short-circuits before the DB call. This is the
        // ONE timing branch we accept: an attacker can detect
        // "empty field submitted" server-side, but that observation
        // does not aid email enumeration — probing requires
        // submitting both fields, which always reaches bcrypt below.
        if (email === "" || password === "") {
          return fail("invalid_credentials");
        }

        const row = await findUserForLogin(email);

        // ALWAYS run verify, independent of any other field on `row`.
        // M0007 guarantees row.password_hash is non-null — a real
        // stored hash when the user exists, a hardcoded fake hash
        // when not. bcrypt.compare consumes the same ~250ms either
        // way. This single property is the email-enumeration defense.
        const passwordOk = await verify(password, row.password_hash);

        // From here every branch does constant work (a few field
        // reads + one log line), dominated by the bcrypt above.

        if (!passwordOk) return fail("invalid_credentials");
        if (row.id === null || row.role === null) {
          // verify returned true against the constant fake hash. That
          // can only happen if the attacker submitted the public fake
          // plaintext (documented in M0007 for auditability). The
          // user does not exist — reject explicitly here, after
          // bcrypt has run, so timing is unaffected.
          return fail("invalid_credentials");
        }
        if (!row.user_is_active) return fail("user_inactive");
        // PRODUCT.md §3.8: a suspended company blocks admin login but
        // not member responses. M0007 ensures company_is_active is
        // TRUE for super_admin (c.is_active IS NULL → COALESCE true).
        if (row.role === "admin" && !row.company_is_active) {
          return fail("company_suspended");
        }

        authLog.event("login_success", {
          userId: row.id,
          role: row.role,
          companyId: row.company_id,
        });

        // JWT strategy: this object is what jwt() receives as `user`
        // on the first callback invocation. We need role / companyId
        // / isActive on the token from here forward, so authorize
        // returns the full hydrated shape. Under database strategy
        // (the standby path), the adapter would re-read these fields
        // on every request via find_session_user — but in JWT mode
        // the cookie is the only source. `isActive: true` is hard-
        // coded because we already failed-closed above on
        // !row.user_is_active; reaching here implies an active user
        // at login time. Mid-session deactivation is bounded by
        // `session.maxAge` (1h) — see the config below.
        return {
          id: row.id,
          name: row.name,
          email,
          role: row.role,
          companyId: row.company_id,
          isActive: true,
        };
      },
    }),
  ],
});
