/**
 * Password policy — a LEAF module: zero imports, so it is safe to
 * import from both server code (hash.ts, the zod schema, the server
 * action) AND client components (the onboarding form, which shows
 * the counter / inline limits). It deliberately does NOT live in
 * hash.ts: that module imports node:crypto + bcrypt-ts, and a
 * "use client" component importing a value from it would drag those
 * server-only modules into the client bundle and break the build
 * (the exact failure shape seen in Gate M0012-app A — actions vs
 * queries). hash.ts re-exports these for server callers' convenience.
 *
 * NIST SP 800-63B (2024): length over composition — no forced
 * upper/lower/digit/symbol mix (those push users to predictable
 * patterns like "Password1!"). Minimum 12 characters.
 *
 * MAX is in BYTES, not characters: bcrypt silently truncates input
 * at 72 bytes, so a longer password would hash as only its first 72
 * bytes (a real foot-gun with multibyte chars — an emoji is 4
 * bytes). 64 is a safe margin under 72. Enforce with
 * Buffer.byteLength(s, "utf8") server-side / TextEncoder client-side
 * — NOT String.length.
 */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_BYTES = 64;
