/**
 * Sonar — password hashing wrapper.
 *
 * Thin wrapper around `bcrypt-ts` exposing two functions:
 *   - hash(plaintext): produce a bcrypt-12 hash for storage.
 *   - verify(plaintext, hash): timing-constant comparison.
 *
 * Cost factor is a hardcoded constant in this file (NOT an env var,
 * NOT runtime-configurable). Reason: timing predictability. The
 * timing-side-channel defense in `find_user_for_login` (M0007) assumes
 * every `bcrypt.compare` consumes the same ~250ms. Different cost
 * values across instances or deploys would undermine that property.
 * Bumping the cost is a deliberate change that requires re-hashing
 * existing stored hashes; it does not belong in a config knob.
 *
 * No knobs exposed (no cost, no salt, no rounds). Callers stay
 * ignorant of the implementation; the wrapper IS the contract.
 *
 * Errors from bcrypt-ts propagate as-is. The Auth.js credentials
 * provider treats any failure as authentication failure — no special
 * handling here.
 *
 * Known bcrypt limit: the algorithm silently truncates plaintext to
 * 72 bytes before hashing. The form / input layer MUST enforce a
 * stricter max length (e.g., 64 chars) before invoking these
 * functions — this wrapper trusts the caller.
 */

import { randomBytes } from "node:crypto";

// Re-exported for server callers' convenience (verify/hash sites).
// The real definition is the leaf module password-policy.ts, which
// has zero imports so client components can use it too — importing
// these from hash.ts in a "use client" file would pull node:crypto
// + bcrypt-ts into the browser bundle.
export {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from "./password-policy";

import { compare, hash as bcryptHash } from "bcrypt-ts";

const COST = 12;

/**
 * A random throwaway password for the "pending onboarding" window.
 *
 * An admin-created member has no password yet, but `users.password_hash`
 * is NOT NULL by design (see migration 0011). The CRUD generates this,
 * `hash()`es it, stores the hash, and discards the plaintext
 * immediately — it is NEVER returned, logged, or shown anywhere. It
 * exists only so the row is a complete, valid auth row that no real
 * input can match. The user sets their real password via
 * `consume_onboarding_token` (M0010), which overwrites the hash.
 *
 * 16 bytes → 32 hex chars, well under bcrypt's 72-byte truncation
 * limit, with 128 bits of entropy (irrelevant to security here since
 * it is never a valid credential, but it keeps the value opaque in
 * the unlikely event a hash is inspected).
 */
export function generateProvisionalPassword(): string {
  return randomBytes(16).toString("hex");
}

/**
 * A single-use onboarding token (the raw value e-mailed to the user).
 *
 * 32 bytes → 64 hex chars, ~256 bits of entropy. URL-safe (hex), so
 * it drops straight into the onboarding link. Generated HERE in Node
 * — not in SQL — because Postgres core has no random-bytes function
 * (gen_random_bytes is pgcrypto-only and we deliberately do not
 * enable pgcrypto; same reason consume hashes with core sha256()).
 * The raw is passed to create_onboarding_token, which stores ONLY
 * its SHA-256 and never the raw. Treat the return value like a
 * secret: it goes in the e-mail body and nowhere else (no logs, no
 * DB column, no chat).
 */
export function generateOnboardingToken(): string {
  return randomBytes(32).toString("hex");
}

export async function hash(plaintext: string): Promise<string> {
  return bcryptHash(plaintext, COST);
}

export async function verify(
  plaintext: string,
  hashValue: string,
): Promise<boolean> {
  return compare(plaintext, hashValue);
}
