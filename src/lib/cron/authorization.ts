import { timingSafeEqual } from "node:crypto";

/**
 * Sonar — who may call the daily cron route (src/app/api/cron/daily).
 *
 * Vercel sends `Authorization: Bearer ${CRON_SECRET}` to scheduled functions
 * when the variable is set on the deployment. Until 08/12/2026 the cron never
 * ran: CRON_SECRET was missing or different in Production, and the route
 * answered 401 without a trace. The route now logs WHY it refused, so the
 * reason is one of a fixed set and never includes the header or the secret.
 */

export type CronRejectionReason =
  /** The deployment has no CRON_SECRET: no scheduled run can succeed. */
  | "secret_not_configured"
  /** No Authorization header: not a Vercel scheduled call. */
  | "header_missing"
  /** A header that does not match the secret. */
  | "header_mismatch";

export function checkCronAuthorization(
  secret: string | undefined,
  authorization: string | null,
): CronRejectionReason | null {
  if (!secret) return "secret_not_configured";
  if (!authorization) return "header_missing";
  if (!timingSafeEquals(authorization, `Bearer ${secret}`)) {
    return "header_mismatch";
  }
  return null;
}

/**
 * Constant-time string comparison (2026-06-11 audit). A plain !== leaks
 * how many leading bytes matched through response timing; with a 32-byte
 * hex secret that is not realistically exploitable over HTTP, but
 * timingSafeEqual costs nothing. Length is compared first (timingSafeEqual
 * throws on length mismatch); length itself is not secret here.
 */
function timingSafeEquals(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "utf8");
  const bufferB = Buffer.from(b, "utf8");
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}
