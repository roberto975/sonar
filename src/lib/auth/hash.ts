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

import { compare, hash as bcryptHash } from "bcrypt-ts";

const COST = 12;

export async function hash(plaintext: string): Promise<string> {
  return bcryptHash(plaintext, COST);
}

export async function verify(
  plaintext: string,
  hashValue: string,
): Promise<boolean> {
  return compare(plaintext, hashValue);
}
